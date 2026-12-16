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

  function num(v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); }

  // Combine what you track with what was fetched.
  function view(item, today) {
    var info = item.info || {};
    if (item.muId && info.muId && String(item.muId) !== String(info.muId)) info = {}; // new match, not fetched yet
    var latest = num(item.latest), date = item.date || null;
    var fetched = num(info.latest);
    if (latest === null || (fetched !== null && fetched > latest)) { latest = fetched; date = info.date || null; }
    var unread = latest === null ? 0 : Math.max(0, Math.floor(latest - item.read));
    // The newest release of any kind counts when the latest chapter itself has no date.
    var seen = date || info.activity || null;
    // A recent release beats a stale "hiatus" note on the source.
    var recent = !!seen && !isStale(seen, today);
    var state = info.completed ? 'completed' : ((info.onHiatus && !recent) || (seen && !recent)) ? 'hiatus' : 'ongoing';
    return {
      latest: latest, date: date, unread: unread, state: state,
      finished: state === 'completed' && latest !== null && item.read >= Math.floor(latest), // nothing left, ever
      cover: info.cover || null,
      ahead: latest !== null && item.read > latest,
      unmatched: !!item.info && !info.muId && latest === null
    };
  }

  // Series with a chapter up to 7 days old are expected again on the same weekday.
  // Returns seven days starting today: [{ day: 0-6 (Sunday is 0), entries: [{ item, v }] }].
  function schedule(items, today) {
    var now = Date.parse(today + 'T00:00:00Z');
    var first = new Date(now).getUTCDay();
    var week = [0, 1, 2, 3, 4, 5, 6].map(function (n) { return { day: (first + n) % 7, entries: [] }; });
    items.forEach(function (item) {
      var v = view(item, today);
      if (!v.date || v.state !== 'ongoing') return;
      var released = Date.parse(v.date + 'T00:00:00Z');
      if ((now - released) / 86400000 > 7) return; // exactly a week ago: due today
      week[(new Date(released).getUTCDay() - first + 7) % 7].entries.push({ item: item, v: v });
    });
    week.forEach(function (d) {
      d.entries.sort(function (a, b) { return a.item.title.localeCompare(b.item.title); });
    });
    return week;
  }

  // mangaupdates.com/series/<base36 id>/name -> numeric id.
  function idFromLink(link) {
    var m = /mangaupdates\.com\/series\/([0-9a-z]+)(?:[\/?#]|$)/i.exec(link || '');
    return m ? String(parseInt(m[1], 36)) : null;
  }

  function slug(title) {
    return title.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'title';
  }

  // Accepts notepad lines like "Hero killer - 226", or a JSON list.
  function parseList(text) {
    text = text.trim();
    if (text.charAt(0) === '[') {
      return { items: JSON.parse(text).filter(function (i) { return i && i.id && i.title; }), skipped: [] };
    }
    var items = [], skipped = [];
    text.split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = /^(.*\S)\s*[-–—:]\s*(\d+(?:\.\d+)?)$/.exec(line);
      if (m) items.push({ id: slug(m[1]), title: m[1], read: Number(m[2]) }); else skipped.push(line);
    });
    return { items: items, skipped: skipped };
  }

  var api = { isStale: isStale, view: view, schedule: schedule, idFromLink: idFromLink, parseList: parseList, slug: slug };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(this);
