/**
 * MMT Inventory — the dashboard's Inventory tab talks to this script.
 *
 * It opens the warehouse Sheet by its ID and works on these tabs only:
 *   Inventory       one row per item (read; check in/out and edits change
 *                   only the cells named below, never whole rows)
 *   Form_Responses  the check in/out log (a row is added per item, per move)
 *   New_Assets      a row is added when an item is added (same as before)
 *   Paint_Library   the paint colors
 *   Prefix_Table    read only: category prefixes and subcategory codes
 *   Item_Loans      one row per batch of a set that's out ("4 chairs to
 *                   Jones Players"), made the first time part of a set
 *                   goes out; the row goes when that batch comes back
 *   KVStore         only its "catalog" row: the public catalog's settings
 *                   (whether rental prices show)
 *
 * The public catalog (index.html) asks for action=catalog and gets only what
 * the public may see. Everything else needs the staff key (the dashboard PIN),
 * which the dashboard and the catalog's staff view send with each request.
 * Columns are found by their header text, so nothing has to move. Two are
 * added at the end the first time they're needed: "Not For Rent" on Inventory
 * and "How Many" on Form_Responses. Nothing is removed or renamed. A removed
 * item keeps its row: its Status reads REMOVED and it leaves every list.
 *
 * SAFETY SWITCH: while WRITES_ON is false this script only reads. Check that
 * the dashboard shows your inventory correctly, then set it to true, save,
 * and Deploy > Manage deployments > edit > Version: New version > Deploy.
 */
const SHEET_ID  = '1ZC6eyjym1wLtPNG9G_rNFP_Txke1-VJtt7mrPsL0WOA';
const WRITES_ON = true;   // saving is on (switched on 10.16)
const VERSION   = 'inv-12';   // inv-N: self-update only moves to a higher N
// The dashboard PIN. Change it here and in the dashboard together.
const STAFF_KEY = '1483';

const TAB = { act: 'Activity', inv: 'Inventory', log: 'Form_Responses', added: 'New_Assets', paint: 'Paint_Library', prefix: 'Prefix_Table', photos: 'Item_Photos', drops: 'Drop Inventory', loans: 'Item_Loans' };

// The Inventory headers this script uses, by job. Each lists the spellings it
// accepts (case and spaces at the ends don't matter).
const INV_COLS = {
  assetId:     ['Asset ID'],
  tagId:       ['Tag ID'],
  name:        ['Name'],
  quantity:    ['Quantity'],
  photo:       ['Photo'],
  category:    ['Category'],
  subcategory: ['Subcatagorey', 'Subcategory', 'Sub Category'],
  location:    ['Storage Location'],
  status:      ['Status'],
  dueBack:     ['due back', 'Due Back'],
  type:        ['Type'],
  currentShow: ['Current show'],
  rental:      ['Rental Value'],
  replacement: ['Replacement Value'],
  notes:       ['Notes'],
  lastDate:    ['Laat Used Date', 'Last Used Date'],
  lastShow:    ['Last Used Show'],
  labelText:   ['Label Text'],
  subcatCode:  ['Subcat Code'],
  notForRent:  ['Not For Rent'],
  size:        ['Size', 'Dimensions'],                         // inv-10: shown to renters
  description: ['Description', 'Public Description'],          // inv-10: shown to renters (Notes stay staff-only)
};
// Item_Loans: one row per batch of a set that's out.
const LOAN_HEAD = ['Loan ID', 'Asset ID', 'Name', 'How Many', 'Out To', 'Type', 'Due Back', 'Out On', 'Out By', 'Note'];
const LOAN_COLS = { loanId: ['Loan ID'], assetId: ['Asset ID'], name: ['Name'], qty: ['How Many'], who: ['Out To'], type: ['Type'],
  dueBack: ['Due Back'], outOn: ['Out On'], staff: ['Out By'], note: ['Note'] };
// The Drop Inventory tab: one row per drop. Made by the first import or the
// first drop added.
const DROP_HEAD = ['Asset ID', 'Drop #', 'Name', 'Size', 'Kind', 'Category', 'Stored At', 'Status', 'Current show', 'due back',
  'Type', 'Photo', 'Rental Value', 'Replacement Value', 'Notes', 'Last Used Date', 'Last Used Show', 'Shows'];
const DROP_COLS = {
  assetId: ['Asset ID'], dropNo: ['Drop #', 'Drop Number', 'Number'], name: ['Name'], size: ['Size'], kind: ['Kind'],
  cats: ['Category', 'Categories'], location: ['Stored At', 'Storage Location'], status: ['Status'],
  currentShow: ['Current show'], dueBack: ['due back', 'Due Back'], type: ['Type'], photo: ['Photo'],
  rental: ['Rental Value'], replacement: ['Replacement Value'], notes: ['Notes'],
  lastDate: ['Last Used Date', 'Laat Used Date'], lastShow: ['Last Used Show'],
  shows: ['Shows', 'Used In', 'Shows Used In'],
  notForRent: ['Not For Rent'],
};
const LOG_COLS = {
  when:      ['Timestamp'],
  assetId:   ['Asset ID'],
  action:    ['Action'],
  who:       ['Show/Renter'],
  dueBack:   ['Due Date'],
  condition: ['Condition Notes'],
  staff:     ['Your Name'],
  type:      ['Type'],
  photo:     ['Photo (Optional)', 'Photo'],
  qty:       ['How Many'],
};
const PAINT_COLS = {
  id: ['ID'], name: ['Name'], brand: ['Brand'], code: ['Code'], hex: ['Hex'],
  notes: ['Notes'], shows: ['Shows'], added: ['Added Date'],
};

// ── Entry points ────────────────────────────────────────────────────────────
function doGet(e) {
  const p = (e && e.parameter) || {};
  const cb = p.callback;
  try {
    // The every-few-seconds check from open dashboards: the change number and
    // who else is here. Neither opens the Sheet, so it stays quick and cheap.
    if (p.action === 'rev') {
      if (!staffOk(p)) return out(withVer({ success: false, needKey: true, error: 'Staff PIN needed.' }), cb);
      return out(withVer({ success: true, rev: rev_(), act: actRev_(), here: presence_(p) }), cb);
    }
    const ss = book();
    let res;
    if (p.action === 'catalog') return out(withVer(catalog(ss, staffOk(p))), cb);
    if (p.action && !staffOk(p)) return out(withVer({ success: false, needKey: true, error: 'Staff PIN needed.' }), cb);
    switch (p.action) {
      case 'activity':  res = { success: true, act: actRev_(), items: readActivity_(ss, Math.min(400, Number(p.n) || 200)) }; break;
      case 'all':       res = { success: true, rev: rev_(), items: readItems(ss), removed: readItems(ss, true), history: readHistory(ss), paints: readPaints(ss), prefixes: readPrefixes(ss), nextId: nextAssetId(ss), dropSettings: dropSettings(ss) }; break;
      case 'inventory': res = { success: true, items: readItems(ss) }; break;
      case 'history':   res = { success: true, history: readHistory(ss) }; break;
      case 'paints':    res = { success: true, paints: readPaints(ss) }; break;
      case 'nextId':    res = { success: true, nextId: nextAssetId(ss) }; break;
      default:          res = { success: true, message: 'MMT Inventory running' };
    }
    return out(withVer(res), cb);
  } catch (err) {
    return out({ success: false, error: String(err && err.message || err) }, cb);
  }
}

function doPost(e) {
  let data;
  try { data = JSON.parse(e.postData.contents); }
  catch (err) { return out({ success: false, error: 'Bad request' }); }
  if (!staffOk(data)) return out({ success: false, needKey: true, error: 'Staff PIN needed.' });
  if (data.action === 'selfUpdate') { try { return out(Object.assign({ success: true }, selfUpdate_())); } catch (err) { return out({ success: false, error: String(err && err.message || err) }); } }
  if (data.action === 'catalogSet') return out(catalogSet(data));   // a setting, not inventory: allowed while WRITES_ON is false
  if (!WRITES_ON) return out({ success: false, readOnly: true, error: 'Saving is switched off in the inventory script (WRITES_ON = false).' });
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); }
  catch (err) { return out({ success: false, error: 'The Sheet is busy, try again in a moment.' }); }
  try {
    // A save sent again (the phone lost signal before the answer came back)
    // gets the first answer, so nothing is added or moved twice.
    const rq = str(data.reqId) ? 'rq_' + str(data.reqId).slice(0, 80) : '';
    if (rq) { let hit = null; try { hit = CacheService.getScriptCache().get(rq); } catch (e) {} if (hit) { const r0 = JSON.parse(hit); r0.replayed = true; return out(r0); } }
    const ss = book();
    const res = run_(ss, data);
    // Every save moves the change number on (inside the lock, so two saves
    // never get the same one); open dashboards see it and fetch the changes.
    if (res && res.success && data.action !== 'logActivity') {
      try { res.rev = bumpRev_(); } catch (e) {}
      try { actForSave_(ss, data, res); } catch (e) {}   // the change log never stops a save
    }
    if (rq && res && res.success) {
      let txt = JSON.stringify(res);
      if (txt.length > 90000) txt = JSON.stringify({ success: true, assetId: res.assetId, tagId: res.tagId, updated: res.updated, skipped: res.skipped, slim: true });
      try { CacheService.getScriptCache().put(rq, txt, 21600); } catch (e) {}
    }
    return out(res);
  } catch (err) {
    return out({ success: false, error: String(err && err.message || err) });
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}
function run_(ss, data) {
  {
    switch (data.action) {
      case 'logActivity': return logActivity_(ss, data);
      case 'removeAsset': return removeAsset(ss, data);
      case 'restoreAsset': return restoreAsset(ss, data);
      case 'checkInOut':  return checkInOut(ss, data);
      case 'addAsset':    return addAsset(ss, data);
      case 'editAsset':   return editAsset(ss, data);
      case 'savePaint':   return savePaint(ss, data);
      case 'deletePaint': return deletePaint(ss, data);
      case 'setPhotos':   return setPhotos(ss, data);
      case 'addDrop':     return addDrop(ss, data);
      case 'importDrops': return importDrops(ss, data);
      case 'dropSettings': return saveDropSettings(ss, data);
      case 'renameDropValue': return renameDropValue(ss, data);
      case 'bulkEditDrops': return bulkEditDrops(ss, data);
    }
    return { success: false, error: 'Unknown action' };
  }
}

// ── Catalog ─────────────────────────────────────────────────────────────────
// ── Change number and who's here (inv-11) ───────────────────────────────────
// Kept in the script cache (already used for resent saves, so no new Google
// permission is needed). If Google ever clears it, it starts again from a new
// random block of numbers, so an open dashboard sees a different number and
// fetches everything once; it can never land back on a number one already has.
function rev_() {
  const c = CacheService.getScriptCache();
  let v = +(c.get('inv_rev') || 0);
  if (!v) { v = (1 + Math.floor(Math.random() * 8999)) * 1000000; try { c.put('inv_rev', String(v), 21600); } catch (e) {} }
  return v;
}
function bumpRev_() {   // only called inside the script lock
  const n = rev_() + 1;
  CacheService.getScriptCache().put('inv_rev', String(n), 21600);
  return n;
}
// Each open dashboard says who it is (dev: a random id per device, me: the
// staff name, at: the tab, and the piece open if any; ed: 1 while editing).
// Kept in the script cache for a minute; anyone not heard from in 20 seconds
// drops off. Nothing here is written to the Sheet.
function presence_(p) {
  const dev = String(p.dev || '').replace(/[^\w-]/g, '').slice(0, 40);
  const now = Date.now();
  const cache = CacheService.getScriptCache();
  let list = [];
  try { list = JSON.parse(cache.get('inv_here') || '[]') || []; } catch (e) { list = []; }
  list = list.filter(x => x && x.dev !== dev && now - x.t < 20000);
  if (dev) list.push({ dev, me: String(p.me || '').slice(0, 40), at: String(p.at || '').slice(0, 20), id: String(p.id || '').slice(0, 30), ed: p.ed === '1' ? 1 : 0, t: now });
  try { cache.put('inv_here', JSON.stringify(list.slice(-30)), 60); } catch (e) {}
  return list.filter(x => x.dev !== dev).map(x => ({ dev: x.dev, me: x.me, at: x.at, id: x.id, ed: x.ed, ago: Math.round((now - x.t) / 1000) }));
}
// ── Change log (inv-12) ─────────────────────────────────────────────────────
// The Activity tab: one plain row per change (When, Who, Area, What, Open), the
// newest at the bottom, so it reads like a diary in the Sheet. Saves made
// through this script log themselves; the dashboard sends its other changes
// (storage map, to-dos, shopping) with logActivity. Kept to the last 2,500.
function actRev_() {
  const c = CacheService.getScriptCache();
  let v = +(c.get('inv_act') || 0);
  if (!v) { v = (1 + Math.floor(Math.random() * 8999)) * 1000000; try { c.put('inv_act', String(v), 21600); } catch (e) {} }
  return v;
}
function actSheet_(ss) {
  let sh = ss.getSheetByName(TAB.act);
  if (!sh) { sh = ss.insertSheet(TAB.act); sh.getRange(1, 1, 1, 5).setValues([['When', 'Who', 'Area', 'What', 'Open']]); sh.setFrozenRows && sh.setFrozenRows(1); }
  return sh;
}
function actAdd_(ss, rows) {   // inside the script lock
  rows = (rows || []).filter(r => r && str(r.what));
  if (!rows.length) return 0;
  const sh = actSheet_(ss), now = new Date();
  const vals = rows.slice(0, 20).map(r => [now, str(r.who).slice(0, 60) || 'Someone', str(r.area).slice(0, 30), str(r.what).slice(0, 300), str(r.open).slice(0, 120)]);
  sh.getRange(sh.getLastRow() + 1, 1, vals.length, 5).setValues(vals);
  const n = sh.getLastRow();
  if (n > 3000 && sh.deleteRows) sh.deleteRows(2, n - 2501);
  CacheService.getScriptCache().put('inv_act', String(actRev_() + 1), 21600);
  return vals.length;
}
function readActivity_(ss, n) {
  const sh = ss.getSheetByName(TAB.act); if (!sh) return [];
  const last = sh.getLastRow(); if (last < 2) return [];
  const from = Math.max(2, last - n + 1);
  return sh.getRange(from, 1, last - from + 1, 5).getValues().reverse().map(r => ({
    when: isDate(r[0]) ? r[0].toISOString() : str(r[0]), who: str(r[1]), area: str(r[2]), what: str(r[3]), open: str(r[4]) }));
}
function logActivity_(ss, d) {
  const by = str(d.by);
  const n = actAdd_(ss, (d.entries || []).map(e => ({ who: by, area: e.area, what: e.what, open: e.open })));
  return { success: true, logged: n };
}
// What a save through this script did, in words.
function actForSave_(ss, d, res) {
  const who = str(d.by) || str(d.staffName) || str(d.staff) || '';
  const cache = {};
  const nameOf = id => {
    id = str(id); if (!id) return '';
    const k = isDropId(id) ? 'drop' : 'inv';
    if (!cache[k]) cache[k] = tableFor(ss, id);
    const t = cache[k]; if (!t || !t.sh) return id;
    const row = findRow(t.values, t.c, id);
    return row > -1 && t.c.name > -1 ? (str(t.values[row][t.c.name]) || id) : id;
  };
  const list = ids => { const ns = ids.map(nameOf); return ns.length > 3 ? ns.slice(0, 3).join(', ') + ' and ' + (ns.length - 3) + ' more' : ns.length === 2 ? ns.join(' and ') : ns.join(', '); };
  const areaOf = id => isDropId(id) ? 'Drops' : 'Set pieces';
  const openOf = id => (isDropId(id) ? 'drops:' : 'inventory:') + str(id);
  const rows = [];
  const add = (area, what, open) => rows.push({ who, area, what, open });
  const A = d.action;
  if (A === 'checkInOut') {
    const ids = (res.updated || []).map(str).filter(Boolean); if (!ids.length) return;
    const q = d.qty || {};
    const named = ids.map(id => (q[id] && Number(q[id]) > 0 ? q[id] + ' × ' : '') + nameOf(id));
    const txt = named.length > 3 ? named.slice(0, 3).join(', ') + ' and ' + (named.length - 3) + ' more' : named.length === 2 ? named.join(' and ') : named.join(', ');
    if (str(d.status).toUpperCase() === 'OUT') add(areaOf(ids[0]), 'checked out ' + txt + (str(d.who) ? ' to ' + str(d.who) : ''), openOf(ids[0]));
    else add(areaOf(ids[0]), 'checked in ' + txt, openOf(ids[0]));
  } else if (A === 'addAsset' || A === 'addDrop') {
    const id = str(res.assetId); add(areaOf(id), 'added ' + (nameOf(id) || str(d.name)), openOf(id));
  } else if (A === 'editAsset') {
    const ch = (res.changed || []); if (!ch.length) return;
    const id = str(d.assetId), f = d.fields || {}, nm = nameOf(id);
    const words = { name: 'the name', category: 'the category', subcategory: 'the category', location: 'the spot', quantity: 'how many', rental: 'the rental value', replacement: 'the replacement cost',
      notes: 'the notes', photo: 'the photo', notForRent: 'for rent', size: 'the size', description: 'the renter description', dropNo: 'the drop number', kind: 'the kind', cats: 'the categories', shows: 'the shows' };
    if (ch.length === 1 && ch[0] === 'location') add(areaOf(id), 'moved ' + nm + ' to ' + (str(f.location) || 'no spot'), openOf(id));
    else if (ch.length === 1 && ch[0] === 'name') add(areaOf(id), 'renamed ' + (str((d.base || {}).name) || 'a piece') + ' to ' + nm, openOf(id));
    else {
      const w = []; ch.forEach(k => { const x = words[k] || k; if (w.indexOf(x) < 0) w.push(x); });
      add(areaOf(id), 'changed ' + (w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w[0]) + ' on ' + nm, openOf(id));
    }
  } else if (A === 'removeAsset') add(areaOf(d.assetId), 'removed ' + nameOf(d.assetId), openOf(d.assetId));
  else if (A === 'restoreAsset') add(areaOf(d.assetId), 'brought back ' + nameOf(d.assetId), openOf(d.assetId));
  else if (A === 'setPhotos') add(areaOf(d.assetId), 'updated the photos of ' + nameOf(d.assetId), openOf(d.assetId));
  else if (A === 'bulkEditDrops') { const ids = (d.ids || d.assetIds || []).map(str); add('Drops', 'edited ' + (ids.length ? list(ids) : 'several drops'), 'drops:'); }
  else if (A === 'importDrops') add('Drops', 'imported drops from the Drop Chart', 'drops:');
  else if (A === 'dropSettings') add('Drops', 'changed the drop settings', 'drops:');
  else if (A === 'renameDropValue') add('Drops', 'renamed ' + str(d.from) + ' to ' + str(d.to) + ' in drops', 'drops:');
  else if (A === 'savePaint') add('Paint', 'saved paint ' + str((d.paint || d).name), 'inventory:');
  else if (A === 'deletePaint') add('Paint', 'deleted a paint colour', 'inventory:');
  actAdd_(ss, rows);
}
function staffOk(p) { return !STAFF_KEY || String((p && p.key) || '') === STAFF_KEY; }
function withVer(res) { res.writesOn = WRITES_ON; res.version = VERSION; return res; }

// Settings live in the KVStore tab, row "catalog", as readable JSON.
function catalogSettings(ss) {
  const sh = ss.getSheetByName('KVStore');
  const def = { showRental: false };
  if (!sh) return def;
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (str(v[i][0]) === 'catalog') {
    try { return Object.assign(def, JSON.parse(v[i][1])); } catch (err) { return def; }
  }
  return def;
}

// The public get what a renter may see; staff get everything.
// inv-9: drops too, in their own list (a drop marked Not For Rent, or removed, stays out).
function catalog(ss, staff) {
  const settings = catalogSettings(ss);
  const all = readItems(ss).filter(it => !isRemoved(it) && (staff || !it.notForRent));
  const pubPhotos = it => it.photos ? it.photos.map(p => ({ url: p.url })) : undefined;   // photo notes are for staff only
  const items = all.filter(it => !it.drop).map(it => {
    if (staff) return it;
    const pub = { assetId: it.assetId, tagId: it.tagId, name: it.name, quantity: it.quantity, photo: it.photo,
      category: it.category, subcategory: it.subcategory, size: it.size, description: it.description };   // availability is for staff only
    if (it.photos) pub.photos = pubPhotos(it);
    if (settings.showRental) pub.rental = it.rental;
    return pub;
  });
  const drops = all.filter(it => it.drop).map(it => {
    if (staff) return it;
    const pub = { assetId: it.assetId, dropNo: it.dropNo, name: it.name, photo: it.photo, size: it.size, kind: it.kind, cats: it.cats, shows: it.shows };
    if (it.photos) pub.photos = pubPhotos(it);
    if (settings.showRental) pub.rental = it.rental;
    return pub;
  });
  return { success: true, staff, settings, items, drops };
}

function catalogSet(d) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return { success: false, error: 'The Sheet is busy, try again in a moment.' }; }
  try {
    const ss = book();
    const sh = ss.getSheetByName('KVStore');
    if (!sh) return { success: false, error: 'The Sheet has no "KVStore" tab.' };
    const cur = catalogSettings(ss);
    if (typeof d.showRental === 'boolean') cur.showRental = d.showRental;
    const json = JSON.stringify(cur);
    const v = sh.getDataRange().getValues();
    let row = -1;
    for (let i = 1; i < v.length; i++) if (str(v[i][0]) === 'catalog') { row = i + 1; break; }
    if (row < 0) sh.appendRow(['catalog', json]); else sh.getRange(row, 2).setValue(json);
    SpreadsheetApp.flush();
    return { success: true, settings: cur };
  } finally { lock.releaseLock(); }
}

// ── Drops ───────────────────────────────────────────────────────────────────
// Kinds, categories and the storage map's size live in KVStore row "drops"
// as readable JSON. A drop's place is its "Stored At" text, e.g. "Row 7 · Bay 2".
const DROP_DEFAULTS = {
  kinds: ['Full drop', 'Short', 'Split', 'Tab', 'Border', 'Scrim', 'Legs', 'Other'],
  cats: ['Exterior', 'Interior', 'Solid color', 'Abstract', 'Printed'],
  rack: { rows: 10, bays: 12, rowNames: {}, bayNames: {}, photos: {} },
  imported: false,
};
function kvRead(ss, key) {
  const sh = ss.getSheetByName('KVStore');
  if (!sh) return null;
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (str(v[i][0]) === key) { try { return JSON.parse(v[i][1]); } catch (err) { return null; } }
  return null;
}
function kvWrite(ss, key, obj) {
  const sh = ss.getSheetByName('KVStore');
  if (!sh) throw new Error('The Sheet has no "KVStore" tab.');
  const json = JSON.stringify(obj);
  if (json.length > 45000) throw new Error('Drop settings are too big to save.');
  const v = sh.getDataRange().getValues();
  let row = -1;
  for (let i = 1; i < v.length; i++) if (str(v[i][0]) === key) { row = i + 1; break; }
  if (row < 0) { row = sh.getLastRow() + 1; sh.getRange(row, 1).setValue(key); }
  sh.getRange(row, 2).setNumberFormat('@').setValue(json);
}
function dropSettings(ss) {
  const s = kvRead(ss, 'drops') || {};
  const out = JSON.parse(JSON.stringify(DROP_DEFAULTS));
  if (Array.isArray(s.kinds)) out.kinds = s.kinds.map(str).filter(Boolean);
  if (Array.isArray(s.cats)) out.cats = s.cats.map(str).filter(Boolean);
  if (s.rack && typeof s.rack === 'object') Object.assign(out.rack, s.rack);
  out.imported = !!s.imported || !!(dropTable(ss, false) && dropTable(ss, false).values.length > 1);
  return out;
}
// Only the parts sent are changed: kinds, cats, rack (merged), imported.
function saveDropSettings(ss, d) {
  const cur = dropSettings(ss), s = d.settings || {};
  if (Array.isArray(s.kinds)) cur.kinds = s.kinds.map(str).filter(Boolean).slice(0, 60);
  if (Array.isArray(s.cats)) cur.cats = s.cats.map(str).filter(Boolean).slice(0, 60);
  if (s.rack && typeof s.rack === 'object') {
    ['rows', 'bays'].forEach(k => { if (s.rack[k] != null) cur.rack[k] = Math.max(1, Math.min(60, Number(s.rack[k]) || 1)); });
    ['rowNames', 'bayNames', 'photos'].forEach(k => { if (s.rack[k] && typeof s.rack[k] === 'object') {
      Object.keys(s.rack[k]).forEach(n => { const v = str(s.rack[k][n]); if (v) cur.rack[k][n] = v; else delete cur.rack[k][n]; });
    } });
  }
  if (s.imported === true) cur.imported = true;
  kvWrite(ss, 'drops', cur);
  return { success: true, dropSettings: cur };
}
// Rename (or, with to = '', remove) a kind or category on every drop.
function renameDropValue(ss, d) {
  const field = d.field === 'kind' ? 'kind' : d.field === 'cats' ? 'cats' : '';
  const from = str(d.from), to = str(d.to);
  if (!field || !from) return { success: false, error: 'Nothing to rename' };
  const t = dropTable(ss, false);
  const changed = [];
  if (t && t.c[field] > -1) for (let i = 1; i < t.values.length; i++) {
    const cur = str(t.values[i][t.c[field]]);
    let next = cur;
    if (field === 'kind') { if (cur.toLowerCase() === from.toLowerCase()) next = to; }
    else {
      const parts = cur.split(',').map(str).filter(Boolean);
      const out = [];
      parts.forEach(p => { const v = p.toLowerCase() === from.toLowerCase() ? to : p; if (v && out.indexOf(v) < 0) out.push(v); });
      next = out.join(', ');
    }
    if (next !== cur) { setCell(t.sh, i + 1, t.c[field], next); changed.push(str(t.values[i][t.c.assetId])); }
  }
  SpreadsheetApp.flush();
  const items = [];
  if (changed.length) { const f = dropTable(ss, false); changed.forEach(id => { const i = findRow(f.values, f.c, id); if (i > 0) items.push(rowToItem(ss, f.values[i], f.c, i + 1)); }); }
  return { success: true, changed: changed.length, items };
}
// Change several drops at once. Only what's sent changes:
// set {location, kind, size}, addCats / removeCats, addShow.
function bulkEditDrops(ss, d) {
  const ids = (d.ids || []).map(str).filter(isDropId).slice(0, 400);
  if (!ids.length) return { success: false, error: 'No drops chosen' };
  const set = d.set || {}, addCats = (d.addCats || []).map(str).filter(Boolean), removeCats = (d.removeCats || []).map(s => str(s).toLowerCase()).filter(Boolean);
  const addShow = str(d.addShow);
  let t = dropTable(ss, false);
  if (!t) return { success: false, error: 'No Drop Inventory tab yet' };
  if (addShow) t = ensureDropCol(t, 'shows', 'Shows');
  const list = (v) => str(v).split(',').map(str).filter(Boolean);
  const done = [], notFound = [];
  ids.forEach(id => {
    const i = findRow(t.values, t.c, id);
    if (i < 0) { notFound.push(id); return; }
    const r = t.values[i], rowNum = i + 1;
    ['location', 'kind', 'size'].forEach(k => { if (k in set && str(set[k]) !== str(r[t.c[k]])) setCell(t.sh, rowNum, t.c[k], str(set[k])); });
    if (addCats.length || removeCats.length) {
      const cur = list(r[t.c.cats]);
      const next = cur.filter(c => removeCats.indexOf(c.toLowerCase()) < 0);
      addCats.forEach(c => { if (!next.some(x => x.toLowerCase() === c.toLowerCase())) next.push(c); });
      if (next.join(', ') !== cur.join(', ')) setCell(t.sh, rowNum, t.c.cats, next.join(', '));
    }
    if (addShow) {
      const cur = list(r[t.c.shows]);
      if (!cur.some(x => x.toLowerCase() === addShow.toLowerCase())) setCell(t.sh, rowNum, t.c.shows, [addShow].concat(cur).join(', '));
    }
    done.push(id);
  });
  SpreadsheetApp.flush();
  const f = dropTable(ss, false);
  const items = done.map(id => { const i = findRow(f.values, f.c, id); return rowToItem(ss, f.values[i], f.c, i + 1); });
  return { success: true, updated: done, notFound, items };
}

// D + the drop number (D009), or the next free D1000+ when the number is
// blank or its ID was ever used before (so history never mixes two drops).
function dropIdFor(used, dropNo) {
  const n = parseInt(str(dropNo), 10);
  if (n > 0 && n < 1000) { const id = 'D' + String(n).padStart(3, '0'); if (!used[id]) return id; }
  for (let k = 1000; ; k++) if (!used['D' + k]) return 'D' + k;
}
function usedDropIds(ss, t) {
  const used = {};
  for (let i = 1; i < t.values.length; i++) { const id = idKey(t.values[i][t.c.assetId]); if (id) used[id] = true; }
  const log = tab(ss, TAB.log, false);
  if (log) { const lv = log.getDataRange().getValues(); const lc = colMap(lv[0] || [], LOG_COLS);
    if (lc.assetId > -1) for (let i = 1; i < lv.length; i++) { const id = idKey(lv[i][lc.assetId]); if (isDropId(id)) used[id] = true; } }
  return used;
}
function dropRowValues(t, assetId, d) {
  const row = new Array(t.values[0].length).fill('');
  const put = (k, v) => { if (t.c[k] > -1) row[t.c[k]] = v; };
  put('assetId', assetId); put('dropNo', str(d.dropNo) ? (Number(d.dropNo) || str(d.dropNo)) : '');
  put('name', str(d.name)); put('size', str(d.size)); put('kind', str(d.kind)); put('cats', str(d.cats));
  put('location', str(d.location)); put('status', 'IN'); put('photo', str(d.photo));
  put('rental', str(d.rental)); put('replacement', str(d.replacement)); put('notes', str(d.notes));
  return row;
}
function dropNoTaken(t, dropNo) {
  const n = str(dropNo); if (!n) return false;
  for (let i = 1; i < t.values.length; i++) if (str(t.values[i][t.c.dropNo]) === n) return true;
  return false;
}
function addDrop(ss, d) {
  if (!str(d.name)) return { success: false, error: 'Name is required' };
  const t = dropTable(ss, true);
  if (dropNoTaken(t, d.dropNo)) return { success: false, error: 'Drop #' + str(d.dropNo) + ' is already used. Pick another number.' };
  const assetId = dropIdFor(usedDropIds(ss, t), d.dropNo);
  const rowNum = t.sh.getLastRow() + 1;
  const rng = t.sh.getRange(rowNum, 1, 1, t.values[0].length);
  rng.setValues([dropRowValues(t, assetId, d)]);
  SpreadsheetApp.flush();
  const f = dropTable(ss, false);
  return { success: true, assetId, item: rowToItem(ss, f.values[rowNum - 1], f.c, rowNum) };
}
// The first-time import, sent in batches. A drop number already in the tab
// is skipped, so a batch sent twice (lost answer, retry) adds nothing twice.
function importDrops(ss, d) {
  const list = Array.isArray(d.drops) ? d.drops.slice(0, 60) : [];
  if (!list.length) return { success: false, error: 'No drops' };
  const t = dropTable(ss, true);
  const used = usedDropIds(ss, t);
  const seenNo = {}, seenName = {};
  for (let i = 1; i < t.values.length; i++) {
    const n = str(t.values[i][t.c.dropNo]); if (n) seenNo[n] = true;
    if (!n) seenName[str(t.values[i][t.c.name]).toLowerCase()] = true;   // only unnumbered rows are matched by name
  }
  const rows = [], photoRows = [], added = [], skipped = [];
  const stamp = stampStr(ss, new Date());
  list.forEach(x => {
    const n = str(x.dropNo), name = str(x.name);
    if (!name) return;
    // No number (things that were only on the Map): the name keeps it single.
    if (n ? seenNo[n] : seenName[name.toLowerCase()]) { skipped.push(n || name); return; }
    const photos = (Array.isArray(x.photos) ? x.photos : []).map(p => ({ url: str(p && p.url), note: str(p && p.note) })).filter(p => /^https:\/\//.test(p.url)).slice(0, 30);
    const id = dropIdFor(used, n); used[id] = true; if (n) seenNo[n] = true; else seenName[name.toLowerCase()] = true;
    rows.push(dropRowValues(t, id, Object.assign({}, x, { photo: photos.length ? photos[0].url : '' })));
    photos.forEach((p, k) => photoRows.push([id, p.url, p.note, k + 1, stamp]));
    added.push(id);
  });
  if (rows.length) t.sh.getRange(t.sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  if (photoRows.length) {
    let ph = tab(ss, TAB.photos, false);
    if (!ph) { ph = ss.insertSheet(TAB.photos); ph.appendRow(PHOTO_HEAD); }
    ph.getRange(ph.getLastRow() + 1, 1, photoRows.length, 5).setValues(photoRows);
  }
  SpreadsheetApp.flush();
  return { success: true, added, skipped };
}

// ── Self-update ─────────────────────────────────────────────────────────────
// The dashboard's "Update now" asks this script to pull the newest
// apps-script/Inventory-Code.gs from the MMT-Inventory GitHub repo, swap it in,
// save a version and move the web app onto it (same URL). It only moves to a
// higher inv-N, keeps this copy's WRITES_ON, and refuses code that doesn't parse.
// ONE-TIME SETUP (laptop):
//   1. script.google.com/home/usersettings → "Google Apps Script API" → On.
//   2. Project Settings (gear) → tick "Show appsscript.json manifest file in
//      editor"; replace appsscript.json with apps-script/inventory-appsscript.json.
//   3. Replace Code.gs with this file. Save. Pick "setup" in the toolbar, Run,
//      allow the permissions. The log ends with "Ready".
//   4. Deploy → Manage deployments → ✎ → Version: New version → Deploy.
const SELF_SOURCES = [
  'https://api.github.com/repos/musicmountainmcafee-eng/MMT-Inventory/contents/apps-script/Inventory-Code.gs?ref=main',
  'https://raw.githubusercontent.com/musicmountainmcafee-eng/MMT-Inventory/main/apps-script/Inventory-Code.gs',
];
function versionNo(v) { const m = /inv-(\d+)/.exec(String(v || '')); return m ? Number(m[1]) : 0; }
function selfUpdate_() {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return { updated: false, reason: 'The Sheet is busy, try again in a moment.' }; }
  try {
    let src = fetchSelf_();
    const m = /const VERSION\s*=\s*'(inv-\d+)'/.exec(src);
    const remote = m ? versionNo(m[1]) : 0;
    if (!remote) throw new Error('The file on GitHub has no inv- version; not updating.');
    if (remote <= versionNo(VERSION)) return { updated: false, reason: 'Already up to date', version: VERSION };
    if (src.indexOf('function doGet(') < 0 || src.indexOf('function doPost(') < 0 || src.indexOf('function selfUpdate_(') < 0)
      throw new Error('The file on GitHub does not look like the inventory script; not updating.');
    src = src.replace(/const WRITES_ON = (true|false);/, 'const WRITES_ON = ' + (WRITES_ON ? 'true' : 'false') + ';');
    new Function(src);   // a file that doesn't parse can't break the live script
    const id = ScriptApp.getScriptId(), base = 'https://script.googleapis.com/v1/projects/' + id;
    const content = scriptApi_('get', base + '/content');
    const all = content.files || [];
    const mine = all.filter(f => f.type === 'SERVER_JS' && /const VERSION/.test(f.source || ''))[0] || all.filter(f => f.type === 'SERVER_JS')[0] || { name: 'Code' };
    const files = all.filter(f => f !== mine);
    files.push({ name: mine.name, type: 'SERVER_JS', source: src });
    scriptApi_('put', base + '/content', { scriptId: id, files });
    const ver = scriptApi_('post', base + '/versions', { description: 'Self-update to inv-' + remote });
    const deps = (scriptApi_('get', base + '/deployments').deployments || []).filter(d =>
      d.deploymentConfig && d.deploymentConfig.versionNumber && (d.entryPoints || []).some(e => e.entryPointType === 'WEB_APP'));
    deps.forEach(d => scriptApi_('put', base + '/deployments/' + d.deploymentId, { deploymentConfig: {
      scriptId: id, versionNumber: ver.versionNumber, manifestFileName: 'appsscript', description: 'Inventory script inv-' + remote } }));
    return { updated: true, from: VERSION, to: 'inv-' + remote, versionNumber: ver.versionNumber, deployments: deps.length };
  } finally { lock.releaseLock(); }
}
function fetchSelf_() {
  let last = '';
  for (const u of SELF_SOURCES) {
    try {
      const r = UrlFetchApp.fetch(u + (u.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { muteHttpExceptions: true, headers: { Accept: 'application/vnd.github.raw' } });
      if (r.getResponseCode() === 200) return r.getContentText();
      last = 'HTTP ' + r.getResponseCode();
    } catch (err) { last = String(err && err.message || err); }
  }
  throw new Error('Could not download the update from GitHub (' + last + ').');
}
function scriptApi_(method, url, body) {
  const opt = { method, muteHttpExceptions: true, contentType: 'application/json', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
  if (body) opt.payload = JSON.stringify(body);
  const r = UrlFetchApp.fetch(url, opt), code = r.getResponseCode(), text = r.getContentText();
  if (code >= 300) {
    let msg = text;
    try { msg = (JSON.parse(text).error || {}).message || text; } catch (err) {}
    const link = (/https:\/\/console\.(developers|cloud)\.google\.com\/\S+/.exec(msg) || [''])[0];
    if (/User has not enabled the Apps Script API/i.test(msg))
      throw new Error('Turn on "Google Apps Script API" at script.google.com/home/usersettings, then try again. (Google said: ' + msg.slice(0, 200) + ')');
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(msg))
      throw new Error('This script is linked to its own Google Cloud project, and the Apps Script API is off there. Open this link, press Enable, wait a minute, then try again: ' + (link || 'console.cloud.google.com/apis/library/script.googleapis.com') + ' (Google said: ' + msg.slice(0, 200) + ')');
    if (code === 403 && /insufficient|scope/i.test(text))
      throw new Error('The script needs its permissions: replace appsscript.json with inventory-appsscript.json, run "setup" once, then try again.');
    throw new Error('Apps Script API ' + code + ': ' + text.slice(0, 200));
  }
  return text ? JSON.parse(text) : {};
}
// Run once from the editor: asks for the permissions and checks update can work.
function setup() {
  book().getName();
  const deps = scriptApi_('get', 'https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId() + '/deployments').deployments || [];
  fetchSelf_();
  Logger.log('Found ' + deps.length + ' deployment(s). Ready: the inventory script can now update itself.');
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function book() { return SpreadsheetApp.openById(SHEET_ID); }

function out(obj, cb) {
  const s = JSON.stringify(obj);
  if (cb && /^[A-Za-z_$][\w$.]*$/.test(cb))
    return ContentService.createTextOutput(cb + '(' + s + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}

function tab(ss, name, required) {
  const sh = ss.getSheetByName(name);
  if (!sh && required) throw new Error('The Sheet has no "' + name + '" tab.');
  return sh;
}

// { job: columnIndex (0-based) or -1 }
function colMap(headers, spec) {
  const norm = headers.map(h => String(h || '').trim().toLowerCase());
  const m = {};
  Object.keys(spec).forEach(k => {
    m[k] = -1;
    for (const name of spec[k]) {
      const i = norm.indexOf(name.toLowerCase());
      if (i > -1) { m[k] = i; break; }
    }
  });
  return m;
}

function tz(ss) { return ss.getSpreadsheetTimeZone() || 'America/New_York'; }
function isDate(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v); }
function dayStr(ss, v) {
  if (isDate(v)) return Utilities.formatDate(v, tz(ss), 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}
function stampStr(ss, v) {
  if (isDate(v)) return Utilities.formatDate(v, tz(ss), "yyyy-MM-dd'T'HH:mm:ss");
  return String(v == null ? '' : v).trim();
}
function str(v) { return String(v == null ? '' : v).trim(); }
function idKey(v) { return str(v).toUpperCase(); }

// '2026-10-23' -> a real date, so the Sheet shows and sorts it as one.
function toDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(s));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : str(s);
}

// ── Reads ───────────────────────────────────────────────────────────────────
function invTable(ss) {
  const sh = tab(ss, TAB.inv, true);
  const values = sh.getDataRange().getValues();
  const c = colMap(values[0] || [], INV_COLS);
  if (c.assetId < 0 || c.name < 0) throw new Error('Inventory tab is missing its "Asset ID" or "Name" header.');
  return { sh, values, c };
}

// Drops have Asset IDs starting with D (D009 is drop #9).
function isDropId(id) { return /^D\d/i.test(str(id)); }
function dropTable(ss, create) {
  let sh = tab(ss, TAB.drops, false);
  if (!sh) {
    if (!create) return null;
    sh = ss.insertSheet(TAB.drops);
    sh.appendRow(DROP_HEAD);
    sh.setFrozenRows && sh.setFrozenRows(1);
  }
  const values = sh.getDataRange().getValues();
  return { sh, values, c: colMap(values[0] || [], DROP_COLS) };
}
// A tab made before the "Shows" column existed gets it added at the end.
function ensureDropCol(t, key, header) {
  if (t.c[key] > -1) return t;
  const col = t.values[0].length + 1;
  t.sh.getRange(1, col).setValue(header);
  t.values = t.sh.getDataRange().getValues();
  t.c = colMap(t.values[0] || [], DROP_COLS);
  return t;
}
function tableFor(ss, id) { return isDropId(id) ? (dropTable(ss, false) || { sh: null, values: [[]], c: { assetId: -1 } }) : invTable(ss); }

function rowToItem(ss, r, c, rowNum) {
  const g = k => (c[k] > -1 ? r[c[k]] : '');
  if ('dropNo' in c) return {
    row: rowNum, drop: true,
    assetId: str(g('assetId')), dropNo: str(g('dropNo')), tagId: str(g('dropNo')) ? '#' + str(g('dropNo')) : str(g('assetId')),
    name: str(g('name')), quantity: '1', photo: str(g('photo')), category: 'Drops', subcategory: '',
    size: str(g('size')), kind: str(g('kind')), cats: str(g('cats')), location: str(g('location')),
    status: str(g('status')).toUpperCase() || 'IN', dueBack: dayStr(ss, g('dueBack')), type: str(g('type')),
    currentShow: str(g('currentShow')), rental: str(g('rental')), replacement: str(g('replacement')),
    notes: str(g('notes')), lastDate: dayStr(ss, g('lastDate')), lastShow: str(g('lastShow')), shows: str(g('shows')),
    notForRent: isYes(g('notForRent')),
  };
  return {
    row: rowNum,
    assetId: str(g('assetId')), tagId: str(g('tagId')), name: str(g('name')),
    quantity: str(g('quantity')), photo: str(g('photo')),
    category: str(g('category')), subcategory: str(g('subcategory')), location: str(g('location')),
    status: str(g('status')).toUpperCase(), dueBack: dayStr(ss, g('dueBack')), type: str(g('type')),
    currentShow: str(g('currentShow')), rental: str(g('rental')), replacement: str(g('replacement')),
    notes: str(g('notes')), lastDate: dayStr(ss, g('lastDate')), lastShow: str(g('lastShow')),
    notForRent: isYes(g('notForRent')),
    size: str(g('size')), description: str(g('description')),
  };
}
function isYes(v) { return v === true || /^(y|yes|true|x|1|not for rent)$/i.test(str(v)); }
function isRemoved(it) { return str(it.status).toUpperCase() === 'REMOVED'; }

// Removed items (Status REMOVED) are left out, unless asked for on their own.
function readItems(ss, removedOnly) {
  const { values, c } = invTable(ss);
  const items = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!str(r[c.assetId]) && !str(r[c.name])) continue;   // blank rows
    const it = rowToItem(ss, r, c, i + 1);
    if (isRemoved(it) !== !!removedOnly) continue;
    items.push(it);
  }
  if (removedOnly) return items;
  const loans = readLoans(ss);
  items.forEach(it => { if (!it.drop) it.loans = loans[idKey(it.assetId)] || []; });
  const dt = dropTable(ss, false);
  if (dt) for (let i = 1; i < dt.values.length; i++) {
    if (str(dt.values[i][dt.c.assetId])) items.push(rowToItem(ss, dt.values[i], dt.c, i + 1));
  }
  const photos = readPhotos(ss);
  items.forEach(it => { const p = photos[idKey(it.assetId)]; if (p) it.photos = p; });
  return items;
}

// ── Photos: one row per photo in the Item_Photos tab ────────────────────────
// Columns: Asset ID, Photo, Note, Order, Added. The first photo is the cover,
// which also stays in the Inventory tab's Photo column.
const PHOTO_HEAD = ['Asset ID', 'Photo', 'Note', 'Order', 'Added'];
function readPhotos(ss) {
  const sh = tab(ss, TAB.photos, false);
  const map = {};
  if (!sh) return map;
  const v = sh.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < v.length; i++) {
    const id = idKey(v[i][0]), url = str(v[i][1]);
    if (id && url) rows.push({ id, url, note: str(v[i][2]), order: Number(v[i][3]) || 0, i });
  }
  rows.sort((a, b) => a.order - b.order || a.i - b.i);
  rows.forEach(r => (map[r.id] = map[r.id] || []).push({ url: r.url, note: r.note }));
  return map;
}
function photoSig(list) { return JSON.stringify((list || []).map(p => [str(p.url), str(p.note)])); }

// Replaces one item's photos. "base" is the list the editor started from;
// if someone changed the photos meanwhile, nothing is saved and theirs come back.
function setPhotos(ss, d) {
  const { sh, values, c } = tableFor(ss, d.assetId);
  const i = findRow(values, c, d.assetId);
  if (i < 0) return { success: false, error: 'Item not found: ' + d.assetId };
  const key = idKey(d.assetId);
  const cover = str(values[i][c.photo]);
  const now = readPhotos(ss)[key] || (cover ? [{ url: cover, note: '' }] : []);
  if (Array.isArray(d.base) && photoSig(d.base) !== photoSig(now))
    return { success: false, conflict: true, photos: now, error: 'Someone else changed these photos meanwhile. Their photos were kept; yours were not saved.' };
  const list = (Array.isArray(d.photos) ? d.photos : []).map(p => ({ url: str(p && p.url), note: str(p && p.note) }))
    .filter(p => /^https:\/\//.test(p.url)).slice(0, 30);
  let ph = tab(ss, TAB.photos, false);
  if (!ph) { ph = ss.insertSheet(TAB.photos); ph.appendRow(PHOTO_HEAD); }
  const pv = ph.getDataRange().getValues();
  const added = {};
  for (let r = pv.length - 1; r >= 1; r--) if (idKey(pv[r][0]) === key) { added[str(pv[r][1])] = pv[r][4]; ph.deleteRow(r + 1); }
  const stamp = stampStr(ss, new Date());
  list.forEach((p, n) => ph.appendRow([str(values[i][c.assetId]), p.url, p.note, n + 1, added[p.url] ? stampStr(ss, added[p.url]) : stamp]));
  const newCover = list.length ? list[0].url : '';
  if (c.photo > -1 && newCover !== cover) setCell(sh, i + 1, c.photo, newCover);
  SpreadsheetApp.flush();
  const fresh = tableFor(ss, d.assetId);
  const item = rowToItem(ss, fresh.values[i], fresh.c, i + 1);
  if (list.length) item.photos = list;
  return { success: true, item };
}

function readHistory(ss) {
  const sh = tab(ss, TAB.log, false);
  if (!sh) return [];
  const values = sh.getDataRange().getValues();
  const c = colMap(values[0] || [], LOG_COLS);
  const g = (r, k) => (c[k] > -1 ? r[c[k]] : '');
  const outRows = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!str(g(r, 'assetId'))) continue;
    const a = str(g(r, 'action')).toUpperCase();
    outRows.push({
      when: stampStr(ss, g(r, 'when')), assetId: str(g(r, 'assetId')),
      action: a === 'REMOVED' || a === 'RESTORED' ? a : a.indexOf('OUT') > -1 ? 'OUT' : a.indexOf('IN') > -1 ? 'IN' : a,
      qty: str(g(r, 'qty')),
      who: str(g(r, 'who')), dueBack: dayStr(ss, g(r, 'dueBack')), condition: str(g(r, 'condition')),
      staff: str(g(r, 'staff')), type: str(g(r, 'type')),
    });
  }
  return outRows;
}

function readPaints(ss) {
  const sh = tab(ss, TAB.paint, false);
  if (!sh) return [];
  const values = sh.getDataRange().getValues();
  const c = colMap(values[0] || [], PAINT_COLS);
  const g = (r, k) => (c[k] > -1 ? r[c[k]] : '');
  const res = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!str(g(r, 'id')) && !str(g(r, 'name'))) continue;
    res.push({ id: str(g(r, 'id')), name: str(g(r, 'name')), brand: str(g(r, 'brand')), code: str(g(r, 'code')),
      hex: str(g(r, 'hex')), notes: str(g(r, 'notes')), shows: str(g(r, 'shows')).split('|').map(s => s.trim()).filter(Boolean),
      added: dayStr(ss, g(r, 'added')) });
  }
  return res;
}

// Category → prefix ("Chairs" → "CH-") and subcategory → code ("Sweeney Todd" → "SWT").
function readPrefixes(ss) {
  const res = { categories: {}, subcats: {} };
  const sh = tab(ss, TAB.prefix, false);
  if (!sh) return res;
  const values = sh.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    const cat = str(r[0]), pre = str(r[1]);
    if (cat && pre && !/\(/.test(cat)) res.categories[cat] = pre;
    const sub = str(r[3]), auto = str(r[4]), over = str(r[5]);
    if (sub) res.subcats[sub.toLowerCase()] = (over || auto).toUpperCase();
  }
  return res;
}

// Next free ID. IDs already used in the log count too, so a new item never
// picks up an old (deleted) item's history.
function nextAssetId(ss) {
  const { values, c } = invTable(ss);
  let max = 0;
  const see = v => { const m = /^S(\d+)$/i.exec(str(v)); if (m) max = Math.max(max, parseInt(m[1], 10)); };
  for (let i = 1; i < values.length; i++) see(values[i][c.assetId]);
  const log = tab(ss, TAB.log, false);
  if (log) {
    const lv = log.getDataRange().getValues();
    const lc = colMap(lv[0] || [], LOG_COLS);
    if (lc.assetId > -1) for (let i = 1; i < lv.length; i++) see(lv[i][lc.assetId]);
  }
  return 'S' + String(max + 1).padStart(4, '0');
}

// Same rule the dashboard has always used, for a subcategory not in Prefix_Table.
function subcatCodeFor(prefixes, subcat) {
  const s = str(subcat);
  if (!s) return '';
  if (prefixes.subcats[s.toLowerCase()]) return prefixes.subcats[s.toLowerCase()];
  const words = s.split(/\s+/);
  if (words.length === 1) return words[0].substring(0, 2).toUpperCase();
  return (words[0].substring(0, 2) + words.slice(1).map(w => w[0]).join('')).toUpperCase();
}

function labelText(tagId, name, location) {
  return tagId + '\n' + name + '\n────────\n' + (location || '');
}

function findRow(values, c, assetId) {
  if (c.assetId < 0) return -1;
  const k = idKey(assetId);
  for (let i = 1; i < values.length; i++) if (idKey(values[i][c.assetId]) === k) return i;
  return -1;
}

function setCell(sh, rowNum, colIdx, value) {
  if (colIdx > -1) sh.getRange(rowNum, colIdx + 1).setValue(value);
}

function appendByHeaders(sh, spec, obj) {
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const c = colMap(headers, spec);
  const row = new Array(headers.length).fill('');
  Object.keys(obj).forEach(k => { if (c[k] > -1) row[c[k]] = obj[k]; });
  sh.appendRow(row);
}

// ── Writes ──────────────────────────────────────────────────────────────────
// Check items out or in. Each item is changed only if it's in the state the
// person saw (out → in, in → out), so two phones can't fight over one item.
function checkInOut(ss, d) {
  const status = str(d.status).toUpperCase();
  if (status !== 'IN' && status !== 'OUT') return { success: false, error: 'status must be IN or OUT' };
  const ids = (d.assetIds || []).map(str).filter(Boolean);
  if (!ids.length) return { success: false, error: 'No items' };
  const T = { inv: null, drop: null };
  const tableOf = id => { const k = isDropId(id) ? 'drop' : 'inv'; if (!T[k]) T[k] = tableFor(ss, id); return T[k]; };
  const log = tab(ss, TAB.log, false);
  // A move saved on a phone with no signal carries the time it was made.
  const sentAt = new Date();
  const made = d.at ? new Date(d.at) : null;
  const now = made && !isNaN(made) && made <= sentAt && sentAt - made < 14 * 864e5 ? made : sentAt;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const who = str(d.who), type = str(d.type), staff = str(d.staffName);
  const condition = str(d.condition), note = str(d.note);
  const conditionText = status === 'IN' ? [condition, note].filter(Boolean).join(': ') : note;
  const updated = [], skipped = [], notFound = [];
  const ctx = { now, today, who, type, staff, condition, note, conditionText, status, log, d };

  ids.forEach(id => {
    const { sh, values, c } = tableOf(id);
    const i = findRow(values, c, id);
    if (i < 0) { notFound.push(id); return; }
    const r = values[i], rowNum = i + 1;
    const cur = str(r[c.status]).toUpperCase();
    if (cur === 'REMOVED') { notFound.push(id); return; }
    // A set (How many over 1) goes out and comes back in batches.
    if (!isDropId(id) && (Number(str(r[c.quantity])) || 1) > 1) {
      const res = setMove_(ss, id, ctx);
      if (res === 'skip') skipped.push({ assetId: id, status: cur, who: str(c.currentShow > -1 ? r[c.currentShow] : '') });
      else if (res && res.error) skipped.push({ assetId: id, status: cur, why: res.error });
      else updated.push(id);
      return;
    }
    if (cur === status && !d.force) { skipped.push({ assetId: id, status: cur, who: str(c.currentShow > -1 ? r[c.currentShow] : '') }); return; }
    setCell(sh, rowNum, c.status, status);
    if (status === 'OUT') {
      setCell(sh, rowNum, c.currentShow, who);
      setCell(sh, rowNum, c.dueBack, toDate(d.dueBack));
      setCell(sh, rowNum, c.type, type);
      setCell(sh, rowNum, c.lastDate, today);
      setCell(sh, rowNum, c.lastShow, who);
    } else {
      setCell(sh, rowNum, c.currentShow, '');
      setCell(sh, rowNum, c.dueBack, '');
      setCell(sh, rowNum, c.type, '');
      // Anything other than a plain "Good" goes on the item's notes, dated.
      if ((condition && condition !== 'Good') || note) {
        const stamp = '[' + Utilities.formatDate(now, tz(ss), 'MMM d, yyyy') + '] ' + conditionText;
        const prev = str(c.notes > -1 ? r[c.notes] : '');
        const next = prev ? prev + '\n' + stamp : stamp;
        // A cell holds 50,000 characters; a full Notes cell must not block the check-in.
        // The note is in the history (Form_Responses) either way.
        if (next.length <= 45000) setCell(sh, rowNum, c.notes, next);
      }
    }
    if (log) appendByHeaders(log, LOG_COLS, {
      when: now, assetId: str(r[c.assetId]), action: status,
      who: status === 'OUT' ? who : str(c.currentShow > -1 ? r[c.currentShow] : ''),
      dueBack: status === 'OUT' ? toDate(d.dueBack) : '', condition: conditionText, staff, type: status === 'OUT' ? type : '',
    });
    updated.push(id);
  });
  SpreadsheetApp.flush();
  const F = {};
  const loans = readLoans(ss);
  const items = updated.map(id => { const k = isDropId(id) ? 'drop' : 'inv'; const f = F[k] = F[k] || tableFor(ss, id); const i = findRow(f.values, f.c, id); const it = rowToItem(ss, f.values[i], f.c, i + 1); if (!it.drop) it.loans = loans[idKey(id)] || []; return it; });
  return { success: true, updated, skipped, notFound, items };
}

// ── Sets: batches out ───────────────────────────────────────────────────────
// A set's How many is the whole set. Each batch out is a row in Item_Loans.
// The item's own Status / Current show / due back stay a readable summary:
// Status is OUT only when every piece is out; Current show reads like
// "4 Jones Players; 2 Frosty"; due back is the soonest.
function loanTable(ss, create) {
  let sh = tab(ss, TAB.loans, false);
  if (!sh) {
    if (!create) return null;
    sh = ss.insertSheet(TAB.loans);
    sh.appendRow(LOAN_HEAD);
    sh.setFrozenRows && sh.setFrozenRows(1);
  }
  const values = sh.getDataRange().getValues();
  return { sh, values, c: colMap(values[0] || [], LOAN_COLS) };
}
function readLoans(ss) {
  const t = loanTable(ss, false), map = {};
  if (!t) return map;
  for (let i = 1; i < t.values.length; i++) {
    const r = t.values[i], g = k => (t.c[k] > -1 ? r[t.c[k]] : '');
    const id = idKey(g('assetId')); if (!id || !str(g('loanId'))) continue;
    (map[id] = map[id] || []).push({ loanId: str(g('loanId')), qty: Number(str(g('qty'))) || 1, who: str(g('who')), type: str(g('type')),
      dueBack: dayStr(ss, g('dueBack')), outOn: dayStr(ss, g('outOn')), staff: str(g('staff')), note: str(g('note')) });
  }
  return map;
}
// How many of this item are out. A set that went out the old way (Status OUT,
// no batch rows) counts as all of it out.
function loanTotal(ss, assetId, item) {
  const l = readLoans(ss)[idKey(assetId)] || [];
  if (l.length) return l.reduce((a, x) => a + x.qty, 0);
  return item && str(item.status).toUpperCase() === 'OUT' ? (Number(item.quantity) || 1) : 0;
}
function itemWithLoans(ss, assetId) {
  if (isDropId(assetId)) return null;
  const t = invTable(ss), i = findRow(t.values, t.c, assetId);
  if (i < 0) return null;
  const it = rowToItem(ss, t.values[i], t.c, i + 1);
  it.loans = readLoans(ss)[idKey(assetId)] || [];
  return it;
}
// Rewrite the item's summary cells from its batches. Only after a move, or
// when it has batches: a set out the old way (no batches) is left as it is.
function loanSummary(ss, assetId, afterMove) {
  const t = invTable(ss), i = findRow(t.values, t.c, assetId);
  if (i < 0) return;
  const rowNum = i + 1, q = Number(str(t.values[i][t.c.quantity])) || 1;
  const l = readLoans(ss)[idKey(assetId)] || [];
  if (!l.length && !afterMove) return;
  const out = l.reduce((a, x) => a + x.qty, 0);
  const due = l.map(x => x.dueBack).filter(Boolean).sort()[0] || '';
  const types = l.map(x => x.type).filter(Boolean).filter((x, k, a) => a.indexOf(x) === k);
  setCell(t.sh, rowNum, t.c.status, out >= q && out > 0 ? 'OUT' : 'IN');
  setCell(t.sh, rowNum, t.c.currentShow, l.map(x => x.qty + ' ' + x.who).join('; '));
  setCell(t.sh, rowNum, t.c.dueBack, due ? toDate(due) : '');
  setCell(t.sh, rowNum, t.c.type, types.join(', '));
}
function logMove_(ctx, row) {
  if (!ctx.log) return;
  if ('qty' in row) ensureCol_(ctx.log, 'How Many');
  appendByHeaders(ctx.log, LOG_COLS, row);
}
// One set's move. OUT takes d.qty[id] pieces (all that are in, if not given) as
// a new batch d.loanIds[id] (made here if not given). IN takes d.returns:
// [{ assetId, loanId, n }]; with none given, every batch comes back.
// Returns 'skip' when there's nothing to do (a resend, or none left).
function setMove_(ss, id, x) {
  const d = x.d, t = invTable(ss), i = findRow(t.values, t.c, id);
  const r = t.values[i], rowNum = i + 1, c = t.c;
  const q = Number(str(r[c.quantity])) || 1;
  const name = str(r[c.name]), aid = str(r[c.assetId]);
  let lt = loanTable(ss, false);
  let loans = (readLoans(ss)[idKey(id)] || []);
  // Out the old way (whole set, no batch rows): turn it into one batch first.
  if (!loans.length && str(r[c.status]).toUpperCase() === 'OUT') {
    lt = loanTable(ss, true);
    appendByHeaders(lt.sh, LOAN_COLS, { loanId: 'L-' + aid + '-old', assetId: aid, name, qty: q, who: str(r[c.currentShow]) || 'Out',
      type: str(r[c.type]), dueBack: r[c.dueBack] || '', outOn: r[c.lastDate] || '', staff: '', note: 'out before batches' });
    loans = readLoans(ss)[idKey(id)] || [];
  }
  const outNow = loans.reduce((a, l) => a + l.qty, 0);
  if (x.status === 'OUT') {
    const loanId = str(d.loanIds && d.loanIds[id]) || ('L' + Utilities.getUuid().slice(0, 8));
    if (loans.some(l => l.loanId === loanId)) return 'skip';
    const avail = q - outNow;
    if (avail <= 0) return 'skip';
    const want = d.qty && d.qty[id] != null ? Math.floor(Number(d.qty[id])) : avail;
    if (!(want > 0)) return 'skip';
    if (want > avail) return { error: 'Only ' + avail + ' of ' + name + ' are in.' };
    lt = loanTable(ss, true);
    appendByHeaders(lt.sh, LOAN_COLS, { loanId, assetId: aid, name, qty: want, who: x.who, type: x.type,
      dueBack: toDate(d.dueBack), outOn: x.today, staff: x.staff, note: x.note });
    setCell(t.sh, rowNum, c.lastDate, x.today);
    setCell(t.sh, rowNum, c.lastShow, x.who);
    SpreadsheetApp.flush();
    loanSummary(ss, id, true);
    logMove_(x, { when: x.now, assetId: aid, action: 'OUT', who: x.who, dueBack: toDate(d.dueBack), condition: x.note, staff: x.staff, type: x.type, qty: want });
    return 'ok';
  }
  // IN
  const asked = Array.isArray(d.returns) ? d.returns.filter(z => idKey(z.assetId) === idKey(id)) : null;
  const plan = asked && asked.length ? asked.map(z => ({ loanId: str(z.loanId), n: Math.floor(Number(z.n)) || 0 }))
    : loans.map(l => ({ loanId: l.loanId, n: l.qty }));
  let back = 0;
  plan.forEach(p => {
    const l = loans.find(z => z.loanId === p.loanId);
    if (!l || p.n <= 0) return;                       // already back (a resend)
    const n = Math.min(p.n, l.qty);
    lt = loanTable(ss, false);
    for (let k = lt.values.length - 1; k >= 1; k--) {
      if (str(lt.values[k][lt.c.loanId]) !== l.loanId) continue;
      if (n >= l.qty) lt.sh.deleteRow(k + 1); else setCell(lt.sh, k + 1, lt.c.qty, l.qty - n);
      break;
    }
    back += n;
    logMove_(x, { when: x.now, assetId: aid, action: 'IN', who: l.who, dueBack: '', condition: x.conditionText, staff: x.staff, type: '', qty: n });
  });
  if (!back) return 'skip';
  if ((x.condition && x.condition !== 'Good') || x.note) {
    const stamp = '[' + Utilities.formatDate(x.now, tz(ss), 'MMM d, yyyy') + '] ' + back + ' back: ' + x.conditionText;
    const prev = str(c.notes > -1 ? r[c.notes] : '');
    const next = prev ? prev + '\n' + stamp : stamp;
    if (next.length <= 45000) setCell(t.sh, rowNum, c.notes, next);
  }
  SpreadsheetApp.flush();
  loanSummary(ss, id, true);
  return 'ok';
}

// A column made the first time it's needed, at the end of the header row.
function ensureCol_(sh, header) {
  const last = Math.max(1, sh.getLastColumn());
  const head = sh.getRange(1, 1, 1, last).getValues()[0].map(h => str(h).toLowerCase());
  const at = head.indexOf(header.toLowerCase());
  if (at > -1) return at;
  sh.getRange(1, last + 1).setValue(header);
  return last;
}
function ensureInvCol(ss, key, header) {
  let t = invTable(ss);
  if (t.c[key] > -1) return t;
  ensureCol_(t.sh, header);
  return invTable(ss);
}

// ── Remove / restore ────────────────────────────────────────────────────────
// Removing keeps the row: Status becomes REMOVED and a dated line goes on the
// notes and in the log. Its ID is never given out again.
function removeAsset(ss, d) {
  if (isDropId(d.assetId)) return { success: false, error: 'Drops can\'t be removed here yet.' };
  const t = invTable(ss), i = findRow(t.values, t.c, d.assetId);
  if (i < 0) return { success: false, error: 'Item not found: ' + d.assetId };
  const it = rowToItem(ss, t.values[i], t.c, i + 1);
  if (isRemoved(it)) return { success: true, already: true, assetId: it.assetId };
  if (str(it.status).toUpperCase() === 'OUT' || loanTotal(ss, d.assetId, it)) return { success: false, error: it.name + ' is out right now. Check it in before removing it.' };
  const now = new Date();
  setCell(t.sh, i + 1, t.c.status, 'REMOVED');
  const line = '[' + Utilities.formatDate(now, tz(ss), 'MMM d, yyyy') + '] Removed' + (str(d.staffName) ? ' by ' + str(d.staffName) : '') + (str(d.reason) ? ': ' + str(d.reason) : '');
  const prev = str(t.c.notes > -1 ? t.values[i][t.c.notes] : '');
  if (t.c.notes > -1 && (prev + line).length < 45000) setCell(t.sh, i + 1, t.c.notes, prev ? prev + '\n' + line : line);
  const log = tab(ss, TAB.log, false);
  if (log) appendByHeaders(log, LOG_COLS, { when: now, assetId: it.assetId, action: 'REMOVED', who: '', dueBack: '', condition: str(d.reason), staff: str(d.staffName), type: '' });
  SpreadsheetApp.flush();
  return { success: true, assetId: it.assetId };
}
function restoreAsset(ss, d) {
  const t = invTable(ss), i = findRow(t.values, t.c, d.assetId);
  if (i < 0) return { success: false, error: 'Item not found: ' + d.assetId };
  const it = rowToItem(ss, t.values[i], t.c, i + 1);
  if (!isRemoved(it)) return { success: true, already: true, item: itemWithLoans(ss, d.assetId) };
  const now = new Date();
  setCell(t.sh, i + 1, t.c.status, 'IN');
  const line = '[' + Utilities.formatDate(now, tz(ss), 'MMM d, yyyy') + '] Restored' + (str(d.staffName) ? ' by ' + str(d.staffName) : '');
  const prev = str(t.c.notes > -1 ? t.values[i][t.c.notes] : '');
  if (t.c.notes > -1 && (prev + line).length < 45000) setCell(t.sh, i + 1, t.c.notes, prev ? prev + '\n' + line : line);
  const log = tab(ss, TAB.log, false);
  if (log) appendByHeaders(log, LOG_COLS, { when: now, assetId: it.assetId, action: 'RESTORED', who: '', dueBack: '', condition: '', staff: str(d.staffName), type: '' });
  SpreadsheetApp.flush();
  return { success: true, item: itemWithLoans(ss, d.assetId) };
}

function addAsset(ss, d) {
  const name = str(d.name), category = str(d.category), location = str(d.location);
  if (!name) return { success: false, error: 'Name is required' };
  if (!category) return { success: false, error: 'Category is required' };
  const { sh, values, c } = invTable(ss);
  const prefixes = readPrefixes(ss);
  const assetId = nextAssetId(ss);
  const subcategory = str(d.subcategory);
  const subcatCode = subcatCodeFor(prefixes, subcategory);
  const prefix = prefixes.categories[category] || '';
  const tagId = prefix + (subcatCode ? subcatCode + '-' : '') + assetId;

  // First row with no Asset ID and no Name, same as before; else a new row.
  let rowNum = -1;
  for (let i = 1; i < values.length; i++) {
    if (!str(values[i][c.assetId]) && !str(values[i][c.name])) { rowNum = i + 1; break; }
  }
  if (rowNum < 0) rowNum = values.length + 1;

  // Cell by cell, so formulas in other columns (Photo Preview, QR) stay put.
  const set = (k, v) => setCell(sh, rowNum, c[k], v);
  set('assetId', assetId); set('tagId', tagId); set('name', name);
  set('category', category); set('subcategory', subcategory); set('location', location);
  set('status', 'IN'); set('quantity', Number(d.quantity) || 1);
  set('rental', str(d.rentalValue)); set('replacement', str(d.replacementValue));
  set('notes', str(d.notes)); set('photo', str(d.photoUrl));
  set('subcatCode', subcatCode); set('labelText', labelText(tagId, name, location));
  if (d.notForRent) { const t2 = ensureInvCol(ss, 'notForRent', 'Not For Rent'); setCell(t2.sh, rowNum, t2.c.notForRent, 'Yes'); }
  if (str(d.size)) { const t3 = ensureInvCol(ss, 'size', 'Size'); setCell(t3.sh, rowNum, t3.c.size, str(d.size)); }
  if (str(d.description)) { const t4 = ensureInvCol(ss, 'description', 'Description'); setCell(t4.sh, rowNum, t4.c.description, str(d.description)); }

  const added = tab(ss, TAB.added, false);
  if (added) added.appendRow([new Date(), name, category, subcategory, location, str(d.replacementValue), str(d.notes), str(d.photoUrl), Number(d.quantity) || 1, str(d.rentalValue)]);
  SpreadsheetApp.flush();
  const fresh = invTable(ss);
  const item = rowToItem(ss, fresh.values[rowNum - 1], fresh.c, rowNum); item.loans = [];
  return { success: true, assetId, tagId, item };
}

// Edit an item's details. `base` is what the editor started from: a field
// someone else changed in the meantime is left alone and reported back.
function editAsset(ss, d) {
  const drop = isDropId(d.assetId);
  const { sh, values, c } = tableFor(ss, d.assetId);
  const i = findRow(values, c, d.assetId);
  if (i < 0) return { success: false, error: 'Item not found: ' + d.assetId };
  const r = values[i], rowNum = i + 1;
  const now = rowToItem(ss, r, c, rowNum);
  const fields = d.fields || {}, base = d.base || {};
  if (drop && 'dropNo' in fields && str(fields.dropNo) && str(fields.dropNo) !== now.dropNo) {
    for (let k = 1; k < values.length; k++) if (k !== i && str(values[k][c.dropNo]) === str(fields.dropNo))
      return { success: false, error: 'Drop #' + str(fields.dropNo) + ' is already used by ' + str(values[k][c.name]) + '.' };
  }
  if (drop && 'shows' in fields) ensureDropCol({ sh, values, c }, 'shows', 'Shows');
  const allowed = drop ? ['dropNo', 'name', 'size', 'kind', 'cats', 'location', 'rental', 'replacement', 'notes', 'photo', 'shows']
    : ['name', 'category', 'subcategory', 'location', 'quantity', 'rental', 'replacement', 'notes', 'photo', 'notForRent', 'size', 'description'];
  const changed = [], conflicts = [];
  if (!drop && 'notForRent' in fields) {
    const t2 = ensureInvCol(ss, 'notForRent', 'Not For Rent'); c.notForRent = t2.c.notForRent;
    fields.notForRent = isYes(fields.notForRent) ? 'Yes' : '';
    now.notForRent = now.notForRent ? 'Yes' : '';
    if ('notForRent' in base) base.notForRent = isYes(base.notForRent) ? 'Yes' : '';
  }
  // Size and Description columns are added the first time either is filled in.
  if (!drop) [['size', 'Size'], ['description', 'Description']].forEach(([k, head]) => {
    if (k in fields && c[k] < 0 && str(fields[k])) { const t = ensureInvCol(ss, k, head); c[k] = t.c[k]; }
  });
  // A set can't shrink below what's out right now.
  if (!drop && 'quantity' in fields) {
    const outNow = loanTotal(ss, d.assetId, now);
    const q = Number(str(fields.quantity)) || 1;
    if (outNow && q < outNow) return { success: false, error: outNow + ' of these are out right now, so How many can\'t go below ' + outNow + '.' };
  }
  allowed.forEach(k => {
    if (!(k in fields)) return;
    const v = str(fields[k]);
    if (v === now[k]) return;
    if (k in base && str(base[k]) !== now[k]) { conflicts.push({ field: k, theirs: now[k] }); return; }
    setCell(sh, rowNum, c[k], k === 'quantity' ? (Number(v) || v) : v);
    now[k] = v; changed.push(k);
  });
  if (!drop && changed.some(k => k === 'name' || k === 'location'))
    setCell(sh, rowNum, c.labelText, labelText(now.tagId, now.name, now.location));
  SpreadsheetApp.flush();
  const fresh = tableFor(ss, d.assetId);
  if (!drop && changed.indexOf('quantity') > -1) loanSummary(ss, d.assetId);
  return { success: true, changed, conflicts, item: itemWithLoans(ss, d.assetId) || rowToItem(ss, fresh.values[i], fresh.c, rowNum) };
}

function savePaint(ss, d) {
  const sh = tab(ss, TAB.paint, true);
  const values = sh.getDataRange().getValues();
  const c = colMap(values[0] || [], PAINT_COLS);
  const shows = (d.shows || []).map(str).filter(Boolean).join('|');
  const rec = { name: str(d.name), brand: str(d.brand), code: str(d.code), hex: str(d.hex), notes: str(d.notes), shows };
  if (!rec.name) return { success: false, error: 'Name is required' };
  if (d.id) {
    for (let i = 1; i < values.length; i++) {
      if (str(values[i][c.id]) === str(d.id)) {
        Object.keys(rec).forEach(k => setCell(sh, i + 1, c[k], rec[k]));
        return { success: true, id: str(d.id) };
      }
    }
  }
  const id = String(Date.now());
  rec.id = id;
  rec.added = Utilities.formatDate(new Date(), tz(ss), 'MMM d, yyyy');
  appendByHeaders(sh, PAINT_COLS, rec);
  return { success: true, id };
}

function deletePaint(ss, d) {
  const sh = tab(ss, TAB.paint, true);
  const values = sh.getDataRange().getValues();
  const c = colMap(values[0] || [], PAINT_COLS);
  for (let i = 1; i < values.length; i++) {
    if (str(values[i][c.id]) === str(d.id)) { sh.deleteRow(i + 1); return { success: true }; }
  }
  return { success: false, error: 'Color not found' };
}
