import {prepare,eraFor,geometry,zones,optionsFor,valueOf,selectShots,datedSplit,totals,readPack} from './records.js';
import {createCourt,matchesCourtSelection} from './court.js';
import {setupImporter} from './import.js?v=2';
import {createCoach} from './coach.js';
import {mountPersonnel} from './personnel.js?v=2';

let root=document, atlasScope, deferredShots=false;
const $=id=>root.getElementById(id);
const fmt=new Intl.NumberFormat('en-US');
const percent=(a,n)=>n?(100*a/n).toFixed(1)+'%':'—';
const pps=b=>b.n && !b.missingPoints?(b.points/b.n).toFixed(2):'—';
const label=id=>$(id).selectedOptions[0]?.textContent||'';
const groupedValues=sel=>[...sel.options].map(o=>o.value);
const yearsOf=packs=>[...new Set(packs.map(p=>p.season))].sort((a,b)=>a-b);
const rangeText=yrs=>yrs.length ? yrs.length===1 ? String(yrs[0]) : yrs[0]+' to '+yrs.at(-1) : 'No seasons';
const isPrivate=()=>$('feed').value==='private';
const cache=new Map();
let manifest={},rules,fromLink,currentPacks=[],privatePacks=[],privateInfo={files:0},version=0;
let groups={a:null,b:null},selection=null,selectedZone=null,page=0,court,coach,personnel,importer,optionsStamp='';
const phaseRows=[['both','Regular + playoffs'],['regular','Regular season'],['playoffs','Playoffs']];
function setOptions(id,items,preferred=$(id).value) {
    const el=$(id),fragment=document.createDocumentFragment();
    for(const item of items) {
        const [v,n]=Array.isArray(item)?item:[item,item];
        fragment.append(new Option(String(n),String(v)));
    }
    if(String(preferred).startsWith('unmatched:') && !items.some(item=>item[0]===preferred)) {
        fragment.append(new Option(preferred.slice('unmatched:'.length)+' (no matching records)',preferred));
    }
    el.replaceChildren(fragment);
    if(groupedValues(el).includes(String(preferred)))el.value=String(preferred);
}
function fromThrough(yrs,pair,want) {
    const [f,t]=pair;
    setOptions(f,yrs,want?.[0]??yrs[0]);
    setOptions(t,yrs,want?.[1]??yrs.at(-1));
    if(+$(f).value>+$(t).value) $(t).value=$(f).value;
}
function clearFields() {
    $('side').value='off'; $('value').value=''; $('category').value=''; $('quarter').value='';
    $('team').value='';$('player').value='';$('other-team').value='';$('other-player').value='';$('tag').value='';
    $('stars').checked=false;$('infer').checked=false;$('metric').value='share';$('size').value='2';$('minimum').value='1';
    $('comparison').value='peers';$('layout').value='single';$('marks').value='grid';$('court-size').value='half';$('show-unknown').checked=false;
    selection=null;selectedZone=null;page=0;optionsStamp='';
}
function setupScope(want) {
    const key=$('feed').value, priv=isPrivate(), years=priv?yearsOf(privatePacks):manifest[key].map(x=>x.season);
    fromThrough(years,['from','to'],want);fromThrough(years,['ref-from','ref-to'],[years[0],years[0]]);
    const otherPhases=priv?[['allfile','All games in file'],['unknown','Unclassified games'],['practice','Practice']]:[];
    const defaultPhase=priv && privatePacks.length && !privatePacks.some(p=>p.games.some(g=>['regular','playoffs'].includes(g[2])))?'allfile':'both';
    setOptions('phase',[...phaseRows,...otherPhases],defaultPhase);
    $('forget').hidden=!privateInfo.files; $('tag-field').hidden=!priv;
    $('comparison').options[0].textContent=priv?'All teams in this file':'League under the same filters';
    ['from','to','all-years'].forEach(id=>$(id).disabled=!years.length);
    optionsStamp='';
}
async function fetchSeasons(key,from,to) {
    if(key==='private')return privatePacks.filter(p=>p.season>=from&&p.season<=to);
    const entries=manifest[key].filter(s=>s.season>=from&&s.season<=to);
    const out=[];
    // Bound peak memory while decoding a full league history on a phone.
    for(let i=0;i<entries.length;i+=4) {
        const batch=await Promise.all(entries.slice(i,i+4).map(e=>{
            if(!cache.has(e.file)) cache.set(e.file,readPack(new URL('./data/'+e.file,import.meta.url)).then(p=>prepare(p)).catch(err=>{cache.delete(e.file);throw err;}));
            return cache.get(e.file);
        }));
        out.push(...batch);
    }
    return out;
}
function filters() {
    return {team:$('team').value,player:$('player').value,side:$('side').value,phase:$('phase').value,value:$('value').value,
        quarter:$('quarter').value,category:$('category').value,tag:$('tag').value,stars:$('stars').checked,infer:$('infer').checked};
}
function safeText(el,tag,content) {
    const node=document.createElement(tag);node.textContent=content;el.append(node);return node;
}
function chooseLists(packs) {
    const sig=[versionForPacks(packs),$('side').value,$('team').value,$('other-team').value,$('comparison').value].join('|');
    if(sig===optionsStamp)return;
    const team=$('team').value,other=$('other-team').value,side=$('side').value;
    const pick=optionsFor(packs,{team,side});
    setOptions('team',[['','Whole league'],...pick.teams],team);
    if(isPrivate())$('team').options[0].textContent='All teams in file';
    setOptions('other-team',[['','All teams'],...pick.teams],other);
    setOptions('player',[['','All players'],...pick.players]);
    const otherOpts=team===other?pick:optionsFor(packs,{team:other,side});
    setOptions('other-player',[['','All players'],...otherOpts.players]);
    setOptions('quarter',[['','All periods'],...pick.quarters.map(n=>[n,n<5?'Quarter '+n:'Overtime '+(n-4)])]);
    setOptions('category',[['','All shots'],...pick.families.map(n=>['family:'+n,n]),...pick.categories.map(n=>['raw:'+n,'Recorded as '+n])]);
    setOptions('tag',[['','All tags'],...pick.tags]);
    optionsStamp=sig;
}
function versionForPacks(packs) {return [$('feed').value,packs.map(p=>p.season).join(','),privateInfo.files].join('/');}
function selectionName(team,player) {
    const names=[];
    if($(team).value)names.push(label(team));
    if($(player).value)names.push(label(player));
    return names.join(' · ') || (isPrivate()?'All teams in file':'Whole league');
}
function group(text,shots,packs) {return {label:text,shots,years:yearsOf(packs)};}
function draw() {
    if(!groups.a)return;
    const infer=$('infer').checked;
    court.update({a:groups.a,b:groups.b,layout:$('layout').value,metric:$('metric').value,marks:$('marks').value,
        size:+$('size').value,minimum:Math.max(1,+$('minimum').value||1),full:$('court-size').value==='full',showUnknown:$('show-unknown').checked,
        shotValue:(p,r)=>valueOf(p,r,infer),highlight:selectedZone==null?null:(p,r)=>geometry(r,p.era).zone===selectedZone});
}
function showTotals(a,b) {
    const panel=$('totals');panel.replaceChildren();
    for(const [name,value] of [['Attempts',fmt.format(a.total.n)],['Made',fmt.format(a.total.m)],['Make rate',percent(a.total.m,a.total.n)],
        ['Points',a.total.missingPoints?'—':fmt.format(a.total.points)],['Twos made',percent(a.total.m2,a.total.two)],['Threes made',percent(a.total.m3,a.total.three)],
        ['Share from three',a.total.unknown?'—':percent(a.total.three,a.total.n)]]) {
        const div=safeText(panel,'div','');safeText(div,'span',name);safeText(div,'strong',value);
    }
    const body=$('zones').tBodies[0];body.replaceChildren();
    $('bench-label').textContent=$('comparison').value==='peers'?(isPrivate()?'File FG%':'League FG%'):'Other FG%';
    for(const [index,z] of a.byZone.entries()){
        const cmp=b.byZone[index];
        if(index===8&&!z.n&&!cmp.n)continue;
        const tr=body.insertRow(),cell=document.createElement('th');cell.scope='row';tr.append(cell);
        const button=safeText(cell,'button',zones[index]);button.type='button';button.setAttribute('aria-pressed',String(selectedZone===index));
        button.addEventListener('click',()=>{selectedZone=selectedZone===index?null:index;selection=null;page=0;court.clear();draw();showTotals(a,b);renderLog();});
        for(const val of [fmt.format(z.n),percent(z.n,a.total.n),percent(z.m,z.n),pps(z),percent(cmp.m,cmp.n)])tr.insertCell().textContent=val;
    }
    const ranked=a.byZone.slice(0,7).map((x,i)=>({x,i})).filter(v=>v.x.n).sort((m,n)=>n.x.n-m.x.n);
    $('finding').textContent=ranked.length?zones[ranked[0].i]+' drew the most shots':'No mapped shots in this selection';
    const row=ranked[0];
    if(row) $('finding').title=fmt.format(row.x.n)+' attempts · '+percent(row.x.n,a.total.n)+' of all attempts';
}
function renderLog() {
    const body=$('shot-rows');body.replaceChildren();
    const selected=groups[selection?.cohort||'a'];if(!selected)return;
    const filtered=selection||selectedZone!=null;
    $('clear-spot').hidden=!filtered;
    if(!$('log').open)return;
    const refs=filtered?selected.shots.filter(ref=>selection?matchesCourtSelection(ref,selection):geometry(ref[1],ref[0].era).zone===selectedZone):selected.shots;
    page=Math.max(0,Math.min(page,Math.ceil(refs.length/25)-1));
    $('log-context').textContent=selected.label+' · '+fmt.format(refs.length)+' attempts'+(selectedZone==null?'':' · '+zones[selectedZone]);
    $('previous').disabled=page===0;$('next').disabled=(page+1)*25>=refs.length;$('page-count').textContent=refs.length?'Page '+(page+1)+' of '+fmt.format(Math.ceil(refs.length/25)):'0 shots';
    for(const [p,r] of refs.slice(page*25,(page+1)*25)) {
        const g=p.games[r[0]],tr=body.insertRow();
        for(const val of [g[1]||g[0]||'Unspecified',p.playerKeys[r[2]][1],r[3]||'—',p.categories[r[7]],r[6]?'Made':'Missed'])tr.insertCell().textContent=val;
        const cell=tr.insertCell();let film;
        try{if(r[11])film=new URL(r[11]);}catch{}
        if(film?.protocol==='https:'&&!film.username&&!film.password){const a=safeText(cell,'a','View clip');a.href=film.href;a.target='_blank';a.rel='noopener noreferrer';}
        else cell.textContent='—';
    }
}
function toggleFields(kind) {
    root.querySelectorAll('.ref-field').forEach(e=>e.hidden=kind!=='years');
    root.querySelectorAll('.other-field').forEach(e=>e.hidden=kind!=='people');
}
function selectedPhaseLabel() {
    return label('phase')+($('stars').checked?' + All Star':'');
}
function updatePersonnel() {
    const publicView=['impact','rookies'].includes($('workspace').dataset.view);
    const scope=isPrivate() && publicView && atlasScope
        ? Object.fromEntries(atlasScope)
        : {from:+$('from').value,to:+$('to').value,phase:$('phase').value};
    $('personnel').hidden=isPrivate() && !publicView;
    if(!$('personnel').hidden) personnel.update(scope);
}
async function update() {
    const token=++version,feed=$('feed').value,from=+$('from').value,to=+$('to').value,compare=$('comparison').value;
    $('workspace').dataset.feed=feed;
    if(!isPrivate() && ['impact','rookies'].includes($('workspace').dataset.view)) {
        deferredShots=true;
        $('results').removeAttribute('aria-busy');
        updatePersonnel();
        return;
    }
    deferredShots=false;
    toggleFields(compare);
    if(isPrivate()&&!privatePacks.length){
        groups={a:null,b:null};currentPacks=[];selection=null;selectedZone=null;
        for(const id of ['team','player','other-team','other-player','quarter','category','tag','totals','scope-note','comparison-note','shot-rows','log-context','page-count']) $(id).replaceChildren();
        $('zones').tBodies[0].replaceChildren();
        court.update({a:{label:'My team data',shots:[],years:[]},layout:'single',metric:'share',size:2});
        $('results').hidden=true;$('results').removeAttribute('aria-busy');
        $('status').textContent='Open a team file to explore its shots.';
        coach.update({feed:'private',from,to,phase:'allfile',privatePacks:[]});updatePersonnel();return;
    }
    $('status').textContent='Loading shots…';$('results').setAttribute('aria-busy','true');
    try {
        const [packs,refPacks]=await Promise.all([fetchSeasons(feed,from,to),compare==='years'?fetchSeasons(feed,+$('ref-from').value,+$('ref-to').value):Promise.resolve([])]);
        if(token!==version)return;
        for(const p of [...packs,...refPacks]) p.era=eraFor(rules,p.season);
        currentPacks=packs;chooseLists(packs);
        if(fromLink && !isPrivate()) {
            const match=(id,name)=>{
                if(!name)return;
                const normal=s=>s.trim().toLowerCase();
                const names=new Set(name.split(' / ').map(normal));
                const select=$(id);
                const found=[...select.options].find(o=>o.textContent.split(' / ').some(part=>names.has(normal(part))));
                if(found) select.value=found.value;
                else {
                    const missing='unmatched:'+name;
                    select.add(new Option(name+' (no matching records)',missing));
                    select.value=missing;
                }
            };
            match('team',fromLink.get('teamName'));
            if(fromLink.has('teamName'))chooseLists(packs);
            match('player',fromLink.get('playerName'));
            const category=fromLink.get('category');
            if(category) {
                const family=({'Hook shot':'Hook','Other field goal':'Other shot','Tip shot':'Tip or putback'})[category]||category;
                const value='family:'+family;
                if(!groupedValues($('category')).includes(value)) $('category').add(new Option(family,value));
                $('category').value=value;
            }
            fromLink=null;
        }
        const f=filters(),name=selectionName('team','player'),year=rangeText(yearsOf(packs));
        const offDef=f.side==='def'&&f.team?' allowed':'';
        let a,b,note;
        if(compare==='recent'){
            const d=datedSplit(packs,f);
            a=group(name+offDef+' · latest '+Math.min(10,d.n)+' games',selectShots(packs,f,d.recent),packs);
            b=group(name+offDef+' · earlier games',selectShots(packs,f,d.earlier),packs);
            note=fmt.format(d.n)+' dated games with attempts for this selection. '+(d.undated?'Games without dates are outside this comparison. ':'')+(d.n<=10?'An earlier group needs more than 10 dated games.':'');
        }else{
            a=group(name+offDef+' · '+year,selectShots(packs,f),packs);
            if(compare==='years'){
                b=group(name+offDef+' · '+rangeText(yearsOf(refPacks)),selectShots(refPacks,f),refPacks);
            }else if(compare==='people'){
                const other={...f,team:$('other-team').value,player:$('other-player').value};
                b=group(selectionName('other-team','other-player')+' · '+year,other.team===f.team&&other.player===f.player?a.shots:selectShots(packs,other),packs);
            }else {
                b=group((isPrivate()?'All teams in file':'League')+' · '+year,(!f.team&&!f.player)?a.shots:selectShots(packs,{...f,team:'',player:''}),packs);
            }
            note=a.shots===b.shots?'Both selections currently cover the same shots.':a.label+' compared with '+b.label+'.';
        }
        groups={a,b};selection=null;selectedZone=null;page=0;
        const at=totals(a.shots,f.infer),bt=a.shots===b.shots?at:totals(b.shots,f.infer);
        $('results').hidden=false;showTotals(at,bt);
        $('comparison-note').textContent=note;
        const unknown=at.total.unknown,unlocated=at.byZone[7].n;
        $('scope-note').textContent=[label('feed'),a.label,selectedPhaseLabel(),fmt.format(unlocated)+' without a location',
            unknown?fmt.format(unknown)+' with unknown two or three point value':'',
            f.infer?'Line estimates exclude shots within about nine inches of the line.':'',
            f.side==='def'?'Shows the opposing shooters faced by this team.':''].filter(Boolean).join(' · ');
        $('status').textContent=at.total.n?'':'No shots match these filters.';
        $('results').removeAttribute('aria-busy');draw();renderLog();
        coach.update({feed,from,to,phase:f.phase,teamName:f.team?label('team'):'',privatePacks:isPrivate()?packs:[],stars:f.stars});
        updatePersonnel();
    }catch(e){if(token===version){$('status').textContent='Shots could not load. '+e.message;$('results').hidden=true;$('results').removeAttribute('aria-busy');} console.error(e);}
}
function resetFeed(want) {clearFields();setupScope(want);update();}
export async function mountWorkspace(container=document,params=new URLSearchParams(location.search),initialView=null) {
    root=container;
    fromLink=params;
    if(initialView) atlasScope=params;
    $('filters').addEventListener('submit',e=>e.preventDefault());
    [manifest,rules]=await Promise.all([readPack(new URL('./data/index.json',import.meta.url)),readPack(new URL('../research/public_atlas/court_rules.json',import.meta.url))]);
    court=createCourt({rules,root,onSelect:s=>{selection=s;selectedZone=null;page=0;renderLog();}});
    coach=createCoach($('coach'));
    personnel=mountPersonnel($('personnel'));
    importer=setupImporter({root,onChange:(packs,info)=>{
        privatePacks=packs.map(p=>prepare(p,true));privateInfo=info;
        if(packs.length||isPrivate())$('feed').value='private';
        resetFeed();
    }});
    $('feed').value=['espn','wnba'].includes(fromLink.get('feed'))?fromLink.get('feed'):'wnba';
    if(initialView==='files') $('feed').value='private';
    const yearParams=fromLink.has('from')&&fromLink.has('to')?[fromLink.get('from'),fromLink.get('to')]:null;
    setupScope(yearParams);
    if(groupedValues($('phase')).includes(fromLink.get('phase')))$('phase').value=fromLink.get('phase');
    if(fromLink.get('side')==='def')$('side').value='def';
    $('feed').addEventListener('change',()=>{resetFeed();if(isPrivate()&&!privatePacks.length)importer.open();});
    $('all-years').addEventListener('click',()=>{const y=groupedValues($('from'));$('from').value=y[0];$('to').value=y.at(-1);update();});
    $('clear').addEventListener('click',()=>resetFeed());
    for(const [i,j] of [['from','to'],['ref-from','ref-to']])for(const id of [i,j]) $(id).addEventListener('change',()=>{
        if(+$(i).value>+$(j).value)$(id===i?j:i).value=$(id).value;
        update();
    });
    for(const id of ['phase','side','team','other-team','player','other-player','value','category','quarter','tag','stars','infer','comparison'])$(id).addEventListener('change',()=>{
        if(id==='team')$('player').value='';if(id==='other-team')$('other-player').value='';
        if(id==='comparison' && $('comparison').value==='people' && $('layout').value==='single'){
            $('layout').value='side';
            const candidates=groupedValues($('team')).filter(Boolean);
            if(!$('team').value)$('team').value=candidates[0]||'';
            if(!$('other-team').value || $('other-team').value===$('team').value)$('other-team').value=candidates.find(x=>x!==$('team').value)||'';
            $('other-player').value='';
        }
        update();
    });
    for(const id of ['metric','size','minimum','marks','court-size','show-unknown','layout'])$(id).addEventListener('change',()=>{
        if(id==='metric' && $('metric').value==='diff')$('layout').value='overlay';
        if(id==='layout' && $('layout').value!=='overlay' && $('metric').value==='diff')$('metric').value='fg';
        if(id==='size') {selection=null;page=0;court.clear();}
        draw();renderLog();
    });
    $('log').addEventListener('toggle',renderLog);
    $('clear-spot').addEventListener('click',()=>{selection=null;selectedZone=null;page=0;court.clear();draw();update();});
    $('previous').onclick=()=>{page--;renderLog();};$('next').onclick=()=>{page++;renderLog();};
    const controls = {
        applyScope(params) {
            atlasScope=params;
            if(isPrivate() || !$('importer').hidden) {
                updatePersonnel();
                return;
            }
            fromLink=params;
            $('feed').value=params.get('feed');
            $('team').value=''; $('player').value=''; $('category').value='';
            setupScope([params.get('from'),params.get('to')]);
            $('phase').value=params.get('phase'); $('side').value=params.get('side');
            return update();
        },
        show(view) {
            $('workspace').dataset.view=view;
            $('coach-details').open=view==='plays';
            updatePersonnel();
            const panels=$('personnel').querySelectorAll(':scope > details');
            panels[0].open=view==='impact';
            panels[1].open=view==='rookies';
            if(view==='files') {
                if(!isPrivate()) {
                    $('feed').value='private';
                    resetFeed();
                }
                importer.open();
            }
            else {
                $('importer').hidden=true;
                if(isPrivate() && !privatePacks.length && atlasScope) {
                    $('feed').value=atlasScope.get('feed');
                    controls.applyScope(atlasScope);
                }
            }
            if(deferredShots && ['compare','plays'].includes(view)) void update();
            else if(view==='compare') draw();
        }
    };
    if(initialView) controls.show(initialView);
    void update();
    return controls;
}
if(document.querySelector('main#workspace')) mountWorkspace().catch(e=>{$('status').textContent='The workspace could not open. '+e.message;console.error(e);});
