/**
 * Manhwa tracker backend: keeps your reading list in this Google Sheet.
 * Set a script property APP_KEY (your passphrase), then deploy as a web app
 * (Execute as: me, Who has access: anyone).
 */
var SHEET = 'Library';
var COLUMNS = ['id', 'title', 'read', 'alt', 'muId', 'latest', 'date'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('APP_KEY');
    if (!key || body.key !== key) return reply_({ ok: false, error: 'Wrong passphrase' });
    lock.waitLock(20000);
    var sheet = sheet_();
    if (body.action === 'list') return reply_({ ok: true, items: read_(sheet) });
    if (body.action === 'save') save_(sheet, body.item);
    else if (body.action === 'delete') remove_(sheet, body.id);
    else if (body.action === 'import') { if (!read_(sheet).length) body.items.forEach(function (i) { save_(sheet, i); }); }
    else return reply_({ ok: false, error: 'Unknown action' });
    return reply_({ ok: true });
  } catch (err) {
    return reply_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(SHEET);
  if (!sheet) {
    sheet = book.insertSheet(SHEET);
    sheet.getRange('A:G').setNumberFormat('@'); // keeps long ids and dates as text
    sheet.appendRow(COLUMNS);
  }
  return sheet;
}

function read_(sheet) {
  return sheet.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) {
    var item = {};
    COLUMNS.forEach(function (c, i) { if (r[i] !== '') item[c] = String(r[i]); });
    item.read = Number(item.read || 0);
    if (item.latest !== undefined) item.latest = Number(item.latest);
    return item;
  });
}

function rowOf_(sheet, id) {
  var ids = sheet.getDataRange().getValues().map(function (r) { return String(r[0]); });
  return ids.indexOf(String(id), 1) + 1; // 0 when missing
}

function save_(sheet, item) {
  if (!item || !item.id || !item.title) throw new Error('Item needs an id and a title');
  var values = COLUMNS.map(function (c) {
    var v = item[c] === undefined || item[c] === null ? '' : String(item[c]);
    return /^[=+]/.test(v) ? "'" + v : v; // never let a title become a formula
  });
  var row = rowOf_(sheet, item.id) || sheet.getLastRow() + 1;
  sheet.getRange(row, 1, 1, COLUMNS.length).setNumberFormat('@').setValues([values]);
}

function remove_(sheet, id) {
  var row = rowOf_(sheet, id);
  if (row) sheet.deleteRow(row);
}
