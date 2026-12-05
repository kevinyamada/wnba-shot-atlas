"""Build draft-year opportunity and regular-season player impact views from pinned WNBA data.

Use --pin to record the current upstream revision. A normal build restores those exact bytes.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
from time import sleep

import numpy as np
import pandas as pd

from build import RESULTS, write_json
from fetch import CACHE, HERE, REPO, ROOT, YEARS, digest, download, file_matches

OUTPUT = ROOT / 'workspace' / 'data'
RAW_FILES = CACHE / 'personnel_sources'
PINS = HERE / 'personnel_sources.json'
SOURCES = {
    'draft': ('wnba_stats_draft', 'draft_{year}.csv'),
    'games': ('wnba_stats_player_game_logs', 'player_game_logs_{year}.csv'),
    'impact': ('wnba_player_impact', 'wnba_player_impact_{year}.csv'),
}
START = 2000
IMPACT_START = 2015
TEST_START = 2017
GROUPS = [(1,3), (4,7), (8,12), (13,24), (25,999)]
PRIOR = 12
MIN_TRAIN_YEARS = 3


def get(url):
    for delay in (0,1,3):
        if delay: sleep(delay)
        try: return download(url)
        except OSError:
            if delay==3: raise


def pin():
    pins=[]
    for kind,(release,template) in SOURCES.items():
        api=f'https://api.github.com/repos/{REPO}/releases/tags/{release}'
        assets={a['name']:a for a in json.loads(get(api))['assets']}
        for year in YEARS:
            if year < (IMPACT_START if kind=='impact' else START): continue
            name=template.format(year=year)
            if name not in assets: continue
            asset=assets[name]
            sha=(asset.get('digest') or '').removeprefix('sha256:')
            if len(sha)!=64: sha=digest(get(asset['browser_download_url']))
            pins.append(dict(kind=kind,season=year,filename=name,sha256=sha,bytes=asset['size'],url=asset['browser_download_url']))
    if not all(any(s['kind']==k for s in pins) for k in SOURCES):raise ValueError('Incomplete source inventory')
    write_json(PINS,pins)


def restore(record):
    path=RAW_FILES/record['filename']
    if not file_matches(path,record):
        raw=get(record['url'])
        if len(raw)!=record['bytes'] or digest(raw)!=record['sha256']:
            raise ValueError(f'Upstream asset differs from pin: {path.name}')
        tmp=path.with_suffix('.tmp')
        tmp.write_bytes(raw);tmp.replace(path)
    return (record['kind'],record['season']),path


def slug(values):
    return values.fillna('').astype(str).str.lower().str.replace(r'[^a-z0-9]','',regex=True)


def regular(values):
    return slug(values).isin(['regular','regularseason','2'])


def minutes(col):
    nums=pd.to_numeric(col,errors='coerce')
    match=col.astype(str).str.extract(r'^(\d+):(\d+(?:\.\d+)?)$').astype(float)
    return nums.fillna(match[0]+match[1]/60)


def expected_sides(year,pin):
    path=CACHE/'league_plays'/pin['filename']
    if not file_matches(path,pin):raise ValueError(f'Unverified league schedule: {path.name}')
    s=pd.read_csv(path,low_memory=False,dtype={'game_id':str})
    gid=s.game_id.str.zfill(10)
    s=s.loc[gid.str[2].eq('2') & pd.to_numeric(s.home_pts,errors='coerce').gt(0) & pd.to_numeric(s.away_pts,errors='coerce').gt(0)].copy()
    s['game_id']=s.game_id.str.zfill(10)
    pairs={(r.game_id,int(t)) for r in s.itertuples() for t in [r.home_team_id,r.away_team_id]}
    if not pairs or len(pairs)!=2*s.game_id.nunique():raise ValueError(f'Invalid calendar for {year}')
    return pairs


def appearances(file,pairs):
    cols=['player_id','player_name','game_id','team_id','min','season_type']
    df=pd.read_csv(file,usecols=cols,dtype={'game_id':str},low_memory=False)
    df['game_id']=df.game_id.str.zfill(10)
    df=df[regular(df.season_type) & df.player_id.notna() & df.team_id.notna()].copy()
    df['player_id']=pd.to_numeric(df.player_id,errors='coerce');df['team_id']=pd.to_numeric(df.team_id,errors='coerce')
    df['minutes']=minutes(df['min'])
    df=df[df.player_id.gt(0) & df.team_id.gt(0) & df.minutes.gt(0)].copy()
    df[['team_id','player_id']]=df[['team_id','player_id']].astype('int64')
    # Repeated measures for one appearance count as one game.
    per=df.groupby(['game_id','team_id','player_id'],as_index=False).minutes.max()
    sides=per.groupby(['game_id','team_id']).minutes.agg(['size','sum'])
    verified={(str(g),int(t)) for (g,t),r in sides.iterrows() if r['size']>=5 and r['sum']>=185}
    missing=len(pairs-verified)
    season_games={g for g,_ in pairs}
    per=per[per.game_id.isin(season_games)]
    gp=per.groupby('player_id').game_id.nunique().to_dict()
    return gp,dict(expectedTeamGames=len(pairs),checkedTeamGames=len(verified & pairs),missingTeamGames=missing,appearingPlayers=len(gp))


def drafted(file,year):
    cols=['person_id','player_name','season','overall_pick','round_number','draft_type']
    df=pd.read_csv(file,usecols=cols,low_memory=False)
    kinds=slug(df.draft_type)
    df=df[(~kinds.str.contains('expansion|allocation|dispersal|supplemental|elite')) & pd.to_numeric(df.season,errors='coerce').eq(year)].copy()
    df['pick']=pd.to_numeric(df.overall_pick,errors='coerce')
    df['person']=pd.to_numeric(df.person_id,errors='coerce')
    df=df[df.pick.gt(0)&pd.to_numeric(df.round_number,errors='coerce').gt(0)]
    df=df[['pick','person','player_name']].drop_duplicates().sort_values('pick')
    if df.pick.duplicated().any():raise ValueError(f'Overlapping draft pools in {year}')
    valid=df.person.gt(0) & df.player_name.notna()
    if df.loc[valid,'person'].duplicated().any():raise ValueError(f'Duplicate drafted player in {year}')
    return [(int(r.pick),int(r.person),str(r.player_name)) for r in df[valid].itertuples()], int((~valid).sum())


def impact_rows(path):
    cols=['player_id','player_name','team_id','team_name','teams','season_type','gp','min','o_rapm','d_rapm','rapm','off_poss','def_poss']
    df=pd.read_csv(path,usecols=cols,low_memory=False)
    numeric=['player_id','gp','min','o_rapm','d_rapm','rapm','off_poss','def_poss']
    df[numeric]=df[numeric].apply(pd.to_numeric,errors='coerce')
    df=df[regular(df.season_type)].dropna(subset=numeric).copy()
    df=df[df.player_id.gt(0) & df.off_poss.gt(0) & df.def_poss.gt(0) & df['min'].gt(0)]
    df=df.drop_duplicates()
    team_key=df.team_id.fillna(df.team_name).astype(str).fillna('')
    if df.assign(team_key=team_key).duplicated(['player_id','team_key']).any():
        raise ValueError('Conflicting regular season ratings for one player and team')
    return [[int(r.player_id),str(r.player_name),str(r.team_name) if pd.notna(r.team_name) else '',
             str(r.teams) if pd.notna(r.teams) else '',int(r.gp),round(float(r['min']),1),
             round(float(r.o_rapm),3),round(float(r.d_rapm),3),round(float(r.rapm),3),int(r.off_poss),int(r.def_poss),
             str(r.team_id) if pd.notna(r.team_id) else '']
            for _,r in df.sort_values(['rapm','player_name'],ascending=[False,True]).iterrows()]


def group_id(pick):
    return next(i for i,(lower,upper) in enumerate(GROUPS) if lower<=pick<=upper)


def source_year(past,kind):
    return [r for r in past if r[3]==kind]


def estimate(past,kind):
    known=[(gp>=10,gp) for _,_,gp,_ in past]
    group=source_year(past,kind)
    prior_p=sum(x for x,_ in known)/len(known)
    prior_games=sum(x for _,x in known)/len(known)
    ten=sum(r[2]>=10 for r in group)
    games=sum(r[2] for r in group)
    return [(ten+PRIOR*prior_p)/(len(group)+PRIOR),(games+PRIOR*prior_games)/(len(group)+PRIOR),len(group),ten],prior_p,prior_games


def forecasts(classes,verified):
    past=[];summaries={};test=[]
    for year,records in sorted(classes.items()):
        # A prediction for a draft is fixed before any outcome from that draft enters training.
        result=[]
        if len({r[0] for r in past})>=MIN_TRAIN_YEARS:
            groups=[estimate(past,k) for k in range(len(GROUPS))]
            for pick,person,name,gp in records:
                (prob,projected,n,hits),baseline,mean_gp=groups[group_id(pick)]
                result.append([pick,person,name,None if gp is None else int(gp),round(prob,6),round(projected,3),n,hits])
                if year>=TEST_START and gp is not None:
                    test.append((year,prob,baseline,float(gp>=10),projected,mean_gp,gp))
            first,last=min(r[0] for r in past),max(r[0] for r in past)
            summaries[str(year)]=dict(training=[first,last],trainingClasses=len({r[0] for r in past}),trainingPicks=len(past),rows=result)
        if verified.get(year):
            past.extend((year,pick,int(gp),group_id(pick)) for pick,_,_,gp in records if gp is not None)
    def assess(rows):
        arr=np.array(rows,dtype=float)
        return dict(n=len(arr),successes=int(arr[:,3].sum()),brier=round(float(((arr[:,1]-arr[:,3])**2).mean()),6),
                    baselineBrier=round(float(((arr[:,2]-arr[:,3])**2).mean()),6),gamesMAE=round(float(abs(arr[:,4]-arr[:,6]).mean()),3),
                    baselineGamesMAE=round(float(abs(arr[:,5]-arr[:,6]).mean()),3))
    if not test:raise ValueError('No draft classes with valid chronological forecasts; inspect coverage logs')
    years=sorted({int(r[0]) for r in test})
    score=dict(years=years,**assess(test),byYear={str(y):assess([r for r in test if r[0]==y]) for y in years})
    return summaries,score


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pin',action='store_true',help='Pin release assets before building')
    args=parser.parse_args();RAW_FILES.mkdir(parents=True,exist_ok=True)
    if args.pin:pin()
    with ThreadPoolExecutor(max_workers=4) as pool:files=dict(pool.map(restore,json.loads(PINS.read_bytes())))
    schedules={p['season']:p for p in json.loads((HERE/'play_manifest.json').read_bytes()) if 'schedule' in p['filename']}
    classes={};covered={};audit={};impact={}
    for year in YEARS:
        if ('impact',year) in files: impact[str(year)]=impact_rows(files['impact',year])
        if ('draft',year) not in files: continue
        picks,unlinked=drafted(files['draft',year],year)
        counts={};stats={}
        if ('games',year) in files and year in schedules:
            counts,stats=appearances(files['games',year],expected_sides(year,schedules[year]))
        covered[year]=stats.get('missingTeamGames',-1)==0
        classes[year]=[(pick,person,name,counts.get(person,0) if covered[year] else None) for pick,person,name in picks]
        audit[str(year)]=dict(**stats,linkedPicks=len(picks),missingIdentity=unlinked,complete=covered[year])
        print('PERSONNEL_YEAR',year,audit[str(year)],flush=True)
    summaries,score=forecasts(classes,covered)
    payload=dict(schema=1,regularOnly=True,bands=['1 to 3','4 to 7','8 to 12','13 to 24','25 or later'],
                 prior=PRIOR,classes=summaries,validation=score,coverage=audit,impact=impact)
    OUTPUT.mkdir(parents=True,exist_ok=True)
    packed=gzip.compress(json.dumps(payload,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode(),mtime=0)
    target=OUTPUT/'personnel.json.gz';tmp=target.with_suffix('.tmp');tmp.write_bytes(packed);tmp.replace(target)
    write_json(RESULTS/'personnel'/'verification.json',dict(coverage=audit,validation=score,impactSeasons=sorted(impact),pinsSha256=digest(PINS.read_bytes()),dataSha256=digest(packed)))
    print('DRAFT_TEST',json.dumps({k:v for k,v in score.items() if k!='byYear'}),'IMPACT',len(impact),'years',flush=True)


if __name__=='__main__':
    main()
