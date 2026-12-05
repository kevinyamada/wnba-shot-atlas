/* Shot workspace court. Coordinates are feet from the attacking basket. */
const BASELINE = -5.25;
const HALF = 41.75;
const FAR = 88.75;
const WIDTH = 50;
const TAU = 2 * Math.PI;
const integer = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});
const metrics = {share: 'Share of shots', count: 'Attempts', fg: 'Make rate', pps: 'Points per shot'};

const palettes = {
  light: {floor: '#f6f5ef', line: '#586778', rim: '#963e12', low: '#d4e7f3', high: '#115599',
    even: '#e2e2db', negative: '#b24a0a', positive: '#145ca0', made: '#135395', missed: '#9c410a',
    select: '#101c2b', halo: '#ffffff'},
  dark: {floor: '#202b39', line: '#92a2b4', rim: '#f9bd82', low: '#35485c', high: '#a4d4ff',
    even: '#384451', negative: '#f2a568', positive: '#93ccff', made: '#9bd6ff', missed: '#f6b782',
    select: '#ffffff', halo: '#111c2b'}
};

const clip = (v, a, b) => Math.min(b, Math.max(a, v));
const isLocated = (x, y) => Number.isFinite(x) && Number.isFinite(y) &&
  x >= -WIDTH / 2 && x <= WIDTH / 2 && y >= BASELINE && y <= FAR;

function normalizedSize(size) {
  return clip(Math.round(Number(size)) || 2, 1, 5);
}

function gridFor(size, full) {
  const step = normalizedSize(size);
  const end = full ? FAR : HALF;
  const ix = x => Math.floor((Math.min(WIDTH / 2 - 1e-8, x) / step) + 0.5);
  const iy = y => Math.floor((Math.min(end - 1e-8, y) / step) + 0.5);
  const left = ix(-WIDTH / 2), right = ix(WIDTH / 2);
  const top = iy(BASELINE), bottom = iy(end);
  const cols = right - left + 1, rows = bottom - top + 1;
  return {
    size: step, end, cols, rows, length: cols * rows,
    index(x, y) {
      if (!isLocated(x, y) || y > end) return -1;
      return (iy(y) - top) * cols + ix(x) - left;
    },
    nearest(x, y) {
      return (clip(iy(y), top, bottom) - top) * cols + clip(ix(x), left, right) - left;
    },
    bounds(i) {
      const x = (i % cols + left) * step, y = (Math.floor(i / cols) + top) * step;
      return [Math.max(-25, x - step / 2), Math.max(BASELINE, y - step / 2),
        Math.min(25, x + step / 2), Math.min(end, y + step / 2)];
    }
  };
}

/** Test a packed [seasonPack, shotRow] against the selected court location. */
export function matchesCourtSelection(ref, sel) {
  if (!sel) return true;
  const [, row] = ref;
  const x = row[8], y = row[9];
  if (sel.kind === 'unknown') return !isLocated(x, y);
  if (sel.kind === 'spot') return x === sel.x && y === sel.y;
  if (sel.kind !== 'cell' || !isLocated(x, y)) return false;
  const [x1, y1, x2, y2] = sel.bounds;
  return x >= x1 && y >= y1 && (x < x2 || (x === 25 && x2 === 25)) &&
    (y < y2 || (y === y2 && y2 === (sel.full ? FAR : HALF)));
}

function cells(length) {
  return {n:new Uint32Array(length), made:new Uint32Array(length), points:new Uint32Array(length),
    unpriced:new Uint32Array(length), highlight:new Uint32Array(length)};
}

function scalar() { return {n:0, made:0, points:0, unpriced:0}; }

function addScalar(s, made, value) {
  s.n++;
  s.made += made;
  if (made && value === 0) s.unpriced++;
  s.points += made * value;
}

function collect(group, grid, config, pointsMode) {
  if (!group) return null;
  const bins = cells(grid.length), unknown = scalar(), far = scalar();
  const shots = group.shots || [];
  const seasons = new Set(group.years || []);
  const locations = new Map();
  for (const [pack, row] of shots) {
    const x = row[8], y = row[9], made = Number(row[6]) === 1 ? 1 : 0;
    const v = config.shotValue ? config.shotValue(pack, row) : row[5];
    const value = v === 2 || v === 3 ? v : 0;
    if (!group.years?.length) seasons.add(pack.season);
    if (!isLocated(x, y)) { addScalar(unknown, made, value); continue; }
    if (y > grid.end) { addScalar(far, made, value); continue; }
    const i = grid.index(x, y);
    bins.n[i]++;
    bins.made[i] += made;
    bins.points[i] += made * value;
    if (made && !value) bins.unpriced[i]++;
    if (config.highlight && config.highlight(pack, row)) bins.highlight[i]++;
    if (pointsMode) {
      const key = x + ',' + y;
      let p = locations.get(key);
      if (!p) {
        p = {...scalar(), x, y, i};
        locations.set(key, p);
      }
      addScalar(p, made, value);
    }
  }
  return {label:group.label || 'Selected shots', n:shots.length, bins, unknown, far, locations, seasons};
}

function binStats(data, i) {
  const bin = data.bins;
  return {n:bin.n[i], made:bin.made[i], points:bin.points[i], unpriced:bin.unpriced[i]};
}

function selectedStats(data, sel) {
  if (sel.kind === 'unknown') return data.unknown;
  if (sel.kind === 'spot') return data.locations.get(sel.x + ',' + sel.y) || scalar();
  return binStats(data, sel.index);
}

function valueAt(group, i, metric) {
  const n = group.bins.n[i];
  if (metric === 'share') return group.n ? n / group.n * 100 : null;
  if (metric === 'count') return n;
  if (!n) return null;
  if (metric === 'fg') return group.bins.made[i] / n * 100;
  return group.bins.unpriced[i] ? null : group.bins.points[i] / n;
}

function displayValue(v, metric, difference) {
  if (v == null) return 'Unavailable';
  if (metric === 'count') return integer.format(Math.round(v));
  if (metric === 'pps') return v.toFixed(2);
  const formatted = v !== 0 && Math.abs(v) < 0.1 ?
    v.toLocaleString(undefined, {maximumSignificantDigits:2}) : percent.format(v);
  return formatted + (difference ? ' pp' : '%');
}

function scaleMaximum(x) {
  if (!(x > 0)) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(x));
  return Math.ceil(x / magnitude * 4 - 1e-10) / 4 * magnitude;
}

function scoresFor(data, metric, minimum, grid) {
  const out = new Float64Array(grid.length).fill(NaN);
  for (let i = 0; i < out.length; i++) {
    if (data.bins.n[i] < minimum) continue;
    const v = valueAt(data, i, metric);
    if (v !== null) out[i] = v;
  }
  return out;
}

function differences(a, b, metric, minimum, grid) {
  const out = new Float64Array(grid.length).fill(NaN);
  if (!b || !a.n || !b.n) return out;
  const volume = metric === 'count' || metric === 'share';
  for (let i = 0; i < out.length; i++) {
    // One side may genuinely have zero shots at a spot. Only volume has a defined zero there.
    const na = a.bins.n[i], nb = b.bins.n[i];
    const enough = volume && minimum === 1 ? na + nb > 0 : Math.min(na, nb) >= minimum;
    if (!enough) continue;
    const va = valueAt(a, i, metric), vb = valueAt(b, i, metric);
    if (va !== null && vb !== null) out[i] = va - vb;
  }
  return out;
}

function mix(from, to, amount) {
  const w = clip(amount, 0, 1);
  const parts = [1,3,5].map(i => {
    const lo = parseInt(from.slice(i, i + 2), 16), hi = parseInt(to.slice(i, i + 2), 16);
    return Math.round(lo + w * (hi - lo));
  });
  return 'rgb(' + parts.join(',') + ')';
}

function colour(v, max, metric, diverging, p) {
  let t = max ? Math.abs(v) / max : 0;
  if (metric === 'count' || metric === 'share') t = Math.sqrt(t);
  if (!diverging) return mix(p.low, p.high, t);
  return mix(p.even, v < 0 ? p.negative : p.positive, t);
}

function arcEras(rules, seasons) {
  return (rules.eras || []).filter(e =>
    Array.from(seasons).some(y => +y >= e.first_season && +y <= e.last_season));
}

function strokeArc(ctx, x, y, radius, start = 0, end = TAU) {
  ctx.beginPath(); ctx.arc(x, y, radius, start, end); ctx.stroke();
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function markings(ctx, unit, p, rules, eras, full) {
  const farRim = FAR + BASELINE;
  ctx.save();
  ctx.lineWidth = Math.max(.10, .90 / unit);
  ctx.strokeStyle = p.line;
  ctx.save();
  ctx.beginPath(); ctx.rect(-25, BASELINE, WIDTH, full ? 94 : 47); ctx.clip();
  strokeArc(ctx, 0, HALF, 6);
  line(ctx, -25, HALF, 25, HALF);

  function halfCourt() {
    const keyEnd = BASELINE + rules.free_throw_from_baseline;
    const lanes = new Set(eras.map(e => e.lane_width || rules.lane_width));
    if (!lanes.size) lanes.add(rules.lane_width);
    ctx.strokeStyle = p.line;
    for (const lane of lanes) ctx.strokeRect(-lane / 2, BASELINE, lane, rules.free_throw_from_baseline);
    strokeArc(ctx, 0, keyEnd, 6, 0, Math.PI);
    ctx.setLineDash([.45,.5]); strokeArc(ctx, 0, keyEnd, 6, Math.PI, TAU); ctx.setLineDash([]);
    for (const [j, era] of eras.entries()) {
      const radius = era.arc_radius, corner = Math.min(era.corner_distance, radius);
      const angle = Math.acos(corner / radius);
      ctx.strokeStyle = p.line;
      ctx.setLineDash(eras.length === 1 || j === eras.length - 1 ? [] : j === 0 ? [.36,.46] : [1.2,.55]);
      ctx.beginPath();
      if (era.arc_only) {
        ctx.arc(0, 0, radius, 0, Math.PI);
      } else {
        ctx.moveTo(corner, BASELINE);
        ctx.lineTo(corner, Math.sin(angle) * radius);
        ctx.arc(0, 0, radius, angle, Math.PI - angle);
        ctx.lineTo(-corner, BASELINE);
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.strokeStyle = p.rim; ctx.lineWidth = Math.max(.15, 1.25 / unit);
    line(ctx,-3,-1.25,3,-1.25); strokeArc(ctx,0,0,.75);
    ctx.lineWidth = Math.max(.10,.90 / unit);
  }
  halfCourt();
  if (full) { ctx.save(); ctx.translate(0,farRim); ctx.scale(1,-1); halfCourt(); ctx.restore(); }
  ctx.restore();
  ctx.strokeStyle = p.line;
  ctx.strokeRect(-25 + .055, BASELINE + .055, WIDTH - .11, (full ? 94 : 47) - .11);
  ctx.restore();
}

function drawGrid(ctx, grid, data, vals, model, p, unit) {
  const gutter = Math.min(.09, .65 / unit);
  for (let i = 0; i < vals.length; i++) {
    if (!Number.isFinite(vals[i])) continue;
    const [x1,y1,x2,y2] = grid.bounds(i);
    ctx.fillStyle = colour(vals[i], model.limit, model.metric, model.overlay, p);
    ctx.fillRect(x1 + gutter / 2, y1 + gutter / 2, x2 - x1 - gutter, y2 - y1 - gutter);
  }
}

function drawAreaOutline(ctx, grid, data, p, unit) {
  // Mark the outside edges of adjacent squares containing an attempt in the chosen area.
  const hi = data.bins.highlight;
  ctx.strokeStyle = p.select; ctx.lineWidth = Math.max(.12,1 / unit); ctx.beginPath();
  for (let i = 0; i < hi.length; i++) {
    if (!hi[i]) continue;
    const [x1,y1,x2,y2] = grid.bounds(i);
    if (!((i % grid.cols) && hi[i-1])) { ctx.moveTo(x1,y1); ctx.lineTo(x1,y2); }
    if (i % grid.cols === grid.cols-1 || !hi[i+1]) { ctx.moveTo(x2,y1); ctx.lineTo(x2,y2); }
    if (!hi[i-grid.cols]) { ctx.moveTo(x1,y1); ctx.lineTo(x2,y1); }
    if (!hi[i+grid.cols]) { ctx.moveTo(x1,y2); ctx.lineTo(x2,y2); }
  }
  ctx.stroke();
}

function drawPoints(ctx, data, minimum, p, unit) {
  const points = data.locations;
  const r = Math.max(.12, Math.min(.38, 2.2 / unit));
  ctx.lineWidth = Math.max(.073, 1 / unit);
  for (const point of points.values()) {
    if (data.bins.n[point.i] < minimum) continue;
    const {x,y,n,made} = point;
    if (made) { ctx.strokeStyle = p.made; strokeArc(ctx,x,y,r * (n > made ? 1.32 : 1)); }
    if (n > made) {
      ctx.strokeStyle = p.missed;
      line(ctx,x-r*.74,y-r*.74,x+r*.74,y+r*.74);
      line(ctx,x-r*.74,y+r*.74,x+r*.74,y-r*.74);
    }
  }
}

function locationLabel(sel) {
  if (sel.kind === 'unknown') return 'No recorded location.';
  let x = sel.x, y = sel.y;
  if (sel.kind === 'cell') {
    const [x1,y1,x2,y2] = sel.bounds;
    x = (x1+x2)/2; y = (y1+y2)/2;
  }
  const distance = Math.round(Math.hypot(x, y));
  const side = Math.abs(x) < .6 ? '' : x < 0 ? ', on the left' : ', on the right';
  if (distance <= 1) return 'At the basket.';
  return 'About ' + distance + ' ft from the basket' + side + '.';
}

function statText(label, s, group, metric) {
  if (!s.n) return label + ' · no attempts here.';
  let result = label + ' · ' + integer.format(s.made) + ' of ' + integer.format(s.n) + ' made';
  if (s.n) result += ' (' + displayValue(100*s.made/s.n, 'fg', false) + ')';
  if (metric === 'share' && group.n) result += ', ' + displayValue(100*s.n/group.n, 'share', false) + ' of its shots';
  if (metric === 'pps' && s.n) result += s.unpriced ? ', point value incomplete' : ', ' + (s.points/s.n).toFixed(2) + ' points per shot';
  return result + '.';
}

function el(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Bind the responsive interactive figures to the existing workspace court and captions. */
export function createCourt({rules, onSelect = () => {}, root = document}) {
  const first = root.querySelector('#court');
  const doc = first.ownerDocument, host = first.parentElement, scale = root.querySelector('#scale');
  const info = root.querySelector('#cell-info'), unknown = root.querySelector('#unknown');
  const win = doc.defaultView;
  const second = el(doc, 'canvas');
  second.id = 'court-b'; second.tabIndex = 0; second.setAttribute('role','img');
  const panels = [first, second].map((canvas,i) => {
    const figure = el(doc,'figure','court-figure'), name = el(doc,'figcaption','court-caption');
    const view = el(doc,'div','court-view'), tip = el(doc,'div','court-tooltip');
    tip.hidden = true; tip.setAttribute('aria-hidden','true');
    view.append(canvas,tip); figure.append(name,view); host.append(figure);
    canvas.setAttribute('aria-describedby', 'scale cell-info');
    return {canvas,figure,name,tip,view,back:doc.createElement('canvas'), cohort:i ? 'b' : 'a'};
  });
  panels[1].figure.hidden = true;
  let model = null, selection = null, hover = null, frame = 0, redraw = true;
  let infoSignature = '';
  const currentPalette = () => palettes[doc.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];

  function schedule(base = false) {
    redraw ||= base;
    if (!frame) frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (model) {
        for (const panel of panels) if (!panel.figure.hidden) paint(panel, redraw);
      }
      redraw = false;
    });
  }

  function selectedCell(sel) {
    if (!sel || sel.kind === 'unknown') return -1;
    return sel.kind === 'spot' ? model.grid.index(sel.x,sel.y) : sel.index;
  }

  function paint(panel, base) {
    const {canvas,back} = panel;
    const width = canvas.clientWidth;
    if (!width) return;
    const ratio = Math.min(2.5,win.devicePixelRatio || 1);
    const w = Math.max(1,Math.round(width * ratio)), h = Math.round(w*(model.grid.end - BASELINE)/WIDTH);
    if (back.width !== w || back.height !== h) { back.width = w; back.height = h; base = true; }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const unit = w/WIDTH, p = currentPalette(), data = model[panel.cohort];
    if (base) {
      const ctx = back.getContext('2d');
      ctx.setTransform(1,0,0,1,0,0); ctx.fillStyle = p.floor; ctx.fillRect(0,0,w,h);
      ctx.setTransform(unit,0,0,unit,w/2,-BASELINE*unit);
      if (model.pointsMode) drawPoints(ctx,data,model.minimum,p,unit);
      else drawGrid(ctx,model.grid,data,model.values[panel.cohort],model,p,unit);
      if (model.config.highlight) drawAreaOutline(ctx,model.grid,data,p,unit);
      markings(ctx,unit,p,rules,model.eras[panel.cohort],model.full);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(back,0,0);
    ctx.setTransform(unit,0,0,unit,w/2,-BASELINE*unit);
    function outline(sel, focus) {
      const i = selectedCell(sel);
      if (i < 0) return;
      const [x1,y1,x2,y2] = model.grid.bounds(i);
      const inset = Math.min(.09,(x2-x1)/5,(y2-y1)/5);
      for (const [colour,pixels] of [[p.halo,focus ? 3.3 : 1.8],[p.select,focus ? 1.6 : .9]]) {
        ctx.strokeStyle = colour; ctx.lineWidth = Math.max(.07,pixels*ratio/unit);
        if (sel.kind === 'spot') strokeArc(ctx,sel.x,sel.y,Math.max(.45,4*ratio/unit));
        else ctx.strokeRect(x1+inset,y1+inset,x2-x1-2*inset,y2-y1-2*inset);
      }
    }
    if (!selection || !hover || hover.kind !== selection.kind || selectedCell(hover) !== selectedCell(selection)) outline(hover,false);
    outline(selection,true);
    canvas.dataset.selected = selection ? selection.kind + ':' + selectedCell(selection) : '';
  }

  function addScaleBar(p, labels, overlay) {
    const legend = el(doc,'span','court-scale-graphic');
    const bar = el(doc,'span','court-gradient'); bar.setAttribute('aria-hidden','true');
    bar.style.backgroundImage = overlay ? 'linear-gradient(90deg,'+p.negative+','+p.even+','+p.positive+')' :
      'linear-gradient(90deg,'+p.low+','+p.high+')';
    const ticks = el(doc,'span','court-ticks');
    for (const label of labels) ticks.append(el(doc,'span','',label));
    legend.append(bar,ticks); scale.append(legend);
  }

  function writeLegend() {
    if (!model) return;
    const {a,b,metric,limit,overlay,minimum,pointsMode,full} = model, p = currentPalette();
    const two = !!b && (overlay || model.side);
    scale.replaceChildren();
    if (model.requestDiff && !b) {
      scale.append(el(doc,'span','court-scale-title','Choose a comparison to see the make rate difference.'));
    } else if (pointsMode) {
      const legend = el(doc,'span','court-marks-legend');
      legend.append(el(doc,'span','court-key-made','○  Made'),el(doc,'span','court-key-miss','×  Missed'));
      scale.append(legend,el(doc,'span','court-detail','Both symbols can share a recorded spot. Tap for the counts.'));
    } else if (overlay) {
      const units = metric === 'fg' || metric === 'share' ? ' in percentage points' : '';
      scale.append(el(doc,'span','court-scale-title',metrics[metric]+' difference'+units));
      if (limit > 0) addScaleBar(p,[displayValue(-limit,metric,true),'Even','+'+displayValue(limit,metric,true)],true);
      scale.append(el(doc,'span','court-detail',
        limit > 0 ? 'Orange leans toward '+b.label+'. Blue leans toward '+a.label+'.' :
          model.hasCells ? 'The groups have equal values in every comparable square.' : 'No square meets the comparison filters.'));
      if (model.config.marks === 'shots') scale.append(el(doc,'span','court-detail','Use side by side to see individual makes and misses.'));
    } else {
      scale.append(el(doc,'span','court-scale-title',metrics[metric]+(model.side ? ' · same scale on both courts' : '')));
      if (limit > 0) {
        const middle = metric === 'share' || metric === 'count' ? limit/4 : limit/2;
        const ticks = [displayValue(0,metric,false),displayValue(middle,metric,false),displayValue(limit,metric,false)];
        addScaleBar(p,[...new Set(ticks)],false);
      } else if (model.hasCells) {
        scale.append(el(doc,'span','court-detail','Every visible square has a value of zero.'));
      } else {
        scale.append(el(doc,'span','court-detail','No square meets these filters.'));
      }
    }
    const facts = [];
    if (metric === 'share' && !pointsMode) facts.push('Shares include every selected attempt.');
    if (minimum > 1) facts.push('At least '+integer.format(minimum)+' shots per square'+(overlay?' in both groups.':'.'));
    if (!full && a.far.n + (two ? b.far.n : 0)) {
      facts.push('Full court also shows shots from the other half.');
    }
    if (a.unknown.n || (two && b.unknown.n)) facts.push('Shots without a location stay in the totals.');
    if (metric === 'pps' && (a.bins.unpriced.some(Boolean) || (two && b.bins.unpriced.some(Boolean)))) {
      facts.push('A square stays blank if a made shot has no point value.');
    }
    if (facts.length) scale.append(el(doc,'span','court-detail',facts.join(' ')));
    const eras = model.eras.a;
    if (eras.length > 1 || (two && model.side && model.eras.b.length > 1)) {
      const all = Array.from(new Set(eras.concat(model.side ? model.eras.b : []))).sort((e,f) => e.first_season-f.first_season);
      scale.append(el(doc,'span','court-detail',all.map(e=>e.arc_label+' for '+e.first_season+' to '+e.last_season).join(' · ')+'.'));
    }
  }

  function writeInfo() {
    if (!model) return;
    const sel = hover || selection;
    const showBoth = !!model.b && (model.side || model.overlay);
    const sig = sel ? [sel.kind,sel.cohort,sel.index,sel.x,sel.y,!!selection && sel===selection].join('|') : '';
    if (infoSignature === sig) return;
    infoSignature = sig;
    info.replaceChildren();
    if (!sel) return;
    const groups = showBoth ? ['a','b'] : ['a'];
    info.append(el(doc,'strong','court-location',locationLabel(sel)));
    for (const id of groups) {
      const g = model[id], stats = selectedStats(g,sel);
      info.append(el(doc,'span','court-detail',statText(g.label,stats,g,model.metric)));
    }
    if (model.overlay && sel.kind === 'cell' && Number.isFinite(model.values.a[sel.index])) {
      info.append(el(doc,'span','court-detail',gapText(model.values.a[sel.index])));
    }
    if (sel === selection) {
      const log = root.querySelector('#log');
      if (log) {
        const action = el(doc,'button','court-view-shots','See these shots');
        action.type = 'button';
        action.addEventListener('click', () => {
          log.open = true;
          log.querySelector('summary')?.focus();
          log.scrollIntoView({block:'nearest'});
        });
        info.append(action);
      }
    }
    if (sel === selection && showBoth) {
      const switchTo = sel.cohort === 'a' ? 'b' : 'a';
      const label = 'Select '+model[switchTo].label;
      const button = el(doc,'button','court-change-side',label);
      button.type = 'button'; button.addEventListener('click', () => {
        setSelected({...selection,cohort:switchTo});
        info.querySelector('.court-change-side')?.focus();
      });
      info.append(button);
    }
  }

  function setSelected(next) {
    selection = next; hover = null;
    infoSignature = '\0'; writeInfo(); schedule(); onSelect(next);
  }

  function clear(notify = true) {
    const had = !!selection;
    selection = null; hover = null; infoSignature = '\0';
    writeInfo(); schedule();
    if (had && notify) onSelect(null);
  }

  function makeCell(index, cohort) {
    return {kind:'cell',cohort,index,full:model.full,size:model.grid.size,bounds:model.grid.bounds(index)};
  }

  function target(e, panel, preferExact) {
    const c = panel.canvas, b = c.getBoundingClientRect();
    const x = clip((e.clientX - b.left - c.clientLeft) / c.clientWidth * WIDTH - WIDTH/2,-25,25);
    const y = clip((e.clientY - b.top - c.clientTop) / c.clientHeight * (model.grid.end-BASELINE)+BASELINE,BASELINE,model.grid.end);
    const i = model.grid.nearest(x,y);
    if (preferExact && model.pointsMode) {
      // Search only the adjacent recorded locations when a user taps, never on mousemove.
      const group = model[panel.cohort];
      let nearest = null, squareDistance = (Math.max(5,c.clientWidth < 300 ? 7 : 5) * WIDTH / c.clientWidth) ** 2;
      for (const point of group.locations.values()) {
        if (group.bins.n[point.i] < model.minimum) continue;
        const d = (point.x-x)**2 + (point.y-y)**2;
        if (d < squareDistance) {nearest=point; squareDistance=d;}
      }
      if (nearest) return {kind:'spot',cohort:panel.cohort,x:nearest.x,y:nearest.y,full:model.full,size:model.grid.size};
    }
    return makeCell(i,panel.cohort);
  }

  function preview(sel) {
    if (hover?.kind === sel?.kind && hover?.cohort === sel?.cohort && hover?.index === sel?.index) return;
    hover=sel; writeInfo(); schedule();
  }

  for (const panel of panels) {
    panel.canvas.addEventListener('pointermove', e => {
      if (model && e.pointerType !== 'touch') preview(target(e,panel,false));
    });
    panel.canvas.addEventListener('pointerleave', () => preview(null));
    panel.canvas.addEventListener('click', e => {
      if (model) setSelected(target(e,panel,true));
    });
    panel.canvas.addEventListener('keydown', e => {
      if (!model) return;
      if (e.key === 'Escape') { e.preventDefault(); clear(); return; }
      const directions = {ArrowDown:[0,1],ArrowUp:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
      const direction = directions[e.key];
      if (!direction && !['Enter',' '].includes(e.key)) return;
      e.preventDefault();
      const cursor = hover || selection;
      const i = selectedCell(cursor) >= 0 ? selectedCell(cursor) : model.grid.index(0,0);
      if (!direction) { setSelected(makeCell(i,panel.cohort)); return; }
      const col = clip(i % model.grid.cols + direction[0],0,model.grid.cols-1);
      const row = clip(Math.floor(i/model.grid.cols) + direction[1],0,model.grid.rows-1);
      preview(makeCell(row*model.grid.cols+col,panel.cohort));
    });
    panel.canvas.addEventListener('blur', () => preview(null));
  }
  unknown.addEventListener('click', () => {
    if (!model) return;
    setSelected({kind:'unknown',cohort:(model.a.unknown.n || !model.b ? 'a' : 'b')});
  });
  const observer = new ResizeObserver(() => schedule(true));
  for (const panel of panels) observer.observe(panel.canvas);
  const theme = new MutationObserver(() => {writeLegend(); schedule(true);});
  theme.observe(doc.documentElement,{attributes:true,attributeFilter:['data-theme']});

  function update(config) {
    const had = !!selection;
    hover=null; selection=null; infoSignature='\0';
    const full = !!config.full, grid = gridFor(config.size,full);
    const requestDiff = config.metric === 'diff';
    const overlay = !!config.b && (config.layout === 'overlay' || requestDiff);
    const side = !!config.b && !overlay && config.layout === 'side';
    const pointsMode = config.marks === 'shots' && !overlay && !requestDiff;
    const metric = requestDiff ? 'fg' : config.metric in metrics ? config.metric : 'share';
    const minimum = Math.max(1,Math.floor(Number(config.minimum)) || 1);
    const a = collect(config.a || {},grid,config,pointsMode);
    const b = side || overlay ? collect(config.b,grid,config,pointsMode) : null;
    const va = overlay || requestDiff ? differences(a,b,metric,minimum,grid) : scoresFor(a,metric,minimum,grid);
    const vb = side ? scoresFor(b,metric,minimum,grid) : null;
    let peak = 0, hasCells = false;
    for (const scores of vb ? [va,vb] : [va]) {
      for (const v of scores) if (Number.isFinite(v)) {peak = Math.max(peak,Math.abs(v)); hasCells=true;}
    }
    const periods = overlay ? new Set([...a.seasons,...b.seasons]) : a.seasons;
    model = {a,b,config,full,grid,overlay,side,pointsMode,requestDiff,metric,minimum,hasCells,
      values:{a:va,b:vb}, limit:scaleMaximum(peak),
      eras:{a:arcEras(rules,periods),b:side?arcEras(rules,b.seasons):[]}};
    host.dataset.layout = side ? 'side' : overlay ? 'overlay' : 'single';
    host.dataset.full = String(full); panels[1].figure.hidden = !side;
    for (const panel of panels) {
      if (panel.figure.hidden) {
        panel.name.replaceChildren();panel.tip.textContent='';panel.tip.hidden=true;
        panel.canvas.setAttribute('aria-label','Comparison court');
        panel.canvas.width=1;panel.canvas.height=1;panel.back.width=1;panel.back.height=1;
        continue;
      }
      const group = model[panel.cohort];
      const title = overlay ? a.label+' vs '+b.label : group.label;
      panel.name.replaceChildren(el(doc,'strong','',title));
      if (!overlay) panel.name.append(el(doc,'span','court-attempt-count',integer.format(group.n)+' shots'));
      panel.canvas.style.aspectRatio = WIDTH+' / '+(grid.end-BASELINE);
      panel.canvas.setAttribute('aria-label', title+'. Shot map. Arrow keys explore. Enter selects a square. Escape clears.');
      panel.canvas.dataset.arcs = model.eras[panel.cohort].map(e=>e.id).join(',');
      panel.canvas.dataset.scaleMax = String(model.limit);
    }
    const both = side || overlay;
    const unknownCount = a.unknown.n+(both?b.unknown.n:0);
    unknown.hidden = !config.showUnknown; unknown.disabled = !unknownCount;
    unknown.textContent = 'No recorded location · '+(both ? a.label+' '+integer.format(a.unknown.n)+' · '+b.label+' '+integer.format(b.unknown.n) :
      integer.format(a.unknown.n)+' '+(a.unknown.n===1?'shot':'shots'));
    writeLegend(); writeInfo(); schedule(true);
    if (had) onSelect(null);
  }
  return {update, clear, destroy() { observer.disconnect(); theme.disconnect(); win.cancelAnimationFrame(frame); }};
}
