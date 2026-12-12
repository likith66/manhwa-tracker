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
  const calls = [];
  const props = { APP_KEY: 'secret' };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => props[name] }) },
    ContentService: { MimeType: {}, createTextOutput: text => ({ text, setMimeType() { return this; }, getContent: () => text }) },
    UrlFetchApp: { fetch: (url, options) => { calls.push([url, JSON.parse(options.payload)]); return { getResponseCode: () => 204 }; } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'), ctx);
  ctx.call = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ key: 'secret', ...body }) } }).text);
  return Object.assign(ctx, { calls, props });
}

test('wrong passphrase is refused', () => {
  assert.equal(load().call({ action: 'list', key: 'nope' }).ok, false);
});

test('import, store and save keep each other’s fields', () => {
  const { call } = load();
  call({ action: 'import', items: [{ id: 'nano', title: 'Nano machine', read: 290 }] });
  const info = { muId: '36', latest: 301, cover: 'https://img/x.jpg' };
  call({ action: 'store', results: [{ id: 'nano', title: 'Nano machine', muId: '', info, checkedAt: '2026-12-12T00:00:00+00:00' }] });
  call({ action: 'save', item: { id: 'nano', title: 'Nano machine', read: 301 } });
  call({ action: 'import', items: [{ id: 'other', title: 'The Nano Machine', read: 1 }] });
  call({ action: 'store', results: [{ id: 'nano', title: 'Old title', muId: '', info: {}, checkedAt: 'x' }] });
  const items = call({ action: 'list' }).items;
  assert.equal(items.length, 1);
  assert.equal(items[0].read, 301);
  assert.equal(items[0].info.cover, 'https://img/x.jpg');
  assert.equal(items[0].checkedAt, '2026-12-12T00:00:00+00:00');
  call({ action: 'delete', id: 'nano' });
  assert.equal(call({ action: 'list' }).items.length, 0);
});

test('refresh starts the GitHub job only when a token is set', () => {
  const ctx = load();
  assert.equal(ctx.call({ action: 'refresh' }).started, false);
  ctx.props.GH_TOKEN = 't';
  assert.equal(ctx.call({ action: 'refresh', all: true }).started, true);
  assert.deepEqual(ctx.calls[0][1], { ref: 'main', inputs: { all: 'true' } });
});
