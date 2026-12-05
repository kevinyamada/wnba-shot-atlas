"""Compare a local WNBA archive with the pinned atlas, without copying it into the project.

Usage: python audit_team_archive.py path/to/export.zip --out path/to/private_directory
"""
from argparse import ArgumentParser
from collections import Counter
import gzip
import csv
from io import TextIOWrapper
import json
from pathlib import Path, PurePosixPath
import re
from zipfile import ZipFile

import pandas as pd
from build import games_for
from fetch import RAW, ROOT

KEY=['game_id','team_id']
BOX=['field_goals_attempted','field_goals_made','three_point_field_goals_made']
FIELDS=['attempts','makes','field_goal_points']


def read_box(z,file,players=False):
    ids=KEY+(['athlete_id'] if players else [])
    cols=['season']+ids+BOX
    with z.open(file) as f:
        raw=pd.read_csv(f,usecols=cols,low_memory=False)
    return counts_box(raw,ids)


def counts_box(frame,ids):
    f=frame.copy()
    for col in ['season',*ids,*BOX]:
        f[col]=pd.to_numeric(f[col],errors='coerce')
    f=f.dropna(subset=['season',*ids,*BOX])
    f['field_goal_points']=2*f.field_goals_made+f.three_point_field_goals_made
    f=f.rename(columns={BOX[0]:'attempts',BOX[1]:'makes'})
    return f[['season',*ids,*FIELDS]].astype('int64')


def reconcile(left,right,ids,kind):
    idx=['season',*ids]
    dupA=left.duplicated(idx,keep=False);dupB=right.duplicated(idx,keep=False)
    by=left[~dupA].merge(right[~dupB],how='outer',on=idx,suffixes=('_archive','_atlas'),indicator=True,validate='one_to_one')
    shared=by._merge.eq('both')
    mismatch=shared & pd.concat([by[k+'_archive'].ne(by[k+'_atlas']) for k in FIELDS],axis=1).any(axis=1)
    dif=by[mismatch].copy()
    print(kind,'archive',len(left),'atlas',len(right),'matched keys',int(shared.sum()),'exact',int((shared&~mismatch).sum()),'differ',len(dif),
          'archive only',int(by._merge.eq('left_only').sum()),'atlas only',int(by._merge.eq('right_only').sum()),'duplicate-key rows',int(dupA.sum()),int(dupB.sum()),flush=True)
    seasons=[]
    for season,rows in by.groupby('season'):
        matched=rows[rows._merge.eq('both')]
        seasons.append(dict(comparison=kind,season=int(season),shared=len(matched),different=int(mismatch[rows.index].sum()),
                            archive_only=int(rows._merge.eq('left_only').sum()),atlas_only=int(rows._merge.eq('right_only').sum()),
                            **{k+'_diff':int((matched[k+'_archive']-matched[k+'_atlas']).sum()) for k in FIELDS}))
    return seasons,dif


def season_packs(years):
    rows=[]
    for y in years:
        path=ROOT/'workspace'/'data'/f'espn-{y}.json.gz'
        if not path.exists():continue
        with gzip.open(path,'rt',encoding='utf8') as f:pack=json.load(f)
        groups=Counter()
        for game,team,player,q,t,val,m,c,x,d,*_ in pack['rows']:
            g=pack['games'][game]
            if g[2] not in {'regular','playoffs'}:continue
            key=(y,int(g[0]),int(pack['teams'][team][0]))
            for field,n in zip(FIELDS,[1,m,val*m]):groups[(*key,field)]+=n
        keys=set(k[:3] for k in groups)
        rows.extend([(*k,*[groups[(*k,field)] for field in FIELDS]) for k in keys])
    return pd.DataFrame(rows,columns=['season',*KEY,*FIELDS])


def audit(archive,out):
    out.mkdir(exist_ok=True,parents=True)
    series=[]; examples=[]
    with ZipFile(archive) as z:
        lookup={PurePosixPath(n).name:n for n in z.namelist() if not n.endswith('/')}
        for name,players,source in [('wnba_team_box.csv',False,'team_box'),('wnba_player_box.csv',True,'player_box')]:
            if name not in lookup: continue
            private=read_box(z,lookup[name],players)
            ids=KEY+(['athlete_id'] if players else [])
            years=sorted(private.season.unique());public=[];allowed={}
            for yr in years:
                file=RAW/f'{source}_{yr}.csv'
                if not file.exists():continue
                frame=pd.read_csv(file,usecols=['season',*ids,*BOX],low_memory=False)
                public.append(counts_box(frame,ids))
                sched=games_for(yr);allowed[yr]=set(sched.loc[sched.scope.isin(['regular','playoffs']),'game_id'])
            pub=pd.concat(public,ignore_index=True)
            part,dif=reconcile(private,pub,ids,source)
            series.extend(part);examples.append(dif.assign(comparison=source))
            if not players:
                covered=private[[(s in allowed and g in allowed[s]) for s,g in zip(private.season,private.game_id)]]
                part,dif=reconcile(covered,season_packs(years),ids,'team box vs shots in atlas')
                series.extend(part);examples.append(dif.assign(comparison='team box vs shots in atlas'))
        parsed=[]; parsed_games=[]; parse_audit=[]
        for base,n in sorted(lookup.items()):
            if not re.fullmatch('wnba_pbp_[0-9]{4}_parsed.csv',base):continue
            year=int(base[9:13])
            with z.open(n) as f: ev=pd.read_csv(f,usecols=['game_id','team_id','play_category','shot_result','possession_team_id','is_assisted','shot_type','score_value','type_text'],low_memory=False)
            part=ev.groupby(['play_category','shot_result'],dropna=False).size()
            for key,num in part.items():parsed.append(dict(season=year,category=str(key[0]),result=str(key[1]),rows=int(num)))
            calendar=games_for(year)
            allowed=set(calendar.loc[calendar.scope.isin(['regular','playoffs']),'game_id'])
            shot=ev[ev.play_category.eq('shot') & ev.game_id.isin(allowed)].copy()
            shot['attempts']=1
            shot['makes']=shot.shot_result.eq('made').astype(int)
            shot['field_goal_points']=pd.to_numeric(shot.score_value,errors='coerce').where(shot.makes.eq(1),0).fillna(0)
            shot['season']=year
            parsed_games.append(shot.dropna(subset=KEY).groupby(['season',*KEY],as_index=False)[FIELDS].sum())
            if year in {2002,2023}:print(year,'events',len(ev),'games',ev.game_id.nunique(),'with possession team',ev.possession_team_id.notna().sum(),'categories',ev.play_category.dropna().unique().tolist()[:40],flush=True)
        pd.DataFrame(parsed).to_csv(out/'parsed_events.csv',index=False)
        if parsed_games:
            shot=pd.concat(parsed_games,ignore_index=True)
            part,dif=reconcile(shot,season_packs(sorted(shot.season.unique())),KEY,'archive shot label vs atlas')
            series.extend(part);examples.append(dif.assign(comparison='archive shot label vs atlas'))
        for base in ['wehoop_wnba_pbp_parsed.csv','wehoop_wnba_pbp.csv','wnba_player_demographics.csv']:
            if base not in lookup: continue
            with z.open(lookup[base]) as f:
                cols=pd.read_csv(f,nrows=0).columns
            if 'season' in cols and 'game_date' in cols:
                ys=Counter(); mismatched=bad_width=0
                with z.open(lookup[base]) as f:
                    rows=csv.reader(TextIOWrapper(f,encoding='utf-8-sig',newline=''))
                    header=next(rows); sy,dy=map(header.index,('season','game_date'))
                    for row in rows:
                        if len(row)!=len(header):
                            bad_width+=1;continue
                        season=row[sy];date=row[dy]
                        if not re.fullmatch(r'(19|20)[0-9]{2}',season) or not re.match(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',date) or date[:4]!=season:
                            mismatched+=1;continue
                        ys[season]+=1
                parse_audit.append(dict(file=base,years=sorted(ys),rows_by_year=ys,year_date_conflict=mismatched,wrong_field_count=bad_width))
                print(base,'dated years',sorted(ys),'valid dates',sum(ys.values()),'year/date conflicts',mismatched,'wrong field count',bad_width,flush=True)
        (out/'merged_file_checks.json').write_text(json.dumps(parse_audit,indent=2),encoding='utf-8')
    pd.DataFrame(series).to_csv(out/'reconciled_by_season.csv',index=False)
    pd.concat(examples,ignore_index=True).to_csv(out/'mismatches.csv',index=False)
    print('AUDIT COMPLETE',flush=True)


if __name__=='__main__':
    p=ArgumentParser(description=__doc__);p.add_argument('archive',type=Path);p.add_argument('--out',type=Path,required=True)
    args=p.parse_args();audit(args.archive,args.out)
