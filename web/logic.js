// Pure helpers, shared by the page and the tests.
(function (root) {
  // More than two calendar months before today.
  function isStale(date, today) {
    if (!date) return false;
    var cut = new Date(today + 'T00:00:00Z');
    var day = cut.getUTCDate();
    cut.setUTCDate(1);
    cut.setUTCMonth(cut.getUTCMonth() - 2);
    var last = new Date(Date.UTC(cut.getUTCFullYear(), cut.getUTCMonth() + 1, 0)).getUTCDate();
    cut.setUTCDate(Math.min(day, last));
    return date < cut.toISOString().slice(0, 10);
  }

  // Combine what you track with what was fetched.
  function view(item, info, today) {
    info = info || {};
    if (item.muId && info.muId && String(item.muId) !== String(info.muId)) info = {}; // new match, not fetched yet
    var latest = num(item.latest), date = item.date || null;
    var fetched = num(info.latest);
    if (latest === null || (fetched !== null && fetched > latest)) { latest = fetched; date = info.date || null; }
    var unread = latest === null ? 0 : Math.max(0, Math.floor(latest - item.read));
    var state = info.completed ? 'completed' : (info.onHiatus || isStale(date, today)) ? 'hiatus' : 'ongoing';
    return {
      latest: latest, date: date, unread: unread, state: state,
      cover: info.cover || null,
      mismatch: latest !== null && item.read > latest,
      pending: !info.muId && latest === null
    };
  }

  function num(v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); }

  // mangaupdates.com/series/<base36 id>/name -> numeric id, kept as a string (it can exceed 2^53).
  function idFromLink(link) {
    var m = /mangaupdates\.com\/series\/([0-9a-z]+)(?:[\/?#]|$)/i.exec(link || '');
    if (!m || typeof BigInt !== 'function') return null;
    var n = BigInt(0);
    m[1].toLowerCase().split('').forEach(function (c) { n = n * BigInt(36) + BigInt(parseInt(c, 36)); });
    return n.toString();
  }

  var api = { isStale: isStale, view: view, idFromLink: idFromLink };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(this);
