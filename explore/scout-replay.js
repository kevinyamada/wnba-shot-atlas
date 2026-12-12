const date = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});

export function scoutReplay(section, load) {
    const find = selector => section.querySelector(selector);
    const replay = find('.replay-check'), panel = find('.replay-panel');
    const choices = find('.replay-games'), info = find('.replay-info');
    const defense = find('#include-defense'), reveal = find('#show-result'), result = find('#game-result');
    let context, pack, request, game;

    function display(show) {
        if (!game) return;
        const model = Number(defense.checked);
        const z = game.picks[model];
        const rate = Math.round(game.predictions[model][z]);
        find('.replay-pick').textContent = 'Before tipoff, we expected ' + context.offName + ' to take ' +
            rate + ' of every 100 shots ' + context.locations[z].place + '. The league average was ' +
            Math.round(game.league[z]) + '.';
        reveal.setAttribute('aria-expanded',String(show));
        reveal.textContent = show ? 'Hide result' : 'Show what happened';
        result.hidden = !show;
        result.textContent = show ? context.offName + ' took ' + game.counts[z] + ' of ' + game.total +
            ' shots there (' + Math.round(100 * game.counts[z] / game.total) + '%).' : '';
    }
    function choose(row) {
        game = row;
        for (const button of choices.children) button.setAttribute('aria-pressed',String(button.value === String(game.game)));
        display(false);
    }
    async function fill() {
        if (replay.hidden || !replay.open || !context || game) return;
        const active = context;
        info.textContent = 'Loading past games…';
        try {
            request ??= load();
            pack = await request;
        } catch {
            request = null;
            if (active === context) info.textContent = 'Close and reopen this section to try loading the games again.';
            return;
        }
        if (active !== context || game) return;
        const rows = pack.seasons[context.year].matchups[context.key] || [];
        info.textContent = rows.length ? 'Only meetings after both teams had played five games are shown. Each prediction uses earlier games only.' :
            'No meetings were available after both teams had played five games.';
        find('.replay-toggle span').textContent = 'Include ' + context.defName + '’s defense';
        for (const row of rows) {
            const button = document.createElement('button');
            button.type = 'button';
            button.value = String(row.game);
            button.textContent = date.format(new Date(row.date));
            button.addEventListener('click',() => choose(row));
            choices.append(button);
        }
        panel.hidden = !rows.length;
        if (rows.length) choose(rows[0]);
        const {sides,games,hits} = pack.results;
        find('.replay-summary').textContent = 'We tested both teams in ' + games + ' games in 2025 and 2026. ' +
            'Teams shot more often than average from the area we picked ' + Math.round(100*hits[1]/sides) +
            '% of the time using both teams and ' + Math.round(100*hits[0]/sides) +
            '% using the offense alone. The difference could be due to chance.';
        find('.replay-data').href = new URL('data/scout-replay.json',import.meta.url);
        find('.replay-study').hidden = false;
    }
    replay.addEventListener('toggle',fill);
    defense.addEventListener('change',() => display(!result.hidden));
    reveal.addEventListener('click',() => display(result.hidden));
    return {
        update(next) {
            if (context?.year === next.year && context.key === next.key) return;
            context = next;
            game = null;
            defense.checked = true;
            panel.hidden = true;
            choices.replaceChildren();
            replay.hidden = ![2025,2026].includes(next.year);
            if (replay.hidden) replay.open = false;
            fill();
        }
    };
}
