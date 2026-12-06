const $ = id => document.getElementById(id);
const site = new URL('../', import.meta.url);
const tools = $('team-tools');
const picker = $('tool-view');
const methods = $('methods-lab');
const reports = new Map([
    ['original-study', 'study/'],
    ['shot-mix-study', 'study/shot-mix/'],
    ['meeting-notes', 'meeting/']
]);
let scope, appliedScope, workspace, loadingTools, labRequest;

function retry(status, message, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Try again';
    button.addEventListener('click', action, {once:true});
    status.replaceChildren(message + ' ', button);
}

async function loadTools() {
    const host = $('team-tool-host');
    const shadow = host.shadowRoot || host.attachShadow({mode:'open'});
    const url = new URL('workspace/', site);
    const [response, module] = await Promise.all([fetch(url), import('../workspace/workspace.js?v=2')]);
    if (!response.ok) throw new Error('Could not open team tools');
    const source = new DOMParser().parseFromString(await response.text(), 'text/html');
    const main = source.querySelector('main#workspace');
    main.querySelector('footer').remove();
    const openFiles = main.querySelector('#open-files');
    main.querySelector('.ws-intro').remove();
    // The importer returns focus to this button when someone closes the file chooser.
    openFiles.textContent = 'Choose team files';
    main.prepend(openFiles);
    const styles = [...source.querySelectorAll('link[rel=stylesheet]')].map(link => {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = new URL(link.getAttribute('href'),url);
        return css;
    });
    const section = document.createElement('section');
    section.id = 'workspace';
    section.setAttribute('aria-label', 'Team and player tools');
    section.append(...document.importNode(main,true).childNodes);
    shadow.replaceChildren(...styles, section);
    appliedScope = scope;
    workspace = await module.mountWorkspace(shadow, new URLSearchParams(scope), picker.value);
    if (appliedScope !== scope) await applyLatest();
    workspace.show(picker.value);
    $('tool-status').textContent = '';
}

function openTools() {
    if (!tools.open || !scope || workspace || loadingTools) return;
    $('tool-status').textContent = 'Loading team tools…';
    loadingTools = loadTools().catch(() => {
        workspace = null;
        retry($('tool-status'),'Team tools could not load.',openTools);
    }).finally(() => { loadingTools = null; });
}

function applyLatest() {
    appliedScope = scope;
    return workspace.applyScope(new URLSearchParams(scope));
}

export function syncTeamTools(filters) {
    const next = new URLSearchParams(filters).toString();
    if (scope === next) return;
    scope = next;
    if (workspace && tools.open) applyLatest();
    else openTools();
}

tools.addEventListener('toggle', () => {
    if (tools.open && workspace && appliedScope !== scope) applyLatest();
    else openTools();
});
picker.addEventListener('change', () => {
    workspace?.show(picker.value);
    const anchor = {compare:'team-tools',plays:'coach',impact:'personnel',rookies:'rookies',files:'private-data'}[picker.value];
    history.replaceState(null,'','#' + anchor);
});

function openLab() {
    if (!methods.open || labRequest) return;
    $('lab-status').textContent = 'Loading model results…';
    labRequest = import('./lab.js?v=8').then(module => module.startLab()).catch(() => {
        labRequest = null;
        retry($('lab-status'),'Model results could not load.',openLab);
    });
}
methods.addEventListener('toggle', openLab);

function reportHash(url) {
    if (url.origin !== site.origin) return null;
    for (const [id, path] of reports) {
        if (url.pathname === new URL(path,site).pathname)
            return '#' + id + (url.hash ? '/' + url.hash.slice(1) : '');
    }
    if (url.pathname === new URL('lab/',site).pathname) return url.hash || '#methods-lab';
    return null;
}

function followLink(event) {
    const link = event.target.closest?.('a[href]');
    if (!link || link.target === '_blank' || link.hasAttribute('download') || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const url = new URL(link.href);
    if (url.pathname === location.pathname && url.origin === location.origin && url.hash === location.hash) {
        const target = $(url.hash.slice(1));
        if (target?.tagName === 'DETAILS') expand(target);
    }
    const hash = reportHash(url);
    if (hash) {
        event.preventDefault();
        if (location.hash === hash) revealSection();
        else location.hash = hash;
    }
}
document.addEventListener('click', followLink);

function revealReportTarget(frame, anchor) {
    const doc = frame.contentDocument;
    if (!anchor || !doc?.querySelector('main')) return;
    const target = doc.getElementById(anchor);
    if (!target) return;
    const url = new URL(frame.contentWindow.location.href);
    if (url.hash.slice(1) !== anchor) {
        url.hash = anchor;
        frame.contentWindow.history.replaceState(null,'',url);
        frame.contentWindow.dispatchEvent(new Event('hashchange'));
    }
    for (let current=target; current; current=current.parentElement) {
        if (current.tagName === 'DETAILS') current.open = true;
    }
    requestAnimationFrame(() => target.scrollIntoView({block:'start'}));
}

function openReport(detail) {
    if (!detail.open || detail.querySelector('iframe')) return;
    const frame = document.createElement('iframe');
    frame.className = 'atlas-report';
    frame.title = detail.querySelector('summary').textContent;
    frame.addEventListener('load', () => {
        const doc = frame.contentDocument;
        const main = doc?.querySelector('main');
        if (!main) {
            const status = document.createElement('p');
            frame.replaceWith(status);
            retry(status,'This study could not load.',() => {status.remove();openReport(detail);});
            return;
        }
        doc.querySelector('.masthead')?.remove();
        doc.querySelector('.skip')?.remove();
        const style = doc.createElement('style');
        style.textContent = 'html,body{margin:0;min-height:0}main,.reading main{width:100%;max-width:none;margin:0}footer.footer .brand{display:none}';
        doc.head.append(style);
        const theme = () => { doc.documentElement.dataset.theme = document.documentElement.dataset.theme; };
        theme();
        new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
        const size = () => {
            if (detail.open) frame.style.height = Math.ceil(main.getBoundingClientRect().bottom + frame.contentWindow.scrollY + 2) + 'px';
        };
        new ResizeObserver(size).observe(main);
        size();
        doc.addEventListener('click', followLink);
        for (const link of doc.querySelectorAll('a[href]')) {
            if (new URL(link.href).origin !== site.origin && !link.target) {
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
            }
        }
        if (location.hash.startsWith('#' + detail.id + '/'))
            revealReportTarget(frame,location.hash.split('/')[1]);
    },{once:true});
    frame.src = new URL(reports.get(detail.id),site);
    detail.append(frame);
}
for (const id of reports.keys()) {
    const detail = $(id);
    detail.addEventListener('toggle',() => openReport(detail));
}

function expand(detail) {
    for (let item=detail; item; item=item.parentElement) {
        if (item.tagName === 'DETAILS') item.open = true;
    }
}

function revealSection() {
    const [id, anchor] = location.hash.slice(1).split('/');
    if (id === 'team-tools' || ['coach','personnel','rookies','private-data'].includes(id)) {
        if (id !== 'team-tools') {
            picker.value = {coach:'plays',personnel:'impact',rookies:'rookies','private-data':'files'}[id];
            workspace?.show(picker.value);
        }
        expand(tools);
        tools.scrollIntoView();
    } else if (id === 'methods-lab' || id === 'forecast-errors' || id.startsWith('lab-') || id === 'heldout-neighbours') {
        expand(methods);
        if (!$(id)) methods.scrollIntoView();
    } else if (reports.has(id)) {
        const detail = $(id);
        expand(detail);
        const frame = detail.querySelector('iframe');
        if (anchor && frame) revealReportTarget(frame,anchor);
        else detail.scrollIntoView();
    }
}
window.addEventListener('hashchange',revealSection);
revealSection();
