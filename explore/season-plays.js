const count = new Intl.NumberFormat('en-CA');
const parts = ['rim', 'other_two', 'three', 'free_throw', 'second'];
const source = {rim:'rim_points', other_two:'other_two_points', three:'three_points', free_throw:'free_throw_points', second:'second_points'};
const phases = {all:'Regular season and playoffs', 0:'Regular season', 1:'Playoffs'};

function item(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
}

/** Pool counts before computing any rate. A zero exposure has no estimated rate. */
export function seasonPlaySelection(data, period) {
    if (period.all && period.phase === 'all') return null;
    const selected = period.phase === 'all' ? ['regular','playoffs'] : [period.phase === '1' ? 'playoffs' : 'regular'];
    const groups = new Map();
    const misses = [false,true].map(rebound=>({rebound,misses:0,later_points:0,scored_after:0}));
    let board_n=0, board_points=0, games=0, qualified=0;
    const years = period.years;
    const yearLabel = years.length === 1 ? String(years[0]) : years[0]+' to '+years.at(-1);
    const label = yearLabel+' · '+phases[period.phase];
    for (const year of years) for (const phase of selected) {
        const bundle = data.seasons[year]?.[phase];
        if (!bundle) continue;
        games += bundle.gamesWithMisses; qualified += bundle.qualifiedGames;
        board_n += bundle.boards[0]; board_points += bundle.boards[1];
        bundle.misses.forEach(([n,points,scored],index)=>{
            misses[index].misses+=n; misses[index].later_points+=points; misses[index].scored_after+=scored;
        });
        for (const [start,row] of Object.entries(bundle.starts)) {
            if (!groups.has(start)) groups.set(start,Object.fromEntries(data.startFields.map(k=>[k,0])));
            const totals=groups.get(start);
            row.forEach((value,i)=>{totals[data.startFields[i]]+=value;});
        }
    }
    const starts = [...groups].filter(([,stats])=>stats.possessions>0).map(([start,stats])=>{
        const per100 = x => 100 * x / stats.possessions;
        return {start,possessions:stats.possessions,points:per100(stats.points),noShot:per100(stats.no_shot),
            layups:per100(stats.rim_attempts),layupRate:stats.rim_attempts?stats.rim_makes/stats.rim_attempts:null,
            ...Object.fromEntries(parts.map(p=>[p,per100(stats[source[p]])]))};
    }).sort((a,b)=>b.points-a.points);
    return {label,starts,qualified,miss:{scope:'selected',label,games,seasons:years,flow:misses,board_n,board_points}};
}

export function showSeasonStarts(target, selected, original, historical) {
    if (!selected) { historical(target, original); return; }
    const historyButton=item('button','See all seasons');
    historyButton.type='button';
    historyButton.addEventListener('click',()=>{
        const host=item('div');
        const back=item('button','Back to '+selected.label);
        back.type='button';
        back.onclick=()=>{showSeasonStarts(target,selected,original,historical);target.querySelector('button')?.focus();};
        target.replaceChildren(back,host);historical(host,original);back.focus();
    });
    const context=item('p',selected.label+' · Whole league','caption');
    const rows=selected.starts;
    const steal=rows.find(x=>x.start==='Steal'), basket=rows.find(x=>x.start==='Opponent basket');
    if(!steal || !basket) {
        target.replaceChildren(context,item('p','Too few confirmed possessions for this comparison.'),historyButton);
        return;
    }
    const signed=steal.points-basket.points;
    const lead=item('p','For every 100 possessions, teams scored '+steal.points.toFixed(1)+' points after a steal and '+basket.points.toFixed(1)+' after an opponent basket.');
    const legend=item('p',null,'series-key');
    legend.append(...parts.map((p,i)=>item('span',original.parts[p],'series-'+(i+1))));
    const chart=item('div',null,'start-chart');chart.id='start-chart';
    const max=Math.max(1,...rows.map(row=>row.points));
    for(const row of rows) {
        const line=item('div',null,'start-row');line.dataset.start=row.start;line.dataset.points=row.points;
        const head=item('div',null,'start-head');head.append(item('span',row.start),item('strong',row.points.toFixed(1)+' points'));
        const bar=item('div',null,'start-bar');bar.style.width=(100*row.points/max)+'%';
        bar.setAttribute('role','img');bar.setAttribute('aria-label',row.start+', '+row.points.toFixed(1)+' points per 100 possessions. '+parts.map(p=>original.parts[p]+' '+row[p].toFixed(1)).join(', '));
        parts.forEach((p,i)=>{const piece=item('i',row[p]/max>=.1?row[p].toFixed(0):'','series-'+(i+1));
            piece.style.flexGrow=row[p];piece.title=original.parts[p]+' · '+row[p].toFixed(1)+' per 100 possessions';bar.append(piece);});
        line.append(head,bar);chart.append(line);
    }
    const breakdown=parts.map(p=>[p,steal[p]-basket[p]]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
    const [p,gap]=breakdown[0];
    const caption=item('p',original.parts[p]+' showed the biggest difference. Teams scored '+Math.abs(gap).toFixed(1)+' '+(gap>=0?'more':'fewer')+' points there after a steal per 100 possessions. Across all scoring, they scored '+Math.abs(signed).toFixed(1)+' '+(signed>=0?'more':'fewer')+'.');
    const table=item('table'); table.id='start-table';
    const h=table.createTHead().insertRow();
    for(const label of ['How the team got the ball','Possessions','Points per 100',...parts.map(p=>original.parts[p]),'No shot per 100']){
        const th=item('th',label);th.scope='col';h.append(th);
    }
    const body=table.createTBody();
    for(const row of rows) {
        const tr=body.insertRow(),th=item('th',row.start);th.scope='row';tr.append(th);
        for(const text of [count.format(row.possessions),row.points.toFixed(1),...parts.map(p=>row[p].toFixed(1)),row.noShot.toFixed(1)])tr.insertCell().textContent=text;
    }
    const wrap=item('div',null,'table-scroll');wrap.append(table);
    const detail=item('details');detail.append(item('summary','See every number'),wrap,item('p','Includes possessions ending without a shot. Second chances include all scoring after the first offensive rebound.','caption'));
    target.replaceChildren(context,lead,legend,chart,caption,detail,historyButton);
}
