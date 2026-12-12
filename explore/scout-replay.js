const shortAreas = ['shots near the basket', 'shots from 4 to 10 feet', 'midrange shots', 'corner threes', 'threes from the wings and up top'];
const pct = n => n.toFixed(1) + '%';
const prettyDate = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',timeZone:'UTC'});

export function scoutReplay(section, load, selectZone) {
    const find = selector => section.querySelector(selector);
    const game = find('#scout-game');
    const defense = find('#include-defense');
    const panel = find('.replay');
    const reveal = find('#show-result');
    const controls = find('.replay-controls');
    let pack, context, request, current, revealed = false;

    function display() {
        find('.scout-brief').hidden = false;
        const active = !!current;
        for (const selector of ['.scout-area-picker','.scout-reading','.scout-details']) {
            find(selector).hidden = active;
        }
        panel.hidden = !active;
        controls.hidden = !active;
        find('.replay-prior').hidden = !active;
        if (!active) {
            selectZone(null);
            return;
        }
        const {offName, defName, defending, locations} = context;
        const model = Number(defense.checked);
        const z = current.picks[model];
        selectZone(z);
        const zone = locations[z];
        const predicted = current.predictions[model][z];
        const observed = 100 * current.counts[z] / current.total;
        const league = current.league[z];
        const other = current.picks[1-model];
        const advice = defending ? zone.defend : 'look for ' + zone.shots;
        find('.replay-lead').textContent = 'Against ' + (defending ? offName : defName) + ', ' + advice + '.';
        find('.replay-note').textContent = other === z
            ? 'Both forecasts point to the same area.'
            : (model ? 'Offense alone points to ' : 'Including the defense points to ') + shortAreas[other] + '.';
        find('.scout-court').setAttribute('aria-label', 'Pregame focus: ' + zone.name + '.');
        find('.replay-unit').textContent = offName + ' shots ' + zone.place;
        const chart = find('.replay-chart');
        chart.replaceChildren();
        const rows = [['League',league],['Forecast',predicted]];
        if (revealed) rows.push(['Actual',observed]);
        for (const [name, value] of rows) {
            const row = document.createElement('div');
            const track = document.createElement('span');
            const fill = document.createElement('i');
            const label = document.createElement('strong');
            fill.style.width = value + '%';
            track.append(fill);
            label.textContent = pct(value);
            row.append(name,track,label);
            chart.append(row);
        }
        find('.replay-outcome').textContent = revealed
            ? offName + ' took ' + current.counts[z] + ' of ' + current.total + ' shots here, ' +
              (current.hits[model] ? 'above' : observed < league ? 'below' : 'at') + ' the league average.'
            : '';
        reveal.textContent = revealed ? 'Hide result' : 'Show result';
        reveal.setAttribute('aria-expanded',String(revealed));
        find('.replay-prior').textContent = offName + ' had played ' + current.prior[0] +
            ' games and ' + defName + ' had played ' + current.prior[1] + '.';
    }

    function selectGame() {
        current = context.games.find(row => String(row.game) === game.value);
        revealed = false;
        display();
    }

    function fill() {
        const {year, key, overview, defName} = context;
        context.games = pack.seasons[year].matchups[key] || [];
        const summary = new Option('Season overview','season');
        const options = context.games.map(row => new Option(prettyDate.format(new Date(row.date)),row.game));
        const last = game.value;
        game.replaceChildren(...options,summary);
        if (options.some(opt => opt.value === last)) game.value = last;
        if (overview) game.value = 'season';
        find('.replay-toggle span').textContent = 'Include ' + defName + '’s defense';
        const {sides, games, hits} = pack.results;
        find('.replay-summary').textContent = 'Teams shot more often than average from the chosen area in ' +
            pct(100*hits[1]/sides) + ' of calls with defense and ' + pct(100*hits[0]/sides) +
            ' with offense alone. The gap was too small to be sure defense helped.';
        find('.replay-test').textContent = 'We tested both teams in ' + games +
            ' games in 2025 and 2026. Each forecast used earlier games to pick the area most likely to stand out against the league average.';
        find('.replay-data').hidden = false;
        find('.replay-data').href = new URL('data/scout-replay.json',import.meta.url);
        game.disabled = false;
        selectGame();
    }

    game.addEventListener('change', () => {
        if (location.hash.startsWith('#matchup-scout/')) history.replaceState(null,'','#matchup-scout');
        selectGame();
    });
    defense.addEventListener('change',display);
    reveal.addEventListener('click',() => { revealed = !revealed; display(); });

    return {
        get area() { return current?.picks[Number(defense.checked)]; },
        update(next) {
            context = next;
            defense.checked = true;
            if (pack) {
                fill();
                return;
            }
            game.disabled = true;
            find('.scout-brief').hidden = true;
            find('.scout-details').hidden = true;
            game.replaceChildren(new Option('Loading…',''));
            if (request) return;
            request = load().then(data => {
                pack = data;
                fill();
            }).catch(() => {
                request = null;
                game.replaceChildren(new Option('Season overview','season'));
                find('.replay-summary').textContent = 'Game forecasts could not load. Select the matchup again to retry.';
                find('.replay-test').textContent = '';
                find('.replay-data').hidden = true;
                current = null;
                display();
            });
        }
    };
}
