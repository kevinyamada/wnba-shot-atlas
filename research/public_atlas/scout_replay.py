"""Test a pregame scouting call using strictly earlier WNBA regular season dates."""
from collections import Counter, defaultdict
from datetime import date
import json

import numpy as np
import pandas as pd

from build import DERIVED, SITE, write_json
from fetch import manifest_digest
from geometry import ZONES

FIRST = 2013  # First season of the current three point line.
TEST = (2025, 2026)
WARMUP = 5
AREAS = 5


def game_counts(year):
    columns = ['game_date', 'game_id', 'team_id', 'home_id', 'away_id', 'scope', 'zone']
    shots = pd.read_csv(DERIVED / f'shots_{year}.csv.gz', usecols=columns, low_memory=False)
    shots = shots.loc[shots.scope.eq('regular')]
    schedule = pd.read_csv(DERIVED / f'games_{year}.csv').query("scope == 'regular'")
    assert schedule.game_id.is_unique and shots.game_date.notna().all()
    assert (shots.team_id.eq(shots.home_id) | shots.team_id.eq(shots.away_id)).all()
    assert shots.zone.between(0, len(ZONES)-1).all()
    expected = Counter()
    for phase, team, _, _, zone, attempts, *_ in json.loads((SITE / f'{year}.json').read_bytes())['rows']:
        if phase == 0:
            expected[team, zone] += attempts
    assert expected == Counter(shots.groupby(['team_id','zone']).size().to_dict()), year
    by_team = shots.groupby(['game_id','team_id','zone']).size().unstack(fill_value=0)
    by_team = by_team.reindex(columns=range(len(ZONES)), fill_value=0)
    fixtures = shots[['game_id','game_date','home_id','away_id']].drop_duplicates()
    assert fixtures.game_id.is_unique
    assert not set(fixtures.game_id) - set(schedule.game_id)
    pd.testing.assert_frame_equal(fixtures.set_index('game_id').sort_index(),
        schedule.set_index('game_id').loc[fixtures.game_id, ['game_date','home_id','away_id']].sort_index(),
        check_dtype=False)
    games = []
    for row in fixtures.sort_values(['game_date','game_id']).itertuples():
        sides = [row.home_id, row.away_id]
        if not all((row.game_id,t) in by_team.index for t in sides):
            continue
        counts = [by_team.loc[(row.game_id,t)].to_numpy(dtype=int) for t in sides]
        games.append((row.game_date, int(row.game_id), *map(int,sides), *counts))
    if year in TEST:
        assert len(games) == len(schedule), year
    return games, len(schedule)


def before_tipoff(games):
    """Each row is one offense. Both sides use the same start of day snapshot."""
    attack = defaultdict(lambda: np.zeros(len(ZONES), dtype=int))
    allowed = defaultdict(lambda: np.zeros(len(ZONES), dtype=int))
    played = Counter()
    league = np.zeros(len(ZONES), dtype=int)
    days = defaultdict(list)
    for game in games:
        days[game[0]].append(game)
    for day in sorted(days):
        for _, gid, home, away, h, a in days[day]:
            if min(played[home], played[away]) < WARMUP:
                continue
            for team, rival, actual in [(home,away,h),(away,home,a)]:
                histories = [league, attack[team], allowed[rival]]
                shares = [100 * x[:AREAS] / x.sum() for x in histories]
                yield dict(day=day, game=gid, team=team, rival=rival,
                           n=[played[team],played[rival]], actual=actual.copy(),
                           league=shares[0], offense=shares[1], defense=shares[2])
        for _, _, home, away, h, a in days[day]:
            league += h + a
            for team, own, other in [(home,h,a),(away,a,h)]:
                attack[team] += own
                allowed[team] += other
                played[team] += 1


def fit(rows):
    """Regress deviations from the league on past deviations, separately by area."""
    league = np.array([r['league'] for r in rows])
    offense = np.array([r['offense'] for r in rows]) - league
    defense = np.array([r['defense'] for r in rows]) - league
    targets = np.array([100*r['actual'][:AREAS]/r['actual'].sum() for r in rows]) - league
    weights = []
    for z in range(AREAS):
        x = np.column_stack([offense[:,z], defense[:,z]])
        own = np.linalg.lstsq(x[:,:1],targets[:,z],rcond=None)[0]
        both = np.linalg.lstsq(x,targets[:,z],rcond=None)[0]
        weights.append([*own,*both])
    return np.array(weights).T


def forecasts(r, weights):
    own, attack, allowed = weights
    league = r['league']
    x, y = r['offense'] - league, r['defense'] - league
    return [league + own*x, league + attack*x + allowed*y]


def assess(rows, weights):
    scores, records = [], defaultdict(list)
    for row in rows:
        predictions = forecasts(row, weights)
        actual = row['actual']
        observed = 100*actual[:AREAS]/actual.sum()
        picks = [int(np.argmax(pred-row['league'])) for pred in predictions]
        assert all(np.all((0 <= pred) & (pred <= 100)) for pred in predictions)
        flags = [int(observed[z] > row['league'][z]) for z in picks]
        errors = [np.abs(observed-pred).mean() for pred in predictions]
        week = date.fromisoformat(row['day']).isocalendar()[:2]
        scores.append((week, flags, errors, picks[0] != picks[1]))
        key = f"{row['team']}-{row['rival']}"
        records[key].append(dict(date=row['day'],game=row['game'],prior=row['n'],
            picks=picks, hits=flags, total=int(actual.sum()), counts=actual[:AREAS].tolist(),
            league=row['league'].round(5).tolist(), offense=row['offense'].round(5).tolist(),
            defense=row['defense'].round(5).tolist(), predictions=[p.round(5).tolist() for p in predictions]))
    return scores, records


def summarize(scores):
    assert len(scores) % 2 == 0
    groups = defaultdict(lambda: np.zeros(3))
    for week, flags, errors, _ in scores:
        groups[week] += [1, 100*(flags[1]-flags[0]), errors[0]-errors[1]]
    blocks = np.array(list(groups.values()))
    rng = np.random.default_rng(202612)
    samples = blocks[rng.integers(len(blocks),size=(10000,len(blocks)))].sum(axis=1)
    bounds = np.percentile(samples[:,1:] / samples[:,:1],[2.5,97.5],axis=0).T
    changed = [r for r in scores if r[3]]
    return dict(games=len(scores)//2, sides=len(scores), weeks=len(blocks),
                hits=np.sum([r[1] for r in scores],axis=0).tolist(),
                errors=np.mean([r[2] for r in scores],axis=0).round(5).tolist(),
                changed=len(changed), changedHits=np.sum([r[1] for r in changed],axis=0).tolist(),
                hitGain95=bounds[0].round(4).tolist(), errorReduction95=bounds[1].round(4).tolist())


def main():
    training, coverage = [], {}
    for year in range(FIRST, TEST[0]):
        games, scheduled = game_counts(year)
        rows = list(before_tipoff(games))
        coverage[year] = [scheduled,len(games),len(rows)//2]
        training.extend(rows)
    weights = fit(training)
    print('Fit through 2024:', len(training)//2, 'games', weights.round(3), flush=True)
    scores, seasons = [], {}
    for year in TEST:
        games, scheduled = game_counts(year)
        rows = list(before_tipoff(games))
        coverage[year] = [scheduled,len(games),len(rows)//2]
        results, matchups = assess(rows,weights)
        scores.extend(results)
        seasons[year] = dict(results=summarize(results),matchups=matchups)
        print(year,coverage[year],seasons[year]['results'],flush=True)
    print('Combined',summarize(scores),flush=True)
    write_json(SITE/'scout-replay.json',dict(manifestSha256=manifest_digest(),
        zones=ZONES[:AREAS], first=FIRST, warmup=WARMUP, coverage=coverage,
        trainingGames=len(training)//2, weights=weights.tolist(), results=summarize(scores), seasons=seasons))


if __name__ == '__main__':
    main()
