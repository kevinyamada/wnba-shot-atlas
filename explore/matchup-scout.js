import { scoutReplay } from './scout-replay.js?v=2';
const number = new Intl.NumberFormat('en-CA');
const share = (n, total) => total ? 100 * n / total : 0;
const pct = n => n.toFixed(1) + '%';
const short = name => name.split(' ').at(-1);
const city = name => name.replace(/ (?:Silver )?[^ ]+$/, '') || name;
const locations = [
    {name:'Near the basket', place:'within 4 feet of the basket', shots:'shots near the basket', defend:'protect the basket'},
    {name:'4 to 10 feet', place:'between 4 and 10 feet from the basket', shots:'shots from 4 to 10 feet', defend:'challenge short shots near the basket'},
    {name:'Midrange shots', place:'from midrange, inside the three point line', shots:'midrange shots', defend:'get a hand up on midrange shots'},
    {name:'Corner threes', place:'from the corners beyond the three point line', shots:'corner threes', defend:'stay close to the corner shooters'},
    {name:'Wing and top threes', place:'from beyond the three point line, outside the corners', shots:'threes from the wings and the top', defend:'guard the three point line on the wings and up top'}
];
const questions = [
    'Who gets to the basket, and who helps defend them?',
    'Who creates the short shot, and does the ball handler finish or find a teammate?',
    'Which coverages lead to a midrange attempt, and who takes it?',
    'What draws the corner defender away before the catch?',
    'Do the shooters dribble first or shoot as soon as they catch the ball?'
];
function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
}
function fill(select, teams, wanted, fallback, exclude) {
    const sorted = Object.entries(teams).filter(([id]) => id !== exclude).sort((a,b) => a[1].localeCompare(b[1]));
    select.replaceChildren(...sorted.map(([id,name]) => new Option(name,id)));
    select.value = [wanted, fallback, sorted[0][0]].find(id => sorted.some(([key]) => key === id));
}
function saved() {
    const m = location.hash.match(/^#matchup-scout\/(201[1-9]|202[0-6])\/(\d+)\/(\d+)\/(attack|defend)\/([0-4])(?:\/(\d+))?$/);
    return m && {year:m[1], us:m[2], them:m[3], side:m[4], zone:Number(m[5]), player:m[6]};
}
function shotLine(counts) {
    return counts[0] ? (counts[1] / counts[0]).toFixed(2) + ' points per shot' : 'no attempts';
}

function gamePlan(side, area, zone) {
    const defending = side === 'defend';
    if (Math.max(area.off,area.allowed) <= area.league - 3) {
        return defending ? 'focus on other areas first' : 'look for a shot somewhere else first';
    }
    if (area.overlap >= 3 || (defending ? area.off-area.allowed : area.allowed-area.off) >= 3) {
        return defending ? zone.defend : 'look for ' + zone.shots;
    }
    if (!defending && area.off-area.allowed >= 3) return 'have a backup plan for ' + zone.shots;
    return defending ? 'stick to your usual defense' : 'take ' + zone.shots + ' when open';
}

function comparisonRow(label, value) {
    const row = el('div',undefined,'shot-share-row');
    const bar = el('span',undefined,'shot-share-bar');
    bar.setAttribute('aria-hidden','true');
    const fill = el('i');
    fill.style.width = value + '%';
    bar.append(fill);
    row.append(el('span',label),bar,el('strong',String(Math.round(value)),'scout-value'));
    return row;
}

export function matchupScout(section, load, paintArea, loadReplay) {
    const find = selector => section.querySelector(selector);
    const season = find('#scout-year'), us = find('#scout-us'), them = find('#scout-them');
    const result = find('.scout-result'), status = find('.scout-status'), fallback = find('.scout-url');
    const board = find('.scout-board'), rows = find('.scout-rows');
    const court = find('.scout-court'), areaPicker = find('#scout-area');
    const cache = new Map();
    let pack, side = 'defend', selected = 0, playerId, version = 0;
    areaPicker.replaceChildren(...locations.map(({name}, zone) => new Option(name, String(zone))));

    const replay = scoutReplay(section,loadReplay);
    function drawArea() {
        if (pack && !result.hidden) paintArea(court, pack.season, selected);
    }
    new ResizeObserver(drawArea).observe(court);
    new MutationObserver(drawArea).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});

    function linkHash() {
        const parts = ['matchup-scout',pack.season,us.value,them.value,side,selected];
        if (playerId) parts.push(playerId);
        return '#' + parts.join('/');
    }
    function render(requested, who) {
        const offense = side === 'defend' ? them.value : us.value;
        const defense = side === 'defend' ? us.value : them.value;
        const offName = short(pack.teams[offense]), defName = short(pack.teams[defense]);
        const card = pack.cards[offense + '-' + defense];
        const areas = card.areas.map((a, z) => {
            const off = share(a.off[0], card.shots[0]), allowed = share(a.allowed[0], card.shots[1]);
            const league = share(a.league, card.shots[2]);
            return {z, off, allowed, league, overlap: Math.min(off, allowed) - league};
        });
        const overlap = [...areas].sort((a,b) => b.overlap - a.overlap || a.z-b.z)[0];
        const shared = overlap.overlap > 0;
        const focus = shared ? overlap : [...areas].sort((a,b) => Math.abs(b.off-b.allowed) - Math.abs(a.off-a.allowed) || a.z-b.z)[0];
        selected = Number.isInteger(requested) && requested >= 0 && requested < 5 ? requested : focus.z;
        const current = card.areas[selected];
        const activePlayer = current.players.find(p => String(p.id) === String(who));
        playerId = activePlayer?.id;
        const ceiling = Math.max(10, 10 * Math.ceil(Math.max(...areas.flatMap(a => [a.off,a.allowed,a.league])) / 10));
        find('.scout-match').textContent = pack.teams[offense] + ' vs. ' + pack.teams[defense];
        const missing = pack.missingGames || 0;
        find('.scout-period').textContent = pack.season + ' regular season against other teams.' +
            (missing ? ' Shot records are missing for ' + missing + (missing === 1 ? ' league game.' : ' league games.') : '');
        find('.scout-off-key').textContent = offName + ' took';
        find('.scout-def-key').textContent = defName + ' allowed';
        find('.scout-scale').textContent = '0–' + ceiling + '% of shots';
        const area = areas[selected];
        const zone = locations[selected];
        const {name:areaName, place} = zone;
        const offCity = city(pack.teams[offense]), defCity = city(pack.teams[defense]);
        find('.scout-lead').textContent = 'Against ' + city(pack.teams[them.value]) + ', ' + gamePlan(side, area, zone) + '.';
        const subject = side === 'attack' ? defCity + ' allowed ' : offCity + ' took ';
        const rate = side === 'attack' ? area.allowed : area.off;
        find('.scout-evidence').textContent = subject + Math.round(rate) + ' of every 100 shots ' + place +
            '. The WNBA average was ' + Math.round(area.league) + '.';
        find('.scout-unit').textContent = 'Shots here out of every 100';
        find('.scout-bars').replaceChildren(
            comparisonRow(offCity + ' took',area.off),
            comparisonRow(defCity + ' allowed',area.allowed),
            comparisonRow('WNBA average',area.league));
        areaPicker.value = String(selected);
        court.setAttribute('aria-label', 'Half court with ' + areaName.toLowerCase() + ' highlighted.');
        drawArea();
        const star = current.players[0];
        const watch = find('.scout-watch-player');
        watch.replaceChildren();
        if (star) {
            const action = side === 'defend' ? 'Watch ' : 'Look for ';
            watch.append(el('strong',action + star.name + '.'),
                ' She took ' + Math.round(share(star.attempts,current.off[0])) + '% of ' + offCity + '’s shots here.');
        }
        find('.scout-star').textContent = star?.name || 'No shooter recorded';
        find('.scout-star-note').textContent = star ? star.attempts + ' of the team’s ' + number.format(current.off[0]) + ' shots ' + place + ' against other opponents.' : '';
        const cue = (activePlayer || star)?.plays[0] || (!activePlayer && current.plays[0]);
        const cueBox = find('.scout-cue');
        cueBox.replaceChildren();
        find('.scout-cue-note').textContent = '';
        if (cue) {
            const [game, period, clock, shooter, play, points] = cue;
            const link = el('a', 'Game log · ' + pack.games[game][0] + ' · ' + (period <= 4 ? 'Q' + period : 'OT' + (period - 4)) + ' · ' + clock);
            link.href = 'https://www.espn.com/wnba/playbyplay/_/gameId/' + game;
            cueBox.append(link);
            find('.scout-cue-note').textContent = shooter + ' · ' + play + ' · ' + (points ? points + ' points' : 'miss');
        } else {
            cueBox.textContent = 'No matching shot in their meetings.';
        }
        for (const button of section.querySelectorAll('[data-scout-side]')) button.setAttribute('aria-pressed', String(button.dataset.scoutSide === side));
        for (const a of areas) {
            const row = rows.children[a.z];
            row.setAttribute('aria-pressed', String(a.z === selected));
            row.querySelector('.scout-zone').textContent = locations[a.z].name;
            for (const [cls, value] of [['off',a.off],['def',a.allowed],['league',a.league]]) {
                row.querySelector('.spot-' + cls).style.left = (100 * value / ceiling) + '%';
                row.querySelector('.val-' + cls).textContent = pct(value);
            }
            const line = row.querySelector('.scout-connector');
            line.style.left = (100 * Math.min(a.off,a.allowed) / ceiling) + '%';
            line.style.width = (100 * Math.abs(a.off-a.allowed) / ceiling) + '%';
            row.setAttribute('aria-label', pack.zones[a.z] + ', ' + offName + ' took ' + pct(a.off) + ', ' + defName + ' allowed ' + pct(a.allowed) + ', league ' + pct(a.league));
        }
        find('.scout-area-title').textContent = zone.name;
        find('.scout-question').textContent = questions[selected];
        find('.scout-personnel-title').textContent = offName + ' shooters to review';
        const players = find('.scout-players');
        players.replaceChildren();
        for (const player of current.players) {
            const item = el('li'), button = el('button',player.name);
            button.type = 'button';
            button.setAttribute('aria-pressed', String(player.id === playerId));
            button.setAttribute('aria-label', 'Show game logs for ' + player.name);
            button.addEventListener('click',() => {
                render(selected, player.id === playerId ? null : player.id);
                players.querySelectorAll('button')[current.players.indexOf(player)].focus({preventScroll:true});
            });
            item.append(button, el('span',number.format(player.attempts) + ' shots · ' + pct(share(player.attempts, current.off[0]))));
            players.append(item);
        }
        if (!current.players.length) players.append(el('li','No shooters listed here.'));
        find('.scout-volume').textContent = offName + ' took ' + number.format(current.off[0]) + ' here (' + shotLine(current.off) + '). ' + defName + ' allowed ' + number.format(current.allowed[0]) + ' (' + shotLine(current.allowed) + ').';
        find('.scout-met').textContent = card.shots[3] ? 'In ' + card.games[3] + ' meetings, ' + offName + ' took ' + current.met[0] + ' of ' + card.shots[3] + ' shots here (' + pct(share(current.met[0],card.shots[3])) + ', ' + shotLine(current.met) + ').' : 'These teams did not meet this season.';
        find('.scout-film-title').textContent = activePlayer ? 'Game logs for ' + activePlayer.name : 'Game logs';
        find('.scout-player-met').textContent = activePlayer ? activePlayer.name + ' took ' + activePlayer.met[0] + ' of those ' + current.met[0] + ' area shots and scored ' + activePlayer.met[1] + ' points.' : '';
        find('.scout-clear').hidden = !activePlayer;
        const plays = activePlayer ? activePlayer.plays : current.plays;
        const list = find('.scout-plays');
        list.replaceChildren();
        for (const [game, period, clock, player, play, points] of plays) {
            const item = el('li');
            const [date] = pack.games[game];
            const link = el('a',date + ' · ' + (period <= 4 ? 'Q' + period : 'OT' + (period-4)) + ' ' + clock);
            link.href = 'https://www.espn.com/wnba/playbyplay/_/gameId/' + game;
            item.append(link, el('span',player + ' · ' + play + ' · ' + (points ? points + ' points' : 'miss')));
            list.append(item);
        }
        if (!plays.length) list.append(el('li',activePlayer ? 'No head-to-head attempts here for this player.' : 'No head-to-head attempts in this area.'));
        find('.scout-sample').textContent = 'Shares use all field-goal attempts outside their meetings. ' + offName + ' offense, ' + number.format(card.shots[0]) + ' shots in ' + card.games[0] + ' games. ' + defName + ' defense, ' + number.format(card.shots[1]) + ' shots in ' + card.games[1] + ' games. League, ' + number.format(card.shots[2]) + ' shots.';
        find('.scout-data').href = new URL('data/matchup-scout-' + pack.season + '.json', import.meta.url);
        fallback.hidden = true;
        find('.scout-action-status').textContent = '';
        const url = new URL(location.href);
        url.search = '';
        url.hash = linkHash();
        history.replaceState(history.state, '', url.href);
        replay.update({year:pack.season, key:offense + '-' + defense, offName:offCity, defName:defCity, locations});
    }
    function matchup(wanted) {
        fill(them,pack.teams,wanted,'19',us.value);
        render();
    }
    async function open(state) {
        const request = ++version;
        const year = state.year;
        season.value = year;
        status.textContent = 'Loading ' + year + ' matchups…';
        find('.scout-retry').hidden = true;
        result.hidden = true;
        us.disabled = them.disabled = true;
        board.querySelectorAll('button').forEach(button => button.disabled = true);
        try {
            if (!cache.has(year)) cache.set(year, load(year).catch(error => { cache.delete(year); throw error; }));
            const next = await cache.get(year);
            if (request !== version) return;
            pack = next;
            fill(us, pack.teams, state.us, year === '2026' ? '131935' : '8');
            fill(them, pack.teams, state.them, '19', us.value);
            side = state.side === 'attack' ? 'attack' : 'defend';
            render(state.zone, state.player);
            status.textContent = '';
            us.disabled = them.disabled = false;
            board.querySelectorAll('button').forEach(button => button.disabled = false);
            result.hidden = false;
            drawArea();
            document.body.dataset.ready = 'true';
        } catch (error) {
            if (request !== version) return;
            console.error(error);
            status.textContent = 'The matchup data could not be loaded.';
            find('.scout-retry').hidden = false;
        }
    }
    for (let z=0; z<5; z++) {
        const row = el('button',undefined,'scout-row');
        row.type = 'button';
        const track = el('span',undefined,'scout-track');
        track.setAttribute('aria-hidden','true');
        for (const cls of ['scout-connector','spot-league','spot-off','spot-def']) track.append(el('i',undefined,cls));
        row.append(el('span',undefined,'scout-zone'), track, ...['off','def','league'].map(k => el('span',undefined,'val-' + k)));
        row.addEventListener('click',() => render(z));
        rows.append(row);
    }
    find('.scout-clear').addEventListener('click',() => { render(selected); find('.scout-players button')?.focus({preventScroll:true}); });
    areaPicker.addEventListener('change', () => render(Number(areaPicker.value)));
    us.addEventListener('change',() => matchup(them.value));
    them.addEventListener('change',() => render());
    for (const b of section.querySelectorAll('[data-scout-side]')) b.addEventListener('click',() => {side=b.dataset.scoutSide; render();});
    function switchYear() { open({year:season.value, us:us.value, them:them.value, side}); }
    season.addEventListener('change', switchYear);
    find('.scout-retry').addEventListener('click', switchYear);
    find('.scout-share').addEventListener('click', async () => {
        const url = new URL(location.href);
        url.search = '';
        url.hash = linkHash();
        try {
            await navigator.clipboard.writeText(url.href);
            find('.scout-action-status').textContent = 'Matchup link copied.';
        } catch {
            fallback.hidden = false;
            fallback.value = url.href;
            fallback.focus();
            fallback.select();
            find('.scout-action-status').textContent = 'Copy the selected matchup link.';
        }
    });
    find('.scout-print').addEventListener('click',() => {
        document.body.classList.add('printing-scout');
        const details = find('.scout-details');
        const wasOpen = details.open;
        details.open = true;
        try { window.print(); } finally {
            details.open = wasOpen;
            document.body.classList.remove('printing-scout');
        }
    });
    window.addEventListener('hashchange', () => {
        const state = saved();
        if (state) open(state);
    });
    open(saved() || {year:season.value});
}
