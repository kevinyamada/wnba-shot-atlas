"""Publish integer counts for replaying the two possession graphics at any season/phase setting."""

import json

import numpy as np
import pandas as pd

from build import RESULTS, SITE, write_json
from fetch import YEARS, manifest_digest
from start_points import COUNTS, PARTS, SHOTS, STARTS, per_100, season_games


PLAYS = RESULTS / 'plays'
KEY = ['season', 'scope']
START_FIELDS = [*COUNTS]


def verify_starts(season_rows, season_reference, overall_reference):
    season_totals = season_rows.groupby(['season', 'start'])[START_FIELDS].sum()
    assert set(season_totals.index) == set(season_reference.index)
    for key, sums in season_totals.iterrows():
        expected = season_reference.loc[key]
        for field, value in per_100(sums).items():
            assert np.isclose(value, expected[field]), (key, field, value, expected[field])
        assert sums.points == sums.second_points + sums.free_throw_points + sum(sums[f'{kind}_points'] for kind in SHOTS)
    for scope, result in overall_reference['scopes'].items():
        view = season_rows[season_rows.season.between(result['first'], result['last'])]
        groups = view.groupby('start')[START_FIELDS].sum()
        for start in result['starts']:
            recomputed = per_100(groups.loc[start['start']])
            for field in ['possessions', 'points', *PARTS]:
                assert abs(recomputed[field] - start[field]) <= .000051, (scope, start['start'], field)


def verify_misses(misses, boards, audit, published):
    for reference in published['misses']:
        phase = reference['scope']
        select = lambda df: df if phase == 'both' else df[df.scope.eq(phase)]
        m, b, games = map(select, (misses, boards, audit))
        assert int(b.boards.sum()) == reference['board_n']
        assert int(b.points.sum()) == reference['board_points']
        assert int(games.misses.gt(0).sum()) == reference['games']
        for group in reference['flow']:
            selected = m[m.off_rebound.eq(group['rebound'])]
            assert [int(selected[field].sum()) for field in ['misses', 'points', 'scored_after']] == [
                group['misses'], group['later_points'], group['scored_after']]


def main():
    audit = pd.read_csv(PLAYS / 'event_game_checks.csv', usecols=KEY + ['game_id', 'misses', 'states', 'status'])
    assert not audit.duplicated(['season', 'game_id']).any()
    assert set(audit.scope) <= {'regular', 'playoffs'}
    starts_frames = []
    for year in YEARS:
        games = season_games(year).merge(audit[['season', 'scope', 'game_id']], on=['season', 'game_id'],
                                         how='left', validate='many_to_one')
        assert games.scope.notna().all(), year
        starts_frames.append(games.groupby(KEY + ['start'], as_index=False)[START_FIELDS].sum())
        print(f'Counted {year}', flush=True)
    starts = pd.concat(starts_frames, ignore_index=True)
    season_reference = pd.read_csv(PLAYS / 'starts' / 'by_season.csv').set_index(['season', 'start'])
    verify_starts(starts, season_reference, json.loads((SITE / 'start-points.json').read_bytes()))

    misses = pd.read_csv(PLAYS / 'misses_by_season.csv')
    boards = pd.read_csv(PLAYS / 'boards_by_season.csv')
    assert pd.api.types.is_bool_dtype(misses.off_rebound), 'Unrecognised rebound flag'
    assert not misses.duplicated(KEY + ['off_rebound']).any() and not boards.duplicated(KEY).any()
    verify_misses(misses, boards, audit, json.loads((SITE / 'plays.json').read_bytes()))

    seasons = {}
    for (year, scope), games in audit.groupby(KEY):
        match = lambda frame: frame[frame.season.eq(year) & frame.scope.eq(scope)]
        miss_rows = match(misses).set_index('off_rebound')
        board_rows = match(boards)
        start_rows = match(starts).set_index('start')
        bundle = {
            'starts': {start: [int(start_rows.loc[start, field]) for field in START_FIELDS]
                       for start in STARTS if start in start_rows.index},
            'misses': [[int(miss_rows.loc[rebound, field]) if rebound in miss_rows.index else 0
                        for field in ['misses', 'points', 'scored_after']] for rebound in [False, True]],
            'boards': [int(board_rows.boards.sum()), int(board_rows.points.sum())],
            'gamesWithMisses': int(games.misses.gt(0).sum()),
            'qualifiedGames': int(games.states.gt(0).sum()),
            'checkedGames': int(games.status.eq('score matches').sum()),
            'scheduled': int(len(games)),
        }
        seasons.setdefault(str(year), {})[scope] = bundle
    write_json(SITE / 'season-plays.json', {'version': 1, 'manifestSha256': manifest_digest(),
                                          'startFields': START_FIELDS, 'seasons': seasons})
    print(f'Verified {len(starts)} season, phase and possession start combinations, plus both rebound paths '
          f'for all {len(seasons)} seasons.', flush=True)


if __name__ == '__main__':
    main()
