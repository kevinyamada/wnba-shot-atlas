// All probabilities refer to recorded WNBA possessions or to records in this tab.
import {phaseOK, readPack} from './records.js';

const num=new Intl.NumberFormat('en-US');
const pct=(made,n)=>n?((100*made/n).toFixed(1).replace(/\.0$/,'')+'%'):'—';
const rate=(p)=>p==null?'—':pct(p,1);
const publicKinds=['Layup, dunk or tip','Other two','Three','No field goal attempt'];
const startsText=['After a steal','After a defensive rebound','After the opponent made a basket','After another opponent turnover','After the opponent made a free throw'];
const noShot='No field goal attempt';
function node(tag,txt,cls){
    const e=document.createElement(tag);
    if(txt!=null)e.textContent=txt;
    if(cls)e.className=cls;
    return e;
}
function select(label,id) {
    const wrap=node('label',label), input=node('select');
    input.id=id;wrap.append(input);return [wrap,input];
}
function choices(input,pairs,preferred) {
    const current=preferred??input.value;
    const fragment=document.createDocumentFragment();
    for(const [val,name] of pairs) fragment.append(new Option(name,String(val)));
    input.replaceChildren(fragment);
    if([...input.options].some(opt=>opt.value===String(current)))input.value=String(current);
}
function count() {return {n:0,baskets:0,made:0,firstPoints:0,points:0,knownFirst:0,knownPoints:0};}
function add(b,n,baskets,made,firstPoints,points,knownFirst,knownPoints) {
    b.n+=n;b.baskets+=baskets;b.made+=made;b.firstPoints+=firstPoints;b.points+=points;b.knownFirst+=knownFirst;b.knownPoints+=knownPoints;
}
function get(map,key,initial){
    if(!map.has(key))map.set(key,initial());
    return map.get(key);
}
function base() {return {total:count(),paths:new Map(),shooters:new Map(),peer:new Map(),actions:new Map(),shotOnly:false,prior:24,min:15};}
function person(map,id,label,kind,n,m){
    const k=get(map,kind,()=>new Map());
    const s=get(k,id,()=>({id,label:label||'Unassigned',n:0,m:0}));
    s.n+=n;s.m+=m;
}
function mergeShooters(map,kind) {
    if(kind)return map.get(kind)||new Map();
    const all=new Map();
    for(const group of map.values()) for(const s of group.values()){
        const v=get(all,s.id,()=>({id:s.id,label:s.label,n:0,m:0})); v.n+=s.n;v.m+=s.m;
    }
    return all;
}
function wilson(k,n) {
    if(!n)return '';
    const z=1.96,a=k/n,w=1+z*z/n,mid=(a+z*z/(2*n))/w,rad=z*Math.sqrt(a*(1-a)/n+z*z/(4*n*n))/w;
    return pct(Math.max(0,mid-rad),1)+' to '+pct(Math.min(1,mid+rad),1);
}
function ranks(d,kind) {
    const observed=mergeShooters(d.shooters,kind), peers=mergeShooters(d.peer,kind);
    let n=0,m=0;
    for(const p of peers.values()){n+=p.n;m+=p.m;}
    const found=[];
    for(const p of observed.values()){
        if(p.n<d.min || !p.id || ['0','?'].includes(String(p.id)))continue;
        const outside=peers.get(p.id)||{n:0,m:0};
        const pooled=n>outside.n ? (m-outside.m)/(n-outside.n):null;
        const score=pooled==null?p.m/p.n:(p.m+d.prior*pooled)/(p.n+d.prior);
        found.push({...p,score});
    }
    return found.sort((a,b)=>b.score-a.score || b.n-a.n || a.label.localeCompare(b.label)).slice(0,2);
}
function seriesName(a,b) {return a===b?String(a):a+' to '+b;}
function orderPairs(m){
    return [...m].sort((a,b)=>a[1].localeCompare(b[1]));
}
function yearIn(y,f){return (!f.from||y>=f.from)&&(!f.to||y<=f.to);}
function publicMeta(data,f){
    const teams=new Map(),years=[];
    for(const [year,roster] of Object.entries(data.teamNames)){
        if(!yearIn(+year,f)) continue;
        years.push(+year);
        for(const [id,name] of Object.entries(roster))get(teams,id,()=>new Set()).add(name);
    }
    const labels=new Map([...teams].map(([id,names])=>{
        const key=data.teams[Number(id)];
        const old=key==='portland-2000', newer=key==='portland-2026';
        return [id,[...names].join(' / ')+(old?' (2000 to 2002)':newer?' (from 2026)':'')];
    }));
    return {teams:labels,starts:data.starts.map((s,i)=>[String(i),startsText[i]||s]),years};
}
function readPublic(data,f,team,start) {
    const d=base();d.prior=data.priorShots;d.min=data.minShots;
    const includes=(y,p,s)=>yearIn(y,f)&&phaseOK(data.phases[p],f.phase,false)&&s===Number(start);
    for(const [y,p,t,s,k,n,baskets,made,fp,points] of data.paths) {
        if(!includes(y,p,s)||(team!==''&&String(t)!==team))continue;
        const kind=data.kinds[k], counts=get(d.paths,kind,count);
        for(const target of [counts,d.total])add(target,n,baskets,made,fp,points,k===3?0:n,n);
    }
    for(const [y,p,t,s,k,id,n,m] of data.shooters){
        if(!includes(y,p,s))continue;
        const kind=data.kinds[k],label=data.players[String(id)] || (id?'Player '+id:'Unassigned');
        person(d.peer,id,label,kind,n,m);
        if(team===''||String(t)===team)person(d.shooters,id,label,kind,n,m);
    }
    return d;
}
function rowsFor(f){
    return (f.privatePacks||[]).filter(p=>yearIn(p.season,f));
}
function privateMeta(f) {
    const packs=rowsFor(f),teams=new Map();
    const eligible=(p,i)=>p.games[i]&&phaseOK(p.games[i][2],f.phase,f.stars);
    const complete=packs.filter(p=>p.completeTurns && p.possessions?.length);
    const hasComplete=complete.some(p=>p.possessions.some(t=>eligible(p,t.game)));
    const selected=hasComplete?complete:packs;
    for(const p of selected){
        const teamIndices=hasComplete?p.possessions.filter(t=>eligible(p,t.game)).map(t=>t.team):p.rows.filter(r=>eligible(p,r[0])).map(r=>r[1]);
        for(const i of new Set(teamIndices)){if(p.teams[i])teams.set(String(p.teams[i][0]),p.teams[i][1]);}
    }
    return {teams,selected,hasComplete,eligible,excluded:hasComplete?packs.length-complete.length:0};
}
function callName(turn){return turn.play?String(turn.play):'';}
function privateCalls(meta,team){
    const calls=new Set();
    for(const p of meta.selected){
        if(meta.hasComplete) {
            for(const t of p.possessions)if(meta.eligible(p,t.game)&&(!team||p.teams[t.team][0]===team)&&callName(t))calls.add(callName(t));
        } else {
            for(const r of p.rows)if(meta.eligible(p,r[0])&&(!team||p.teams[r[1]][0]===team))for(const label of r[10]||[])calls.add(label);
        }
    }
    return [['',meta.hasComplete?'All possessions':'All shots'],...Array.from(calls).sort().map(x=>[x,x])];
}
function shotKind(r,p) {
    if(!r)return noShot;
    const name=p.categories[r[7]];
    if(/layup|lay.?up|dunk|tip|finger.?roll/i.test(name))return publicKinds[0];
    if(r[5]===3)return publicKinds[2];
    return r[5]===2?publicKinds[1]:'Shot value unrecorded';
}
function firstAction(actions){
    for(const item of actions||[]){
        const s=String(item).trim();
        if(/shot|lay.?up|jumper|turnover|free.?throw|dunk|rebound|basket|foul|end[ _-]?(play|period|possession)/i.test(s))break;
        if(/pass|cut|screen|driv(e|ing)|handoff|hand.?off|isolation|post[ -]?up/i.test(s))return s;
    }
    return '';
}
function readPrivate(meta,team,start){
    const d=base();
    d.shotOnly=!meta.hasComplete;
    for(const p of meta.selected){
        if(meta.hasComplete) {
            for(const turn of p.possessions){
                if(!meta.eligible(p,turn.game)||(start&&callName(turn)!==start))continue;
                const mine=!team||String(p.teams[turn.team][0])===team, r=turn.firstShot==null?null:p.rows[turn.firstShot];
                const kind=shotKind(r,p);
                if(r){
                    const [id,player]=p.players[r[2]];
                    person(d.peer,id,player,kind,1,r[6]);if(mine)person(d.shooters,id,player,kind,1,r[6]);
                }
                if(!mine)continue;
                const action=firstAction(turn.actions);
                const groups=[d.total,get(d.paths,kind,count)];
                if(action) groups.push(get(d.actions,action,count));
                for(const c of groups)add(c,1,Number(turn.makes>0),r?.[6]||0,r?r[5]*r[6]:0,turn.pointsKnown?turn.points:0,r&&(!r[6]||r[5]>0)?1:0,Number(turn.pointsKnown));
            }
        } else {
            for(const r of p.rows) {
                if(!meta.eligible(p,r[0])||(start&&!r[10]?.includes(start)))continue;
                const mine=!team||String(p.teams[r[1]][0])===team;
                const [id,player]=p.players[r[2]],kind=shotKind(r,p);
                person(d.peer,id,player,kind,1,r[6]);if(!mine) continue;
                person(d.shooters,id,player,kind,1,r[6]);
                for(const c of [d.total,get(d.paths,kind,count)]) add(c,1,r[6],r[6],r[5]*r[6],0,Number(!r[6]||r[5]>0),0);
            }
        }
    }
    return d;
}
function addCard(container,label,text,context){
    const item=node('div');item.append(node('span',label),node('strong',text));
    if(context)item.append(node('small',context));
    container.append(item);
}
function makeTable(caption,cols,rows){
    const wrapper=node('div',null,'table-scroll'),table=node('table');
    table.append(node('caption',caption));
    const h=table.createTHead().insertRow();
    for(const col of cols){const th=node('th',col);th.scope='col';h.append(th);}
    const body=table.createTBody();
    for(const data of rows){const row=body.insertRow();data.forEach((v,i)=>{if(i){row.insertCell().textContent=v;}else{const th=node('th',v);th.scope='row';row.append(th);}});}
    wrapper.append(table);return wrapper;
}
function scoreAverage(rows,key,field) {
    const n=rows.reduce((sum,row)=>sum+(row[key]?.cases||0),0);
    return n?rows.reduce((sum,row)=>sum+((row[key]?.[field]||0)*(row[key]?.cases||0)),0)/n:null;
}
function methodBlock(d,publicData) {
    const more=node('details');more.append(node('summary','How these chances were checked'));
    const desc=node('p',d.shotOnly?'Shot charts give a make rate among recorded attempts. Add every possession with a game ID and possession ID to measure how often a play led to a basket.':'Every complete possession counts toward the basket rate, including turnovers and possessions with only free throws. Points per possession includes free throws when the final points are available.');
    more.append(desc,node('p','Players qualify after '+d.min+' attempts. The estimate combines their makes with '+d.prior+' attempts at the other shooters’ average for the same situation. When there are no other shooters, it uses the player’s observed rate. The ranges describe uncertainty in the observed make rate.'));
    if(publicData){
        const years=publicData.validation;
        const rows=[];
        for(const [key,name] of [['turn','Will the team make a basket?'],['shooter','Will the first shooter score?'],['shooterWithShotType','Will she score on this type of shot?']]){
            const model=scoreAverage(years,key,'model'),bl=scoreAverage(years,key,'baseline');
            if(model==null||bl==null)continue;
            rows.push([name,num.format(years.reduce((s,r)=>s+(r[key]?.cases||0),0)),model.toFixed(5),bl.toFixed(5)]);
        }
        more.append(node('p','Each forecast for '+seriesName(years[0].year,years.at(-1).year)+' used only the previous '+publicData.lookback+' seasons. The first check compares team and start information with the overall league rate. The shooter checks compare player history with other shooters in the same situation. Smaller prediction error is better.'),
            makeTable('Forecasts tested on later seasons',['Question','Cases','Brier score','Baseline'],rows),
            node('p','The play log records how the team gained the ball and which shot came next. Coaches can use these patterns to pick film clips. Proving which pass was best would also require the position of each available player and defender.'));
    }else more.append(node('p','Private results use records in this tab. A fair test for a team would make predictions from its earlier games and score them on later games.'));
    return more;
}
export function createCoach(root){
    const details=node('details'),summary=node('summary','Which shots follow a play?');
    details.id='coach-details';details.append(summary);
    const intro=node('p'),fields=node('div',null,'fields');
    const [teamLabel,team]=select('Offense','coach-team'),[startLabel,start]=select('How the team got the ball','coach-start'),[kindLabel,kind]=select('Shot for the player comparison','coach-kind');
    fields.append(teamLabel,startLabel,kindLabel);
    const content=node('div');content.id='coach-results';content.setAttribute('aria-live','polite');
    details.append(intro,fields,content);root.append(details);
    let context=null,data=null,request=null,epoch=0,priorTeam=null,scopeKey=null,chosen=null;
    function publicOrPrivate(){
        return context?.feed==='private';
    }
    function teamOptions(meta){
        const userSelection=String(context.teamName||'');
        let candidate=team.value;
        if(scopeKey!==context.feed || priorTeam!==userSelection){
            const normalize=s=>s.toLowerCase().replace(/\s*\(.*\)\s*/g,'').trim();
            const sourceNames=userSelection.toLowerCase().split(' / ').map(normalize);
            const matches=userSelection?[...meta.teams].filter(([,v])=>v===userSelection):[];
            if(!matches.length && userSelection)matches.push(...[...meta.teams].filter(([,v])=>v.split(' / ').some(n=>sourceNames.includes(normalize(n)))));
            candidate=matches.length===1?matches[0][0]:'';
        }
        choices(team,[['',publicOrPrivate()?'All teams in file':'Whole league'],...orderPairs(meta.teams)],candidate);
        priorTeam=userSelection;scopeKey=context.feed;
    }
    function repaint(setTeams=false) {
        if(!context || !details.open || (!publicOrPrivate()&&!data))return;
        const priv=publicOrPrivate(),meta=priv?privateMeta(context):publicMeta(data,context);
        fields.hidden=false;
        if(setTeams)teamOptions(meta);
        startLabel.firstChild.textContent=priv?(meta.hasComplete?'Play call':'Shot tag'):'Start of possession';
        const startChoices=priv?privateCalls(meta,team.value):meta.starts;
        choices(start,startChoices,scopeKey==='private'&&chosen!=null?chosen:start.value);
        chosen=start.value;
        const d=priv?readPrivate(meta,team.value,start.value):readPublic(data,context,team.value,start.value);
        const kindChoices=[['','Any field goal attempt'],...[...d.paths].filter(([k,s])=>k!==noShot&&s.n).map(([k])=>[k,k])];
        choices(kind,kindChoices);
        const range=seriesName(context.from,context.to);
        const phase={'both':'regular season and playoffs','regular':'regular season','playoffs':'playoffs','allfile':'all selected games','practice':'practice','unknown':'unclassified games'}[context.phase]||'selected games';
        intro.textContent=priv?'From your team files · '+range+' · '+phase+(context.stars?' with All Star games':''):
            'WNBA Stats possession records · '+range+' · '+phase+(context.stars?' · All Star games have no possession study':'');
        content.replaceChildren();
        if(!d.total.n){
            content.append(node('p',priv?'No matching plays or shots in these team files.':'No complete possessions for this team and period.'));return;
        }
        const total=d.total, strip=node('div',null,'ws-totals coach-totals');strip.id='coach-summary';
        const mainLabel=d.shotOnly?'Shots made':'Possessions with a basket';
        addCard(strip,mainLabel,pct(total.baskets,total.n),num.format(total.baskets)+' of '+num.format(total.n));
        if(!d.shotOnly) {
            const shots=total.n-(d.paths.get(noShot)?.n||0);
            addCard(strip,'Got a shot off',pct(shots,total.n),num.format(shots)+' possessions');
            if(total.knownPoints===total.n)addCard(strip,'Points per possession',(total.points/total.n).toFixed(2),num.format(total.points)+' total points');
        }
        content.append(strip);
        if(d.shotOnly)content.append(node('p','These files record shots. Counting the chances that ended before a shot requires a complete possession log.','caption'));
        else if(priv&&meta.excluded)content.append(node('p','Possession rates use the files marked complete.','caption'));
        const paths=[...d.paths].filter(([k,b])=>k!==noShot&&b.n).sort((a,b)=>b[1].n-a[1].n);
        const qualified=paths.filter(([,b])=>b.n>=d.min).sort((a,b)=>b[1].baskets/b[1].n-a[1].baskets/a[1].n||b[1].n-a[1].n);
        if(qualified.length>=2){
            const [first,second]=qualified;
            const shot=name=>({'Layup, dunk or tip':'a layup, dunk or tip','Other two':'another two point shot','Three':'a three'}[name]||name.toLowerCase());
            const sentence=d.shotOnly
                ? first[0]+' had the highest make rate in this selection ('+pct(first[1].made,first[1].n)+' of '+num.format(first[1].n)+').'
                : 'When the first shot was '+shot(first[0])+', the team made a basket before the possession ended '+pct(first[1].baskets,first[1].n)+' of the time. With '+shot(second[0])+', it was '+pct(second[1].baskets,second[1].n)+'.';
            content.append(node('p',sentence,'coach-finding'));
        }
        if(paths.length){
            const pathRows=paths.map(([k,b])=>[k,num.format(b.n),pct(b.made,b.n),b.knownFirst===b.n?(b.firstPoints/b.n).toFixed(2):'—',...(!d.shotOnly?[pct(b.baskets,b.n)]:[])]);
            if(!d.shotOnly&&d.paths.get(noShot)?.n)pathRows.push(['Ended without a shot',num.format(d.paths.get(noShot).n),'—','—','0%']);
            const detail=node('details');detail.append(node('summary','Compare the shots reached'),makeTable(d.shotOnly?'Shots recorded':'First shot the team reached',['Shot','Times','Shot went in','Points per shot',...(!d.shotOnly?['Basket by end of possession']:[])],pathRows));
            content.append(detail);
        }
        if(d.actions.size) {
            const eligible=[...d.actions].filter(([,b])=>b.n>=d.min).sort((a,b)=>b[1].baskets/b[1].n-a[1].baskets/a[1].n);
            if(eligible.length)content.append(makeTable('First recorded action before the shot',['Action','Possessions','Made a basket later'],eligible.map(([s,b])=>[s,num.format(b.n),pct(b.baskets,b.n)])));
        }
        const top=ranks(d,kind.value);
        if(top.length){
            const what=d.shotOnly?'takes the shot':'takes the first shot';
            content.append(makeTable('Who finished most often when she took the shot?',['Shooter','Estimated chance','Made / attempts'],
                top.map(p=>[p.label,rate(p.score),num.format(p.m)+' / '+num.format(p.n)])));
            content.append(node('p','These chances apply when the player '+what+(kind.value?' ('+kind.value.toLowerCase()+')':'')+'.','caption'));
            const stats=node('details');stats.append(node('summary','Player sample ranges'),makeTable('95% ranges for observed makes',['Player','Observed rate','Range'],top.map(p=>[p.label,pct(p.m,p.n),wilson(p.m,p.n)])));content.append(stats);
        }else content.append(node('p','No shooter reached '+d.min+' matching attempts. Widen the dates or choose all shot types to see more attempts.'));
        content.append(methodBlock(d,priv?null:data));
    }
    async function render(){
        const token=++epoch;
        if(!details.open||!context)return;
        const priv=publicOrPrivate();
        if(!priv&&!data){
            fields.hidden=true;intro.textContent='';content.replaceChildren(node('p','Loading WNBA possession records…'));
            try {
                if(!request)request=readPack(new URL('./data/coach.json.gz',import.meta.url).href).catch(e=>{request=null;throw e;});
                const out=await request;if(out.schema!==1)throw new Error('Unknown play data version');data=out;
            }catch(e){
                if(token===epoch && !publicOrPrivate()){const retry=node('button','Try again');retry.type='button';retry.onclick=render;content.replaceChildren(node('p','The possession data could not load.'),retry);}
                return;
            }
        }
        if(token!==epoch)return;
        repaint(true);
    }
    details.addEventListener('toggle',render);
    team.addEventListener('change',()=>{chosen=null;repaint();});
    start.addEventListener('change',()=>{chosen=start.value;repaint();});
    kind.addEventListener('change',()=>repaint());
    return {update(next){
        const changed=context?.feed!==next.feed || (next.feed==='private' && !next.privatePacks?.length);
        context=next;
        if(changed){chosen=null;scopeKey=null;priorTeam=null;team.replaceChildren();start.replaceChildren();kind.replaceChildren();intro.textContent='';content.replaceChildren();fields.hidden=true;}
        render();
    }};
}
