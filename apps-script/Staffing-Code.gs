/**
 * MMT Staffing — the staffing calendar (staffing.html) talks to this script.
 *
 * A separate project with its own Google Sheet. It never opens the warehouse
 * Sheet, so nothing here can touch the dashboard or the timer.
 *
 * The first time it runs it makes a Sheet called "MMT Staffing" in your Drive:
 *   Schedule  one row per date: who is on each position
 *   Staff     everybody's first and last name
 *   Editors   who can sign in to change things, and their 4-digit PINs.
 *             Add a row to add an editor, change a PIN to change it, delete
 *             a row to stop someone. It takes effect right away.
 *   Log       who changed what, newest at the bottom (the last 3,000)
 * You can fix a name or a time right in the Sheet; the page picks it up.
 *
 * Anyone with the page's link can see the schedule. Only someone with a PIN can
 * change it, and the PIN is checked here, never in the page.
 */
const VERSION = 'staff-1';
const TZ = 'America/New_York';
const HOURS = 13;            // how long a sign-in lasts, same as the show timer
const HEAD = ['Date', 'Day', 'Time', 'Show', 'Kind', 'Stage', 'PSM', 'ASM', 'Sound', 'Lights', 'QLab', 'Spot 1', 'Spot 2', 'Deck', 'Note', 'Status', 'ID'];

/* ── ENGINE START ── the same block sits in staffing.html and apps-script/Staffing-Code.gs.
   Every change to the schedule goes through sfApply, on the page and again in the
   Sheet's script, so both always follow the same rules. ── */
const SF_POS = ['PSM', 'ASM', 'Sound', 'Lights', 'QLab', 'Spot 1', 'Spot 2', 'Deck'];
const SF_NA = 'Not needed';
const SF_KINDS = ['Show', 'Tech', 'Dress', 'Event'];
const SF_GAP = 120;   // minutes: dates closer together than this can't share a person
function sfClean(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[=+@-]+/, '').trim().slice(0, n || 80); }
function sfKey(v) { return sfClean(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function sfMins(t) { const p = String(t).split(':'); return Number(p[0]) * 60 + Number(p[1]); }
function sfTime(t) { const p = String(t).split(':'), h = Number(p[0]); return (h % 12 || 12) + (p[1] === '00' ? '' : ':' + p[1]) + (h < 12 ? ' AM' : ' PM'); }
function sfOkDate(d) { return /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && sfShift(d, 0) === d; }
function sfOkTime(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
function sfDow(d) { const p = d.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
function sfShift(d, n) { const p = d.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); }
function sfDay(d) { const p = d.split('-').map(Number); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][sfDow(d)] + ', ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + p[2]; }
function sfLive(r) { return !r.st; }
function sfWhen(r) { return sfDay(r.date) + ', ' + sfTime(r.time); }
function sfSort(rows) { return rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : sfMins(a.time) - sfMins(b.time) || (a.show < b.show ? -1 : 1)); }
/* Why this person can't take this spot ('' when they can). */
function sfBusy(rows, row, pos, name) {
  const k = name.toLowerCase();
  for (let i = 0; i < SF_POS.length; i++) if (i !== pos && row.s[i].toLowerCase() === k) return 'Already on ' + SF_POS[i];
  for (const o of rows) if (o.id !== row.id && o.date === row.date && sfLive(o) && Math.abs(sfMins(o.time) - sfMins(row.time)) < SF_GAP && o.s.some(x => x.toLowerCase() === k)) return 'At ' + o.show + ', ' + sfTime(o.time);
  return '';
}
/* The performances of a run. Mainstage: Fri 8, Sat 3 and 8, Sun 3. Children's: Sat 11 and 1
   (and Fridays, for the summer runs that open on one). */
function sfPerfs(sh) {
  const out = [], kids = sh.stage === 'kids', fri = kids && sfDow(sh.start) === 5;
  for (let d = sh.start, n = 0; d <= sh.end && n < 200; d = sfShift(d, 1), n++) {
    const w = sfDow(d), times = kids ? (w === 6 || (fri && w === 5) ? ['11:00', '13:00'] : []) : w === 5 ? ['20:00'] : w === 6 ? ['15:00', '20:00'] : w === 0 ? ['15:00'] : [];
    times.forEach(t => out.push({ id: sfKey(sh.name) + '_' + d + '_' + t.replace(':', ''), date: d, time: t }));
  }
  return out;
}
/* Brings in the dashboard's shows. Adds what's missing, never touches a filled date,
   and never brings back a date somebody took off. */
function sfSync(st, shows, today) {
  const have = {}, want = {}, added = {}; let n = 0;
  st.rows.forEach(r => { have[r.id] = r; });
  const list = (shows || []).map(s => ({ name: sfClean(s.name), start: String(s.start || ''), end: String(s.end || ''), stage: s.stage === 'kids' ? 'kids' : 'main' }))
    .filter(s => s.name && sfOkDate(s.start) && sfOkDate(s.end) && s.end >= s.start);
  if (!list.length) return { n: 0 };
  list.forEach(s => sfPerfs(s).forEach(p => {
    want[p.id] = 1;
    if (p.date < today) return;
    const r = have[p.id];
    if (r) { if (r.st === 'Dropped') { r.st = ''; n++; } return; }
    st.rows.push({ id: p.id, date: p.date, time: p.time, show: s.name, kind: 'Show', stage: s.stage, s: SF_POS.map(() => ''), note: '', st: '' });
    added[s.name] = (added[s.name] || 0) + 1; n++;
  }));
  st.rows.forEach(r => { if (r.date >= today && sfLive(r) && !want[r.id] && r.id.indexOf('x-') !== 0 && r.s.every(x => !x)) { r.st = 'Dropped'; n++; } });
  sfSort(st.rows);
  const names = Object.keys(added);
  return { n: n, log: n ? 'Brought in dates from the dashboard' + (names.length ? ': ' + names.map(k => k + ' (' + added[k] + ')').join(', ') : '') : '' };
}
function sfApply(st, op, today) {
  const row = id => st.rows.find(r => r.id === id), bad = error => ({ n: 0, error: error });
  const person = n => { n = sfClean(n, 60); return n; };
  if (op.t === 'set') {
    const skipped = []; let n = 0; const done = [];
    (op.cells || []).slice(0, 600).forEach(c => {
      const r = row(c.id), p = Number(c.pos), to = c.to === SF_NA ? SF_NA : person(c.to), from = String(c.from || '');
      if (!r || !sfLive(r) || !(p >= 0 && p < SF_POS.length)) { skipped.push({ id: c.id, why: 'That date was taken off' }); return; }
      if (r.s[p] === to) return;
      if (r.s[p] !== from) { skipped.push({ id: r.id, why: sfWhen(r) + ': someone just changed ' + SF_POS[p] + ' to ' + (r.s[p] || 'open') }); return; }
      const why = to && to !== SF_NA ? sfBusy(st.rows, r, p, to) : '';
      if (why) { skipped.push({ id: r.id, why: to + ' ' + sfWhen(r) + ': ' + why }); return; }
      r.s[p] = to; n++; done.push(SF_POS[p] + ' → ' + (to || 'open') + ', ' + r.show + ', ' + sfWhen(r));
      if (to && to !== SF_NA && !st.staff.some(x => x.toLowerCase() === to.toLowerCase())) st.staff.push(to);
    });
    st.staff.sort();
    return { n: n, skipped: skipped, log: n ? done[0] + (n > 1 ? ' and ' + (n - 1) + ' more' : '') : '' };
  }
  if (op.t === 'add') {
    let n = 0, first = null; const dup = [];
    const rows = (op.rows || []).slice(0, 60);
    for (const a of rows) {
      const r = { id: 'x-' + sfClean(a.id, 40).replace(/[^\w-]/g, ''), date: String(a.date), time: String(a.time), show: sfClean(a.show), kind: SF_KINDS.indexOf(a.kind) < 0 ? 'Event' : a.kind, stage: a.stage === 'kids' ? 'kids' : a.stage === 'main' ? 'main' : '', s: SF_POS.map(() => ''), note: sfClean(a.note, 200), st: '' };
      if (!r.show) return bad('Give it a name.');
      if (!sfOkDate(r.date) || !sfOkTime(r.time)) return bad('Check the date and time.');
      if (row(r.id)) continue;
      if (st.rows.some(o => sfLive(o) && o.date === r.date && o.time === r.time && o.show === r.show)) { dup.push({ id: r.id, why: r.show + ' already has ' + sfWhen(r) }); continue; }
      st.rows.push(r); n++; first = first || r;
    }
    sfSort(st.rows);
    return { n: n, skipped: dup, log: n ? 'Added ' + first.show + ', ' + sfWhen(first) + (n > 1 ? ' and ' + (n - 1) + ' more' : '') : '' };
  }
  if (op.t === 'edit') {
    const r = row(op.id); if (!r || !sfLive(r)) return bad('That date was taken off.');
    if (!sfOkDate(String(op.date)) || !sfOkTime(String(op.time))) return bad('Check the date and time.');
    const was = sfWhen(r), next = Object.assign({}, r, { date: op.date, time: op.time });
    if (st.rows.some(o => o.id !== r.id && sfLive(o) && o.date === next.date && o.time === next.time && o.show === r.show)) return bad(r.show + ' already has ' + sfWhen(next) + '.');
    if (next.date !== r.date || next.time !== r.time) for (let i = 0; i < SF_POS.length; i++) { const v = r.s[i]; if (!v || v === SF_NA) continue; const why = sfBusy(st.rows, next, i, v); if (why) return bad(v + ' can\'t be there then. ' + why + '.'); }
    r.date = next.date; r.time = next.time; r.note = sfClean(op.note, 200); sfSort(st.rows);
    return { n: 1, log: 'Changed ' + r.show + ', ' + was + ' to ' + sfWhen(r) + (r.note ? ' (' + r.note + ')' : '') };
  }
  if (op.t === 'remove') { let n = 0, one = null; (op.ids || []).forEach(id => { const r = row(id); if (r && sfLive(r)) { r.st = 'Removed'; n++; one = one || r; } }); return n ? { n: n, log: 'Took off ' + one.show + ', ' + sfWhen(one) + (n > 1 ? ' and ' + (n - 1) + ' more' : '') } : bad('That date is already off.'); }
  if (op.t === 'restore') {
    const r = row(op.id); if (!r) return bad('That date is gone.'); if (sfLive(r)) return { n: 0 };
    const open = []; r.s.forEach((v, i) => { if (v && v !== SF_NA && sfBusy(st.rows, r, i, v)) { r.s[i] = ''; open.push({ id: r.id, why: v + ' is busy then, so ' + SF_POS[i] + ' is open' }); } });
    r.st = ''; return { n: 1, skipped: open, log: 'Put back ' + r.show + ', ' + sfWhen(r) };
  }
  if (op.t === 'staffAdd') {
    const v = person(op.name); if (v.split(' ').length < 2) return bad('Add a first and last name.');
    if (v.toLowerCase() === SF_NA.toLowerCase()) return bad('Use a different name.');
    if (st.staff.some(x => x.toLowerCase() === v.toLowerCase())) return bad(v + ' is already on the list.');
    st.staff.push(v); st.staff.sort(); return { n: 1, log: 'Added ' + v + ' to the staff list' };
  }
  if (op.t === 'staffRename') {
    const a = String(op.from), b = person(op.to); if (b.split(' ').length < 2) return bad('Add a first and last name.');
    if (st.staff.indexOf(a) < 0) return bad(a + ' isn\'t on the list any more.');
    if (st.staff.some(x => x !== a && x.toLowerCase() === b.toLowerCase())) return bad(b + ' is already on the list.');
    st.staff = st.staff.map(x => x === a ? b : x).sort(); let n = 0;
    st.rows.forEach(r => { r.s = r.s.map(x => x === a ? (n++, b) : x); });
    return { n: n + 1, log: 'Renamed ' + a + ' to ' + b };
  }
  if (op.t === 'staffRemove') {
    const a = String(op.name); if (st.staff.indexOf(a) < 0) return bad(a + ' is already off the list.');
    st.staff = st.staff.filter(x => x !== a); let n = 0;
    st.rows.forEach(r => { if (r.date >= today) r.s = r.s.map(x => x === a ? (n++, '') : x); });
    return { n: n + 1, log: 'Took ' + a + ' off the staff list' + (n ? '. ' + n + ' spots are open again' : '') };
  }
  if (op.t === 'sync') return sfSync(st, op.shows, today);
  if (op.t === 'import') {
    if (st.staff.length || st.rows.some(r => r.s.some(x => x))) return bad('The Sheet already has names in it.');
    const cells = [];
    (op.rows || []).slice(0, 1500).forEach(a => {
      let r = row(a.id);
      if (!r) { if (String(a.id).indexOf('x-') !== 0) return; sfApply(st, { t: 'add', rows: [Object.assign({}, a, { id: String(a.id).slice(2) })] }, today); r = row(a.id); if (!r) return; }
      if (sfOkDate(String(a.date)) && sfOkTime(String(a.time))) { r.date = a.date; r.time = a.time; }
      r.note = sfClean(a.note, 200);
      (a.s || []).forEach((v, i) => { if (v) cells.push({ id: r.id, pos: i, from: '', to: v }); });
      if (a.st === 'Removed') r.st = 'Removed';
    });
    (op.staff || []).slice(0, 300).forEach(v => sfApply(st, { t: 'staffAdd', name: v }, today));
    let n = 0; for (let i = 0; i < cells.length; i += 500) n += sfApply(st, { t: 'set', cells: cells.slice(i, i + 500) }, today).n;
    sfSort(st.rows); return { n: n + 1, log: 'Brought in the trial copy (' + n + ' spots)' };
  }
  return bad('This page is out of date. Refresh it.');
}
/* ── ENGINE END ── */

// ── Entry points ────────────────────────────────────────────────────────────
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === 'ping') return out_({ ok: true, version: VERSION });
    const c = CacheService.getScriptCache(), hit = c.get('read');
    if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
    const txt = JSON.stringify(pub_(load_(book_())));
    if (txt.length < 95000) c.put('read', txt, 15);
    return ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.JSON);
  } catch (err) { return out_({ ok: false, error: String(err.message || err) }); }
}
function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.action === 'signin') return out_(signIn_(String(d.pin || '')));
    if (d.action === 'op') return out_(change_(d));
    return out_({ ok: false, error: 'Unknown request' });
  } catch (err) { return out_({ ok: false, error: String(err.message || err) }); }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function pub_(st) { return { ok: true, version: VERSION, rows: st.rows, staff: st.staff, at: Date.now() }; }

// ── Signing in ──────────────────────────────────────────────────────────────
function editors_(ss) {
  return ss.getSheetByName('Editors').getDataRange().getValues().slice(1)
    .map(r => ({ name: sfClean(r[0], 40), pin: String(r[1]).trim().replace(/^\d{1,3}$/, x => ('000' + x).slice(-4)) }))
    .filter(x => x.name && /^\d{4}$/.test(x.pin));
}
function sign_(s) {
  const p = PropertiesService.getScriptProperties(); let k = p.getProperty('secret');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('secret', k); }
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, k));
}
function signIn_(pin) {
  const c = CacheService.getScriptCache(), lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Busy. Try again.' };
  try {
    const miss = Number(c.get('miss') || 0);
    if (miss >= 8) return { ok: false, error: 'Too many wrong PINs. Try again in 30 minutes.' };
    const hit = /^\d{4}$/.test(pin) && editors_(book_()).find(x => x.pin === pin);
    if (!hit) { c.put('miss', String(miss + 1), 1800); return { ok: false, error: 'That PIN isn\'t right.' }; }
    c.remove('miss');
    const until = Date.now() + HOURS * 3600000;
    return { ok: true, name: hit.name, until: until, token: Utilities.base64EncodeWebSafe(hit.name, Utilities.Charset.UTF_8) + '|' + until + '|' + sign_(hit.name + '|' + until + '|' + hit.pin) };
  } finally { lock.releaseLock(); }
}
function who_(ss, token) {
  const t = String(token || '').split('|'); if (t.length !== 3 || !(Number(t[1]) > Date.now())) return '';
  const hit = editors_(ss).find(x => Utilities.base64EncodeWebSafe(x.name, Utilities.Charset.UTF_8) === t[0] && sign_(x.name + '|' + t[1] + '|' + x.pin) === t[2]);
  return hit ? hit.name : '';
}

// ── Changing the schedule ───────────────────────────────────────────────────
function change_(d) {
  const lock = LockService.getScriptLock(), c = CacheService.getScriptCache();
  if (!lock.tryLock(20000)) return { ok: false, retry: true, error: 'Busy. Try again.' };
  try {
    const ss = book_(), name = who_(ss, d.token);
    if (!name) return { ok: false, auth: true, error: 'Sign in again.' };
    const seen = 'op' + String(d.opId || '').replace(/[^\w-]/g, '').slice(0, 60);
    const st = load_(ss), was = c.get(seen);
    if (was) return Object.assign(pub_(st), { result: JSON.parse(was) });   // a resend of something already saved
    const before = {}; st.rows.forEach(r => { before[r.id] = JSON.stringify(r); });
    const staffWas = st.staff.join('\n');
    const res = sfApply(st, d.op || {}, Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
    if (!res.error && res.n) {
      saveRows_(ss, st, before);
      if (st.staff.join('\n') !== staffWas) saveStaff_(ss, st.staff);
      if (res.log) log_(ss, name, res.log);
      SpreadsheetApp.flush();
      c.remove('read');
    }
    const brief = { n: res.n, error: res.error || '', skipped: (res.skipped || []).slice(0, 20), skippedN: (res.skipped || []).length };
    if (seen.length > 2) c.put(seen, JSON.stringify(brief), 3600);
    return Object.assign(pub_(st), { result: brief });
  } finally { lock.releaseLock(); }
}

// ── The Sheet ───────────────────────────────────────────────────────────────
function book_() {
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('sheet');
  if (id) return SpreadsheetApp.openById(id);
  const lock = LockService.getUserLock(); lock.waitLock(20000);
  try {
    const again = p.getProperty('sheet'); if (again) return SpreadsheetApp.openById(again);
    const ss = SpreadsheetApp.create('MMT Staffing');
    const tab = (name, head, widths, rows) => {
      const sh = ss.insertSheet(name);
      sh.getRange(1, 1, rows || sh.getMaxRows(), head.length).setNumberFormat('@');
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#111111').setFontColor('#ffffff');
      sh.setFrozenRows(1); widths.forEach((w, i) => sh.setColumnWidth(i + 1, w)); return sh;
    };
    const s = tab('Schedule', HEAD, [95, 45, 80, 210, 60, 80, 130, 130, 130, 130, 130, 130, 130, 130, 200, 80, 240]); s.setFrozenColumns(4);
    tab('Staff', ['First and last name'], [240]);
    tab('Editors', ['Name', 'PIN (4 numbers)'], [200, 130]).getRange(2, 1, 1, 2).setValues([['Mac', String(1000 + Math.floor(Math.random() * 9000))]]);
    tab('Log', ['When', 'Who', 'What'], [160, 120, 620]);
    ss.getSheets().forEach(x => { if (['Schedule', 'Staff', 'Editors', 'Log'].indexOf(x.getName()) < 0) ss.deleteSheet(x); });
    SpreadsheetApp.flush(); p.setProperty('sheet', ss.getId()); return ss;
  } finally { lock.releaseLock(); }
}
/* Run this once in the editor if you want the link to the Sheet. */
function whereIsMySheet() { Logger.log(book_().getUrl()); }

function dateIn_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  const s = String(v).trim(); if (sfOkDate(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return ''; const d = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); return sfOkDate(d) ? d : '';
}
function timeIn_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'HH:mm');
  const m = String(v).trim().match(/^(\d{1,2})(?::(\d\d))?\s*([ap])?\.?m?\.?$/i); if (!m) return '';
  let h = Number(m[1]); if (m[3]) h = h % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0);
  const t = ('0' + h).slice(-2) + ':' + (m[2] || '00'); return sfOkTime(t) ? t : '';
}
function rowOut_(r) { return [r.date, sfDay(r.date).slice(0, 3), sfTime(r.time), r.show, r.kind, r.stage === 'kids' ? "Children's" : r.stage === 'main' ? 'Mainstage' : ''].concat(r.s, [r.note, r.st, r.id]); }
function load_(ss) {
  const sh = ss.getSheetByName('Schedule'), v = sh.getDataRange().getValues(), rows = [], at = {}, ids = {};
  for (let i = 1; i < v.length; i++) {
    const c = v[i], date = dateIn_(c[0]), time = timeIn_(c[2]), show = sfClean(c[3]);
    if (!date || !time || !show) continue;
    let id = String(c[16] || '').trim();
    if (!id || ids[id]) { id = 'x-sheet' + Utilities.getUuid().slice(0, 8); sh.getRange(i + 1, 17).setValue(id); }   // a row typed in by hand
    ids[id] = 1; at[id] = i + 1;
    rows.push({ id: id, date: date, time: time, show: show, kind: SF_KINDS.indexOf(String(c[4])) < 0 ? 'Show' : String(c[4]), stage: /child/i.test(c[5]) ? 'kids' : /main/i.test(c[5]) ? 'main' : '',
      s: SF_POS.map((p, k) => { const n = sfClean(c[6 + k], 60); return n.toLowerCase() === SF_NA.toLowerCase() ? SF_NA : n; }), note: sfClean(c[14], 200), st: /^removed$/i.test(c[15]) ? 'Removed' : /^dropped$/i.test(c[15]) ? 'Dropped' : '' });
  }
  const staff = [], low = {};
  const put = n => { n = sfClean(n, 60); if (n && n !== SF_NA && !low[n.toLowerCase()]) { low[n.toLowerCase()] = 1; staff.push(n); } };
  ss.getSheetByName('Staff').getDataRange().getValues().slice(1).forEach(r => put(r[0]));
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  rows.forEach(r => { if (sfLive(r) && r.date >= today) r.s.forEach(put); });
  sfSort(rows); staff.sort();
  const st = { rows: rows, staff: staff };
  Object.defineProperty(st, 'at', { value: at, enumerable: false });
  return st;
}
function saveRows_(ss, st, before) {
  const sh = ss.getSheetByName('Schedule'), fresh = [];
  st.rows.forEach(r => {
    if (!before[r.id]) { fresh.push(rowOut_(r)); return; }
    if (before[r.id] !== JSON.stringify(r)) sh.getRange(st.at[r.id], 1, 1, HEAD.length).setNumberFormat('@').setValues([rowOut_(r)]);
  });
  if (!fresh.length) return;
  const from = sh.getLastRow() + 1, need = from + fresh.length - 1 - sh.getMaxRows();
  if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 50);
  sh.getRange(from, 1, fresh.length, HEAD.length).setNumberFormat('@').setValues(fresh);
}
function saveStaff_(ss, staff) {
  const sh = ss.getSheetByName('Staff'), had = sh.getLastRow() - 1;
  if (staff.length + 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), staff.length + 50 - sh.getMaxRows());
  if (staff.length) sh.getRange(2, 1, staff.length, 1).setNumberFormat('@').setValues(staff.map(n => [n]));
  if (had > staff.length) sh.getRange(2 + staff.length, 1, had - staff.length, 1).clearContent();
}
function log_(ss, name, what) {
  const sh = ss.getSheetByName('Log');
  sh.appendRow([Utilities.formatDate(new Date(), TZ, 'MMM d, yyyy h:mm a'), name, what]);
  if (sh.getLastRow() > 3200) sh.deleteRows(2, 200);
}
