const $=id=>document.getElementById(id);
const make=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!==undefined) node.textContent=text;
    if(cls) node.className=cls;
    return node;
};
const actions=['Shoot','Pass','Dribble'];
const time=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
let all, plays, index=0;
function court(t){
    const s=t.scene, floor=$('floor');
    // FIBA court in feet with the attacking basket at the top.
    const scale=10.16;
    const xy=([x,y])=>[250-y*scale,(x+14/.3048)*scale];
    floor.innerHTML=`<rect width="500" height="467" fill="var(--court)" />
      <g fill="none" stroke="var(--court-line)" stroke-width="1.6">
        <path d="M168 0V193H332V0" fill="var(--zone)"/>
        <circle cx="250" cy="193" r="60"/>
        <path d="M30 0V99 A225 225 0 0 0 470 99 V0M208 52a42 42 0 0 0 84 0M190 467a60 60 0 0 1 120 0"/>
        <path d="M220 40H280" stroke-width="4"/>
        <circle cx="250" cy="52.5" r="8" stroke="var(--accent)" stroke-width="3"/>
      </g>`;
    const add=(type,attrs)=>{
        const node=document.createElementNS('http://www.w3.org/2000/svg',type);
        for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
        floor.append(node);return node;
    };
    const [bx,by]=xy(s.players[s.handler]);
    const [px,py]=xy(s.players[s.passer]);
    add('line',{x1:px,y1:py,x2:bx,y2:by,stroke:'var(--deep)','stroke-dasharray':'5 5','stroke-width':2});
    for(const i of [5,6,7,8,9,...[0,1,2,3,4].filter(i=>i!==s.handler),s.handler]){
        const pt=s.players[i], [x,y]=xy(pt), ball=i===s.handler;
        if(i>=5) add('path',{d:'M'+x+' '+(y-12)+'l12 12 -12 12 -12 -12Z',fill:'var(--surface)',stroke:'var(--ink)','stroke-width':2.5});
        else{
            add('circle',{cx:x,cy:y,r:ball?15:12,fill:ball?'#bc480d':'#154c80',stroke:'#fff','stroke-width':1.6});
            add('text',{x,y:y+4,'font-size':12,'font-weight':700,fill:'white','text-anchor':'middle'}).textContent=pt[2];
        }
    }
    floor.setAttribute('aria-label',s.player+' catches the ball '+Math.round(t.distance)+' feet from the basket. Closest defender '+t.gap.toFixed(1)+' feet away. Dotted line connects passer and receiver.');
}
function choose(action){
    const t=plays[index],s=t.scene;
    for(const b of $('options').children)b.setAttribute('aria-pressed',String(b.textContent===action));
    const result=$('feedback');
    result.replaceChildren(make('h3',s.player+' '+s.desc+'.'),make('p',s.team+' finished the possession with '+t.pts+(t.pts===1?' point.':' points.')));
    result.append(make('h3','How similar plays ended'),make('p','Average team points by first move','note'));
    const peak=Math.max(2,...t.stats.map(g=>g.points/g.n));
    t.stats.forEach((g,i)=>{
        const value=g.points/g.n,group=make('div',undefined,'bar'+(actions[i]===action?' chosen':''));
        const track=make('div'),fill=make('i');
        fill.style.width=(100*value/peak)+'%';track.append(fill);
        group.append(make('span',actions[i]),track,make('b',value.toFixed(2)),make('small',g.n+' plays'));
        result.append(group);
    });
    const pick=t.stats[actions.indexOf(action)];
    result.append(make('p','Your move · '+action+'. Teams scored on '+pick.scored+' of '+pick.n+' similar possessions across '+pick.games+' other games.','call'));
    result.append(make('p','These are different possessions from other games. We can’t know what another choice would have produced here.','note'));
}
function show(){
    const t=plays[index],s=t.scene;
    $('counter').textContent=(index+1)+' of '+plays.length;
    $('meta').textContent=(s.period>4?'OT '+(s.period-4):'Q'+s.period)+' · '+time(s.time)+' · '+t.clock.toFixed(1)+' on the shot clock';
    $('player').textContent=s.player+' catches the ball.';
    $('situation').textContent=Math.round(t.distance)+' feet from the basket. Nearest defender about '+t.gap.toFixed(1)+' feet away.';
    $('feedback').replaceChildren(make('p','Choose a move to see what happened.','note'));
    for(const b of $('options').children)b.setAttribute('aria-pressed','false');
    court(t);
    history.replaceState(null,'','#'+t.id);
}
function filter(id){
    plays=all.filter(t=>String(t.game)===$('game').value);
    index=Math.max(0,plays.findIndex(t=>t.id===id));
    show();
}
async function start(){
    const response=await fetch('plays.json');
    if(!response.ok)throw Error(response.status);
    const data=await response.json();
    all=data.plays;
    const games=new Map();
    for(const t of all) if(!games.has(t.game))games.set(t.game,t.scene.team+' vs '+t.scene.opponent);
    for(const [id,name] of games)$('game').add(new Option(name,String(id)));
    const initial=all.find(t=>t.id===location.hash.slice(1))||all[0];
    $('game').value=String(initial.game);
    $('game').onchange=()=>filter();
    $('prev').onclick=()=>{index=(index+plays.length-1)%plays.length;show()};
    $('next').onclick=()=>{index=(index+1)%plays.length;show()};
    for(const a of actions){
        const btn=make('button',a);
        btn.onclick=()=>choose(a);$('options').append(btn);
    }
    $('scope').textContent=all.length+' plays from '+games.size+' Spanish league games. The dots and diamonds show tracked positions at the catch. The dotted line connects the two players involved in the pass.';
    $('status').hidden=true;$('app').hidden=false;filter(initial.id);
}
start().catch(e=>{$('status').hidden=false;$('status').textContent='The plays could not load. Reload to try again.';console.error(e)});
