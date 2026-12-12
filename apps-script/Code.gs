/**
 * Manhwa tracker backend. Your Google Sheet holds the list and the last fetched chapter data;
 * this script fetches from MangaUpdates and MangaDex when the page asks.
 *
 * Set a script property APP_KEY (your passphrase), run setup once and allow access, then deploy as a web app
 * (Execute as: me, Who has access: anyone).
 */
var VERSION = 2;
var SHEET = 'Library';
// latest and date are your manual overrides; info is what was fetched (JSON).
var COLUMNS = ['id', 'title', 'read', 'alt', 'muId', 'latest', 'date', 'info', 'checkedAt'];
var MU = 'https://api.mangaupdates.com/v1';
var MD = 'https://api.mangadex.org';
var NOT_COMICS = ['Novel', 'Artbook', 'Doujinshi'];
var MATCH = 0.82;
var BATCH = 5;
var STALE_HOURS = 6;

// Run this once from the editor: Google then asks you to allow fetching from other sites.
function setup() {
  UrlFetchApp.fetch(MU + '/series/search', { method: 'post', contentType: 'application/json', payload: '{"search":"Nano Machine","perpage":1}', muteHttpExceptions: true });
  SpreadsheetApp.getActiveSpreadsheet();
  console.log(doGet().getContent());
}

/* ------------------------------ web app ------------------------------ */

// Open the web app URL in a browser to see whether the sources answer.
function doGet() {
  var cache = CacheService.getScriptCache();
  var text = cache.get('health');
  if (!text) {
    text = JSON.stringify({
      ok: true, version: VERSION,
      mangaUpdates: probe_(function () { getJson_(MU + '/series/search', { search: 'Nano Machine', perpage: 1 }); }),
      mangaDex: probe_(function () { getJson_(MD + '/manga?limit=1'); })
    });
    cache.put('health', text, 600);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function probe_(fn) {
  try { fn(); return 'ok'; } catch (e) { return String(e.message || e); }
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('APP_KEY');
    if (!key || body.key !== key) return reply_({ ok: false, error: 'Wrong passphrase' });
    if (body.action === 'refresh') return reply_({ ok: true, items: refresh_(body.ids.slice(0, BATCH)) });
    return reply_(locked_(function (sheet) {
      if (body.action === 'save') save_(sheet, body.item);
      else if (body.action === 'delete') remove_(sheet, body.id);
      else if (body.action === 'import') import_(sheet, body.items);
      else if (body.action !== 'list') return { ok: false, error: 'Unknown action' };
      return { ok: true, version: VERSION, items: read_(sheet) };
    }));
  } catch (err) {
    return reply_({ ok: false, error: String(err.message || err) });
  }
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------ sheet ------------------------------ */

function locked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(sheet_()); } finally { lock.releaseLock(); }
}

function sheet_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(SHEET) || book.insertSheet(SHEET);
  if (String(sheet.getRange(1, COLUMNS.length).getValue()) !== COLUMNS[COLUMNS.length - 1]) {
    sheet.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS]);
  }
  return sheet;
}

function read_(sheet) {
  return sheet.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) {
    var item = {};
    COLUMNS.forEach(function (c, i) { if (r[i] !== undefined && r[i] !== '') item[c] = String(r[i]); });
    item.read = Number(item.read || 0);
    if (item.latest !== undefined) item.latest = Number(item.latest);
    try { item.info = JSON.parse(item.info); } catch (e) { delete item.info; }
    return item;
  });
}

function rowOf_(sheet, id) {
  var ids = sheet.getDataRange().getValues().map(function (r) { return String(r[0]); });
  return ids.indexOf(String(id), 1) + 1; // 0 when missing
}

function write_(sheet, row, item) {
  var values = COLUMNS.map(function (c) {
    var v = item[c] === undefined || item[c] === null ? '' : item[c];
    v = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /^[=+]/.test(v) ? "'" + v : v; // never let a title become a formula
  });
  // Plain text keeps long ids and dates exactly as written.
  sheet.getRange(row, 1, 1, COLUMNS.length).setNumberFormat('@').setValues([values]);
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

/* ------------------------------ refreshing ------------------------------ */

// Fetching happens outside the lock so that saving stays quick.
function refresh_(ids) {
  var wanted = locked_(read_).filter(function (i) { return ids.indexOf(i.id) !== -1; });
  var results = wanted.map(function (item) {
    var info = item.info || {}, checkedAt = new Date().toISOString();
    try {
      info = lookup_(item);
    } catch (e) {
      var message = String(e.message || e);
      if (/permission/i.test(message)) throw new Error('Google has not allowed the script to fetch yet. In Apps Script, run setup once and allow access.');
      info.error = message;
      checkedAt = ''; // try again next time
    }
    return { id: item.id, title: item.title, muId: item.muId || '', info: info, checkedAt: checkedAt };
  });
  return locked_(function (sheet) {
    var rows = read_(sheet);
    results.forEach(function (res) {
      var now = rows.filter(function (i) { return i.id === res.id; })[0];
      if (!now || now.title !== res.title || String(now.muId || '') !== String(res.muId)) return; // edited meanwhile
      now.info = res.info;
      now.checkedAt = res.checkedAt;
      write_(sheet, rowOf_(sheet, res.id), now);
    });
    return results;
  });
}

// Optional: run installTrigger once and the sheet stays fresh even when you don't open the page.
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshStale') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshStale').timeBased().everyHours(6).create();
}

function refreshStale() {
  var started = Date.now();
  var due = locked_(read_).filter(function (i) {
    return !i.checkedAt || Date.now() - Date.parse(i.checkedAt) > (STALE_HOURS - 1) * 3600000;
  }).sort(function (a, b) { return String(a.checkedAt || '').localeCompare(String(b.checkedAt || '')); });
  for (var n = 0; n < due.length && Date.now() - started < 270000; n += BATCH) {
    refresh_(due.slice(n, n + BATCH).map(function (i) { return i.id; }));
  }
}

/* ------------------------------ sources ------------------------------ */

function getJson_(url, body) {
  var options = { muteHttpExceptions: true };
  if (body) {
    options.method = 'post';
    options.contentType = 'application/json';
    options.payload = JSON.stringify(body);
  }
  for (var attempt = 0; ; attempt++) {
    Utilities.sleep(attempt ? 3000 : 250); // be polite to free APIs
    var res = UrlFetchApp.fetch(url, options);
    var code = res.getResponseCode();
    if (code === 200) return JSON.parse(res.getContentText());
    if (attempt || (code !== 429 && code < 500)) throw new Error('HTTP ' + code + ' from ' + url.split('/')[2]);
  }
}

function normalise_(text) {
  return String(text).toLowerCase().replace(/\([^)]*\)/g, '').replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter(function (w) { return w && ['the', 'a', 'an'].indexOf(w) === -1; }).join(' ');
}

// Characters in common blocks, longest first (the same measure as Python's difflib).
function common_(a, b) {
  if (!a || !b) return 0;
  var best = 0, ai = 0, bi = 0, prev = [];
  for (var i = 0; i < a.length; i++) {
    var row = [];
    for (var j = 0; j < b.length; j++) {
      if (a.charAt(i) !== b.charAt(j)) continue;
      row[j] = (j && prev[j - 1] || 0) + 1;
      if (row[j] > best) { best = row[j]; ai = i - best + 1; bi = j - best + 1; }
    }
    prev = row;
  }
  if (!best) return 0;
  return best + common_(a.slice(0, ai), b.slice(0, bi)) + common_(a.slice(ai + best), b.slice(bi + best));
}

function similarity_(a, b) {
  a = normalise_(a);
  b = normalise_(b);
  return a.length + b.length ? 2 * common_(a, b) / (a.length + b.length) : 0;
}

// '199-200' -> 200, 'S2 45' -> 45, 'Extra' -> null.
function chapterNumber_(text) {
  var numbers = String(text || '').replace(/\b(s|season|v|vol\.?)\s*\d+/gi, ' ').match(/\d+(\.\d+)?/g);
  return numbers ? Math.max.apply(null, numbers.map(Number)) : null;
}

// The top chapter and the first date it appeared.
function highest_(releases) {
  var top = null, date = null;
  releases.forEach(function (r) {
    if (r.chapter === null) return;
    if (top === null || r.chapter > top) { top = r.chapter; date = r.date; }
    else if (r.chapter === top && r.date && (!date || r.date < date)) date = r.date;
  });
  return { latest: top, date: date };
}

function search_(item) {
  var names = [item.alt, item.title].filter(String).filter(Boolean);
  var found = {};
  for (var n = 0; n < names.length; n++) {
    var results = getJson_(MU + '/series/search', { search: names[n], perpage: 15 }).results || [];
    results.forEach(function (result, rank) {
      var record = result.record || {};
      if (!record.series_id || NOT_COMICS.indexOf(record.type) !== -1) return;
      var score = 0;
      names.forEach(function (name) {
        [record.title, result.hit_title].forEach(function (t) { if (t) score = Math.max(score, similarity_(name, t)); });
      });
      score += (record.type === 'Manhwa' ? 0.02 : 0) - rank * 0.001;
      var id = String(record.series_id);
      if (!found[id] || score > found[id].score) {
        found[id] = { muId: id, title: record.title, type: record.type, year: record.year, score: score };
      }
    });
    if (Object.keys(found).some(function (id) { return found[id].score >= 0.99; })) break;
  }
  var candidates = Object.keys(found).map(function (id) { return found[id]; })
    .sort(function (a, b) { return b.score - a.score; }).slice(0, 5);
  var best = candidates.length && candidates[0].score >= MATCH ? candidates[0].muId : null;
  candidates.forEach(function (c) { delete c.score; });
  return { id: best, candidates: candidates };
}

var RATINGS = '&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica';

// MangaDex is a second opinion; it usually links its entries to MangaUpdates.
function mangaDex_(muId, names) {
  var mangas = getJson_(MD + '/manga?limit=10&title=' + encodeURIComponent(names[0]) + RATINGS).data || [];
  var slug = Number(muId).toString(36);
  var links = function (m) { return m.attributes.links || {}; };
  var hit = mangas.filter(function (m) { return links(m).mu === slug; })[0] || mangas.filter(function (m) {
    var a = m.attributes;
    if (['ko', 'zh', 'zh-hk'].indexOf(a.originalLanguage) === -1 || links(m).mu) return false;
    var titles = [a.title].concat(a.altTitles || []).map(function (t) { return t[Object.keys(t)[0]]; });
    return titles.some(function (t) { return names.some(function (name) { return similarity_(name, t) >= 0.93; }); });
  })[0];
  if (!hit) return { releases: [] };
  var rows = getJson_(MD + '/manga/' + hit.id + '/feed?translatedLanguage[]=en&order[chapter]=desc&limit=30' + RATINGS).data || [];
  return {
    url: 'https://mangadex.org/title/' + hit.id,
    releases: rows.map(function (r) {
      return { chapter: chapterNumber_(r.attributes.chapter), date: String(r.attributes.publishAt || '').slice(0, 10) || null };
    })
  };
}

function lookup_(item) {
  var old = item.info || {};
  var muId = item.muId || (old.query === item.title ? old.muId : null);
  var candidates = old.query === item.title ? old.candidates || [] : [];
  if (!muId) {
    var found = search_(item);
    muId = found.id;
    candidates = found.candidates;
  }
  if (!muId) return { query: item.title, muId: null, candidates: candidates };

  var series = getJson_(MU + '/series/' + muId);
  var rows = getJson_(MU + '/releases/search', { search: String(muId), search_type: 'series', perpage: 40, orderby: 'date', asc: 'desc' }).results || [];
  var releases = rows.map(function (r) { return { chapter: chapterNumber_(r.record.chapter), date: r.record.release_date || null }; });
  var other = { releases: [] };
  try {
    other = mangaDex_(muId, [series.title, item.alt, item.title].filter(Boolean));
  } catch (e) { /* MangaDex is optional */ }

  var top = highest_(releases.concat(other.releases));
  var status = String(series.status || '');
  var stated = Number((status.match(/(\d+)\s+Chapters/i) || [])[1] || 0);
  if (stated && (top.latest === null || stated > top.latest)) top = { latest: stated, date: null }; // official releases often go unlogged
  if (top.latest === null) top.latest = series.latest_chapter || null;
  var image = (series.image || {}).url || {};
  return {
    query: item.title,
    muId: String(muId),
    name: series.title,
    latest: top.latest,
    date: top.date,
    completed: /complete/i.test(status) && !/ongoing/i.test(status) && !(stated && top.latest > stated),
    onHiatus: /hiatus/i.test(status),
    cover: image.original || image.thumb || null,
    url: series.url,
    mdUrl: other.url,
    candidates: candidates
  };
}
