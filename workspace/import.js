// Private files are decoded, mapped and held in memory in this tab.
const MISSING = new Set(['', 'NA', 'N/A', 'NaN', 'nan', 'NULL', 'null']);
const clean = raw => { const value = String(raw ?? '').trim(); return MISSING.has(value) ? '' : value; };
const norm = raw => clean(raw).toLowerCase().replace(/[^a-z0-9]/g, '');
const num = raw => { const v = clean(raw); return v && Number.isFinite(Number(v)) ? Number(v) : null; };
const numberFormat = new Intl.NumberFormat('en');
const plural = (count, word) => numberFormat.format(count) + ' ' + word + (count === 1 ? '' : 's');
const gameKey = (...parts) => JSON.stringify(parts);
const fieldDefinitions = [
  ['result', 'Made or missed', 'shot_result shot_made_flag field_goal_made made is_made_shot shot_made is_made made_flag make result outcome'],
  ['category', 'Shot category', 'sub_type shot_category shot_style type_text action_type shot_type category'],
  ['value', 'Two or three point attempt', 'shot_value attempt_value field_goal_value shot_point_value shot_type points_possible'],
  ['x', 'Across the court', 'coordinate_x_raw x_legacy loc_x lateral_ft x_ft shot_x x'],
  ['y', 'Toward the opposite basket', 'coordinate_y_raw y_legacy loc_y depth_ft y_ft shot_y y'],
  ['team', 'Team name', 'team_display_name team_name team_full_name team_tricode team_abbreviation shooting_team team'],
  ['player', 'Shooter name', 'player_name athlete_name_1 player_full_name person_name athlete_display_name shooter_name shooter player'],
  ['year', 'Season', 'season season_year league_year year'],
  ['date', 'Game date', 'game_date game_date_est game_date_time date gamedate'],
  ['game', 'Game identifier', 'game_id game_code match_id contest_id game'],
  ['phase', 'Regular season, playoffs or practice', 'season_type season_stage game_phase game_type stage scope phase'],
  ['period', 'Quarter', 'period_number period quarter qtr'],
  ['clock', 'Time left in the quarter', 'clock_display_value clock game_clock clock_seconds seconds_remaining time_remaining'],
  ['points', 'Points on this event', 'score_value event_points points_scored points pts'],
  ['event', 'Event or action', 'event_type action_type event_name play_type type_text event action'],
  ['fg', 'Field goal flag', 'is_field_goal field_goal_attempt is_field_goal_attempt shot_attempted_flag is_shot_attempt'],
  ['teamId', 'Team identifier', 'team_id shooting_team_id team_code'],
  ['playerId', 'Shooter identifier', 'person_id player_id athlete_id_1 shooter_id athlete_id'],
  ['opponent', 'Opponent name', 'opponent_team_name opponent_name opposing_team opponent_tricode opponent'],
  ['opponentId', 'Opponent identifier', 'opponent_team_id opponent_id opposing_team_id'],
  ['homeId', 'Home team identifier', 'home_team_id home_id hometeamid'],
  ['awayId', 'Away team identifier', 'away_team_id away_id visitor_team_id visiting_team_id'],
  ['eventId', 'Unique event identifier', 'event_id action_number action_id play_id shot_id order_index event_num game_event_id'],
  ['film', 'Film link', 'film_url video_url clip_url video_link film_link clip_link film video'],
  ['pos', 'Possession identifier', 'possession_id possession_number possession_no turn_id possession turn'],
  ['posTeam', 'Team with possession', 'possession_team_name offensive_team_name team_in_possession offense_team offensive_team possession_team'],
  ['posTeamId', 'Identifier of team with possession', 'possession_team_id offensive_team_id offense_team_id'],
  ['play', 'Play called at the start', 'play_call called_play offensive_play play_name playcall set_name'],
  ['posPts', 'Final points for the whole possession', 'possession_points total_possession_points points_on_possession turn_points'],
  ['order', 'Event sequence number', 'order_index action_number event_order sequence_number event_sequence sequence'],
];
const tagAliases = ['tags', 'tag', 'play_tag', 'team_tag', 'play_call', 'called_play', 'play_name', 'coverage', 'action_tag'];
const kindName = {private:'Team file', espn:'ESPN shot file', wnba:'WNBA Stats shot file'};
const knownShot = /shot|jumper|layup|floater|runner|hook|fingerroll|dunk|putback|tipin|threepoint|twopoint|fieldgoal|^[23]pt/;
const freeThrow = /freethrow|^ft(?:make|miss|made|attempt)?$/;
const otherEvent = /turnover|violation|timeout|rebound|foul|free.?throw|substitution|jumpball|review|ejection|^steal$|^block$|^pass$|^assist$|^possession|^start|^end|noshot|^screen$|^turnend/;

export function parseDelimited(input) {
  const source = String(input).replace(/^\uFEFF/, '');
  const counts = new Map([[',',0], ['\t',0], [';',0]]);
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i+1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted) {
      if (c === '\n' || c === '\r') break;
      if (counts.has(c)) counts.set(c, counts.get(c)+1);
    }
  }
  const delimiter = [...counts].sort((a,b) => b[1]-a[1])[0][0];
  const records = [];
  let row = [], value = '', closed = false;
  quoted = false;
  const finish = () => {
    row.push(value);
    if (row.some(field => field.trim() !== '')) records.push(row);
    row = []; value = ''; closed = false;
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (source[i+1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === delimiter) {
      row.push(value); value = ''; closed = false;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && source[i+1] === '\n') i++;
      finish();
    } else if (closed) {
      if (c !== ' ' && c !== '\t') throw new Error('There is text after a closing quotation mark on row ' + (records.length+1) + '.');
    } else if (c === '"') {
      if (value !== '') throw new Error('A quotation mark in an unquoted field needs to be doubled inside quotes on row ' + (records.length+1) + '.');
      quoted = true;
    } else value += c;
  }
  if (quoted) throw new Error('The file ends inside a quoted field. Check the last quotation mark.');
  finish();
  if (!records.length || records[0].length < 2) throw new Error('A header with at least two columns is required.');
  const [headers, ...rows] = records;
  if (!rows.length) throw new Error('The file has headers and no data rows.');
  return {headers:headers.map(clean), rows};
}

export function guessColumns(headers) {
  const names = headers.map(norm);
  const find = aliases => aliases.split(' ').map(a => names.indexOf(norm(a))).find(i => i >= 0) ?? -1;
  const fields = Object.fromEntries(fieldDefinitions.map(([k,,aliases]) => [k,find(aliases)]));
  fields.tags = names.flatMap((name,i) => tagAliases.some(a => norm(a) === name) ? [i] : []);
  const espn = find('coordinate_x_raw') >= 0 && (find('type_text') >= 0 || find('athlete_id_1') >= 0);
  const league = (find('x_legacy') >= 0 && find('shot_result') >= 0) || (find('loc_x') >= 0 && find('shot_made_flag') >= 0);
  if (espn && fields.eventId < 0) fields.eventId = find('id');
  return {fields, source:espn ? 'espn' : league ? 'wnba' : 'private', coords:espn ? 'espn' : league ? 'tenths' : 'feet'};
}

function yearOf(raw) {
  const match = /^(\d{4})(?:\.0)?$/.exec(clean(raw));
  const value = match ? Number(match[1]) : 0;
  return value >= 1997 && value <= 2100 ? value : null;
}
function dateOf(raw) {
  const s = clean(raw);
  if (!s) return '';
  let parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T| |$)/.exec(s)?.slice(1);
  if (!parts) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: |$)/.exec(s);
    if (m) parts = [m[3],m[1],m[2]];
  }
  if (!parts && /^\d{8}$/.test(s)) parts = [s.slice(0,4),s.slice(4,6),s.slice(6,8)];
  if (!parts) return '';
  const [year,month,day] = parts.map(Number);
  const d = new Date(Date.UTC(year,month-1,day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month-1 && d.getUTCDate() === day ? d.toISOString().slice(0,10) : '';
}
function gamePhase(raw, source, game, fallback) {
  const s = norm(raw);
  if (s.includes('allstar')) return 'allstar';
  if (/playoff|postseason|^po$|^finals$/.test(s)) return 'playoffs';
  if (/regular|^rs$/.test(s)) return 'regular';
  if (/practice|scrimmage/.test(s)) return 'practice';
  if (s && /preseason|exhibition|special|cupfinal/.test(s)) return 'other';
  if (source === 'espn' && ['2','3'].includes(s)) return s === '2' ? 'regular' : 'playoffs';
  if (source === 'wnba' && /^\d{7,10}$/.test(game)) {
    const phase = {'2':'regular','4':'playoffs','3':'allstar'}[game.padStart(10,'0')[2]];
    if (phase) return phase;
  }
  return !s ? fallback || 'unknown' : 'unknown';
}
function quarter(raw) {
  const q = norm(raw);
  const ot = /^ot(\d+)?$/.exec(q);
  if (ot) return 4 + Number(ot[1] || 1);
  const match = /^(?:q|quarter|period)?(\d{1,2})$/.exec(q);
  return match && Number(match[1]) > 0 ? Number(match[1]) : 0;
}
function clock(raw) {
  const v = clean(raw);
  const mx = /^(?:PT(\d+)M(\d+(?:\.\d+)?)S|(\d+):(\d+(?:\.\d+)?))$/i.exec(v);
  if (mx) {
    const min = Number(mx[1] ?? mx[3]), sec=Number(mx[2] ?? mx[4]);
    return sec < 60 ? min*60+sec : null;
  }
  const seconds = num(v);
  return seconds !== null && seconds >= 0 ? seconds : null;
}
export function safeFilm(raw) {
  const s = clean(raw);
  if (!/^https:\/\//i.test(s)) return '';
  try { const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; }
  catch { return ''; }
}
function bool(raw) {
  const n = norm(raw);
  if (['1','true','yes','y','made','make','makes','hit','madeshot','shotmade','basketmade','good','successful'].includes(n)) return 1;
  if (['0','false','no','n','miss','missed','misses','missedshot','shotmissed','blocked','blockedshot','failed','nogood'].includes(n)) return 0;
  return null;
}
function shotWorth(raw) {
  const s = norm(raw);
  if (/^(2|2pt|2pts|2point|2pointer|2ptfieldgoal|two|twopoints?|twopointer)$/.test(s)) return 2;
  if (/^(3|3pt|3pts|3point|3pointer|3ptfieldgoal|three|threepoints?|threepointer)$/.test(s)) return 3;
  return 0;
}
function identify(get, source) {
  const ev = norm(get('event')), cat = norm(get('category')), result = norm(get('result'));
  const points = num(get('points')), flag = bool(get('fg'));
  if (flag === 0 || freeThrow.test(cat) || freeThrow.test(ev) || otherEvent.test(ev) || otherEvent.test(cat) ||
      otherEvent.test(result) || points === 1) return {kind:'other'};
  const shotLike = flag === 1 || knownShot.test(cat) || knownShot.test(ev);
  if (source === 'espn' && !shotLike) return {kind:'other'};
  let made = bool(get('result'));
  if (made == null && ev && !/^[01]$/.test(ev)) made = bool(ev);
  const pointResult = num(get('result'));
  if (made == null && (pointResult === 2 || pointResult === 3)) made = 1;
  if (made == null && [0,2,3].includes(points) && (shotLike || (!ev && !cat))) made = Number(points > 0);
  if (made == null) return {kind:shotLike || result ? 'ambiguous' : 'other'};
  if (points != null && (![0,2,3].includes(points) || made !== Number(points > 0))) return {kind:'ambiguous'};
  let value = shotWorth(get('value'));
  if (!value) {
    const text = cat+' '+ev+' '+norm(get('value'));
    if (/threepoint|3point|3pt/.test(text)) value = 3;
    else if (/twopoint|2point|2pt/.test(text)) value = 2;
  }
  const scored = points === 2 || points === 3 ? points : (pointResult === 2 || pointResult === 3 ? pointResult : 0);
  if (made && scored) {
    if (value && value !== scored) return {kind:'ambiguous'};
    value = scored;
  }
  return {kind:'shot', made, value};
}
function position(get, row, names, options, season) {
  let x=num(get('x')), y=num(get('y'));
  if (x == null || y == null) return [null,null];
  switch (options.coords) {
  case 'espn': {
    x = 25-x;
    const home=get('homeId'), away=get('awayId'), team=get('teamId');
    const cx=num(row[names.indexOf('coordinatex')]), cy=num(row[names.indexOf('coordinatey')]);
    if (home && away && team && cx != null && cy != null) {
      const sign = team === home ? 1 : team === away ? -1 : 0;
      if (!sign || Math.abs(41.75-cx*sign-y) > .00001 || Math.abs(cy*sign-x) > .00001) return [null,null];
    }
    break;
  }
  case 'baseline': x -= 25; y -= 5.25; break;
  case 'metres': x /= .3048; y /= .3048; break;
  case 'tenths': x /= 10; y /= 10; break;
  }
  const providerOrigin = options.source !== 'private' && season <= 2010 && x === 0 && y === 0;
  return providerOrigin || x < -25 || x > 25 || y < -5.25 || y > 88.75 ? [null,null] : [x,y];
}
function intern(map, array, key, entry) {
  if (map.has(key)) return map.get(key);
  const i = array.length; map.set(key,i); array.push(entry); return i;
}
const identity = (id,name,fallback='') => id || (name ? 'name:'+name.toLowerCase() : fallback);
function teamIndex(state, id, name) {
  const key=identity(id,name,'?'), label=name || (id ? 'Team '+id : 'Unknown team');
  const i=intern(state.teams,state.pack.teams,key,[key,label]);
  if (name && state.pack.teams[i][1] === 'Team '+id) state.pack.teams[i][1]=name;
  return i;
}
function createState(season, options) {
  const pack={season,source:options.source,label:options.label,teams:[],players:[],games:[],categories:[],rows:[],possessions:[],completeTurns:Boolean(options.complete)};
  return {pack,teams:new Map(),players:new Map(),games:new Map(),categories:new Map(),turns:new Map(),teamGames:new Map(),eventIds:new Set(),turnIds:new Set()};
}

// The private shot pack uses the public atlas row layout; optional columns follow the coordinates.
export function mapRecords({headers,rows}, options) {
  const states = new Map(), names=headers.map(norm), config=options.fields;
  const stats={read:rows.length,shots:0,makes:0,mapped:0,other:0,ambiguous:0,badWidth:0,noYear:0,incompleteTurns:0,duplicateEvents:0,crossFileEvents:0,unknownValue:0,turns:0,missingFilm:0,conflictingTurns:0};
  const locationPreview=[];
  for (let rowNo=0; rowNo<rows.length; rowNo++) {
    const row=rows[rowNo];
    if (row.length !== headers.length) { stats.badWidth++; continue; }
    const get=k=>clean(row[config[k]]);
    const rawGame=get('game'), date=dateOf(get('date'));
    const season=yearOf(get('year')) || (!get('year') && yearOf(date.slice(0,4))) || (!get('year') && yearOf(options.fallbackYear));
    const invalidProviderDate=options.source!=='private' && get('date') && (!date || date.slice(0,4)!==String(season));
    if (!season || invalidProviderDate) { stats.noYear++; continue; }
    const item=identify(get,options.source), explicitPos=get('pos');
    const includeTurn=options.complete && explicitPos;
    if (item.kind !== 'shot') stats[item.kind]++;
    if (options.complete && (!explicitPos || !rawGame || !(get('posTeamId') || get('posTeam') || get('teamId') || get('team')))) {
      // A truly neutral event outside a possession has no effect on its outcome.
      if (explicitPos || item.kind !== 'other' || /turnover|freethrow/.test(norm(get('event'))+norm(get('category')))) stats.incompleteTurns++;
    }
    if (item.kind !== 'shot' && !includeTurn) continue;
    let state=states.get(season);
    if (!state) { state=createState(season,options); states.set(season,state); }
    const pack=state.pack, ti=teamIndex(state,get('teamId'),get('team'));
    const hasOwner=!!(get('posTeamId') || get('posTeam'));
    const ownerIsTeam=(!get('posTeamId') && get('posTeam') && get('posTeam').toLowerCase()===get('team').toLowerCase());
    const owner=hasOwner && !ownerIsTeam ? teamIndex(state,get('posTeamId'),get('posTeam')) : ti;
    let opponentId=get('opponentId'), opponentName=get('opponent');
    if (!opponentId && !opponentName && get('teamId')) {
      if (get('homeId') === get('teamId')) opponentId=get('awayId');
      else if (get('awayId') === get('teamId')) opponentId=get('homeId');
    }
    const oi=(opponentId || opponentName) ? teamIndex(state,opponentId,opponentName) : -1;
    const phase=gamePhase(get('phase'),options.source,rawGame,options.fallbackPhase);
    const gs=rawGame || 'Unidentified game ('+options.label+')';
    const gi=intern(state.games,pack.games,gs,[gs,rawGame ? date : '',phase,[]]);
    if (rawGame) {
      if (date && pack.games[gi][1] && date !== pack.games[gi][1]) throw new Error('One game identifier has two different dates. Match a unique game column.');
      if (rawGame && phase !== 'unknown' && pack.games[gi][2] !== 'unknown' && phase !== pack.games[gi][2]) throw new Error('One game identifier has two different game types. Check the game and game type columns.');
      if (date) pack.games[gi][1]=date;
      if (phase !== 'unknown') pack.games[gi][2]=phase;
    }
    const sides=pack.games[gi][3];
    for (const side of [ti,owner,oi]) if (side >= 0 && pack.teams[side][0] !== '?' && !sides.includes(side)) sides.push(side);
    const tags=[...new Set([...(config.tags || []).flatMap(i=>clean(row[i]).split(/[|;]/)), get('play')].map(clean).filter(Boolean))];
    const period=quarter(get('period'));
    let turn=null;
    if (includeTurn && rawGame && pack.teams[owner][0] !== '?') {
      const turnKey=gameKey(gs,pack.teams[owner][0],period,explicitPos);
      turn=state.turns.get(turnKey);
      if (!turn) {
        turn={game:gi,team:owner,opponent:owner === ti ? oi : ti,id:explicitPos,tags:[],period,play:'',shots:0,makes:0,points:null,pointsKnown:false,fgPoints:0,fgPointsKnown:true,firstShot:null,actions:[]};
        state.turns.set(turnKey,turn);
        state.turnIds.add(gameKey(season,...JSON.parse(turnKey)));
      }
      for (const tag of tags) if (!turn.tags.includes(tag)) turn.tags.push(tag);
      const played=get('play');
      if (played && turn.play && played !== turn.play) {turn.play=''; turn.ambiguousPlay=true;}
      if (played && !turn.ambiguousPlay) turn.play=played;
      const final=num(get('posPts'));
      if (final != null) {
        if (!Number.isInteger(final) || final < 0 || (turn.pointsKnown && turn.points !== final)) stats.conflictingTurns++;
        else {turn.points=final;turn.pointsKnown=true;}
      }
    }
    const eventId=get('eventId'), team=pack.teams[ti][0];
    const scopeKey=gameKey(season,gs,team);
    if (item.kind === 'shot' && rawGame) {
      state.teamGames.set(scopeKey,(state.teamGames.get(scopeKey) ?? true) && Boolean(eventId));
    }
    if (item.kind === 'shot' && rawGame && eventId) {
      const eventKey=gameKey(season,gs,eventId);
      if (options.excludeEvents?.has(eventKey)) {stats.crossFileEvents++;stats.duplicateEvents++;continue;}
      if (state.eventIds.has(eventKey)) { stats.duplicateEvents++;continue; }
      state.eventIds.add(eventKey);
    }
    if (turn && get('event')) turn.actions.push({label:get('event'),order:num(get('order')),row:rowNo});
    if (item.kind !== 'shot') continue;
    const player=get('player'), playerId=get('playerId');
    const pk=playerId || (player ? 'name:'+team+':'+player.toLowerCase() : '?');
    const pi=intern(state.players,pack.players,pk,[pk,player || (playerId ? 'Player '+playerId : 'Unknown shooter')]);
    const category=get('category') || 'Unspecified';
    const ci=intern(state.categories,pack.categories,category,category);
    const [x,y]=position(get,row,names,options,season);
    const film=safeFilm(get('film'));
    if (get('film') && !film) stats.missingFilm++;
    const shotIndex=pack.rows.length;
    pack.rows.push([gi,ti,pi,period,clock(get('clock')),item.value,item.made,ci,x,y,tags,film,explicitPos,oi]);
    stats.shots++; stats.makes+=item.made;
    if (x !== null) {
      stats.mapped++;
      if (locationPreview.length < 180) locationPreview.push([x,y,item.made]);
    }
    if (!item.value) stats.unknownValue++;
    if (turn) {
      if (turn.team !== ti && team !== '?') stats.conflictingTurns++;
      turn.shots++;turn.makes+=item.made;turn.fgPoints+=item.made*item.value;
      if (item.made && !item.value) turn.fgPointsKnown=false;
      const seq=num(get('order'));
      if (turn.firstShot == null || (seq != null && turn.firstOrder != null && seq < turn.firstOrder)) {
        turn.firstShot=shotIndex; turn.firstOrder=seq;
      }
    }
  }
  const packs=[], eventIds=new Set(), turnIds=new Set(), teamGames=new Map();
  for (const state of states.values()) {
    for (const turn of state.turns.values()) {
      if (turn.pointsKnown && turn.points < turn.fgPoints) stats.conflictingTurns++;
      if (turn.actions.every(a=>a.order !== null)) turn.actions.sort((a,b)=>a.order-b.order || a.row-b.row);
      turn.actions=turn.actions.map(a=>a.label);
      delete turn.firstOrder; delete turn.ambiguousPlay;
      state.pack.possessions.push(turn);stats.turns++;
    }
    for (const id of state.eventIds) eventIds.add(id);
    for (const id of state.turnIds) turnIds.add(id);
    for (const [key,allIds] of state.teamGames) teamGames.set(key,allIds);
    if (state.pack.rows.length || state.pack.possessions.length) packs.push(state.pack);
  }
  return {packs,stats,locationPreview,eventIds,teamGames,turnIds};
}

async function decodeLocalFile(file) {
  const magic=new Uint8Array(await file.slice(0,4).arrayBuffer());
  if (magic[0]===80 && magic[1]===75) throw new Error('Open a CSV inside the ZIP archive. Gzipped CSV files can be opened directly.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  let decoded=bytes;
  if (bytes[0]===31 && bytes[1]===139) {
    if (!globalThis.DecompressionStream) throw new Error('Open the uncompressed CSV in this browser.');
    decoded=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  const hash=await crypto.subtle.digest('SHA-256',decoded);
  let source;
  try { source=new TextDecoder('utf-8',{fatal:true}).decode(decoded); }
  catch { throw new Error('Save the CSV using UTF-8, then open it again.'); }
  return {hash:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''),...parseDelimited(source)};
}

function previewCourt(canvas,points) {
  const ctx=canvas.getContext('2d');
  if (!ctx) return;
  const w=canvas.width,h=canvas.height;
  ctx.clearRect(0,0,w,h);
  const hpad=5, scale=Math.min((w-2*hpad)/94,(h-2*hpad)/50);
  const x0=(w-94*scale)/2,y0=(h-50*scale)/2;
  const along=y=>x0+(y+5.25)*scale,across=x=>y0+(x+25)*scale;
  const colour=getComputedStyle(canvas).color||'#345';
  ctx.strokeStyle=colour;ctx.lineWidth=1;
  ctx.strokeRect(x0,y0,94*scale,50*scale);
  ctx.beginPath();ctx.moveTo(along(41.75),y0);ctx.lineTo(along(41.75),y0+50*scale);ctx.stroke();
  for (const y of [0,83.5]) {ctx.beginPath();ctx.arc(along(y),across(0),1.1*scale,0,2*Math.PI);ctx.stroke();}
  for (const [x,y,made] of points) {
    ctx.beginPath();ctx.arc(along(y),across(x),2.2,0,Math.PI*2);
    if (made) {ctx.fillStyle='#2888bd';ctx.fill();} else {ctx.strokeStyle='#ce692b';ctx.stroke();}
  }
}

function fieldSelect(key,caption,headers,selected) {
  const label=document.createElement('label');
  label.append(document.createTextNode(caption));
  const el=document.createElement('select');el.id='map-'+key;el.dataset.map=key;
  el.add(new Option('Unused','-1'));
  headers.forEach((header,index)=>el.add(new Option(header || 'Column '+(index+1),String(index))));
  el.value=String(selected ?? -1);label.append(el);return label;
}

function mappingControls(current,byId) {
  const container=byId('mapping-fields');container.replaceChildren();
  const mode=document.createElement('label');mode.append(document.createTextNode('File format'));
  const format=document.createElement('select');format.id='import-format';
  for (const [value,name] of Object.entries(kindName))format.add(new Option(name,value));
  format.value=current.guess.source;mode.append(format);container.append(mode);
  const more=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='Game, possession and film columns';more.append(summary);
  const grid=document.createElement('div');grid.className='fields';more.append(grid);
  const main=new Set(['result','value','category','team','player','x','y','year','game','points','event']);
  for (const [key,title] of fieldDefinitions) {
    const target=main.has(key)?container:grid;
    target.append(fieldSelect(key,title,current.headers,current.guess.fields[key]));
  }
  const tagLabel=document.createElement('label');tagLabel.append(document.createTextNode('Team tag columns'));
  const tagSelect=document.createElement('select');tagSelect.id='map-tags';tagSelect.multiple=true;
  current.headers.forEach((h,i)=>{
    const opt=new Option(h||'Column '+(i+1),String(i));
    opt.selected=current.guess.fields.tags.includes(i);tagSelect.add(opt);
  });
  tagLabel.append(tagSelect);grid.append(tagLabel);
  more.style.gridColumn='1 / -1';container.append(more);
}

function mappingOptions(file,byId) {
  const fields=Object.fromEntries(fieldDefinitions.map(([key])=>[key,Number(byId('map-'+key).value)]));
  fields.tags=Array.from(byId('map-tags').selectedOptions,o=>Number(o.value));
  return {fields,coords:byId('coords').value,source:byId('import-format').value,
    label:file.name,complete:byId('complete-turns').checked,fallbackYear:byId('fallback-year').value,
    fallbackPhase:byId('fallback-phase').value};
}

function checkColumns(config) {
  const f=config.fields;
  if ((f.x<0) !== (f.y<0)) throw new Error('Match both location columns, or leave both unused.');
  if (f.year<0 && f.date<0 && !yearOf(config.fallbackYear)) throw new Error('Choose a season or date column, or enter a season below.');
  if (f.result<0 && f.points<0 && f.event<0 && !(config.complete && f.pos>=0)) throw new Error('Choose the made or missed column, or a points or event column.');
  if (config.complete && (f.game<0 || f.pos<0 || [f.team,f.teamId,f.posTeam,f.posTeamId].every(n=>n<0))) {
    throw new Error('A complete possession file needs a game, team and possession identifier.');
  }
}

function countsMessage(s) {
  const notes=[plural(s.shots,'shot'),plural(s.makes,'make'),numberFormat.format(s.mapped)+' with locations'];
  if (s.turns) notes.push(plural(s.turns,'possession'));
  if (s.unknownValue)notes.push(numberFormat.format(s.unknownValue)+' missing a two or three point label');
  if (s.other)notes.push(plural(s.other,'other event'));
  if (s.ambiguous)notes.push(plural(s.ambiguous,'unclear outcome')+' skipped');
  if (s.badWidth)notes.push(plural(s.badWidth,'row')+' skipped for an extra or missing field');
  if (s.noYear)notes.push(plural(s.noYear,'row')+' skipped for a missing or conflicting season');
  if (s.duplicateEvents)notes.push(plural(s.duplicateEvents,'duplicate event')+' skipped');
  if (s.missingFilm)notes.push(plural(s.missingFilm,'invalid film link')+' skipped');
  return notes.join(' · ');
}

export function setupImporter({onChange=()=>{},root=document}={}) {
  const byId=id=>root.getElementById(id);
  const panel=byId('importer'),drop=byId('drop-area'),mapping=byId('mapping'),status=byId('import-status');
  const browse=byId('local-files'),use=byId('apply-file'),skip=byId('skip-file'),preview=byId('preview-text');
  const files=[],queue=[],groups=new Map();
  let active=null,busy=false,generation=0,source='private';
  const localGroup=document.createElement('label'),groupChoice=document.createElement('select');
  localGroup.append(document.createTextNode('Team file set'),groupChoice);
  groupChoice.id='private-set';localGroup.hidden=true;
  byId('feed').closest('label').after(localGroup);
  const groupPacks=()=>groups.get(source)?.entries.flatMap(entry=>entry.packs)||[];
  const refreshChoice=()=>{
    groupChoice.replaceChildren();
    for (const [key,g] of groups)groupChoice.add(new Option((key==='private'?'Team files':kindName[key])+' ('+g.entries.length+')',key));
    groupChoice.value=source;localGroup.hidden=groups.size<2 || byId('feed').value!=='private';
  };
  function changed(removed=false) {
    const packs=groupPacks();
    onChange(packs,{files:files.length,groupFiles:groups.get(source)?.entries.length||0,source,removed,
      shots:packs.reduce((n,p)=>n+p.rows.length,0),turns:packs.reduce((n,p)=>n+p.possessions.length,0)});
    refreshChoice();byId('forget').hidden=files.length===0;
  }
  groupChoice.addEventListener('change',()=>{source=groupChoice.value;changed();});
  byId('feed').addEventListener('change',refreshChoice);

  function open() {panel.hidden=false;}
  function showError(error) {
    preview.textContent=error?.message||String(error);
    previewCourt(byId('import-preview'),[]);use.disabled=true;
  }
  function updatePreview() {
    if(!active || busy)return;
    try {
      const config=mappingOptions(active.file,byId);checkColumns(config);
      const limited={headers:active.headers,rows:active.rows.slice(0,500)};
      const mapped=mapRecords(limited,config);
      if(config.complete && (mapped.stats.conflictingTurns||mapped.stats.incompleteTurns))
        throw new Error('Some possession rows have missing identifiers, mismatched teams or conflicting final scores. Check the columns or import shots only.');
      const prefix=limited.rows.length<active.rows.length?'First '+numberFormat.format(limited.rows.length)+' rows. ':'';
      const orderNote=config.complete && config.fields.order<0?' Events in each possession follow file order.':'';
      preview.textContent=prefix+countsMessage(mapped.stats)+'.'+orderNote;
      previewCourt(byId('import-preview'),mapped.locationPreview);
      use.disabled=!mapped.stats.shots && !mapped.stats.turns && limited.rows.length===active.rows.length;
    } catch (e) {showError(e);}
  }
  function clearPreview() {
    active=null;mapping.hidden=true;use.disabled=true;byId('mapping-fields').replaceChildren();
    byId('file-info').textContent='';preview.textContent='';byId('fallback-year').value='';
    byId('complete-turns').checked=false;previewCourt(byId('import-preview'),[]);
  }
  async function next() {
    if (active||busy||!queue.length)return;
    const token=generation,file=queue.shift();busy=true;open();
    status.textContent='Opening '+file.name+'…';
    try {
      const parsed=await decodeLocalFile(file);
      if(token!==generation)return;
      if (files.some(x=>x.hash===parsed.hash)) throw new Error(file.name+' is already open.');
      const guess=guessColumns(parsed.headers);
      active={file,guess,...parsed};mappingControls(active,byId);
      byId('coords').value=guess.coords;
      const yearMatch=/(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)/.exec(file.name);
      byId('fallback-year').value=yearMatch&&yearOf(yearMatch[1])?yearMatch[1]:'';
      byId('fallback-phase').value='unknown';byId('complete-turns').checked=false;
      byId('file-info').textContent=file.name+' · '+plural(parsed.rows.length,'row')+(queue.length?' · '+plural(queue.length,'file')+' waiting':'');
      mapping.hidden=false;status.textContent='';
    } catch(e) {
      if(token!==generation)return;
      status.textContent=e?.message||String(e);
      clearPreview();
    } finally {
      if(token===generation){
        busy=false;
        if(active)updatePreview();else if(queue.length)void next();
      }
    }
  }
  function enqueue(items) {
    const valid=Array.from(items||[]);
    if(!valid.length)return;
    queue.push(...valid);open();void next();
  }
  function forget() {
    ++generation;busy=false;queue.length=0;files.length=0;groups.clear();source='private';
    clearPreview();browse.value='';status.textContent='Team files cleared.';changed(true);
  }
  function skipCurrent() {
    if(busy||!active)return;
    status.textContent='File skipped.';clearPreview();void next();
  }
  function storeCurrent() {
    if(!active||busy)return;
    const file=active.file;
    try {
      const config=mappingOptions(file,byId);checkColumns(config);
      const g=groups.get(config.source)||{entries:[],turnIds:new Set(),eventIds:new Set(),teamGames:new Map(),completeGames:new Set()};
      const imported=mapRecords(active,{...config,excludeEvents:g.eventIds});
      const s=imported.stats;
      if(config.complete&&(s.incompleteTurns||s.conflictingTurns||s.badWidth||s.noYear||s.ambiguous))
        throw new Error('Some possession rows have missing identifiers, invalid outcomes, or conflicting points. Correct the columns or uncheck the complete possession option to use the shot records.');
      if(!s.shots&&!s.turns)throw new Error(s.duplicateEvents?'All identified shots already exist in this file set.':'No identified shots or completed possessions. Check the matched columns.');
      const fullScopes=new Set([...imported.turnIds].map(id=>gameKey(...JSON.parse(id).slice(0,3))));
      if ([...imported.turnIds].some(id=>g.turnIds.has(id)) || (config.complete && (s.crossFileEvents || [...fullScopes].some(k=>g.teamGames.has(k)))))
        throw new Error('These files contain some of the same possessions. Use a single complete copy of each game.');
      for (const [key,idsKnown] of imported.teamGames) {
        if (g.completeGames.has(key)) throw new Error('A complete possession log for this team and game is already open.');
        if (g.teamGames.has(key) && (!idsKnown||!g.teamGames.get(key)))
          throw new Error('This team and game are already open. A unique event identifier is needed to combine overlapping files.');
      }
      const entry={hash:active.hash,packs:imported.packs};
      for(const key of imported.turnIds)g.turnIds.add(key);
      for(const key of fullScopes)g.completeGames.add(key);
      for(const key of imported.eventIds)g.eventIds.add(key);
      for(const [key,known] of imported.teamGames)g.teamGames.set(key,known);
      g.entries.push(entry);groups.set(config.source,g);files.push(entry);source=config.source;
      status.textContent=file.name+' added. '+countsMessage(s)+'.';
      clearPreview();changed();void next();
    } catch(e) {preview.textContent=e?.message||String(e);}
  }
  panel.addEventListener('change',event=>{
    if(event.target===browse || !mapping.contains(event.target))return;
    if(event.target.id==='import-format')byId('coords').value=({espn:'espn',wnba:'tenths',private:'feet'})[event.target.value];
    updatePreview();
  });
  byId('fallback-year').addEventListener('input',updatePreview);
  use.addEventListener('click',storeCurrent);skip.addEventListener('click',skipCurrent);
  byId('open-files').addEventListener('click',()=>{open();browse.focus();});
  byId('close-import').addEventListener('click',()=>{panel.hidden=true;byId('open-files').focus();});
  byId('forget').addEventListener('click',forget);
  browse.addEventListener('change',()=>{enqueue(browse.files);browse.value='';});
  drop.addEventListener('dragover',ev=>{ev.preventDefault();drop.classList.add('drag');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('drag'));
  drop.addEventListener('drop',ev=>{ev.preventDefault();drop.classList.remove('drag');enqueue(ev.dataTransfer.files);});
  return {open,forget,getPacks:groupPacks};
}
