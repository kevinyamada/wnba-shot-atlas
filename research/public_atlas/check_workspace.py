"""Verify the live browser's court, comparisons, original counts, private importer and seasonal selections."""
from argparse import ArgumentParser
from collections import defaultdict
from functools import partial
import gzip
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from check_browser import Browser, QuietHandler
from fetch import ROOT


def row_counts(pack,phase):
    chosen=[r for r in pack['rows'] if pack['games'][r[0]][2] in phase]
    return [len(chosen), sum(r[6] for r in chosen), sum(r[5]*r[6] for r in chosen)]


def check(browser,base):
    js=browser.js
    def go(path,ready):
        js('window.__oldAtlas=true')
        browser.call('Page.navigate',{'url':base+path})
        browser.wait('!window.__oldAtlas && ('+ready+')')
    def change(i,value):
        js(f"""(()=>{{const e=document.getElementById({json.dumps(i)});e.value={json.dumps(str(value))};e.dispatchEvent(new Event('change',{{bubbles:true}}));}})()""")
    def click(i):js(f'document.getElementById({json.dumps(i)}).click()')
    def totals():return js("Object.fromEntries([...document.querySelectorAll('#totals > div')].map(d=>[d.firstChild.textContent,d.lastChild.textContent]))")
    settled="document.getElementById('results') && !document.getElementById('results').hidden && document.getElementById('results').getAttribute('aria-busy')!=='true'"
    atlas="document.body?.dataset.ready==='true' && document.getElementById('load-state').textContent===''"
    go('?season=range&from=2011&to=2025',atlas)
    assert not js("document.getElementById('topic-shots').open")
    by=json.loads((ROOT/'workspace/data/index.json').read_bytes())
    expected=sum(sum(s['phases'][p][0] for p in ('regular','playoffs')) for s in by['espn'] if 2011<=s['season']<=2025)
    assert js("document.querySelector('#court-primary [data-total=n]').textContent")==f'{expected:,}'
    assert js("document.querySelectorAll('#court-primary [data-era-key] span').length")==2
    assert '2011 to 2025' in js("document.getElementById('headline').textContent")
    browser.select('season','all')
    for identity,years in [('1611661327',[2000,2001,2002]),('132052',[2026])]:
        browser.select('team',identity)
        want=0
        for yr in years:
            source=1611661327 if yr<2002 else 132052
            rows=json.loads((ROOT/'explore/data'/f'{yr}.json').read_bytes())['rows']
            want+=sum(r[5] for r in rows if r[1]==source)
        assert js("document.querySelector('#court-primary [data-total=n]').textContent")==f'{want:,}', (identity,want)
    browser.select('team','all')
    browser.select('season',2000)
    js("document.querySelector('.tabs a[href=\"#team-tools\"]').click()")
    browser.wait("document.getElementById('team-tool-host').shadowRoot?.getElementById('feed')?.value==='wnba'")
    js("window.tool = id => document.getElementById('team-tool-host').shadowRoot.getElementById(id)")
    browser.wait("tool('from').value==='2000' && !tool('results').hidden && !tool('results').hasAttribute('aria-busy')")
    assert js("tool('totals').querySelector('strong').textContent") == js("document.querySelector('#court-primary [data-total=n]').textContent")
    browser.select('season',2025)
    browser.wait("tool('from').value==='2025' && tool('feed').value==='espn' && !tool('results').hasAttribute('aria-busy')")
    assert js("tool('totals').querySelector('strong').textContent") == '41,856'
    for view,ready in [('plays',"tool('coach-summary')?.checkVisibility()"),('impact',"tool('impact-player')?.checkVisibility()"),('rookies',"tool('draft-player')?.checkVisibility()")]:
        change('tool-view',view)
        browser.wait(ready)
        assert js("!tool('results').checkVisibility()")
    change('tool-view','files')
    browser.wait("tool('local-files').checkVisibility()")
    js("""(()=>{const input=tool('local-files'),dt=new DataTransfer();dt.items.add(new File([
        'season,game_id,season_type,team,player,category,shot_value,made,x,y\\n2025,a,regular,Private QA,Test guard,Layup,2,1,0,2'
        ],'private.csv'));input.files=dt.files;input.dispatchEvent(new Event('change'));})()""")
    browser.wait("!tool('mapping').hidden && !tool('apply-file').disabled")
    js("tool('apply-file').click()")
    browser.wait("tool('results').checkVisibility() && tool('totals').querySelector('strong').textContent==='1'")
    browser.select('season',2022)
    assert js("tool('feed').value==='private' && tool('totals').querySelector('strong').textContent==='1'")
    change('tool-view','impact')
    browser.wait("tool('impact-year')?.checkVisibility() && tool('impact-year').value==='2022'")
    change('tool-view','compare')
    assert js("tool('totals').querySelector('strong').textContent==='1'")
    js("tool('forget').click()")
    assert not js("location.href.includes('Private') || JSON.stringify(localStorage).includes('Test guard')")
    change('tool-view','files')
    change('tool-view','compare')
    browser.wait("tool('feed').value==='espn' && tool('from').value==='2022' && tool('results').checkVisibility()")
    go('?season=2025#rookies',atlas)
    browser.wait("document.getElementById('team-tool-host').shadowRoot?.getElementById('draft-player')?.checkVisibility()")
    assert not js(r"performance.getEntriesByType('resource').some(e=>/workspace\/data\/(wnba|espn)-/.test(e.name))")
    change('tool-view','compare')
    browser.wait("document.getElementById('team-tool-host').shadowRoot.getElementById('totals').querySelector('strong')?.textContent==='41,856'")
    go('?season=2025#forecast-errors',atlas)
    browser.wait("document.querySelector('#forecast-errors[open]')?.checkVisibility()")
    js("location.hash='shot-mix-study/other-teams'")
    browser.wait("document.querySelector('#shot-mix-study iframe')?.contentDocument?.getElementById('other-teams')?.checkVisibility()")
    browser.call('Emulation.setDeviceMetricsOverride',{'width':320,'height':780,'deviceScaleFactor':1,'mobile':True})
    assert js("document.documentElement.scrollWidth<=innerWidth")
    js("location.hash='original-study'")
    browser.wait("document.querySelector('#original-study iframe')?.contentDocument?.body.dataset.ready==='true'")
    js("location.hash='meeting-notes'")
    browser.wait("document.querySelector('#meeting-notes iframe')?.contentDocument?.getElementById('meeting-main')?.checkVisibility()")
    browser.call('Emulation.clearDeviceMetricsOverride')
    print('INLINE_ATLAS_OK shared seasons, court totals, play decisions, impact, rookies, private data, models and archived studies',flush=True)
    go('?season=2012#more-history',atlas)
    browser.wait("document.getElementById('topic-shots').open && document.getElementById('more-history').open")
    print('MAIN_RANGE_OK', expected, flush=True)
    go('workspace/?feed=espn&from=2025&to=2025',settled)
    assert js("document.getElementById('phase').value")=='both' and js("document.getElementById('phase').selectedIndex")==0
    assert js("document.documentElement.dataset.theme")=='light'
    def pack(feed,y):
        with gzip.open(ROOT/'workspace/data'/f'{feed}-{y}.json.gz','rt',encoding='utf8') as f:return json.load(f)
    data=pack('espn',2025)
    n,m,p=row_counts(data,{'regular','playoffs'})
    assert [totals()[k] for k in ['Attempts','Made','Points']]==[f'{x:,}' for x in (n,m,p)], totals()
    change('phase','playoffs');browser.wait(settled);assert totals()['Attempts']==f"{row_counts(data,{'playoffs'})[0]:,}"
    change('phase','both');browser.wait(settled)
    change('comparison','people');browser.wait(settled)
    assert js("document.querySelector('.ws-court').dataset.layout")=='side'
    assert js("document.getElementById('other-team').value!==document.getElementById('team').value")
    assert js("document.getElementById('court').dataset.scaleMax===document.getElementById('court-b').dataset.scaleMax")
    change('player',js("document.getElementById('player').options[1].value"));browser.wait(settled)
    change('other-player',js("document.getElementById('other-player').options[1].value"));browser.wait(settled)
    change('layout','overlay');browser.wait("document.querySelector('.ws-court').dataset.layout==='overlay'")
    change('metric','diff');change('marks','shots');change('metric','share');change('layout','side')
    for size in [1,2,3,4,5]:change('size',size)
    change('court-size','full');assert js("document.querySelector('.ws-court').dataset.full")== 'true'
    change('minimum','3')
    click('clear');browser.wait(settled)
    change('comparison','recent');browser.wait(settled)
    assert 'dated games' in js("document.getElementById('comparison-note').textContent")
    go('workspace/?feed=wnba&from=2002&to=2002',settled)
    assert '2000 to 2002' in js("document.getElementById('team').textContent")
    assert totals()['Attempts']==f"{row_counts(pack('wnba',2002),{'regular','playoffs'})[0]:,}"
    assert js("document.getElementById('court').dataset.arcs")=='1997-court'
    change('comparison','years');change('ref-from',2025);change('ref-to',2025);browser.wait(settled)
    change('layout','side')
    assert js("document.getElementById('court-b').dataset.arcs")=='2013-court'
    print('PUBLIC_COURTS_OK',n,m,p,flush=True)
    go('workspace/?feed=wnba&from=2025&to=2025',settled)
    js("document.querySelector('#coach details > summary').click()")
    browser.wait("!!document.querySelector('#coach-summary strong')")
    coach=js("document.querySelector('#coach-details').innerText")
    assert 'Possessions with a basket' in coach and 'Shooter' in coach,coach
    with gzip.open(ROOT/'workspace/data/coach.json.gz','rt',encoding='utf8') as f:coaching=json.load(f)
    team_id=next(int(i) for i,name in coaching['teamNames']['2025'].items() if name=='Chicago Sky')
    start=coaching['starts'].index('Steal');change('coach-team',team_id);change('coach-start',start)
    cases=[v for v in coaching['paths'] if v[0]==2025 and v[2]==team_id and v[3]==start]
    den=sum(v[5] for v in cases);made=sum(v[6] for v in cases)
    assert f'{made:,} of {den:,}' in js("document.getElementById('coach-summary').textContent")
    peers=defaultdict(lambda:[0,0]);own=defaultdict(lambda:[0,0])
    for y,phase,team,how,kind,person,n,m in coaching['shooters']:
        if y!=2025 or how!=start:continue
        peers[person][0]+=n;peers[person][1]+=m
        if team==team_id:own[person][0]+=n;own[person][1]+=m
    all_n,all_m=map(sum,zip(*peers.values()));cut=coaching['minShots'];prior=coaching['priorShots']
    ranked=sorted([((m+prior*(all_m-peers[i][1])/(all_n-peers[i][0]))/(n+prior),n,coaching['players'][str(i)],m) for i,(n,m) in own.items() if n>=cut],key=lambda x:(-x[0],-x[1],x[2]))[:2]
    shown=js("[...document.querySelectorAll('#coach-results table')].find(t=>t.caption?.textContent.startsWith('Who finished')).tBodies[0].innerText")
    for score,n,name,m in ranked:assert name in shown and f'{m} / {n}' in shown,(shown,ranked)
    print('VERIFIED_COACH Chicago 2025, after a steal',made,'baskets in',den,'possessions. Shooters:',[(name,m,n,round(score,4)) for score,n,name,m in ranked],flush=True)
    with gzip.open(ROOT/'workspace/data/personnel.json.gz','rt',encoding='utf8') as f:people=json.load(f)
    js("document.querySelectorAll('#personnel > details')[0].open=true")
    browser.wait("document.getElementById('impact-player')?.options.length>10")
    assert js("document.getElementById('impact-year').value")=='2025'
    assert js("document.querySelectorAll('#personnel .personnel-line').length")==3
    js("document.querySelectorAll('#personnel > details')[1].open=true")
    browser.wait("document.getElementById('draft-player')?.options.length>0")
    draft=people['classes']['2025']['rows'][0]
    assert draft[2] in js("document.getElementById('draft-player').textContent")
    assert people['validation']['n']==sum(x['n'] for x in people['validation']['byYear'].values())
    print('PERSONNEL_UI_OK',people['validation']['n'],'held out picks',flush=True)
    # All test subjects and shot records below are synthetic.
    js("window.__privateSW=[];performance.clearResourceTimings()")
    click('open-files')
    header='season,game_id,game_date,season_type,team,player,quarter,category,shot_value,made,x,y,event,event_id,possession_id,play_call,order_index,film_url'
    body='\n'.join([header,'2025,g1,2025-05-01,regular,QA Team,QA Shooter,1,Layup,2,1,0,2,Shot,e1,p1,Zip cut,1,https://example.com/replay',
                    '2025,g1,2025-05-01,regular,QA Team,QA Guard,1,Jump shot,3,0,,,Shot,e2,p2,Zip cut,2,',
                    '2025,g1,2025-05-01,regular,QA Team,,1,,,,,,Turnover,e3,p3,Zip cut,3,'])
    def file(data,name,group=False):
        js("""(async()=>{const input=document.getElementById('local-files'),dt=new DataTransfer();let blob=new Blob(["""+json.dumps(data)+"""]);
            if("""+json.dumps(group)+""")blob=await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
            dt.items.add(new File([blob],"""+json.dumps(name)+"""));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()""")
    file(body,'scouting-qa.csv.gz',True)
    browser.wait("!document.getElementById('mapping').hidden")
    if not js("document.getElementById('complete-turns').checked"):click('complete-turns')
    browser.wait("!document.getElementById('apply-file').disabled");click('apply-file')
    browser.wait(settled+" && document.getElementById('feed').value==='private' && document.querySelector('#totals strong')?.textContent==='2'")
    assert totals()['Points']=='2' and totals()['Make rate']=='50.0%'
    assert '1 without a location' in js("document.getElementById('scope-note').textContent")
    browser.wait("document.getElementById('coach-summary')?.textContent.includes('33.3%')")
    click('show-unknown');click('unknown');js("document.getElementById('log').open=true")
    browser.wait("document.getElementById('shot-rows').rows.length===1")
    assert 'QA Guard' in js("document.getElementById('shot-rows').textContent")
    click('clear-spot');browser.wait(settled)
    browser.wait("document.querySelector('#shot-rows a')?.getAttribute('href')==='https://example.com/replay'")
    assert js("document.querySelector('#shot-rows a').rel.includes('noreferrer')")
    file(body,'same.csv')
    browser.wait("document.getElementById('import-status').textContent.toLowerCase().includes('already')")
    assert totals()['Attempts']=='2'
    browser.call('Emulation.setDeviceMetricsOverride',{'width':320,'height':780,'deviceScaleFactor':1,'mobile':True})
    browser.wait('document.documentElement.scrollWidth<=innerWidth')
    assert js("!location.href.includes('QA') && !JSON.stringify(localStorage).includes('QA Shooter')")
    leaks=js("performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.includes('QA%20')||n.includes('example.com')||n.includes('Zip%20'))")
    assert not leaks,leaks
    click('forget')
    browser.wait("document.getElementById('results').hidden")
    assert 'QA Shooter' not in js("document.body.textContent")
    browser.call('Emulation.clearDeviceMetricsOverride')
    assert not browser.errors,browser.errors[:2]
    print('PRIVATE_IMPORT_OK gzip, two shots, three possessions, unknown location, film, deduplication, clearing, mobile',flush=True)


def main():
    parser=ArgumentParser(description=__doc__);parser.add_argument('--url');a=parser.parse_args();server=None
    if not a.url:
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=ROOT));Thread(target=server.serve_forever,daemon=True).start()
    try:
        with TemporaryDirectory(prefix='wnba-workspace-') as profile:
            browser=Browser(profile)
            try:browser.connect();check(browser,a.url or f'http://127.0.0.1:{server.server_port}/')
            finally:browser.close()
    finally:
        if server:server.shutdown();server.server_close()


if __name__=='__main__':main()
