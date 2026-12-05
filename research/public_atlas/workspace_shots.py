"""Build the individual-shot workspace from two separately pinned wehoop releases."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import re

import pandas as pd

from build import crosswalk, field_goals, games_for, source, write_json
from fetch import CACHE, PIN, RAW, ROOT, YEARS, REPO, digest, download, file_matches

HERE = Path(__file__).resolve().parent
OUT = ROOT / 'workspace' / 'data'
PINS = HERE / 'workspace_sources.json'
OFFICIAL = CACHE / 'workspace_sources'


def official_pins():
    existing = {x['season']: x for x in json.loads(PIN.read_bytes()) if x['kind'] == 'official_shots'}
    for x in json.loads((HERE / 'reference_manifest.json').read_bytes()):
        if '/wnba_stats_shots/' in x['url']:
            existing[x['season']] = x
    release = json.loads(download(f'https://api.github.com/repos/{REPO}/releases/tags/wnba_stats_shots'))
    assets = {x['name']: x for x in release['assets']}
    pins = []
    for year in YEARS:
        if year in existing:
            row = {k: existing[year][k] for k in ('season','url','bytes','sha256')}
        else:
            asset = assets[f'shots_{year}.csv']
            sha = (asset.get('digest') or '').removeprefix('sha256:')
            if len(sha) != 64:
                sha = digest(download(asset['browser_download_url']))
            row = dict(season=year, url=asset['browser_download_url'], bytes=asset['size'], sha256=sha)
        pins.append(row)
    write_json(PINS, pins)


def restore_official(pin):
    year = pin['season']
    file = OFFICIAL / f'shots_{year}.csv'
    for candidate in (file, RAW / f'official_shots_{year}.csv', CACHE/'official_reference'/f'shots_{year}.csv'):
        if file_matches(candidate, pin):
            return candidate
    data = download(pin['url'])
    if len(data) != pin['bytes'] or digest(data) != pin['sha256']:
        raise ValueError(f'WNBA Stats source changed for {year}')
    file.parent.mkdir(parents=True, exist_ok=True)
    tmp = file.with_suffix('.part')
    tmp.write_bytes(data)
    tmp.replace(file)
    return file


def text(value):
    return '' if pd.isna(value) else str(value).strip()


def clock(value):
    match = re.fullmatch(r'(?:PT(\d+)M(\d+(?:\.\d+)?)S|(\d+):(\d+(?:\.\d+)?))', text(value))
    if not match:
        return None
    m, s = match.groups()[:2] if match[1] is not None else match.groups()[2:]
    return int(m) * 60 + int(float(s))


def espn_frame(year, pins):
    for kind in ('shots','wnba_schedule','team_box'):
        pin = pins.get((kind,year))
        if pin and not file_matches(RAW / pin['filename'], pin):
            raise ValueError(f'Restore the pinned file with fetch.py: {pin["filename"]}')
    games = games_for(year)
    raw = source('shots', year)
    boxes = source('team_box', year) if year >= 2003 else pd.DataFrame(columns=['game_id','team_id','field_goals_made'])
    shots = field_goals(raw, games, year, boxes)
    notes = games.notes_headline.fillna('').str.contains(r'all\W*star', case=False, regex=True) | games.game_id.eq(401558893)
    stars = set(games.loc[notes & games.scope.eq('special'),'game_id'])
    shots.loc[shots.game_id.isin(stars), 'scope'] = 'allstar'
    shots = shots[shots.scope.isin(['regular','playoffs','allstar'])].copy()
    shots['player_name'] = shots.athlete_name_1
    pack = json.loads((ROOT/'explore/data'/f'{year}.json').read_bytes())
    shots['team_name'] = [pack['teams'].get(str(int(i)), text(name)) if pd.notna(i) else 'Unknown team'
                          for i,name in zip(shots.team_id, shots.team_name)]
    shots['category'] = shots.type_text
    shots['period'] = shots.period_number
    shots['clock'] = shots.clock_display_value
    shots['x'], shots['y'] = shots.lateral_ft, shots.depth_ft
    return shots, len(raw), pins['shots',year]['sha256']


def official_frame(pin, people, schedule_pin):
    year = pin['season']
    source_file = restore_official(pin)
    raw = pd.read_csv(source_file, low_memory=False, dtype={'game_id':str})
    shots = raw[raw.shot_result.isin(['Made','Missed']) & raw.shot_value.isin([2,3])].copy()
    shots['scope'] = shots.game_id.str.zfill(10).str[2].map({'2':'regular','4':'playoffs','3':'allstar'})
    shots = shots[shots.scope.notna()].copy()
    calendar = CACHE / 'league_plays' / schedule_pin['filename']
    if not file_matches(calendar, schedule_pin):
        raise ValueError(f'Restore the pinned league schedule: {calendar.name}')
    games = pd.read_csv(calendar, dtype={'game_id':str}, low_memory=False)
    games['game_id'] = games.game_id.str.zfill(10)
    shots['game_id'] = shots.game_id.str.zfill(10)
    names = {}
    for side in ('home','away'):
        labels = games[[f'{side}_team_id',f'{side}_team_name']].dropna().drop_duplicates()
        names.update(dict(labels.itertuples(index=False,name=None)))
    schedule = games[['game_id','game_date','home_team_id','away_team_id']].drop_duplicates('game_id')
    shots = shots.drop(columns=['game_date'],errors='ignore').merge(schedule,how='left',on='game_id',validate='many_to_one')
    shots = shots.rename(columns={'home_team_id':'home_id','away_team_id':'away_id'})
    shots['team_name'] = shots.team_id.map(names).fillna(shots.team_tricode)
    shots['player_name'] = shots.person_id.map(people.espn_full_name).fillna(shots.player_name_i if 'player_name_i' in shots else shots.player_name)
    shots['player_id'] = shots.person_id
    shots['made'] = shots.shot_result.eq('Made').astype(int)
    shots['attempt_value'] = shots.shot_value
    shots['category'] = shots.sub_type
    x, y = shots.x_legacy/10, shots.y_legacy/10
    located = x.between(-25,25) & y.between(-5.25,88.75)
    if year <= 2010:
        located &= ~(x.eq(0) & y.eq(0))
    shots['x'], shots['y'] = x.where(located), y.where(located)
    return shots, len(raw), pin['sha256']


def pack_season(feed, year, frame, source_rows, sha):
    # Each feed keeps its own team and player IDs. Rows index only this season's dictionaries.
    frame['team_id'] = frame.team_id.fillna(0).astype('int64')
    frame['player_id'] = frame.player_id.fillna(0).astype('int64')
    frame['category'] = frame.category.fillna('Unspecified')
    teams = frame.drop_duplicates('team_id')[['team_id','team_name']]
    players = frame.drop_duplicates('player_id')[['player_id','player_name']]
    team_idx = {v:i for i,v in enumerate(teams.team_id)}
    player_idx = {v:i for i,v in enumerate(players.player_id)}
    categories = sorted(frame.category.unique())
    category_idx = {v:i for i,v in enumerate(categories)}
    games = []
    game_idx = {}
    for gid, rows in frame.groupby('game_id', sort=False):
        row = rows.iloc[0]
        sides = [team_idx[t] for t in [row.get('home_id'),row.get('away_id')] if t in team_idx and t != 0]
        if len(sides) != 2:
            sides = [team_idx[t] for t in rows.team_id.unique() if t != 0]
        game_idx[gid] = len(games)
        games.append([str(gid), text(row.game_date)[:10], row.scope, sides])
    cols = ['game_id','team_id','player_id','period','clock','attempt_value','made','category','x','y']
    shots = []
    phase_counts = {}
    for g,t,p,q,clk,v,m,c,x,y in frame[cols].itertuples(index=False,name=None):
        phase = games[game_idx[g]][2]
        counts = phase_counts.setdefault(phase,[0,0,0])
        counts[0] += 1; counts[1] += int(m); counts[2] += int(v) if m else 0
        shots.append([game_idx[g],team_idx[t],player_idx[p],int(q) if pd.notna(q) else 0,clock(clk),
                      int(v) if pd.notna(v) else 0,int(m),category_idx[c],
                      round(x,2) if pd.notna(x) else None,round(y,2) if pd.notna(y) else None])
    if feed == 'espn' or year < 2002:
        official_counts=json.loads((ROOT/'explore/data'/f'{year}.json').read_bytes())['coverage']
        for phase in ('regular','playoffs'):
            assert phase_counts.get(phase,[0,0,0]) == [official_counts[phase][k] for k in ('attempts','makes','points')], (feed,year,phase,phase_counts)
    obj = dict(season=year,teams=[[str(i),text(n) or 'Unknown team'] for i,n in teams.itertuples(index=False,name=None)],
               players=[[str(i),text(n) or 'Unknown shooter'] for i,n in players.itertuples(index=False,name=None)],
               categories=categories,games=games,rows=shots)
    path=OUT/f'{feed}-{year}.json.gz'
    raw=json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
    packed=gzip.compress(raw,compresslevel=7,mtime=0)
    path.write_bytes(packed)
    return dict(season=year,file=path.name,sourceRows=source_rows,attempts=len(shots),phases=phase_counts,
                mapped=int(frame.x.notna().sum()),sourceSha256=sha,sha256=digest(packed))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pin',action='store_true',help='Snapshot the separate WNBA Stats release')
    args=parser.parse_args()
    OUT.mkdir(parents=True,exist_ok=True)
    if args.pin: official_pins()
    pins={(p['kind'],p['season']):p for p in json.loads(PIN.read_bytes())}
    official={p['season']:p for p in json.loads(PINS.read_bytes())}
    schedules={p['season']:p for p in json.loads((HERE/'play_manifest.json').read_bytes()) if 'schedule' in p['filename']}
    people=crosswalk('player','wnba_player_id','espn_athlete_id','espn_full_name')
    def build_one(item):
        feed,year=item
        df,n,sha=espn_frame(year,pins) if feed=='espn' else official_frame(official[year],people,schedules[year])
        result=pack_season(feed,year,df,n,sha)
        print(feed,year,result['attempts'],flush=True)
        return feed,result
    work=[('espn',year) for year in YEARS if ('shots',year) in pins]+[('wnba',year) for year in YEARS]
    manifest={'espn':[],'wnba':[]}
    with ThreadPoolExecutor(max_workers=3) as workers:
        for feed,summary in workers.map(build_one,work):manifest[feed].append(summary)
    write_json(OUT/'index.json',manifest)


if __name__ == '__main__':
    main()
