/** @OnlyCurrentDoc */  // limits the script to this one Sheet (spreadsheets.currentonly)
// Workout app backend (Google Apps Script).
// Paste this into Extensions > Apps Script of the workout Sheet.
// Before deploying, add Script Properties: TOKEN, and VAPID_PUBLIC + VAPID_PRIVATE for push alerts.
// Every request must send the same token, or it is rejected.
// After changing this code: Deploy > Manage deployments > edit the existing deployment > New version.
// (A "New deployment" gets a new URL and disconnects every device.)
// Once: run setupTriggers from the editor (it places the calendar and sends alerts every 15 minutes).

const HEAD = {
  sessions: ['id', 'date', 'n', 'day', 'sets', 'failed', 'note', 'createdAt', 'minutes'],
  body: ['id', 'date', 'weight', 'muscle', 'fat', 'createdAt'],
  config: ['key', 'value'],
  queue: ['n', 'title', 'detail', 'placed'],
  routine: ['id', 'day', 'name', 'part', 'order'],
  push: ['endpoint', 'p256dh', 'auth', 'ua', 'createdAt'],
  meals: ['id', 'date', 'min', 'status', 'text', 'name', 'items', 'mult', 'kcal', 'carb', 'protein', 'fat', 'lo', 'hi', 'ask', 'tries', 'createdAt'],
  photos: ['id', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'],
};
const NUMBERS = ['n', 'weight', 'muscle', 'fat', 'minutes', 'order', 'min', 'mult', 'kcal', 'carb', 'protein', 'lo', 'hi', 'tries'];
const LISTS = ['sets', 'items', 'ask'];   // stored as JSON
const PARTS = ['가슴', '등', '어깨', '팔', '하체', '복근'];
const LIFTS = ['squat', 'bench', 'row', 'deadlift', 'ohp'];
const APP_URL = 'https://jinchang0504-png.github.io/fitness-app/';

// The app only uses POST (Content-Type: text/plain, so browsers skip the CORS preflight).
// Body: {token, action, ...}. Actions: list, add {tab, row}, delete {tab, id} (tabs: sessions, body, routine), config {values},
// calQueue {queue}, pushSubscribe {sub, ua}, pushText, pushTest,
// mealAdd {row, photo}, mealSet {row}, mealDelete {id}; for the PC worker: mealNext {hold}, mealResult {id, ...}.
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!authorized(body.token)) return json({ error: 'unauthorized' });
    if (body.action === 'list') return json({ sessions: readAll('sessions'), body: readAll('body'), routine: readAll('routine'), config: readConfig(), meals: recentMeals(), worker: workerState() });
    if (body.action === 'pushText') return json(pushText());
    if (body.action === 'mealNext') {
      CacheService.getScriptCache().put('worker', JSON.stringify({ at: Date.now(), hold: !!body.hold }), 21600);
      if (body.hold || !props().getProperty('mealWait')) return json({ job: null });   // the common case: no lock, no Sheet read
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      switch (body.action) {
        case 'add': checkTab(body.tab); return json({ ok: true, existed: !addRow(body.tab, body.row) });
        case 'delete': checkTab(body.tab); remove(body.tab, body.id); markCalendarDirty(); break;
        case 'config': setConfig(body.values); markCalendarDirty(); break;
        case 'calQueue': saveQueue(body.queue); break;
        case 'pushSubscribe': savePushSubscription(body.sub, body.ua); break;
        case 'pushTest': props().deleteProperty('mealPush'); return json({ ok: true, results: sendPushAll() });
        case 'mealAdd': return json({ ok: true, existed: !addMeal(body.row, body.photo) });
        case 'mealSet': return json({ ok: true, found: setMeal(body.row) });
        case 'mealDelete': remove('meals', body.id); remove('photos', body.id); break;
        case 'mealNext': return json({ job: nextMeal() });
        case 'mealResult': return json({ ok: true, applied: mealResult(body) });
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
  if (!['sessions', 'body', 'routine'].includes(tab)) throw new Error('bad tab');
}

// Gets a tab, creating it with a header row on first use. Every column is plain text,
// so dates and notes are never auto-converted; numbers are turned back into numbers on read.
// A tab whose header is shorter than HEAD (a column was added later) gets the new header.
function sheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@');
  }
  if (sh.getLastColumn() < HEAD[name].length) sh.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]).setFontWeight('bold');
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
      if ((k === 'date' || k === 'placed') && v !== '' && typeof v !== 'string') v = Utilities.formatDate(new Date(v), tz, 'yyyy-MM-dd');
      if (NUMBERS.includes(k)) o[k] = v === '' ? '' : Number(v);
      else if (LISTS.includes(k)) { try { o[k] = JSON.parse(v || '[]'); } catch (e) { o[k] = []; } }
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

// Only these keys can be stored, each within its range. startDate is yyyymmdd; days is a weekday bitmask;
// t0..t6 are training times per weekday in minutes from midnight; old:* are the old 1RMs (the goal).
const CONFIG_MAX = { start: 100000, rest: 600, program: 1, days: 127, startDate: 99991231, oldMuscle: 200,
  t0: 1439, t1: 1439, t2: 1439, t3: 1439, t4: 1439, t5: 1439, t6: 1439, 'old:squat': 1000, 'old:bench': 1000, 'old:deadlift': 1000,
  kcalTarget: 6000, proteinTarget: 400, mealAlert: 1, calDate: 99991231 };   // calDate = the weigh-in the target was last corrected with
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
  // an accessory in the per-day routine (A/B/C)
  if (name === 'routine') {
    if (!/^[ABC]$/.test(o.day) || !String(o.name || '').trim()) throw new Error('bad routine');
    return [text(o.id), o.day, text(String(o.name).trim().slice(0, 40)), PARTS.includes(o.part) ? o.part : '기타', num(o.order || 0, 0, 1000)];
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new Error('bad date');
  const now = new Date().toISOString();
  if (name === 'sessions') {
    if (!/^[ABC]$/.test(o.day)) throw new Error('bad day');
    if (!Array.isArray(o.sets) || o.sets.length > 120) throw new Error('bad sets');
    // r 0 = a set without a rep count ("최대한 많이", got = the reps typed); lift 'acc' = one set of an accessory, by name
    const sets = o.sets.map(x => {
      if (x.lift === 'acc') return { lift: 'acc', name: String(x.name || '').slice(0, 40), w: num(x.w || 0, 0, 1000), r: num(x.r || 0, 0, 100), done: !!x.done };
      const s = { lift: LIFTS.includes(x.lift) ? x.lift : bad('lift'), w: num(x.w, 0, 1000), r: num(x.r, 0, 50), done: !!x.done };
      if (x.got != null && x.got !== '') s.got = num(x.got, 0, 100);
      return s;
    });
    const failed = String(o.failed || '').split(',').filter(Boolean);
    if (failed.some(l => !LIFTS.includes(l))) throw new Error('bad failed');
    return [text(o.id), o.date, num(o.n, 0, 100000), o.day, JSON.stringify(sets), failed.join(','), text(o.note), now, num(o.minutes, 0, 600, true)];
  }
  return [text(o.id), o.date, num(o.weight, 20, 300), num(o.muscle, 5, 200, true), num(o.fat, 1, 70, true), now];
}
function bad(what) { throw new Error('bad ' + what); }

// Appends unless a row with the same id exists (so the same entry sent twice is stored once).
function addRow(name, o) {
  const values = toRow(name, o);
  if (findRow(name, o.id)) return false;
  sheet(name).appendRow(values);
  if (name === 'sessions') markCalendarDirty();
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

// ---------------------------------------------------------------------------
// Meals. The phone adds a meal with status 'wait' (a photo and/or text); a worker on the user's PC
// (meal_worker.py) takes it with mealNext, estimates it with Claude and sends mealResult.
// The photo is deleted as soon as the meal is done. Totals are always computed here from the items.
// ---------------------------------------------------------------------------
const PHOTO_MAX = 400000, CHUNK = 45000;   // base64 characters; a cell holds at most 50,000

function recentMeals() {
  const from = addDaysYmd(todayYmd(), -90);
  return readAll('meals').filter(m => m.date >= from);
}
function workerState() {
  const w = JSON.parse(CacheService.getScriptCache().get('worker') || 'null');
  return w ? { ago: Math.round((Date.now() - w.at) / 1000), hold: w.hold } : null;
}

function mealItems(items) {
  if (!Array.isArray(items) || items.length > 40) throw new Error('bad items');
  return items.map((x, i) => mealItem(x, i));
}
function mealItem(x, i) {
  if (!x || !String(x.name || '').trim()) throw new Error('bad items');
  return { i: num(x.i == null ? i : x.i, 0, 1000), name: String(x.name).trim().slice(0, 60), g: num(x.g || 0, 0, 5000), kcal: num(x.kcal || 0, 0, 10000),
    carb: num(x.carb || 0, 0, 2000), protein: num(x.protein || 0, 0, 2000), fat: num(x.fat || 0, 0, 2000) };
}
// "Pork or chicken?": each option carries a full replacement for item i, so a tap needs no new analysis.
function mealAsk(ask) {
  if (ask == null || ask === '') return [];
  if (!Array.isArray(ask) || ask.length > 4) throw new Error('bad ask');
  return ask.map(a => {
    if (!Array.isArray(a.opts) || a.opts.length < 2 || a.opts.length > 4) throw new Error('bad ask');
    return { i: num(a.i, 0, 1000), q: String(a.q || '').slice(0, 60), pick: num(a.pick == null ? -1 : a.pick, -1, 3), opts: a.opts.map(o => mealItem(o, a.i)) };
  });
}
function mealRow(o, tries, createdAt) {
  if (!o || !o.id) throw new Error('missing id');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new Error('bad date');
  if (!['wait', 'done', 'error'].includes(o.status)) throw new Error('bad status');
  const items = mealItems(o.items || []), mult = num(o.mult || 1, 0.1, 10);
  if (o.status === 'done' && !items.length) throw new Error('bad items');
  const sum = k => Math.round(items.reduce((a, x) => a + x[k], 0) * mult);
  return [text(o.id), o.date, num(o.min, 0, 1439, true), o.status, text(o.text), text(String(o.name || '').slice(0, 80)), JSON.stringify(items), mult,
    sum('kcal'), sum('carb'), sum('protein'), sum('fat'), num(o.lo, 0, 20000, true), num(o.hi, 0, 20000, true), JSON.stringify(mealAsk(o.ask)), tries, createdAt];
}
// Written as plain text cell by cell: appendRow would turn a memo like "1/2" into a date.
function writeRow(name, row, values) {
  const sh = sheet(name);
  if (!row) { sh.appendRow([values[0]]); row = sh.getLastRow(); }
  sh.getRange(row, 1, 1, values.length).setNumberFormat('@').setValues([values]);
}

function addMeal(o, photo) {
  const values = mealRow(o, 0, new Date().toISOString());
  if (findRow('meals', o.id)) return false;
  if (photo) {
    if (typeof photo !== 'string' || photo.length > PHOTO_MAX || !/^[A-Za-z0-9+\/]+=*$/.test(photo)) throw new Error('bad photo');
    const parts = [];
    for (let i = 0; i < photo.length; i += CHUNK) parts.push('x' + photo.slice(i, i + CHUNK));   // x: a chunk starting with + or = must not look like a formula
    writeRow('photos', findRow('photos', o.id), [text(o.id), ...parts]);
  } else if (o.status === 'wait' && !String(o.text || '').trim()) throw new Error('bad meal');
  writeRow('meals', 0, values);
  if (o.status === 'wait') props().setProperty('mealWait', '1');
  return true;
}
const mealById = id => readAll('meals').find(m => m.id === String(id));

// The user's correction, or "다시" on a failed one (status back to wait).
function setMeal(o) {
  const row = findRow('meals', o && o.id);
  if (!row) return false;
  writeRow('meals', row, mealRow(o, 0, mealById(o.id).createdAt));
  if (o.status === 'wait') props().setProperty('mealWait', '1');
  if (o.status === 'done') remove('photos', o.id);
  return true;
}

// The oldest waiting meal, for the PC. After 3 tries without a result it is marked as failed.
function nextMeal() {
  for (const m of readAll('meals').filter(x => x.status === 'wait')) {
    const row = findRow('meals', m.id), col = k => HEAD.meals.indexOf(k) + 1;
    if (m.tries >= 3) { sheet('meals').getRange(row, col('status')).setValue('error'); continue; }
    sheet('meals').getRange(row, col('tries')).setValue(m.tries + 1);
    const p = findRow('photos', m.id);
    const photo = p ? sheet('photos').getRange(p, 2, 1, HEAD.photos.length - 1).getValues()[0].map(x => String(x).slice(1)).join('') : '';
    return { id: m.id, text: m.text, photo };
  }
  props().deleteProperty('mealWait');
  return null;
}

// Applied only while the meal still waits: one the user deleted or typed in by hand meanwhile stays as it is.
// release = Claude was unavailable (usage limit), so this try doesn't count.
function mealResult(b) {
  const row = findRow('meals', b.id), m = row && mealById(b.id);
  if (!m || m.status !== 'wait') return false;
  if (b.release) { sheet('meals').getRange(row, HEAD.meals.indexOf('tries') + 1).setValue(Math.max(0, m.tries - 1)); return true; }
  const o = b.error ? { ...m, status: 'error', name: String(b.error) } : { ...m, status: 'done', name: b.name, items: b.items, lo: b.lo, hi: b.hi, ask: b.ask, mult: 1 };
  writeRow('meals', row, mealRow(o, m.tries, m.createdAt));
  if (o.status === 'done') remove('photos', b.id);
  return true;
}

// 21:30: one alert when fewer than 2 meals were logged today (off with config mealAlert = 0).
function mealReminder() {
  const today = todayYmd(), now = new Date(), tz = Session.getScriptTimeZone();
  const min = Number(Utilities.formatDate(now, tz, 'H')) * 60 + Number(Utilities.formatDate(now, tz, 'm'));
  if (min < 1290 || min >= 1350 || props().getProperty('mealPushedDay') === today || readConfig().mealAlert === 0) return;
  const meals = readAll('meals'), n = meals.filter(m => m.date === today).length;
  if (!meals.length || n >= 2) return;
  props().setProperties({ mealPushedDay: today, mealPush: String(Date.now()) });
  sendPushAll();
}

// ---------------------------------------------------------------------------
// Google Calendar "운동" + workout-day push.
// The app sends the next sessions in order (calQueue). tick() places them on training days from today,
// so a missed day moves them even when the app isn't opened, and rewrites the upcoming events of a
// calendar of its own (never the user's other calendars). Placing is done by the trigger, not the
// request, so saving stays fast; the calendar catches up within 15 minutes.
// ---------------------------------------------------------------------------
const props = () => PropertiesService.getScriptProperties();
const todayYmd = (d = new Date()) => Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
const addDaysYmd = (s, k) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
function markCalendarDirty() { props().setProperty('calDirty', '1'); }

// Keeps the first date each session was placed on, so a session that slid past its day can say "밀린 운동".
function saveQueue(queue) {
  if (!Array.isArray(queue) || queue.length > 40) throw new Error('bad queue');
  const before = {};
  for (const q of readAll('queue')) before[q.n] = q.placed;
  const rows = queue.map(q => [num(q.n, 0, 100000), text(String(q.title || '').slice(0, 80)), text(String(q.detail || '').slice(0, 200)), before[q.n] || '']);
  const sh = sheet('queue');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.queue.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, HEAD.queue.length).setValues(rows);
  markCalendarDirty();
}

// Where the queued sessions fall: training days from today (or the start date), skipping today if a
// session was already logged today. Same rule as schedule() in the app.
function placements() {
  const c = readConfig(), sessions = readAll('sessions'), start = c.start || 0, today = todayYmd();
  const next = Math.max(start, ...sessions.map(s => s.n + 1));
  const queue = readAll('queue').filter(q => q.n >= next).sort((a, b) => a.n - b.n);
  const startDate = c.startDate ? String(c.startDate).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') : today;
  let d = startDate > today ? startDate : today;
  if (d === today && sessions.some(s => s.date === today && s.n >= start)) d = addDaysYmd(today, 1);
  const days = c.days || (1 << 1 | 1 << 3 | 1 << 5), out = [];
  for (let i = 0; i < 400 && out.length < queue.length; i++, d = addDaysYmd(d, 1)) {
    const wd = new Date(d + 'T00:00:00Z').getUTCDay();
    if (!(days >> wd & 1)) continue;
    const q = queue[out.length], t = c['t' + wd] >= 0 ? c['t' + wd] : 1140;
    out.push({ n: q.n, date: d, minutes: t, title: q.title, detail: q.detail, missed: out.length === 0 && !!q.placed && q.placed < d });
  }
  return out;
}

function workoutCalendar() {
  const id = props().getProperty('calId');
  let cal = id && CalendarApp.getCalendarById(id);
  if (!cal) {
    cal = CalendarApp.createCalendar('운동', { color: CalendarApp.Color.ORANGE, summary: '운동 앱이 만드는 일정. 앱에서 바뀌면 자동으로 다시 짜여.' });
    props().setProperty('calId', cal.getId());
  }
  return cal;
}

function placeCalendar() {
  const list = placements(), cal = workoutCalendar(), today = todayYmd();
  const from = new Date(today + 'T00:00:00+08:00'), to = new Date(from.getTime() + 420 * 864e5);
  cal.getEvents(from, to).forEach(ev => ev.deleteEvent());
  for (const p of list) {
    const st = new Date(`${p.date}T${String(Math.floor(p.minutes / 60)).padStart(2, '0')}:${String(p.minutes % 60).padStart(2, '0')}:00+08:00`);
    const ev = cal.createEvent(`🏋️ ${p.missed ? '밀린 운동 · ' : ''}${p.title}`, st, new Date(st.getTime() + 3600e3), { description: p.detail + '\n\n' + APP_URL });
    ev.removeAllReminders(); ev.addPopupReminder(30);
  }
  // remember the first date each session was placed on
  const sh = sheet('queue'), rows = readAll('queue');
  rows.forEach((q, i) => { const p = list.find(x => x.n === q.n); if (p && !q.placed) sh.getRange(i + 2, 4).setValue(p.date); });
  props().setProperties({ calDirty: '', placedDay: today, placed: JSON.stringify(list.slice(0, 3)) });
  return list;
}

// The alert text: the meal reminder right after one was sent, otherwise the next session (today's if there is one).
function pushText() {
  if (Date.now() - Number(props().getProperty('mealPush') || 0) < 1800e3) {
    const n = readAll('meals').filter(m => m.date === todayYmd()).length;
    return { title: '식단', view: 'meal', text: n ? '오늘 식사 기록이 1개뿐이야. 빠진 거 적어줘.' : '오늘 먹은 게 하나도 안 적혀 있어.' };
  }
  return { title: '운동', view: 'cal', text: workoutText() };
}
function workoutText() {
  const p = JSON.parse(props().getProperty('placed') || '[]')[0];
  if (!p) return '';
  const time = `${String(Math.floor(p.minutes / 60)).padStart(2, '0')}:${String(p.minutes % 60).padStart(2, '0')}`;
  return `${p.date === todayYmd() ? '오늘' : p.date.slice(5).replace('-', '/')} ${time} · ${p.missed ? '밀린 운동 오늘 하자 · ' : ''}${p.title} · ${p.detail}`;
}

// Every 15 minutes (setupTriggers): re-place the calendar when something changed or a new day began,
// and send the alert once when today's session starts within 45 minutes.
function tick() {
  mealReminder();
  const today = todayYmd();
  if (props().getProperty('calDirty') || props().getProperty('placedDay') !== today) placeCalendar();
  const p = JSON.parse(props().getProperty('placed') || '[]')[0];
  if (!p || p.date !== today || props().getProperty('pushedDay') === today) return;
  const now = new Date(), nowMin = Number(Utilities.formatDate(now, Session.getScriptTimeZone(), 'H')) * 60 + Number(Utilities.formatDate(now, Session.getScriptTimeZone(), 'm'));
  if (p.minutes - nowMin <= 45 && p.minutes - nowMin > -30) {
    props().setProperty('pushedDay', today);
    props().deleteProperty('mealPush');
    sendPushAll();
  }
}

// Run once from the editor (select setupTriggers, press Run). Safe to run again.
function setupTriggers() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'tick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(15).create();
  tick();
}

// ---------------------------------------------------------------------------
// Web Push (copied from 먼지장부's Code.gs). Pushes carry no payload, so no payload encryption is needed;
// the app's service worker asks this script for the text (pushText).
// Only the VAPID signature (ES256 = ECDSA P-256 + SHA-256) is needed. Apps Script has no ECDSA, so it is
// implemented below with BigInt; the private key lives in Script Properties (VAPID_PRIVATE), never in code.
// ---------------------------------------------------------------------------

function savePushSubscription(sub, ua) {
  if (!sub || !/^https:\/\//.test(sub.endpoint) || !sub.keys) throw new Error('bad subscription');
  const row = [sub.endpoint, sub.keys.p256dh || '', sub.keys.auth || '', String(ua || '').slice(0, 120), new Date().toISOString()];
  const r = findRow('push', sub.endpoint);
  if (r) sheet('push').getRange(r, 1, 1, row.length).setValues([row]);
  else sheet('push').appendRow(row);
}

function sendPushAll() {
  const priv = props().getProperty('VAPID_PRIVATE'), pub = props().getProperty('VAPID_PUBLIC');
  if (!priv || !pub) throw new Error('VAPID keys missing');
  const subs = readAll('push'), results = [];
  for (const s of subs) {
    const u = s.endpoint.match(/^(https:\/\/[^/]+)/)[1];
    const jwt = vapidJwt(u, priv);
    const res = UrlFetchApp.fetch(s.endpoint, {
      method: 'post', payload: '', muteHttpExceptions: true,
      headers: { TTL: '3600', Urgency: 'high', Authorization: 'vapid t=' + jwt + ', k=' + pub },
    });
    const code = res.getResponseCode();
    results.push({ host: u, code });
    if (code === 404 || code === 410) remove('push', s.endpoint); // the phone unsubscribed
  }
  return results;
}

// --- ES256 (ECDSA over P-256 with SHA-256), RFC 6979 deterministic nonces ---
const B = x => BigInt(x);
const EC = {
  p: B('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: B('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  G: [B('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
};
const ecMod = (a, m) => ((a % m) + m) % m;
function ecInv(a, m) {
  let [r0, r1, s0, s1] = [ecMod(a, m), m, B(1), B(0)];
  while (r1 !== B(0)) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; }
  return ecMod(s0, m);
}
function ecAdd(P, Q) {
  if (!P) return Q; if (!Q) return P;
  const p = EC.p;
  let l;
  if (P[0] === Q[0]) {
    if (ecMod(P[1] + Q[1], p) === B(0)) return null;
    l = ecMod((B(3) * P[0] * P[0] - B(3)) * ecInv(B(2) * P[1], p), p);
  } else {
    l = ecMod((Q[1] - P[1]) * ecInv(Q[0] - P[0], p), p);
  }
  const x = ecMod(l * l - P[0] - Q[0], p);
  return [x, ecMod(l * (P[0] - x) - P[1], p)];
}
function ecMul(k, P) {
  let R = null, A = P;
  while (k > B(0)) { if (k & B(1)) R = ecAdd(R, A); A = ecAdd(A, A); k >>= B(1); }
  return R;
}
const toUnsigned = a => Array.from(a, b => b & 255);
const toSigned = a => a.map(b => (b > 127 ? b - 256 : b));
const bytesToBig = a => a.reduce((acc, b) => (acc << B(8)) + B(b), B(0));
const bigToBytes = (x, len) => { const out = []; for (let i = 0; i < len; i++) { out.unshift(Number(x & B(255))); x >>= B(8); } return out; };
const sha256 = bytes => toUnsigned(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, toSigned(bytes)));
const hmac = (key, msg) => toUnsigned(Utilities.computeHmacSha256Signature(toSigned(msg), toSigned(key)));
const utf8 = s => toUnsigned(Utilities.newBlob(s).getBytes());
const b64url = bytes => Utilities.base64EncodeWebSafe(toSigned(bytes)).replace(/=+$/, '');
const fromB64url = s => toUnsigned(Utilities.base64DecodeWebSafe(s + '==='.slice((s.length + 3) % 4)));

function ecdsaSign(hashBytes, dBytes) {
  const n = EC.n, d = bytesToBig(dBytes), z = bytesToBig(hashBytes);
  // RFC 6979 section 3.2 (HMAC-SHA256 DRBG)
  const x = bigToBytes(d, 32), h = bigToBytes(ecMod(z, n), 32);
  let V = new Array(32).fill(1), K = new Array(32).fill(0);
  K = hmac(K, V.concat([0], x, h)); V = hmac(K, V);
  K = hmac(K, V.concat([1], x, h)); V = hmac(K, V);
  for (;;) {
    V = hmac(K, V);
    const k = bytesToBig(V);
    if (k > B(0) && k < n) {
      const R = ecMul(k, EC.G), r = ecMod(R[0], n);
      const s = ecMod(ecInv(k, n) * (z + r * d), n);
      if (r !== B(0) && s !== B(0)) return bigToBytes(r, 32).concat(bigToBytes(s, 32));
    }
    K = hmac(K, V.concat([0])); V = hmac(K, V);
  }
}

// VAPID token for one push service origin, valid 12 hours.
function vapidJwt(aud, privB64url, nowSec) {
  const now = nowSec || Math.floor(Date.now() / 1000);
  const enc = o => b64url(utf8(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud, exp: now + 12 * 3600, sub: APP_URL });
  return unsigned + '.' + b64url(ecdsaSign(sha256(utf8(unsigned)), fromB64url(privB64url)));
}
