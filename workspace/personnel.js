import {readPack} from './records.js';

const count = new Intl.NumberFormat('en-US');
const compare = new Intl.Collator('en', {sensitivity:'base'}).compare;
const pct = value => Math.round(value * 100) + '%';
const signed = value => {
    const n = Math.round(value * 10) / 10;
    return (n > 0 ? '+' : '') + n.toFixed(1);
};

function element(tag, text, className) {
    const item = document.createElement(tag);
    if (text != null) item.textContent = text;
    if (className) item.className = className;
    return item;
}

function disclosure(title) {
    const details = element('details');
    details.append(element('summary', title));
    return details;
}

function picker(parent, id, name) {
    const label = element('label', name);
    const select = element('select');
    select.id = id;
    label.append(select);
    parent.append(label);
    return select;
}

function fill(select, items, initial) {
    select.replaceChildren(...items.map(([value,text]) => new Option(text,String(value))));
    select.value = String(initial);
    if (select.selectedIndex === -1 && items.length) select.selectedIndex = 0;
}

function chosenYears(dict, scope) {
    return Object.keys(dict)
        .map(Number)
        .filter(y => y >= (scope.from || -Infinity) && y <= (scope.to || Infinity))
        .sort((a,b) => b-a);
}

function teamFor(row) {
    return row[2] || row[3] || 'Team unavailable';
}

function keyFor(row) {
    return JSON.stringify([row[0],row[11] || teamFor(row)]);
}

function scoresTable(section, headers, rows, caption) {
    const wrap = element('div', null, 'table-scroll');
    const table = element('table');
    table.append(element('caption',caption));
    const heading = table.createTHead().insertRow();
    for (const name of headers) {
        const cell = element('th',name);
        cell.scope = 'col';
        heading.append(cell);
    }
    const body=table.createTBody();
    for (const values of rows) {
        const row=body.insertRow();
        values.forEach((value,index)=>{
            const cell=element(index===0?'th':'td',value);
            if(index===0)cell.scope='row';
            row.append(cell);
        });
    }
    wrap.append(table);
    section.append(wrap);
}

function impactPanel(host, saved) {
    const note=element('p','How much did a player help the scoring margin once the other nine players on the floor are taken into account?');
    const fields=element('div',null,'fields');
    const year=picker(fields,'impact-year','Regular season');
    const team=picker(fields,'impact-team','Team on record');
    const player=picker(fields,'impact-player','Player');
    const result=element('div',null,'personnel-result');
    result.setAttribute('aria-live','polite');
    const more=disclosure('Ratings and method');
    const guide=element('p','wehoop fits regularized adjusted plus minus to WNBA possessions. Zero is an average player. Positive defense means the player’s team allowed fewer points. Players with limited minutes have less evidence behind their ratings.');
    const table=element('div');
    more.append(guide,table);
    let data,scope,entries=[],shown=[];

    function selectYear() {
        entries=data.impact[year.value] || [];
        const teams=[...new Set(entries.map(teamFor))].sort(compare);
        fill(team,[['','All teams'],...teams.map(t=>[t,t])],saved.team);
        selectTeam();
    }
    function selectTeam() {
        shown=entries.filter(r=>!team.value || teamFor(r)===team.value);
        const preferred=shown.find(r=>keyFor(r)===saved.player) ||
            shown.reduce((winner,r)=>!winner || r[5]>winner[5]?r:winner,null);
        const duplicates=new Map();
        shown.forEach(row=>duplicates.set(row[1],1+(duplicates.get(row[1]) || 0)));
        const options=[...shown].sort((a,b)=>compare(a[1],b[1]) || compare(teamFor(a),teamFor(b)))
            .map(row=>[keyFor(row),row[1]+(duplicates.get(row[1])>1?' · '+teamFor(row):'')]);
        fill(player,options,preferred ? keyFor(preferred) : '');
        selectPlayer();
        if(more.open) renderTable();
    }
    function renderTable() {
        table.replaceChildren();
        scoresTable(table,['Player','Team','Minutes','Offense','Defense','Total'],
            [...shown].sort((a,b)=>b[8]-a[8] || b[5]-a[5]).map(row=>
                [row[1],teamFor(row),count.format(Math.round(row[5])),signed(row[6]),signed(row[7]),signed(row[8])]),
            'Estimated points per 100 possessions in '+year.value);
    }
    function selectPlayer() {
        result.replaceChildren();
        const row=shown.find(r=>keyFor(r)===player.value);
        if(!row) {
            result.append(element('p','No players have a rating here.'));
            return;
        }
        const [off,def,net]=row.slice(6,9);
        const delta=Math.abs(net).toFixed(1);
        const words=Number(delta)===0?'was close to the league average':
            'was about '+delta+' points '+(net>0?'better':'worse')+' per 100 possessions than an average player';
        result.append(element('p',row[1]+' '+words+' in wehoop’s model.','personnel-finding'));
        const chart=element('div',null,'personnel-bars');
        chart.setAttribute('role','list');
        chart.setAttribute('aria-label','Estimated points per 100 possessions relative to average');
        const limit=Math.max(1,...[off,def,net].map(Math.abs));
        for(const [name,v] of [['Offense',off],['Defense',def],['Overall',net]]) {
            const line=element('div',null,'personnel-line');line.setAttribute('role','listitem');
            const track=element('span',null,'personnel-track');track.setAttribute('aria-hidden','true');
            const bar=element('i',null,v<0?'below':'above');
            bar.style.width=(50*Math.abs(v)/limit)+'%';
            track.append(bar);
            line.append(element('span',name),track,element('strong',signed(v)));
            chart.append(line);
        }
        const clubs=String(row[3]||'').replace(/[\[\]"']/g,'').split(/[,;|/]/).map(s=>s.trim()).filter(Boolean);
        const affiliation=clubs.length>1?'Played for '+clubs.join(' and '):teamFor(row);
        result.append(chart,element('p',affiliation+' · '+count.format(Math.round(row[5]))+' minutes in '+count.format(row[4])+' games. The rating uses '+count.format(row[9])+' offensive and '+count.format(row[10])+' defensive possessions.','caption'));
    }
    year.onchange=()=>{saved.year=year.value;selectYear();};
    team.onchange=()=>{saved.team=team.value;selectTeam();};
    player.onchange=()=>{saved.player=player.value;selectPlayer();};
    more.ontoggle=()=>{if(more.open)renderTable();};
    return (payload,context)=>{
        data=payload;scope=context;
        const years=chosenYears(data.impact,scope).filter(y=>data.impact[y].length);
        if(!years.length) {
            host.replaceChildren(element('p','The player ratings begin in 2015. Choose a season with published ratings.'));
            return;
        }
        host.replaceChildren(note,fields,result,more);
        fill(year,years.map(y=>[y,y]),years.includes(+saved.year)?saved.year:years[0]);
        selectYear();
    };
}

function draftPanel(host,saved) {
    const note=element('p','How much playing time could a team expect from this pick in her draft year?');
    const fields=element('div',null,'fields');
    const year=picker(fields,'draft-year','Draft year');
    const player=picker(fields,'draft-player','Draft pick');
    const result=element('div',null,'personnel-result');
    result.setAttribute('aria-live','polite');
    const checks=disclosure('How the forecast did on later drafts');
    const checkBody=element('div');
    checks.append(checkBody);
    let data,rows=[];
    function selectYear() {
        rows=data.classes[year.value].rows;
        fill(player,rows.map(r=>[r[0],'Pick '+r[0]+' · '+r[2]]),saved.pick);
        draw();
    }
    function draw() {
        const group=data.classes[year.value],row=rows.find(r=>String(r[0])===player.value);
        result.replaceChildren();checkBody.replaceChildren();
        if(!row){result.append(element('p','No linked picks in this draft.'));return;}
        const [pick,,name,actual,chance,expected,n,hits]=row;
        result.append(element('p','At pick '+pick+', '+name+' had an estimated '+pct(chance)+' chance of playing at least 10 games that regular season.','personnel-finding'));
        const band=pick<=3?0:pick<=7?1:pick<=12?2:pick<=24?3:4;
        result.append(element('p',count.format(hits)+' of '+count.format(n)+' earlier picks in the same draft range ('+data.bands[band]+') played at least 10 games. The estimate also gives some weight to the record of all earlier picks.','caption'));
        const numbers=element('div',null,'ws-totals');
        for(const [label,val] of [['Expected games',expected.toFixed(1)],['Games played',actual==null?'Unavailable':count.format(actual)]]) {
            const cell=element('div');
            cell.append(element('span',label),element('strong',val));numbers.append(cell);
        }
        result.append(numbers);
        if(actual==null)result.append(element('p','The game records for this class do not cover the full regular season.','caption'));
        result.append(element('p','This estimate uses '+group.trainingClasses+' earlier draft classes from '+group.training.join(' to ')+'. Games played means a regular season appearance with recorded playing time.','caption'));
        const validation=data.validation;
        checkBody.append(element('p','Each prediction used only earlier drafts. The comparison gives every pick the same chance based on those earlier drafts.'));
        const missed=Object.entries(data.coverage).filter(([y,s])=>s.complete && +y>=group.training[0] && +y<=group.training[1]).reduce((sum,[,s])=>sum+s.missingIdentity,0);
        if(missed)checkBody.append(element('p',count.format(missed)+' picks in those earlier classes had no usable player identifier and are outside the estimate.','caption'));
        const test=validation.byYear[year.value];
        const tested=validation.years;
        const tests=[[tested[0]+' to '+tested.at(-1),validation],...(test?[[year.value,test]]:[])];
        scoresTable(checkBody,['Test drafts','Picks','Error using pick','Error using all picks','Games off using pick','Games off using all picks'],
            tests.map(([l,s])=>[l,count.format(s.n),s.brier.toFixed(3),s.baselineBrier.toFixed(3),s.gamesMAE.toFixed(1),s.baselineGamesMAE.toFixed(1)]),
            'Predictions checked against games played');
        checkBody.append(element('p','Smaller errors are better. The first two scores measure error in the chance of playing 10 games (Brier score). The last two show the average number of games by which the forecast missed.','caption'));
    }
    year.onchange=()=>{saved.year=year.value;selectYear();};
    player.onchange=()=>{saved.pick=player.value;draw();};
    return (payload,scope)=>{
        data=payload;
        const years=chosenYears(data.classes,scope).filter(y=>data.classes[y].rows.length);
        if(!years.length) {
            host.replaceChildren(element('p','No draft forecast is available in this range. A forecast needs three earlier draft classes with verified game records.'));
            return;
        }
        host.replaceChildren(note,fields,result,checks);
        fill(year,years.map(y=>[y,y]),years.includes(+saved.year)?saved.year:years[0]);
        selectYear();
    };
}

export function mountPersonnel(root) {
    let data,request,revision=0,scope={};
    const panels=[];
    for(const [title,build] of [['Player contribution',impactPanel],['Draft picks and playing time',draftPanel]]) {
        const details=disclosure(title),body=element('div',null,'personnel-body');
        details.append(body);
        const panel={details,body,render:build(body,{})};panels.push(panel);root.append(details);
        details.addEventListener('toggle',()=>{if(details.open)show(panel);});
    }
    async function show(panel) {
        const id=revision;
        if(!['regular','both'].includes(scope.phase)) {
            panel.body.replaceChildren(element('p','These figures cover the WNBA regular season. Select regular season or regular plus playoffs to view them.'));
            return;
        }
        if(!data) {
            panel.body.replaceChildren(element('p','Loading player records…'));
            try {
                if(!request) request=readPack(new URL('./data/personnel.json.gz',import.meta.url)).catch(e=>{request=null;throw e;});
                data=await request;
            } catch {
                if(id!==revision || !panel.details.open)return;
                const retry=element('button','Try again');retry.type='button';retry.onclick=()=>show(panel);
                panel.body.replaceChildren(element('p','The player records could not load.'),retry);
                return;
            }
        }
        if(id===revision && panel.details.open && !root.hidden)panel.render(data,scope);
    }
    return {update(next){
        const same=next.from===scope.from&&next.to===scope.to&&next.phase===scope.phase;
        scope={from:+next.from,to:+next.to,phase:next.phase};
        if(same)return;
        revision++;
        for(const panel of panels)if(panel.details.open)show(panel);
    }};
}
