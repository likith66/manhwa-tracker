/**
 * Manhwa tracker backend. Your Google Sheet holds the list and the fetched chapter data.
 * MangaUpdates and MangaDex refuse requests from Google's servers, so a GitHub Action does
 * the fetching and stores the results here.
 *
 * Script properties: APP_KEY (your passphrase) and, to start a fetch when you open the page,
 * GH_TOKEN (a GitHub token allowed to run this repository's Actions).
 */
var VERSION = 4;
var SHEET = 'Library';
// Titles you want to read later. Fetched details (synopsis, genres...) live in info.
var WISH_SHEET = 'Wishlist';
var WISH_COLUMNS = ['id', 'title', 'muId', 'info', 'checkedAt'];
// latest and date are your manual overrides; info is what was fetched (JSON).
var COLUMNS = ['id', 'title', 'read', 'alt', 'muId', 'latest', 'date', 'info', 'checkedAt'];
var WORKFLOW = 'https://api.github.com/repos/likith66/manhwa-tracker/actions/workflows/fetch.yml/dispatches';

// Run once from the editor so Google asks for the permissions the script needs.
function setup() {
  sheet_();
  var token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  console.log(token ? JSON.stringify(startFetch_(false)) : 'Ready. Add GH_TOKEN to fetch when you open the page.');
}

/* ------------------------------ web app ------------------------------ */

function doGet() {
  var token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  return reply_({ ok: true, version: VERSION, canStartFetch: !!token });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('APP_KEY');
    if (!key || body.key !== key) return reply_({ ok: false, error: 'Wrong passphrase' });
    if (body.action === 'refresh') return reply_(startFetch_(body.all === true));
    return reply_(locked_(function (sheet) {
      if (body.action === 'save') save_(sheet, body.item);
      else if (body.action === 'delete') remove_(sheet, body.id);
      else if (body.action === 'import') import_(sheet, body.items);
      else if (body.action === 'store') store_(sheet, body.results);
      else if (body.action === 'wsave') wsave_(wish_(), body.item);
      else if (body.action === 'wdelete') remove_(wish_(), body.id);
      else if (body.action === 'wstore') store_(wish_(), body.results, WISH_COLUMNS);
      else if (body.action === 'promote') promote_(sheet, wish_(), body.id);
      else if (body.action !== 'list') return { ok: false, error: 'Unknown action' };
      return { ok: true, version: VERSION, items: read_(sheet), wishlist: read_(wish_(), WISH_COLUMNS) };
    }));
  } catch (err) {
    return reply_({ ok: false, error: String(err.message || err) });
  }
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Starts the GitHub Action that does the fetching.
function startFetch_(all) {
  var token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  if (!token) return { ok: true, started: false };
  var res = UrlFetchApp.fetch(WORKFLOW, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ ref: 'main', inputs: { all: String(all) } })
  });
  var code = res.getResponseCode();
  if (code !== 204 && code !== 200) return { ok: false, error: 'GitHub refused to start the fetch (HTTP ' + code + '). Check GH_TOKEN.' };
  return { ok: true, started: true };
}

/* ------------------------------ sheet ------------------------------ */

function locked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(sheet_()); } finally { lock.releaseLock(); }
}

function sheet_(name, cols) {
  name = name || SHEET;
  cols = cols || COLUMNS;
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(name) || book.insertSheet(name);
  if (String(sheet.getRange(1, cols.length).getValue()) !== cols[cols.length - 1]) {
    sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
  }
  return sheet;
}
function wish_() { return sheet_(WISH_SHEET, WISH_COLUMNS); }

function read_(sheet, cols) {
  cols = cols || COLUMNS;
  return sheet.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) {
    var item = {};
    cols.forEach(function (c, i) { if (r[i] !== undefined && r[i] !== '') item[c] = String(r[i]); });
    if (cols === COLUMNS) {
      item.read = Number(item.read || 0);
      if (item.latest !== undefined) item.latest = Number(item.latest);
    }
    try { item.info = JSON.parse(item.info); } catch (e) { delete item.info; }
    return item;
  });
}

function rowOf_(sheet, id) {
  var ids = sheet.getDataRange().getValues().map(function (r) { return String(r[0]); });
  return ids.indexOf(String(id), 1) + 1; // 0 when missing
}

function write_(sheet, row, item, cols) {
  cols = cols || COLUMNS;
  var values = cols.map(function (c) {
    var v = item[c] === undefined || item[c] === null ? '' : item[c];
    v = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /^[=+]/.test(v) ? "'" + v : v; // never let a title become a formula
  });
  // Plain text keeps long ids and dates exactly as written.
  sheet.getRange(row, 1, 1, cols.length).setNumberFormat('@').setValues([values]);
}

// The page edits your fields only; fetched data already in the row is kept.
function save_(sheet, item) {
  if (!item || !item.id || !item.title) throw new Error('Item needs an id and a title');
  var row = rowOf_(sheet, item.id);
  var old = row ? read_(sheet).filter(function (i) { return i.id === String(item.id); })[0] : {};
  var merged = {};
  ['id', 'title', 'read', 'alt', 'muId', 'latest', 'date'].forEach(function (c) { merged[c] = item[c]; });
  var sameSeries = old.title === merged.title && String(old.muId || '') === String(merged.muId || '');
  merged.info = old.info;
  merged.checkedAt = sameSeries ? old.checkedAt : ''; // look it up again after a rename or new match
  write_(sheet, row || sheet.getLastRow() + 1, merged);
}

// Wishlist: title and match only; fetched details already in the row are kept.
function wsave_(sheet, item) {
  if (!item || !item.id || !item.title) throw new Error('Item needs an id and a title');
  var row = rowOf_(sheet, item.id);
  var old = row ? read_(sheet, WISH_COLUMNS).filter(function (i) { return i.id === String(item.id); })[0] : {};
  var merged = { id: item.id, title: item.title, muId: item.muId, info: old.info };
  var same = old.title === merged.title && String(old.muId || '') === String(merged.muId || '');
  merged.checkedAt = same ? old.checkedAt : '';
  write_(sheet, row || sheet.getLastRow() + 1, merged, WISH_COLUMNS);
}

// Starting a title moves it to the Library with nothing read, keeping what was fetched.
function promote_(library, wish, id) {
  var row = rowOf_(wish, id);
  if (!row) return;
  var item = read_(wish, WISH_COLUMNS).filter(function (i) { return i.id === String(id); })[0];
  if (!rowOf_(library, id)) {
    item.read = 0;
    write_(library, library.getLastRow() + 1, item);
  }
  wish.deleteRow(row);
}

function remove_(sheet, id) {
  var row = rowOf_(sheet, id);
  if (row) sheet.deleteRow(row);
}

// Adds titles that are not there yet. Never changes progress already in the sheet.
function import_(sheet, items) {
  var have = {};
  read_(sheet).forEach(function (i) { have[i.id] = true; have[normalise_(i.title)] = true; });
  (items || []).forEach(function (item) {
    if (have[item.id] || have[normalise_(item.title || '')]) return;
    save_(sheet, item);
    have[item.id] = have[normalise_(item.title)] = true;
  });
}

/* ------------------------------ fetched data ------------------------------ */

// Writes only the fetched columns, and skips a title you edited while it was being looked up.
function store_(sheet, results, cols) {
  var rows = read_(sheet, cols);
  (results || []).forEach(function (res) {
    var now = rows.filter(function (i) { return i.id === res.id; })[0];
    if (!now || now.title !== res.title || String(now.muId || '') !== String(res.muId || '')) return;
    now.info = res.info;
    now.checkedAt = res.checkedAt;
    write_(sheet, rowOf_(sheet, res.id), now, cols);
  });
}

function normalise_(text) {
  return String(text).toLowerCase().replace(/\([^)]*\)/g, '').replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter(function (w) { return w && ['the', 'a', 'an'].indexOf(w) === -1; }).join(' ');
}
