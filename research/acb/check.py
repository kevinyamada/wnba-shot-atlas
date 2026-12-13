"""Check each decision card in a fresh desktop Chrome session."""
import sys,tempfile,threading,json,base64
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'research/public_atlas'))
from check_browser import Browser,QuietHandler
data=json.loads((root/'play-review/plays.json').read_bytes())
server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=root))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=sys.argv[1] if len(sys.argv)>1 else f'http://127.0.0.1:{server.server_port}/'
with tempfile.TemporaryDirectory() as d:
 b=Browser(d)
 try:
    b.connect()
    for path in ('','explore/'):
        b.call('Page.navigate',{'url':base+path})
        b.wait("document.body?.dataset.ready==='true' && !!document.querySelector('#acb-review')")
        assert b.js("document.querySelector('#acb-review').href")==base+'play-review/'
        b.js("document.querySelector('#acb-review').click()")
        b.wait("document.getElementById('app')?.hidden===false")
    assert b.js("document.querySelectorAll('#game option').length")==10
    b.js("document.querySelector('#options button').click()")
    for width in (1200,390,320):
        b.call('Emulation.setDeviceMetricsOverride',{'width':width,'height':1080,'deviceScaleFactor':1,'mobile':width<500})
        assert b.js("document.documentElement.scrollWidth<=innerWidth"),width
        if len(sys.argv)==1:
            from PIL import Image
            import io
            im=Image.open(io.BytesIO(base64.b64decode(b.call('Page.captureScreenshot',{'format':'jpeg'})['data'])))
            im.thumbnail((810,850));im.save(Path(tempfile.gettempdir())/f'acb-review-{width}.jpg')
    b.js("document.querySelector('#theme-toggle').click()")
    assert b.js("document.documentElement.dataset.theme")=='dark'
    b.call('Emulation.clearDeviceMetricsOverride')
    results=[]
    for game in range(10):
        results.extend(b.js("""(async()=>{
      const gameIndex="""+str(game)+""";
      const rows=[],sel=document.querySelector('#game');
      for(const opt of [sel.options[gameIndex]]){
        sel.value=opt.value;sel.dispatchEvent(new Event('change'));
        const n=Number(document.querySelector('#counter').textContent.split(' of ')[1]);
        for(let i=0;i<n;i++){
          await new Promise(resolve=>setTimeout(resolve,95));
          const row=[location.hash.slice(1),document.querySelectorAll('#floor text').length];
          if(document.querySelector('.bar'))throw Error('stale');
          for(const button of document.querySelectorAll('#options button')){
            button.click();
            row.push(document.querySelector('.chosen b').textContent,document.querySelector('.call').textContent);
          }
          rows.push(row);document.querySelector('#next').click();
        }
      }return rows;
    })()"""))
    assert len(results)==len(data['plays'])
    for r,t in zip(results,data['plays']):
        assert r[0]==t['id'] and r[1]==5,(r[:2],t['id'])
        for i,g in enumerate(t['stats']):
            assert abs(float(r[2+2*i])-g['points']/g['n'])<=.005001
            assert f"{g['scored']} of {g['n']} similar" in r[3+2*i]
    b.js("document.querySelector('#prev').click()")
    last=b.js('location.hash')
    b.call('Page.reload')
    b.wait("document.getElementById('app')?.hidden===false")
    assert b.js('location.hash')==last
    assert not b.errors,str(b.errors)[:450]
    print('REVIEW_OK',base,len(results),'plays, three choices each, 10 games, 3 widths, theme and reload')
 finally:
    b.close();server.shutdown()
