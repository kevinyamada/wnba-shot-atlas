"""Recount shots from the pinned ESPN files and rebuild each pregame input by date."""
from collections import Counter
import json

import numpy as np

from build import SITE
from fetch import PIN, manifest_digest
from workspace_shots import espn_frame


def recount():
    pack = json.loads((SITE / 'scout-replay.json').read_bytes())
    assert pack['manifestSha256'] == manifest_digest()
    pins = {(r['kind'], r['season']):r for r in json.loads(PIN.read_bytes())}
    train = []
    hits = Counter()
    eligible = 0
    errors = []
    for year in range(2013,2027):
        shots, _, _ = espn_frame(year,pins)
        shots = shots[shots.scope.eq('regular')].copy()
        shots['rival'] = np.where(shots.team_id.eq(shots.home_id),shots.away_id,shots.home_id)
        table = shots.groupby(['game_date','game_id','team_id','rival','zone']).size().unstack(fill_value=0)
        table = table.reindex(columns=range(7),fill_value=0)
        dates, games, teams, rivals = (table.index.get_level_values(i).to_numpy() for i in range(4))
        ids, sizes = np.unique(games,return_counts=True)
        full = np.isin(games,ids[sizes==2])
        counts = table.to_numpy()
        records = {}
        if year >= 2025:
            for key, rows in pack['seasons'][str(year)]['matchups'].items():
                for row in rows:
                    records[key,row['game']] = row
        for i in np.flatnonzero(full):
            before = full & (dates < dates[i])
            own = before & (teams == teams[i])
            opponent = before & (rivals == rivals[i])
            if min(own.sum(),opponent.sum()) < 5:
                continue
            def rate(mask):
                totals = counts[mask].sum(axis=0)
                return totals[:5]*100 / totals.sum()
            league, off, defense = map(rate,[before,own,opponent])
            actual = counts[i,:5]*100 / counts[i].sum()
            if year < 2025:
                train.append([off-league,defense-league,actual-league])
                continue
            eligible += 1
            record = records.pop((f'{teams[i]}-{rivals[i]}',games[i]))
            assert record['date']==dates[i] and record['prior']==[own.sum(),opponent.sum()]
            assert record['counts']==counts[i,:5].tolist() and record['total']==counts[i].sum()
            for name, values in [('league',league),('offense',off),('defense',defense)]:
                np.testing.assert_allclose(record[name],values,atol=.0000051,rtol=0)
            a,b,c = np.array(pack['weights'])
            predictions = [league+a*(off-league),league+b*(off-league)+c*(defense-league)]
            np.testing.assert_allclose(record['predictions'],predictions,atol=.0000051,rtol=0)
            picks = [int(np.argmax(x-league)) for x in predictions]
            assert record['picks']==picks
            flags = [int(actual[z]>league[z]) for z in picks]
            assert record['hits']==flags
            hits.update(j for j,flag in enumerate(flags) if flag)
            errors.append(np.abs(predictions-actual).mean(axis=1))
        assert not records
        if year>=2025:
            print(year,len(shots),'regular season attempts recounted',flush=True)
    design = np.array(train)
    assert len(train)==2*pack['trainingGames']
    for z in range(5):
        x = design[:,:2,z]
        y = design[:,2,z]
        solo = x[:,0]@y / (x[:,0]@x[:,0])
        combined = np.linalg.solve(x.T@x,x.T@y)
        np.testing.assert_allclose([solo,*combined],np.array(pack['weights'])[:,z],atol=1e-10)
    assert eligible==pack['results']['sides']
    assert [hits[0],hits[1]]==pack['results']['hits']
    np.testing.assert_allclose(np.mean(errors,axis=0),pack['results']['errors'],atol=.0000051,rtol=0)
    print('SCOUT_REPLAY_VERIFIED',eligible,'forecasts and all 15 coefficients from pinned sources')


if __name__ == '__main__':
    recount()
