"""Rebuild the separate Spanish league play review from SkillCorner's pinned release."""
from pathlib import Path
import gzip, json, os, math, hashlib, subprocess, re
from collections import Counter


source = Path(os.environ["ACB_DATA"])
revision = "4bbed2e35e8fdd2cf083e8c8b280b3e5381a2c66"
assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()==revision
out = Path(__file__).resolve().parents[2]/'play-review'/'plays.json'
pool=[]
audit=Counter()
def frame_stream(path):
    pointer=subprocess.check_output(['git','show','HEAD:'+path.relative_to(source).as_posix()],cwd=source)
    assert hashlib.sha256(path.read_bytes()).hexdigest().encode() in pointer
    with gzip.open(path) as stream:
        for line in stream:
            yield int(re.search(rb'"frameIdx":\s*(\d+)',line)[1]),line

for file in sorted(source.glob('data/matches/*/*_dynamic_events.json')):
    data=json.loads(file.read_bytes())
    meta=json.loads(file.with_name(file.name.replace('dynamic_events','game_data')).read_bytes())
    teams={x['teamId']:x['teamName'] for x in (meta['homeTeam'],meta['awayTeam'])}
    names={p['playerId']:p['firstName']+' '+p['lastName'] for x in (meta['homeTeam'],meta['awayTeam']) for p in x['players']}
    pos={p['id']:p for p in data['possessions']}
    chance={c['id']:c for c in data['chances']}
    first={c['possessionId']:c['id'] for c in sorted(chance.values(),key=lambda c:-c['startFrame'])}
    catches={(p['chanceId'],p['receiverId'],p['endFrame']):p for p in data['passes'] if p['complete'] and not p['inbounds']}
    audit.update(games=1,shots=len(data['shots']),passes=len(data['passes']),touches=len(data['touches']))
    wanted={}
    for t in data['touches']:
        pid=t['possessionId']
        if pid not in pos or first.get(pid)!=t['chanceId'] or not chance[t['chanceId']]['usable']:continue
        f=t['startFrame']
        incoming=next((catches[k] for offset in [0,-1,1,-2,2] if (k:=(t['chanceId'],t['playerId'],f+offset)) in catches),None)
        if incoming and incoming['passerId']==t['playerId']:
            audit.update(selfPass=1)
            continue
        if not incoming or not t['location'] or not t['closestDefLoc']:continue
        x,y=t['location']
        if not (-45<x<-1 and abs(y)<24.6):continue
        outcomes=set(t['outcomes'])
        action='Dribble' if t['numDribbles'] else 'Shoot' if outcomes.intersection(['FGM','FGX','FGM3','FGX3','BLK']) else 'Pass' if 'PASS' in outcomes or 'PASS_SCR' in outcomes else None
        if not action:continue
        wanted[f]=(t,incoming,action)
    audit.update(linked=len(wanted))
    path=file.with_name(file.name.replace('dynamic_events.json','tracking_data.jsonl.gz'))
    for f,line in frame_stream(path):
        if f not in wanted:continue
        t,p,a=wanted[f]
        row=json.loads(line)
        clock=row['shotClock']
        if not clock or not 0<clock<=24 or row['period']!=t['period']:continue
        players=row['homePlayers']+row['awayPlayers']
        if len(players)!=10 or len({u['playerId'] for u in players})!=10:continue
        off=t['offTeamId']
        if off!=meta['homeTeam']['teamId']:players=players[5:]+players[:5]
        h=next((u for u in players[:5] if u['playerId']==t['playerId']),None)
        if not h or not h['isDetected']:continue
        x,y=t['location']
        sign=1 if h['xyz'][0]<0 else -1
        coords=[[sign*u['xyz'][0],sign*u['xyz'][1]] for u in players]
        if math.dist(coords[players.index(h)],(x,y))>1.5:continue
        gap=min(math.dist(pt,(x,y)) for pt in coords[5:])
        if abs(gap-math.dist((x,y),t['closestDefLoc']))>1.5:continue
        pts=pos[t['possessionId']]['ptsScored']
        if pts is None:continue
        if pos[t['possessionId']]['offTeamId']!=off or pts<0 or p['offTeamId']!=off or chance[t['chanceId']]['offTeamId']!=off:
            print('Excluded',t['id'],off,pos[t['possessionId']]['offTeamId'],pts)
            audit.update(conflicts=1)
            continue
        r=math.hypot(x+40.68,y)
        sample=dict(game=t['gameId'],id=t['id'],pos=t['possessionId'],action=a,pts=pts,
                    distance=r,gap=gap,clock=clock,wide=abs(y),frame=f)
        next_pass=next((ps for ps in data['passes'] if ps['touchId']==t['id']),None)
        shot=next((s for s in data['shots'] if s['touchId']==t['id']),None)
        desc='dribbled' if a=='Dribble' else 'passed' if a=='Pass' else 'shot'
        if next_pass and a!='Shoot':
            desc=('dribbled and then ' if a=='Dribble' else '')+('passed to '+names.get(next_pass['receiverId'],'a teammate') if next_pass['complete'] else 'tried a pass that did not connect')
        elif shot and a!='Pass':
            desc=('dribbled and then ' if a=='Dribble' else '')+('made' if shot['outcome'] else 'missed')+(' a three' if shot['three'] else ' a two')
        sample['scene']=dict(desc=desc,team=teams[off],opponent=teams[t['defTeamId']],player=names.get(t['playerId'],'Ball handler'),
             period=t['period'],time=int(t['startGameClock']),handler=players.index(h),
             passer=next((i for i,u in enumerate(players[:5]) if u['playerId']==p['passerId']),-1),
             players=[[round(xx,2),round(yy,2),str(u['jersey']),int(u['isDetected'])] for (xx,yy),u in zip(coords,players)])
        pool.append(sample)
    print(file.parent.name,len(wanted),len(pool),flush=True)

print(audit,Counter(t['action'] for t in pool))
assert audit['games']==10 and len(pool)>300
actions=['Shoot','Pass','Dribble']
def compare(t):
    groups=[]
    for a in actions:
        choices={}
        for v in pool:
            if v['game']==t['game'] or v['action']!=a:continue
            delta=[abs(t[k]-v[k])/lim for k,lim in [('distance',4),('gap',3),('clock',6),('wide',10)]]
            if max(delta)>1:continue
            score=sum(i*i for i in delta)
            if v['pos'] not in choices or choices[v['pos']][0]>score:choices[v['pos']]=(score,v)
        vs=[v for _,v in sorted(choices.values(),key=lambda z:z[0])[:50]]
        if len(vs)<15 or len({v['game'] for v in vs})<4:return None
        groups.append(dict(n=len(vs),points=sum(v['pts'] for v in vs),scored=sum(v['pts']>0 for v in vs),
                           games=len({v['game'] for v in vs}),examples=[v['id'] for v in vs]))
    return groups

plays=[]
seen=set()
for t in pool:
    scene=t['scene']
    coords=scene['players']
    if scene['passer']<0 or t['pos'] in seen or any(x>-.4 or x< -45 or abs(y)>23.8 or not detected for x,y,_,detected in coords):continue
    if min(math.dist(u[:2],v[:2]) for i,u in enumerate(coords) for v in coords[i+1:])<2.6:continue
    stats=compare(t)
    if not stats:continue
    seen.add(t['pos'])
    plays.append(dict(**t,stats=stats))
print('Scenes',len(plays),Counter(t['game'] for t in plays),Counter(t['action'] for t in plays))
assert len(plays)>=5
public={t['id']:{k:v for k,v in t.items() if k!='scene'} for t in pool}
out.write_text(json.dumps(dict(revision=revision,audit=audit,plays=plays,samples=public),ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf8')
