const franchiseNames = [
    [/ace[s]?$|starzz|silver stars|san antonio|utah|^(uta|sas|san|lva|lv)$/i, 'vegas', [[1997,'Utah Starzz'],[2003,'San Antonio Silver Stars'],[2014,'San Antonio Stars'],[2018,'Las Vegas Aces']]],
    [/shock|wings|^(det|tul|dal|detroit|tulsa|dallas)$/i, 'dallas', [[1998,'Detroit Shock'],[2010,'Tulsa Shock'],[2016,'Dallas Wings']]],
    [/miracle|connecticut|^sun$|^(orl|con|conn|ct|orlando)$/i, 'connecticut', [[1999,'Orlando Miracle'],[2003,'Connecticut Sun']]]
];
const teams = [
    ['Atlanta Dream','ATL'],['Charlotte Sting','CHA'],['Chicago Sky','CHI'],['Cleveland Rockers','CLE'],
    ['Golden State Valkyries','GSV','GS'],['Houston Comets','HOU'],['Indiana Fever','IND'],['Los Angeles Sparks','LAS','LA'],
    ['Miami Sol','MIA'],['Minnesota Lynx','MIN'],['New York Liberty','NYL','NY'],['Phoenix Mercury','PHX','PHO'],
    ['Sacramento Monarchs','SAC'],['Seattle Storm','SEA'],['Toronto Tempo','TOR'],['Washington Mystics','WAS','WSH']
];
export function teamAt(pack, index) {
    const [id, name] = pack.teams[index] || ['', 'Unknown team'];
    if (pack.private) return [String(id),name];
    if (/portland|^fire$|^por$/i.test(name)) {
        const original = pack.season < 2026;
        return [original ? 'franchise:original-portland' : 'franchise:new-portland', original ? 'Portland Fire (2000 to 2002)' : 'Portland Fire (from 2026)'];
    }
    for (const [rx,key,history] of franchiseNames) {
        if (rx.test(name)) return ['franchise:'+key, (history.filter(([s])=>s<=pack.season).at(-1)||history[0])[1]];
    }
    for (const [full,...abbreviations] of teams) {
        const words=full.toLowerCase().split(' '), nickname=words.pop(), city=words.join(' ');
        if ([full.toLowerCase(),nickname,city].includes(name.toLowerCase()) || abbreviations.includes(name.toUpperCase())) return ['franchise:'+full,full];
    }
    return [String(id),name];
}
export function prepare(pack, privateFeed=false) {
    if (pack.teamKeys) return pack;
    pack.private=privateFeed;
    pack.teamKeys=pack.teams.map((t,i)=>teamAt(pack,i));
    pack.playerKeys=pack.players.map(([id,name])=>[String(id),name||'Unknown shooter']);
    pack.families=pack.categories.map(name=>{
        const c=name.toLowerCase().replace(/[^a-z0-9]/g,'');
        if (/dunk/.test(c)) return 'Dunk';
        if (/layup|fingerroll/.test(c)) return 'Layup';
        if (/hook/.test(c)) return 'Hook';
        if (/float|runner/.test(c)) return 'Floater or runner';
        if (/tip|putback/.test(c)) return 'Tip or putback';
        if (/jump|pullup|fadeaway|stepback|threepoint|3pt/.test(c)) return 'Jump shot';
        return 'Other shot';
    });
    return pack;
}
export function eraFor(rules,year) {
    return rules.eras.find(e=>year>=e.first_season && year<=e.last_season);
}
export function geometry(row,era) {
    const x=row[8],y=row[9];
    if (x==null||y==null||!Number.isFinite(x)||!Number.isFinite(y)) return {zone:7,value:0,near:true};
    if (!era) return {zone:y>41.75?6:8,value:0,near:true};
    const r=Math.hypot(x,y),join=Math.sqrt(Math.max(0,era.arc_radius**2-era.corner_distance**2));
    const corner=y<=join,delta=corner ? Math.abs(x)-era.corner_distance : r-era.arc_radius;
    const zone=y>41.75?6:delta>0?(corner?(x<0?3:4):5):r<4?0:r<10?1:2;
    return {zone,value:delta>0?3:2,near:Math.abs(delta)<=Math.SQRT1_2 || (!!era.arc_only && y<0)};
}
export const zones=['At the rim','Short twos','Midrange','Left corner three','Right corner three','Above the break','Other half','Unknown location','Court rules unavailable'];
export function phaseOK(actual,phase,stars) {
    if (actual==='allstar') return stars;
    if (phase==='allfile') return true;
    return phase==='both' ? ['regular','playoffs'].includes(actual) : actual===phase;
}
function against(pack,row) {
    if (Number.isInteger(row[13]) && row[13]>=0) return row[13];
    const sides=pack.games[row[0]][3] || [];
    return sides.length===2 && sides.includes(row[1]) ? sides.find(id=>id!==row[1]) : -1;
}
export function clubKey(pack,row,side) {
    const i = side==='def' ? against(pack,row) : row[1];
    return pack.teamKeys[i]?.[0] ?? '';
}
export function valueOf(pack,row,infer) {
    if (row[5]===2||row[5]===3) return row[5];
    if (!infer) return 0;
    const g=geometry(row,pack.era);
    return g.near ? 0 : g.value;
}
export function optionsFor(packs,{team='',side='off'}={}) {
    const teams=new Map(),players=new Map(),categories=new Set(),families=new Set(),tags=new Set(),quarters=new Set();
    for (const p of packs) {
        for (const [key,label] of p.teamKeys) {
            if (!teams.has(key)) teams.set(key,new Set());
            teams.get(key).add(label);
        }
        for (const c of p.categories) categories.add(c);
        for (const c of p.families) families.add(c);
        if (!team) for (const [id,name] of p.playerKeys) players.set(id,name);
        for(const r of p.rows) {
            if (team && clubKey(p,r,side)!==team) continue;
            if (team) players.set(...p.playerKeys[r[2]]);
            for(const tag of r[10]||[]) tags.add(tag);
            if(r[3]>0) quarters.add(r[3]);
        }
    }
    const sorted=m=>[...m].sort((a,b)=>a[1].localeCompare(b[1]));
    return {teams:sorted([...teams].map(([id,names])=>[id,[...names].join(' / ')])),players:sorted(players), categories:[...categories].sort(),families:[...families].sort(),tags:[...tags].sort(),quarters:[...quarters].sort((a,b)=>a-b)};
}
export function selectShots(packs,f,gameFilter=null) {
    const shots=[];
    for (const p of packs) {
        const games=p.games.map((g,i)=>phaseOK(g[2],f.phase,f.stars) && (!gameFilter||gameFilter(p,i)));
        for (const r of p.rows) {
            if (!games[r[0]] || (f.team && clubKey(p,r,f.side)!==f.team) || (f.player && p.playerKeys[r[2]][0]!==f.player)) continue;
            if (f.value!=='' && String(valueOf(p,r,f.infer))!==f.value) continue;
            if (f.quarter && String(r[3])!==f.quarter) continue;
            if(f.category && (f.category.startsWith('raw:')?'raw:'+p.categories[r[7]]:'family:'+p.families[r[7]])!==f.category) continue;
            if(f.tag && !r[10]?.includes(f.tag)) continue;
            shots.push([p,r]);
        }
    }
    return shots;
}
export function datedSplit(packs,f) {
    const games=new Map();
    const key=(p,i)=>[p.season,p.games[i][1],p.games[i][0]].join('/');
    let undated=false;
    for(const p of packs) {
        const indices=new Set();
        for(const row of p.rows) if ((!f.team||clubKey(p,row,f.side)===f.team)&&(!f.player||p.playerKeys[row[2]][0]===f.player)) indices.add(row[0]);
        for(const i of indices) {
            const g=p.games[i];
            if(!phaseOK(g[2],f.phase,f.stars))continue;
            if(!/^\d{4}-\d{2}-\d{2}/.test(g[1])) {undated=true;continue;}
            games.set(key(p,i),g[1]);
        }
    }
    const ordered=[...games].sort((a,b)=>b[1].localeCompare(a[1]) || b[0].localeCompare(a[0]));
    const last=new Set(ordered.slice(0,10).map(x=>x[0]));
    return {n:games.size,undated,recent:(p,i)=>last.has(key(p,i)),earlier:(p,i)=>games.has(key(p,i))&&!last.has(key(p,i))};
}
export function totals(shots,infer=false) {
    const bucket=()=>({n:0,m:0,points:0,missingPoints:0,two:0,m2:0,three:0,m3:0,unknown:0});
    const total=bucket(),byZone=zones.map(bucket);
    for(const [p,r] of shots) {
        const v=valueOf(p,r,infer),z=geometry(r,p.era).zone;
        for(const b of [total,byZone[z]]) {
            b.n++; b.m+=r[6];
            if(v===2){b.two++;b.m2+=r[6];}else if(v===3){b.three++;b.m3+=r[6];}else b.unknown++;
            if(r[6]&&!v)b.missingPoints++;
            b.points+=v*r[6];
        }
    }
    return {total,byZone};
}
export async function readPack(url) {
    const response=await fetch(url);
    if (!response.ok) throw new Error('Could not open '+url.split('/').pop());
    const bytes=new Uint8Array(await response.arrayBuffer());
    if (bytes[0]===31&&bytes[1]===139) {
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    }
    return JSON.parse(new TextDecoder().decode(bytes));
}
