"""Count first shot opportunities and baskets in completed WNBA possessions.

Run after league_turns.py and start_points.py. The chronological test uses only
five earlier seasons for every forecast and never trains inside a test season.
"""
import gzip
import json

import numpy as np
import pandas as pd

from build import DERIVED, RESULTS, crosswalk, write_json
from fetch import ROOT, YEARS, file_matches
from play_sources import DIRECTORY, MANIFEST

TURNS = DERIVED / 'league_turns'
OUT = ROOT / 'workspace' / 'data'
KEY = ['game_id', 'period', 'turn']
GROUP = ['season', 'scope', 'team', 'start']
STARTS = ['Steal', 'Defensive rebound', 'Opponent basket', 'Opponent turnover', 'Opponent free throw']
KINDS = ['Layup, dunk or tip', 'Other two', 'Three', 'No field goal attempt']
PRIOR_SHOTS = 24
MIN_SHOTS = 15
LOOKBACK = 5
TEST_FROM = 2022


def stable_team(team, name, abbr, year):
    """Source IDs usually survive a move. Portland's two franchises stay separate."""
    words = (str(name) + ' ' + str(abbr)).lower()
    if 'portland' in words or str(abbr).upper() in {'POR', 'PORF'}:
        return f'portland-{2000 if year <= 2002 else 2026}', 'Portland Fire'
    if any(word in words for word in ('starzz', 'silver stars', 'san antonio', 'las vegas')) or str(abbr).upper() in {'UTA', 'SAS', 'SAN', 'LVA', 'LV'}:
        name = ('Utah Starzz' if year <= 2002 else 'San Antonio Silver Stars' if year <= 2013
                else 'San Antonio Stars' if year <= 2017 else 'Las Vegas Aces')
        return 'aces-franchise', name
    if any(word in words for word in ('shock', 'dallas', 'detroit', 'tulsa')) or str(abbr).upper() in {'DET', 'TUL', 'DAL'}:
        return 'wings-franchise', 'Detroit Shock' if year <= 2009 else 'Tulsa Shock' if year <= 2015 else 'Dallas Wings'
    if any(word in words for word in ('miracle', 'connecticut', 'orlando')) or str(abbr).upper() in {'ORL', 'CON', 'CT'}:
        return 'sun-franchise', 'Orlando Miracle' if year <= 2002 else 'Connecticut Sun'
    return str(int(team)), str(name).strip() if pd.notna(name) and str(name).strip() else str(abbr)


def season_data(year, published, pins):
    for stem in ('wnba_schedule', 'wnba_play_by_play'):
        name = f'{stem}_{year}.csv.gz'
        if not file_matches(DIRECTORY / name, pins[name]):
            raise ValueError(f'Restore the pinned source with play_sources.py: {name}')
    schedule = pd.read_csv(DIRECTORY / f'wnba_schedule_{year}.csv.gz')
    sides = [schedule[['game_id', f'{side}_team_id', f'{side}_team_name', f'{side}_team_abbreviation']].set_axis(
             ['game_id', 'source_team', 'name', 'abbr'], axis=1) for side in ('home', 'away')]
    teams = pd.concat(sides, ignore_index=True)
    entry = pd.read_csv(TURNS / f'states_{year}.csv.gz', usecols=KEY + ['situation', 'history_length'])
    entry = entry.loc[entry.history_length.eq(1), KEY + ['situation']].rename(columns={'situation': 'start'})
    turns = pd.read_csv(TURNS / f'turns_{year}.csv.gz', usecols=KEY + ['season', 'scope', 'team', 'points'])
    assert len(turns) == len(entry) and turns.season.eq(year).all()
    assert turns.scope.isin(['regular', 'playoffs']).all()
    turns = turns.rename(columns={'team': 'source_team'}).merge(entry, on=KEY, validate='one_to_one', how='left')
    assert turns.start.isin(STARTS).all()
    roster = turns[['game_id', 'source_team']].drop_duplicates().merge(teams, on=['game_id', 'source_team'], how='left', validate='one_to_one')
    if roster.abbr.isna().any():
        raise ValueError(f'Missing team in official schedule, {year}')
    labels = {}
    ids = {}
    for team, name, abbr in roster[['source_team', 'name', 'abbr']].drop_duplicates().itertuples(index=False,name=None):
        key, label = stable_team(team, name, abbr, year)
        if team in ids and ids[team] != key:
            raise ValueError(f'Conflicting franchise identity in {year}: {name}')
        ids[team] = key
        labels[key] = label
    turns['team'] = turns.source_team.map(ids)

    columns = ['game_id','order_index','period','team_id','person_id','player_name','player_name_i','is_field_goal','sub_type','shot_value','shot_result']
    raw = pd.read_csv(DIRECTORY / f'wnba_play_by_play_{year}.csv.gz', usecols=columns, low_memory=False)
    raw = raw.loc[raw.is_field_goal.eq(1)].rename(columns={'order_index':'order','team_id':'shot_team'})
    shots = pd.read_csv(TURNS / f'shots_{year}.csv.gz', usecols=KEY + ['order','points']).rename(columns={'points':'shot_points'})
    shots = shots.merge(raw, on=['game_id','period','order'], validate='one_to_one', how='left')
    assert shots.shot_value.isin([2,3]).all() and shots.shot_result.isin(['Made','Missed']).all()
    assert shots.shot_points.eq(np.where(shots.shot_result.eq('Made'), shots.shot_value, 0)).all()
    shots = shots.merge(turns[KEY + ['source_team']], on=KEY, how='left', validate='many_to_one')
    assert shots.source_team.eq(shots.shot_team).all()
    shots['made'] = shots.shot_points.gt(0).astype(int)
    shots['kind'] = np.select([shots.sub_type.fillna('').str.contains(r'layup|dunk|tip', case=False), shots.shot_value.eq(3)], [0, 2], default=1)
    # An unassigned player still contributes to the team's attempts and points.
    shots['person'] = pd.to_numeric(shots.person_id, errors='coerce').fillna(0).astype('int64').clip(lower=0)
    full = shots.player_name.fillna('').astype(str).str.strip()
    short = shots.player_name_i.fillna('').astype(str).str.strip()
    names = shots.assign(label=full.where(full.str.contains(' '), short.where(short.ne(''),full)))
    names = (names.loc[names.person.gt(0) & names.label.ne(''), ['person','label']].value_counts()
             .rename('uses').reset_index().sort_values(['person','uses','label'], ascending=[True,False,True])
             .drop_duplicates('person'))
    person_labels = {str(int(k)):str(n) for k,n in names[['person','label']].itertuples(index=False,name=None)}

    any_fg = shots.groupby(KEY, sort=False).made.max().rename('basket')
    first = (shots.sort_values(KEY + ['order']).drop_duplicates(KEY)[KEY + ['kind','person','made','shot_points']]
             .rename(columns={'made':'first_made','shot_points':'first_points'}))
    turns = turns.join(any_fg, on=KEY).merge(first, on=KEY, how='left', validate='one_to_one')
    turns['shot'] = turns.kind.notna().astype(int)
    turns = turns.fillna({'basket':0,'kind':3,'person':0,'first_made':0,'first_points':0})
    for col in ('kind','person','first_made','first_points','basket'):
        turns[col] = turns[col].astype('int64')
    assert (turns.first_made <= turns.basket).all() and (turns.basket <= turns.shot).all()
    assert (turns.first_points <= turns.points).all() and turns.loc[turns.shot.eq(0),'basket'].eq(0).all()
    turns['scored'] = turns.points.gt(0).astype(int)
    # Reconcile independent denominators and points with the published steal study for every start/year.
    past = published[published.season.eq(year)].set_index('start').sort_index()
    counts = turns.groupby('start').agg(n=('game_id','size'),points=('points','sum'),shots=('shot','sum'),scored=('scored','sum')).sort_index()
    assert list(counts.index) == list(past.index)
    assert np.array_equal(counts.n, past.possessions)
    for field, truth in [('points',counts.points),('no_shot',counts.n-counts.shots),('scored',counts.scored)]:
        assert np.allclose(past[field], 100*truth/counts.n, atol=1e-7), (year,field)
    paths = (turns.groupby(GROUP + ['kind'], sort=True)
             .agg(n=('game_id','size'),baskets=('basket','sum'),first_made=('first_made','sum'),
                  first_points=('first_points','sum'),points=('points','sum')).reset_index())
    shooters = (turns.loc[turns.shot.eq(1)].groupby(GROUP + ['kind','person'], sort=True)
                .agg(n=('first_made','size'),makes=('first_made','sum')).reset_index())
    assert int(paths.n.sum()) == len(turns) and int(shooters.n.sum()) == int(turns.shot.sum())
    assert int(shooters.makes.sum()) == int(paths.first_made.sum())
    return paths, shooters, labels, person_labels


def forecast_check(paths, shooters):
    """Score every eligible binary outcome once from sufficient counts; unseen players receive the league prior."""
    def loss(frame, positive, prediction):
        k = frame[positive].to_numpy(float)
        n = frame.n.to_numpy(float)
        p = np.asarray(prediction)
        assert np.isfinite(p).all() and np.all((0 <= p) & (p <= 1))
        return float((k*(1-p)**2 + (n-k)*p**2).sum()/n.sum())

    def score(frame, positive, p, baseline):
        return {'cases':int(frame.n.sum()),'observed':int(frame[positive].sum()),'model':round(loss(frame, positive, p),7),
                'baseline':round(loss(frame, positive, baseline),7)}

    result = []
    for year in YEARS:
        if year < TEST_FROM:
            continue
        historic = paths[paths.season.between(year-LOOKBACK, year-1)]
        league = historic.baskets.sum()/historic.n.sum()
        history = historic.groupby('start')[['n','baskets']].sum()
        team_history = historic.groupby(['team','start'])[['n','baskets']].sum()
        actual = paths[paths.season.eq(year)].groupby(['team','start'], as_index=False)[['n','baskets']].sum()
        p = []
        for team, start in actual[['team','start']].itertuples(index=False,name=None):
            count, made = team_history.loc[(team,start)] if (team,start) in team_history.index else (0,0)
            other_n, other_m = history.loc[start] - np.array([count,made])
            prior = other_m/other_n if other_n else league
            p.append((made + 100*prior)/(count + 100))
        item = {'year':int(year), 'turn':score(actual, 'baskets', p, league)}
        # Each shot is forecast once in each of two clearly distinct tasks (known or unknown shot type).
        train = shooters[shooters.season.between(year-LOOKBACK,year-1)]
        test = shooters[shooters.season.eq(year)]
        for typed in (False,True):
            context = ['start','kind'] if typed else ['start']
            past = train.groupby(context+['person'])[['n','makes']].sum().reset_index()
            peer = train.groupby(context)[['n','makes']].sum().add_prefix('league_').reset_index()
            one = (test.groupby(context+['person'])[['n','makes']].sum().reset_index()
                   .merge(past.rename(columns={'n':'past_n','makes':'past_m'}), on=context+['person'], how='left', validate='one_to_one')
                   .merge(peer, on=context, how='left', validate='many_to_one').fillna({'past_n':0,'past_m':0}))
            named = one.person.gt(0)
            # Anonymous first shooters must not become one fictitious returning player.
            one.loc[~named,['past_n','past_m']] = 0
            prior = (one.league_makes-one.past_m)/(one.league_n-one.past_n)
            pred = (one.past_m+PRIOR_SHOTS*prior)/(one.past_n+PRIOR_SHOTS)
            tag = 'shooterWithShotType' if typed else 'shooter'
            item[tag] = score(one,'makes',pred,prior)
            qualified = named & one.past_n.ge(MIN_SHOTS)
            if bool(qualified.any()):
                item[tag+'Qualified'] = score(one[qualified], 'makes', pred[qualified], prior[qualified])
        result.append(item)
    return result


def write_bundle(paths, shooters, teams, people, checks):
    team_keys = sorted({team for entries in teams.values() for team in entries})
    team_ids = {key:i for i,key in enumerate(team_keys)}
    starts = {key:i for i,key in enumerate(STARTS)}
    phases = {'regular':0,'playoffs':1}
    def ints(values):
        return [int(v) for v in values]
    def encode(frame, fields):
        group = frame[GROUP + fields].copy()
        group['team'] = group.team.map(team_ids)
        group['scope'] = group.scope.map(phases)
        group['start'] = group.start.map(starts)
        return [ints(row) for row in group.itertuples(index=False,name=None)]
    payload = {'schema':1,'starts':STARTS,'kinds':KINDS,'phases':list(phases),'priorShots':PRIOR_SHOTS,'minShots':MIN_SHOTS,
               'teams':team_keys,'teamNames':{str(y):{str(team_ids[t]):name for t,name in labels.items()} for y,labels in teams.items()},
               'players':people,'paths':encode(paths,['kind','n','baskets','first_made','first_points','points']),
               'shooters':encode(shooters,['kind','person','n','makes']), 'validation':checks,'lookback':LOOKBACK}
    content = json.dumps(payload,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode('utf-8')
    OUT.mkdir(parents=True,exist_ok=True)
    target = OUT / 'coach.json.gz'
    temp = target.with_suffix('.tmp')
    temp.write_bytes(gzip.compress(content,compresslevel=9,mtime=0))
    temp.replace(target)
    return len(content)


def main():
    published = pd.read_csv(RESULTS/'plays/starts/by_season.csv')
    pins = {row['filename']:row for row in json.loads(MANIFEST.read_bytes())}
    all_paths, all_shooters, teams, players = [], [], {}, {}
    for year in YEARS:
        paths, shooters, team_names, player_names = season_data(year,published,pins)
        all_paths.append(paths)
        all_shooters.append(shooters)
        teams[year] = team_names
        players.update(player_names)
        print('PLAY_WORKSPACE', year, int(paths.n.sum()), 'complete possessions', flush=True)
    paths = pd.concat(all_paths, ignore_index=True)
    shooters = pd.concat(all_shooters, ignore_index=True)
    official_people = crosswalk('player','wnba_player_id','espn_athlete_id','espn_full_name')
    for person, name in official_people.espn_full_name.dropna().items():
        key = str(int(person))
        if key in players and str(name).strip():
            players[key] = str(name).strip()
    checks = forecast_check(paths,shooters)
    size = write_bundle(paths, shooters, teams, players, checks)
    proof = {'seasons':[YEARS[0],YEARS[-1]],'verifiedStartSeasonGroups':int(len(published)), 'possessions':int(paths.n.sum()),
             'baskets':int(paths.baskets.sum()),'points':int(paths.points.sum()),'noShot':int(paths[paths.kind.eq(3)].n.sum()),
             'firstShots':int(shooters.n.sum()),'anonymousFirstShots':int(shooters.loc[shooters.person.eq(0),'n'].sum()),
             'firstMakes':int(shooters.makes.sum()),'priorShots':PRIOR_SHOTS,'minShots':MIN_SHOTS,'testYears':checks}
    write_json(RESULTS/'plays/workspace_check.json', proof)
    print(json.dumps(proof,ensure_ascii=True), flush=True)
    print('COACH_DATA',size,'bytes before compression', flush=True)


if __name__ == '__main__':
    main()
