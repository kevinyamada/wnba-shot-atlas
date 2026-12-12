import { scoutReplay } from './scout-replay.js';
const number = new Intl.NumberFormat('en-CA');
const share = (n, total) => total ? 100 * n / total : 0;
const pct = n => n.toFixed(1) + '%';
const short = name => name.split(' ').at(-1);
const city = name => name.split(' ').slice(0, -1).join(' ') || name;
const locations = [
    {name:'Near the basket', place:'within 4 feet of the basket', shots:'shots near the basket', defend:'protect the basket'},
    {name:'Short two point shots', place:'between 4 and 10 feet from the basket', shots:'short two point shots', defend:'contest the short shots just outside the basket'},
    {name:'Midrange shots', place:'from midrange, inside the three point line', shots:'midrange shots', defend:'get a hand up on midrange shots'},
    {name:'Corner threes', place:'from the corners beyond the three point line', shots:'corner threes', defend:'stay close to the corner shooters'},
    {name:'Threes outside the corners', place:'from beyond the three point line, outside the corners', shots:'threes from the wings and the top', defend:'stay with shooters on the wings and up top'}
];
const questions = [
    'What opens the path to the rim: a cut, a roll or an offensive rebound? Who is in position to help?',
    'Who creates the short shot, and does the ball handler finish or find a teammate?',
    'Which coverages lead to a midrange attempt, and who takes it?',
    'What draws the corner defender away before the catch?',
    'Do the above-the-break looks come off the dribble, a screen or a kick-out?'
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
    const m = location.hash.match(/^#matchup-scout\/(2025|2026)\/(\d+)\/(\d+)\/(attack|defend)\/([0-4])(?:\/(\d+))?$/);
    return m && {year:m[1], us:m[2], them:m[3], side:m[4], zone:Number(m[5]), player:m[6]};
}
function shotLine(counts) {
    return counts[0] ? (counts[1] / counts[0]).toFixed(2) + ' field-goal points per shot' : 'no attempts';
}

function gamePlan(side, area, zone) {
    const defending = side === 'defend';
    const gap = area.off - area.allowed;
    if (Math.max(area.off, area.allowed) <= area.league - 3) return 'prepare for other shots first';
    if (area.overlap >= 3 || (defending ? gap >= 3 : gap <= -3)) {
        return defending ? zone.defend : 'look for ' + zone.shots;
    }
    if (!defending && gap >= 3) return 'have a second option ready if ' + zone.shots + ' aren’t open';
    return defending ? 'use your usual coverage on ' + zone.shots : 'take ' + zone.shots + ' when they’re open';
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

    const replay = scoutReplay(section, loadReplay, zone => {
        if (zone === null && pack) {
            court.setAttribute('aria-label', 'Half court with ' + locations[selected].name.toLowerCase() + ' highlighted.');
        }
        drawArea();
    });
    function drawArea() {
        if (pack && !result.hidden) paintArea(court, pack.season, replay.area ?? selected);
    }
    new ResizeObserver(drawArea).observe(court);
    new MutationObserver(drawArea).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});

    function linkHash() {
        const parts = ['matchup-scout',pack.season,us.value,them.value,side,selected];
        if (playerId) parts.push(playerId);
        return '#' + parts.join('/');
    }
    function render(requested, who, overview = false) {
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
        find('.scout-period').textContent = pack.season + ' regular season · Against other teams';
        find('.scout-off-key').textContent = offName + ' took';
        find('.scout-def-key').textContent = defName + ' allowed';
        find('.scout-scale').textContent = '0–' + ceiling + '% of shots';
        const area = areas[selected];
        const zone = locations[selected];
        const {name:areaName, place} = zone;
        const offCity = city(pack.teams[offense]), defCity = city(pack.teams[defense]);
        find('.scout-lead').textContent = 'Against ' + city(pack.teams[them.value]) + ', ' + gamePlan(side, area, zone) + '.';
        const percent = value => el('strong', Math.round(value) + '%', 'scout-value');
        find('.scout-evidence').replaceChildren(offCity + ' took ', percent(area.off), ' of its shots ' + place + '. ',
            defCity + '’s opponents took ', percent(area.allowed), ' there. The WNBA average was ', percent(area.league), '.');
        areaPicker.value = String(selected);
        court.setAttribute('aria-label', 'Half court with ' + areaName.toLowerCase() + ' highlighted.');
        drawArea();
        const star = activePlayer || current.players[0];
        find('.scout-star').textContent = star?.name || 'No shooter recorded';
        find('.scout-star-note').textContent = star ? star.attempts + ' of the team’s ' + number.format(current.off[0]) + ' shots ' + place + ' against other opponents.' : '';
        const cue = star?.plays[0] || (!activePlayer && current.plays[0]);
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
            row.querySelector('.scout-zone').textContent = pack.zones[a.z];
            for (const [cls, value] of [['off',a.off],['def',a.allowed],['league',a.league]]) {
                row.querySelector('.spot-' + cls).style.left = (100 * value / ceiling) + '%';
                row.querySelector('.val-' + cls).textContent = pct(value);
            }
            const line = row.querySelector('.scout-connector');
            line.style.left = (100 * Math.min(a.off,a.allowed) / ceiling) + '%';
            line.style.width = (100 * Math.abs(a.off-a.allowed) / ceiling) + '%';
            row.setAttribute('aria-label', pack.zones[a.z] + ', ' + offName + ' took ' + pct(a.off) + ', ' + defName + ' allowed ' + pct(a.allowed) + ', league ' + pct(a.league));
        }
        find('.scout-area-title').textContent = pack.zones[selected];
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
        if (!current.players.length) players.append(el('li','No attempts in this area.'));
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
        if (location.hash.startsWith('#matchup-scout/')) {
            history.replaceState(history.state, '', Number.isInteger(requested) || overview ? linkHash() : '#matchup-scout');
        }
        replay.update({year:pack.season, key:offense + '-' + defense, defending:side === 'defend',
            offName:offCity, defName:defCity, locations, overview:overview || Number.isInteger(requested)});
    }
    function matchup(wanted) {
        fill(them,pack.teams,wanted,'19',us.value);
        render(undefined, undefined, find('#scout-game').value === 'season');
    }
    async function open(state, anchor = false) {
        const request = ++version;
        const year = state.year;
        season.value = year;
        status.textContent = 'Loading ' + year + ' matchups…';
        find('.scout-retry').hidden = true;
        result.hidden = true;
        board.hidden = true;
        try {
            if (!cache.has(year)) cache.set(year, load(year).catch(error => { cache.delete(year); throw error; }));
            const next = await cache.get(year);
            if (request !== version) return;
            pack = next;
            fill(us, pack.teams, state.us, year === '2026' ? '131935' : '8');
            fill(them, pack.teams, state.them, '19', us.value);
            side = state.side === 'attack' ? 'attack' : 'defend';
            render(state.zone, state.player, !!state.overview);
            status.textContent = '';
            board.hidden = false;
            result.hidden = false;
            drawArea();
            if (anchor && location.hash.startsWith('#matchup-scout')) section.scrollIntoView();
        } catch (error) {
            if (request !== version) return;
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
    them.addEventListener('change',() => render(undefined, undefined, find('#scout-game').value === 'season'));
    for (const b of section.querySelectorAll('[data-scout-side]')) b.addEventListener('click',() => {side=b.dataset.scoutSide; render(undefined, undefined, find('#scout-game').value === 'season');});
    function switchYear() { open({year:season.value, us:us.value, them:them.value, side, overview:find('#scout-game').value === 'season'}); }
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
    const years = Array.from(season.options, opt => Number(opt.value));
    let first = true;
    const showLink = () => {
        const state = saved();
        if (state) open(state, true);
    };
    window.addEventListener('hashchange', showLink);
    return period => {
        const shared = first ? saved() : null;
        first = false;
        const year = period.years.filter(y => years.includes(y)).at(-1);
        if (shared || year) {
            open(shared || {year: String(year), us: us.value, them: them.value, side}, !!shared || location.hash === '#matchup-scout');
        } else {
            ++version;
            board.hidden = true;
            result.hidden = true;
            find('.scout-retry').hidden = true;
            status.textContent = 'Matchup scouting covers the 2025 and 2026 regular seasons.';
        }
    };
}
