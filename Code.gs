/** @OnlyCurrentDoc */  // limits the script to this one Sheet (spreadsheets.currentonly)
// Workout app backend (Google Apps Script).
// Paste this into Extensions > Apps Script of the workout Sheet.
// Before deploying, add a Script Property named TOKEN (Project Settings > Script Properties).
// Every request must send the same token, or it is rejected.
// After changing this code: Deploy > Manage deployments > edit the existing deployment > New version.
// (A "New deployment" gets a new URL and disconnects every device.)

const HEAD = {
  sessions: ['id', 'date', 'n', 'day', 'sets', 'failed', 'note', 'createdAt'],
  body: ['id', 'date', 'weight', 'muscle', 'fat', 'createdAt'],
  config: ['key', 'value'],
};
const NUMBERS = ['n', 'weight', 'muscle', 'fat'];
const LIFTS = ['squat', 'bench', 'row', 'deadlift', 'ohp'];

// The app only uses POST (Content-Type: text/plain, so browsers skip the CORS preflight).
// Body: {token, action, ...}. Actions: list, add {tab, row}, delete {tab, id}, config {values}.
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!authorized(body.token)) return json({ error: 'unauthorized' });
    if (body.action === 'list') return json({ sessions: readAll('sessions'), body: readAll('body'), config: readConfig() });

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      switch (body.action) {
        case 'add': checkTab(body.tab); return json({ ok: true, existed: !addRow(body.tab, body.row) });
        case 'delete': checkTab(body.tab); remove(body.tab, body.id); break;
        case 'config': setConfig(body.values); break;
        default: return json({ error: 'unknown action' });
      }
    } finally {
      lock.releaseLock();
    }
    return json({ ok: true });
  } catch (err) {
    return json({ error: String(err.message || err) });
  }
}

function doGet() {
  return json({ ok: true, hint: 'Workout API is running. The app talks to it with POST.' });
}

function authorized(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('TOKEN');
  return !!expected && token === expected;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkTab(tab) {
  if (tab !== 'sessions' && tab !== 'body') throw new Error('bad tab');
}

// Gets a tab, creating it with a header row on first use. Every column is plain text,
// so dates and notes are never auto-converted; numbers are turned back into numbers on read.
function sheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@');
    sh.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]).setFontWeight('bold');
  }
  return sh;
}

function readAll(name) {
  const head = HEAD[name];
  const tz = Session.getScriptTimeZone();
  return sheet(name).getDataRange().getValues().slice(1).filter(r => r[0] !== '').map(r => {
    const o = {};
    head.forEach((k, i) => {
      let v = r[i] === undefined ? '' : r[i];
      // Sheets can turn a yyyy-mm-dd string into a date cell (seen live, and `instanceof Date` missed it)
      if (k === 'date' && typeof v !== 'string') v = Utilities.formatDate(new Date(v), tz, 'yyyy-MM-dd');
      if (NUMBERS.includes(k)) o[k] = v === '' ? '' : Number(v);
      else if (k === 'sets') { try { o[k] = JSON.parse(v || '[]'); } catch (e) { o[k] = []; } }
      else o[k] = String(v);
    });
    return o;
  });
}

function readConfig() {
  const out = {};
  for (const r of sheet('config').getDataRange().getValues().slice(1)) if (r[0] !== '') out[String(r[0])] = Number(r[1]);
  return out;
}

// Only these keys can be stored, each within its range. startDate is yyyymmdd; days is a weekday bitmask.
const CONFIG_MAX = { start: 100000, rest: 600, program: 1, days: 127, startDate: 99991231 };
function setConfig(values) {
  if (!values || typeof values !== 'object') throw new Error('bad config');
  const max = k => CONFIG_MAX[k] || (k.startsWith('rm:') && LIFTS.includes(k.slice(3)) ? 1000 : 0);
  for (const [k, value] of Object.entries(values)) {
    const v = Number(value);
    if (!max(k) || value === '' || value === null || !isFinite(v) || v < 0 || v > max(k)) throw new Error('bad config');
  }
  const sh = sheet('config');
  for (const [k, value] of Object.entries(values)) {
    const row = findRow('config', k);
    if (row) sh.getRange(row, 2).setValue(Number(value));
    else sh.appendRow([k, Number(value)]);
  }
}

const num = (v, lo, hi, optional) => {
  if (optional && (v === '' || v == null)) return '';
  const x = Number(v);
  if (!isFinite(x) || x < lo || x > hi) throw new Error('bad number');
  return x;
};
const text = s => { s = String(s == null ? '' : s).slice(0, 500); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };   // never let user text run as a formula

// Validates an incoming object and turns it into a Sheet row.
function toRow(name, o) {
  if (!o || !o.id) throw new Error('missing id');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new Error('bad date');
  const now = new Date().toISOString();
  if (name === 'sessions') {
    if (!/^[ABC]$/.test(o.day)) throw new Error('bad day');
    if (!Array.isArray(o.sets) || o.sets.length > 60) throw new Error('bad sets');
    // r 0 = a set without a rep count ("최대한 많이"); lift 'acc' = an accessory checked off by name
    const sets = o.sets.map(x => x.lift === 'acc'
      ? { lift: 'acc', name: String(x.name || '').slice(0, 40), w: 0, r: 0, done: !!x.done }
      : { lift: LIFTS.includes(x.lift) ? x.lift : bad('lift'), w: num(x.w, 0, 1000), r: num(x.r, 0, 50), done: !!x.done });
    const failed = String(o.failed || '').split(',').filter(Boolean);
    if (failed.some(l => !LIFTS.includes(l))) throw new Error('bad failed');
    return [text(o.id), o.date, num(o.n, 0, 100000), o.day, JSON.stringify(sets), failed.join(','), text(o.note), now];
  }
  return [text(o.id), o.date, num(o.weight, 20, 300), num(o.muscle, 5, 200, true), num(o.fat, 1, 70, true), now];
}
function bad(what) { throw new Error('bad ' + what); }

// Appends unless a row with the same id exists (so the same entry sent twice is stored once).
function addRow(name, o) {
  const values = toRow(name, o);
  if (findRow(name, o.id)) return false;
  sheet(name).appendRow(values);
  return true;
}

function findRow(name, id) {
  const ids = sheet(name).getRange('A:A').getValues();
  for (let i = 1; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 1;
  return 0;
}

function remove(name, id) {
  const row = findRow(name, id);
  if (row) sheet(name).deleteRow(row);
}
