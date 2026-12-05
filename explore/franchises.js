// These exports preserve the source shot counts while following franchises through moves.
const originalPortland=1611661327, expansionPortland=132052;
const cityNames={Charlotte:'Charlotte Sting',Cleveland:'Cleveland Rockers',Houston:'Houston Comets',
    'Los Angeles':'Los Angeles Sparks',Indiana:'Indiana Fever',Miami:'Miami Sol',Minnesota:'Minnesota Lynx',
    'New York':'New York Liberty',Phoenix:'Phoenix Mercury',Sacramento:'Sacramento Monarchs',
    Seattle:'Seattle Storm',Washington:'Washington Mystics'};
function idAt(id,year){
    if(id===1611661319 || id===15 && (year==='all' || year===2002))return 17;
    if(id===1611661323 || id===10 && (year==='all' || year===2002))return 18;
    if(year===2002 && id===expansionPortland)return originalPortland;
    return id;
}
function nameAt(id,year,source) {
    if(id===originalPortland)return 'Portland Fire (2000 to 2002)';
    if(id===expansionPortland)return 'Portland Fire (from 2026)';
    if(id===3)return year==='all'?'Detroit Shock / Tulsa Shock / Dallas Wings':year<=2009?'Detroit Shock':year<=2015?'Tulsa Shock':'Dallas Wings';
    if(id===17)return year==='all'?'Utah Starzz / San Antonio Silver Stars / San Antonio Stars / Las Vegas Aces':year<=2002?'Utah Starzz':year<=2013?'San Antonio Silver Stars':year<=2017?'San Antonio Stars':'Las Vegas Aces';
    if(id===18)return year==='all'?'Orlando Miracle / Connecticut Sun':year<=2002?'Orlando Miracle':'Connecticut Sun';
    const names=source.split(' / ').map(n=>cityNames[n]||n);
    return [...new Set(names)].join(' / ');
}
const shotKey=r=>[r[0],r[2],r[3],r[4],r[8]].join('/');
export function franchiseView(pack,year,raw2002) {
    if(pack.prediction)return pack;
    const teams={};
    for(const [id,source] of Object.entries(pack.teams)){
        const key=idAt(+id,year);teams[key]=nameAt(key,year,source);
    }
    const historic=new Map();
    if(raw2002)for(const r of raw2002.rows){
        if(r[1]!==expansionPortland)continue;
        const k=shotKey(r),sum=historic.get(k)||[0,0,0];for(let i=0;i<3;i++)sum[i]+=r[5+i];historic.set(k,sum);
    }
    const rows=[];
    for(const r of pack.rows){
        const key=idAt(r[1],year);
        if(raw2002 && r[1]===expansionPortland && historic.has(shotKey(r))){
            const k=shotKey(r),piece=historic.get(k);
            if(piece.some((n,i)=>n>r[5+i]))throw new Error('Historical Portland counts differ from the pooled file');
            const old=r.slice(),recent=r.slice();old[1]=originalPortland;
            for(let i=0;i<3;i++){old[5+i]=piece[i];recent[5+i]-=piece[i];}
            rows.push(old);if(recent[5])rows.push(recent);historic.delete(k);
        }else if(key!==r[1]){const entry=r.slice();entry[1]=key;rows.push(entry);}
        else rows.push(r);
    }
    if(historic.size)throw new Error('A 2002 Portland shot group is missing from the pooled file');
    return {...pack,rows,teams};
}
