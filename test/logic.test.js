const test = require('node:test');
const assert = require('node:assert');
const { isStale, view, idFromLink, parseList } = require('../web/logic.js');

test('hiatus is more than two calendar months', () => {
  assert.equal(isStale('2026-10-12', '2026-12-12'), false);
  assert.equal(isStale('2026-10-11', '2026-12-12'), true);
  assert.equal(isStale('2026-02-28', '2026-04-30'), false);
});

test('view merges progress, fetched data and overrides', () => {
  const info = { muId: '1', latest: 240, date: '2026-12-01' };
  assert.equal(view({ read: 226, info }, '2026-12-12').unread, 14);
  assert.equal(view({ read: 226, latest: 245, date: '2026-12-10', info }, '2026-12-12').latest, 245);
  assert.equal(view({ read: 250, info }, '2026-12-12').ahead, true);
  assert.equal(view({ read: 1, muId: '2', info }, '2026-12-12').latest, null);
});

test('a completed series you have caught up on is finished', () => {
  const info = { muId: '1', latest: 100, completed: true };
  assert.equal(view({ read: 100, info }, '2026-12-12').finished, true);
  assert.equal(view({ read: 99, info }, '2026-12-12').finished, false);
});

test('series link becomes numeric id', () => {
  assert.equal(idFromLink('https://www.mangaupdates.com/series/10/x'), '36');
  assert.equal(idFromLink('https://example.com'), null);
});

test('notepad lines are read', () => {
  const got = parseList('Hero killer - 226\n\nThe Return of the Disaster-Class Hero - 166\nno number');
  assert.deepEqual(got.items.map(i => [i.title, i.read]), [['Hero killer', 226], ['The Return of the Disaster-Class Hero', 166]]);
  assert.deepEqual(got.skipped, ['no number']);
});
