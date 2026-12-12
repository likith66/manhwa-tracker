// Runs apps-script/Code.gs against a fake sheet and fake APIs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load() {
  const rows = [];
  const sheet = {
    getRange: (r, c, n = 1, m = 1) => ({
      getValue: () => (rows[r - 1] || [])[c - 1] ?? '',
      setNumberFormat() { return this; },
      setValues(v) { v.forEach((row, i) => { rows[r - 1 + i] = row.slice(); }); }
    }),
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
    getLastRow: () => rows.length,
    deleteRow: n => rows.splice(n - 1, 1)
  };
  const answer = url => {
    if (url.endsWith('/series/search')) return { results: [
      { record: { series_id: 1, title: 'Nano Machine', type: 'Novel' } },
      { record: { series_id: 36, title: 'Nano Machine', type: 'Manhwa' } }] };
    if (url.endsWith('/releases/search')) return { results: [{ record: { chapter: '300', release_date: '2026-11-01' } }] };
    if (url.includes('/series/36')) return { title: 'Nano Machine', status: '299 Chapters (Ongoing)', image: { url: { original: 'https://img/x.jpg' } } };
    if (url.includes('/feed')) return { data: [{ attributes: { chapter: '301', publishAt: '2026-12-01T00:00:00' } }] };
    return { data: [{ id: 'x', attributes: { links: { mu: '10' } } }] };
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'secret' }) },
    ContentService: { MimeType: {}, createTextOutput: text => ({ text, setMimeType() { return this; }, getContent: () => text }) },
    Utilities: { sleep() {} },
    UrlFetchApp: { fetch: url => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(answer(url)) }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'), ctx);
  ctx.call = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ key: 'secret', ...body }) } }).text);
  return ctx;
}

test('wrong passphrase is refused', () => {
  assert.equal(load().call({ action: 'list', key: 'nope' }).ok, false);
});

test('import, refresh and save keep each other’s fields', () => {
  const { call } = load();
  call({ action: 'import', items: [{ id: 'nano', title: 'Nano machine', read: 290 }] });
  const fresh = call({ action: 'refresh', ids: ['nano'] }).items[0].info;
  assert.deepEqual([fresh.muId, fresh.latest, fresh.date, fresh.completed], ['36', 301, '2026-12-01', false]);
  call({ action: 'save', item: { id: 'nano', title: 'Nano machine', read: 301 } });
  call({ action: 'import', items: [{ id: 'other', title: 'The Nano Machine', read: 1 }] });
  const items = call({ action: 'list' }).items;
  assert.equal(items.length, 1);
  assert.equal(items[0].read, 301);
  assert.equal(items[0].info.cover, 'https://img/x.jpg');
  assert.ok(items[0].checkedAt);
  call({ action: 'delete', id: 'nano' });
  assert.equal(call({ action: 'list' }).items.length, 0);
});

test('a failed lookup is not marked as checked', () => {
  const ctx = load();
  ctx.call({ action: 'import', items: [{ id: 'nano', title: 'Nano machine', read: 1 }] });
  const working = ctx.UrlFetchApp.fetch;
  ctx.UrlFetchApp.fetch = () => { throw new Error('You do not have permission to call UrlFetchApp.fetch.'); };
  assert.match(ctx.call({ action: 'refresh', ids: ['nano'] }).error, /run setup once/);
  ctx.UrlFetchApp.fetch = () => { throw new Error('Address unavailable'); };
  assert.equal(ctx.call({ action: 'refresh', ids: ['nano'] }).items[0].checkedAt, '');
  ctx.UrlFetchApp.fetch = working;
  assert.equal(ctx.call({ action: 'refresh', ids: ['nano'] }).items[0].info.latest, 301);
});

test('title matching', () => {
  const ctx = load();
  assert.equal(ctx.similarity_('Hero Killer (Beolkkul)', 'The Hero Killer'), 1);
  assert.ok(ctx.similarity_('The Executioner', "The Executioner's Daughter") < 0.82);
  assert.equal(ctx.chapterNumber_('S2 45'), 45);
});
