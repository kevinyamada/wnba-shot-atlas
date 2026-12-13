"""Independently audit every comparison and summarize retrospective errors."""
from pathlib import Path
import json, os, math, statistics
from collections import Counter, defaultdict
root=Path(__file__).resolve().parents[2]
data=json.loads((root/'play-review/plays.json').read_bytes())
samples=data['samples']
events={}
poss={}
scores=Counter()
for path in sorted(Path(os.environ['ACB_DATA']).glob('data/matches/*/*_dynamic_events.json')):
    d=json.loads(path.read_bytes())
    events.update({t['id']:t for t in d['touches']})
    poss.update({t['id']:t for t in d['possessions']})
    for t in d['shots']:
        if t['outcome']:scores[t['possessionId']]+=2+int(t['three'])
    for t in d['free_throws']:
        if t['outcome']:scores[t['possessionId']]+=1
print('Point differences',Counter((scores[s['pos']],s['pts']) for s in samples.values() if scores[s['pos']]!=s['pts']).most_common(12))
for key,t in samples.items():
    raw=events[key]
    assert raw['possessionId']==t['pos'] and raw['offTeamId']==poss[t['pos']]['offTeamId']
    assert scores[t['pos']]==poss[t['pos']]['ptsScored']==t['pts']
    assert math.isclose(t['gap'],math.dist(raw['location'],raw['closestDefLoc']),abs_tol=1.50001)
    assert t['frame']==raw['startFrame']
errors=defaultdict(list)
assert len(set(t['pos'] for t in data['plays']))==len(data['plays'])
for t in data['plays']:
    assert all(t[k]==v for k,v in samples[t['id']].items())
    sc=t['scene']
    assert len(sc['players'])==10 and all(p[3] for p in sc['players'])
    assert 0<=sc['handler']<5 and 0<=sc['passer']<5 and sc['handler']!=sc['passer']
    for a,stat in zip(['Shoot','Pass','Dribble'],t['stats'],strict=True):
        pool=[v for v in samples.values() if v['game']!=t['game'] and v['action']==a]
        def diff(v):
            return [(v[k]-t[k])/b for k,b in zip(('clock','gap','wide','distance'),(6,3,10,4))]
        ordered=sorted((v for v in pool if all(-1<=x<=1 for x in diff(v))),key=lambda v:sum(x*x for x in diff(v)))
        selected={}
        for v in ordered:
            if len(selected)==50:break
            selected.setdefault(v['pos'],v)
        vs=list(selected.values())
        assert [v['id'] for v in vs]==stat['examples']
        assert 15<=len(vs)==stat['n']<=50 and len(set(v['game'] for v in vs))==stat['games']>=4
        assert sum(v['pts'] for v in vs)==stat['points']
        assert sum(v['pts']>0 for v in vs)==stat['scored']
        if a==t['action']:
            errors[t['game']].append([(t['pts']-avg)**2 for avg in (statistics.mean(v['pts'] for v in pool),stat['points']/len(vs))])
print(len(samples),len(data['plays']),len(errors),'games',sum(len(t['stats']) for t in data['plays']),'comparisons checked')
def rmse(rows):return [round(math.sqrt(statistics.mean(col)),5) for col in zip(*rows)]
print('Action baseline, matches',rmse(sum(errors.values(),[])),[rmse(e) for e in errors.values()])
