'use strict';

(() => {
    const picker = document.getElementById('report-team');
    const teams = Array.from(document.querySelectorAll('.team-breakdowns > section'));
    const defaultTeam = teams.find(team => team.id === 'team-6') ?? teams[0];
    function showTeam(id) {
        picker.value = id;
        for (const team of teams) team.hidden = team.id !== id;
    }
    if (picker && teams.length) {
        for (const team of [...teams].sort((a, b) => a.querySelector('h2').textContent.localeCompare(b.querySelector('h2').textContent))) {
            picker.add(new Option(team.querySelector('h2').textContent, team.id));
        }
        picker.closest('label').hidden = false;
        picker.closest('.team-breakdowns').classList.add('enhanced');
        showTeam(defaultTeam.id);
        picker.addEventListener('change', () => {
            showTeam(picker.value);
            if (location.hash !== '#' + picker.value) history.pushState(null, '', '#' + picker.value);
        });
    }
    function reveal() {
        const target = document.getElementById(location.hash.slice(1));
        if (!target) {
            if (!location.hash && picker && defaultTeam) showTeam(defaultTeam.id);
            return;
        }
        const team = target.closest('.team-breakdowns > section');
        if (team && picker) showTeam(team.id);
        let opened = false;
        for (let node = target; node; node = node.parentElement) {
            if (node.tagName === 'DETAILS' && !node.open) {
                node.open = true;
                opened = true;
            }
        }
        if (team || opened) requestAnimationFrame(() => (team ? picker : target).scrollIntoView({block:'start'}));
    }
    window.addEventListener('hashchange', reveal);
    reveal();

    let openedForPrint = [];
    window.addEventListener('beforeprint', () => {
        for (const detail of document.querySelectorAll('details[data-print-open]:not([open])')) {
            openedForPrint.push(detail);
            detail.open = true;
        }
    });
    window.addEventListener('afterprint', () => {
        for (const detail of openedForPrint) detail.open = false;
        openedForPrint = [];
    });
})();
