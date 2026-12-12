import { matchupScout } from './matchup-scout.js?v=6';
import { paintCourt } from './drawing.js?v=8';

const section = document.getElementById('matchup-scout');
const season = document.getElementById('scout-year');
let index;

async function read(name) {
    const response = await fetch(new URL('data/' + name + '.json?scout=2', import.meta.url));
    if (!response.ok) throw new Error('Could not load ' + name);
    const data = await response.json();
    if (index && data.manifestSha256 !== index.manifestSha256) throw new Error('Different shot data versions');
    return data;
}

function paintArea(canvas, year, zone) {
    const rule = index.court.eras.find(era => era.first_season <= year && year <= era.last_season);
    const css = getComputedStyle(document.documentElement);
    const palette = Object.fromEntries(['ink','muted','line','deep','accent','court','court-alt','court-line',
        'historic-line','earliest-line','colour-min','colour-mid','colour-max','surface']
        .map(name => [name, css.getPropertyValue('--' + name).trim()]));
    paintCourt(canvas,index.court,index.grid,[rule],palette,[],null,null,'share',1,0,
        {zone,rule,fill:palette.accent});
}

async function start() {
    const retry = section.querySelector('.scout-retry');
    retry.hidden = true;
    try {
        index = await read('index');
    } catch {
        section.querySelector('.scout-status').textContent = 'The season list could not load.';
        retry.hidden = false;
        retry.addEventListener('click',start,{once:true});
        return;
    }
    const years = index.seasons.filter(year => year >= 2011 && year <= 2026).reverse();
    season.replaceChildren(...years.map(year => new Option(String(year),String(year))));
    const requested = Number(new URLSearchParams(location.search).get('season'));
    if (years.includes(requested)) season.value = String(requested);
    matchupScout(section,year => read('matchup-scout-' + year),paintArea,() => read('scout-replay'));
}

start();
