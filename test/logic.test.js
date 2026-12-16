const test = require('node:test');
const assert = require('node:assert');
const { isStale, view, schedule, idFromLink, parseList } = require('../web/logic.js');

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

test('recent release beats a hiatus note; dateless series use any release date', () => {
  const base = { muId: '1', latest: 5 };
  assert.equal(view({ read: 1, info: { ...base, date: '2026-12-16', onHiatus: true } }, '2026-12-17').state, 'ongoing');
  assert.equal(view({ read: 1, info: { ...base, date: null, activity: '2026-03-01' } }, '2026-12-17').state, 'hiatus');
  assert.equal(view({ read: 1, info: { ...base, date: null, activity: '2026-12-10' } }, '2026-12-17').state, 'ongoing');
  assert.equal(view({ read: 1, info: { ...base, date: null, onHiatus: true } }, '2026-12-17').state, 'hiatus');
});

test('a completed series you have caught up on is finished', () => {
  const info = { muId: '1', latest: 100, completed: true };
  assert.equal(view({ read: 100, info }, '2026-12-12').finished, true);
  assert.equal(view({ read: 99, info }, '2026-12-12').finished, false);
});

test('schedule groups last week’s releases by weekday, starting today', () => {
  const at = (title, date) => ({ title, read: 1, info: { muId: '1', latest: 5, date } });
  // 2026-12-12 is a Saturday
  const week = schedule([at('today', '2026-12-12'), at('mon', '2026-12-07'), at('sun', '2026-12-06'), at('week', '2026-12-05'), at('old', '2026-12-04')], '2026-12-12');
  assert.deepEqual(week.map(d => d.day), [6, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(week.map(d => d.entries.map(e => e.item.title).join()), ['today,week', 'sun', 'mon', '', '', '', '']);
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
