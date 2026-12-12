(function () {
  var API = (window.MANHWA_CONFIG || {}).apiUrl;
  var STALE_MS = 6 * 3600000, POLL_MS = 15000, GIVE_UP_MS = 10 * 60000;
  var $ = function (s) { return document.querySelector(s); };
  var items = [], demo = true, tab = null, editing = null, checking = 0, saving = Promise.resolve();
  var quips = null, quipTimer;

  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem('manhwa.' + key));
      localStorage.setItem('manhwa.' + key, JSON.stringify(value));
    } catch (e) { return null; }
  }
  function note(text) { $('#note').textContent = text || ''; }
  function today() {
    var d = new Date();
    return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function daysSince(date) { return Math.round((Date.parse(today()) - Date.parse(date)) / 86400000); }
  function ago(date) {
    var days = daysSince(date);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 31) return days + ' days ago';
    var months = Math.max(1, Math.floor(days / 30.44));
    return months < 12 ? months + (months === 1 ? ' month ago' : ' months ago') : 'over a year ago';
  }

  function api(action, extra) {
    var body = Object.assign({ key: store('key'), action: action }, extra);
    // No Content-Type header: keeps this a simple request that Apps Script accepts.
    return fetch(API, { method: 'POST', body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (r) { if (!r.ok) throw new Error(r.error); return r; });
  }
  function cache() { if (!demo) store('cache', items); }

  /* ---------- data ---------- */

  function start() {
    demo = !(API && store('key'));
    checking = 0;
    $('#check').hidden = $('#import').hidden = $('#lock').hidden = demo;
    $('#key').hidden = !demo;
    if (demo) {
      items = JSON.parse(JSON.stringify(window.MANHWA_DEMO));
      note('This is a sample list. Tap “My list” to open yours.');
      render();
      return;
    }
    items = store('cache') || [];
    render();
    note(items.length ? '' : 'Opening your sheet…');
    api('list').then(function (r) {
      if (r.version !== 3) throw new Error('Update Code.gs in Apps Script and deploy a new version.');
      items = r.items;
      cache();
      render();
      note(items.length ? '' : 'Your sheet is empty. Use “Import a list” at the bottom, or Add.');
      check(false);
    }).catch(function (e) {
      note('Could not open your sheet: ' + e.message);
      if (e.message === 'Wrong passphrase') { store('key', ''); store('cache', []); start(); openGate(); }
    });
  }

  // A GitHub job does the fetching. Start it, then watch the sheet fill in.
  function check(everything) {
    if (demo || checking) return;
    var before = {};
    items.forEach(function (i) {
      var old = !i.checkedAt || (i.info && i.info.error) || Date.now() - Date.parse(i.checkedAt) > STALE_MS;
      if (everything || old) before[i.id] = i.checkedAt || '';
    });
    var due = Object.keys(before);
    if (!due.length) return hideLoading();
    var run = checking = Date.now();
    function stop(text) { checking = 0; hideLoading(); note(text); }

    function poll() {
      if (checking !== run) return; // signed out or restarted
      api('list').then(function (r) {
        if (checking !== run) return;
        r.items.forEach(function (fresh) {
          var item = items.filter(function (i) { return i.id === fresh.id; })[0];
          if (item && item.title === fresh.title && String(item.muId || '') === String(fresh.muId || '')) {
            item.info = fresh.info;
            item.checkedAt = fresh.checkedAt;
          }
        });
        cache();
        render();
        var left = items.filter(function (i) { return i.id in before && (i.checkedAt || '') === before[i.id]; }).length;
        if (!left) {
          var failed = items.filter(function (i) { return i.info && i.info.error; }).length;
          return stop(failed ? failed + (failed === 1 ? ' title' : ' titles') + ' could not be checked. They’ll be tried again.' : '');
        }
        if (Date.now() - run > GIVE_UP_MS) return stop('Still not finished. Look at the Actions tab on GitHub.');
        note('Checking for new chapters, ' + (due.length - left) + ' of ' + due.length + '…');
        progress(due.length - left, due.length);
        setTimeout(poll, POLL_MS);
      }).catch(function (e) { stop('Stopped checking: ' + e.message); });
    }

    note('Asking for new chapters…');
    saving.then(function () { return api('refresh', { all: !!everything }); }).then(function (r) {
      if (!r.started) return stop('New chapters are fetched at about 6 am and 6 pm.');
      note('Checking for new chapters. This takes a few minutes…');
      setTimeout(poll, POLL_MS);
    }).catch(function (e) { stop(e.message); });
  }

  // Writes go one after another so quick taps land in order.
  function send(action, payload) {
    cache();
    render();
    if (demo) return;
    var copy = JSON.parse(JSON.stringify(payload));
    if (copy.item) { delete copy.item.info; delete copy.item.checkedAt; }
    saving = saving.then(function () { return api(action, copy); }).then(function () {})
      .catch(function (e) { note('Not saved to your sheet: ' + e.message); });
    return saving;
  }

  /* ---------- screen ---------- */

  function sticker(words) {
    var box = el('div', 'nothing');
    var img = el('img');
    img.src = 'stickers/empty.svg'; img.alt = ''; img.width = 150; img.height = 158;
    box.appendChild(img);
    box.appendChild(el('p', '', words));
    return box;
  }
  var EMPTY = {
    unread: 'Nothing here. You’ve read everything new!',
    caught: 'Nothing here yet. Go catch up on something!',
    hiatus: 'Nothing here. No series is on a break.',
    finished: 'Nothing here. Finished series land here.',
    all: 'Nothing here. Add your first title!'
  };

  /* ---------- loading ---------- */

  var QUIPS = ['Dusting off the shelves…', 'Flipping through pages…', 'Looking for your covers…', 'No spoilers, promise…', 'Counting chapters…'];
  function showLoading(text) {
    var n = 0, box = $('#loading');
    box.querySelector('p').textContent = text;
    box.querySelector('progress').removeAttribute('value');
    $('#background').hidden = true;
    quips = true;
    clearInterval(quipTimer);
    quipTimer = setInterval(function () { box.querySelector('p').textContent = QUIPS[n++ % QUIPS.length]; }, 2500);
    if (!box.open) box.showModal();
  }
  function progress(done, total) {
    if (!quips) return;
    var bar = $('#loading progress');
    bar.max = total;
    bar.value = done;
    $('#background').hidden = false;
  }
  function hideLoading() {
    quips = null;
    clearInterval(quipTimer);
    if ($('#loading').open) $('#loading').close();
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function cover(item, v) {
    var box = el('span', 'cover');
    box.appendChild(el('span', 'initial', item.title.charAt(0).toUpperCase()));
    if (v.cover) {
      var img = el('img');
      img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.onerror = function () { img.remove(); };
      img.src = v.cover;
      box.appendChild(img);
    }
    return box;
  }

  var TABS = [['unread', 'Unread'], ['caught', 'Caught up'], ['hiatus', 'Hiatus'], ['finished', 'Finished'], ['all', 'All']];
  function inTab(v, t) {
    if (t === 'unread') return v.unread > 0 && v.state !== 'hiatus';
    if (t === 'caught') return v.unread === 0 && v.state !== 'hiatus' && !v.finished;
    if (t === 'finished') return v.finished;
    if (t === 'hiatus') return v.state === 'hiatus';
    return true;
  }

  function render() {
    var all = items.map(function (item) { return { item: item, v: Logic.view(item, today()) }; })
      .sort(function (a, b) {
        return (b.v.date || '').localeCompare(a.v.date || '') || a.item.title.localeCompare(b.item.title);
      });
    if (!tab && all.length) tab = all.some(function (x) { return inTab(x.v, 'unread'); }) ? 'unread' : 'all';

    var fresh = all.filter(function (x) { return x.v.unread && x.v.date && daysSince(x.v.date) <= 7; });
    var shelf = $('#shelf'), left = shelf.scrollLeft;
    shelf.textContent = '';
    fresh.forEach(function (x) {
      var b = el('button', 'poster');
      var c = cover(x.item, x.v);
      c.appendChild(el('span', 'burst', '+' + x.v.unread));
      b.appendChild(c);
      b.appendChild(el('strong', '', x.item.title));
      b.appendChild(el('span', 'soft', 'Ch ' + x.v.latest + ', ' + ago(x.v.date)));
      b.onclick = function () { open(x.item); };
      shelf.appendChild(b);
    });
    shelf.scrollLeft = left;
    $('#fresh').hidden = !fresh.length;

    var nav = $('#tabs');
    nav.textContent = '';
    TABS.forEach(function (t) {
      var b = el('button', '', t[1]);
      b.appendChild(el('span', '', String(all.filter(function (x) { return inTab(x.v, t[0]); }).length)));
      b.setAttribute('aria-pressed', String(tab === t[0]));
      b.onclick = function () { tab = t[0]; render(); };
      nav.appendChild(b);
    });

    var q = $('#search').value.trim().toLowerCase();
    var shown = all.filter(function (x) {
      return q ? x.item.title.toLowerCase().indexOf(q) !== -1 : inTab(x.v, tab || 'all'); // search looks everywhere
    });
    var list = $('#list');
    list.textContent = '';
    shown.forEach(function (x) { list.appendChild(row(x.item, x.v)); });
    if (!shown.length) list.appendChild(sticker(q ? 'Nothing here by that name.' : EMPTY[tab || 'all']));
  }

  function row(item, v) {
    var box = el('article');
    var main = el('button', 'main');
    main.onclick = function () { open(item); };
    main.appendChild(cover(item, v));
    var text = el('span', 'text');
    text.appendChild(el('strong', '', item.title));
    var count = el('span', 'count');
    count.appendChild(el('b', '', String(item.read)));
    count.appendChild(document.createTextNode(' of ' + (v.latest === null ? '?' : v.latest)));
    text.appendChild(count);
    var gauge = el('span', 'gauge' + (v.unread ? ' behind' : ''));
    var fill = el('span');
    fill.style.width = v.latest ? Math.min(v.unread ? 97 : 100, item.read / v.latest * 100) + '%' : '0';
    gauge.appendChild(fill);
    text.appendChild(gauge);
    var meta = el('span', 'meta');
    if (v.state === 'hiatus') meta.appendChild(el('span', 'pill hiatus', '⏸ Hiatus'));
    if (v.state === 'completed') meta.appendChild(el('span', 'pill done', '✓ Completed'));
    var words = v.unmatched ? 'No match found, tap to fix'
      : v.ahead ? 'You’re ahead of the source'
      : v.latest === null ? (demo ? 'Sample title' : 'Waiting to be checked')
      : (v.unread ? v.unread + ' new' : 'Caught up') + (v.date ? ', ' + ago(v.date) : '');
    meta.appendChild(el('span', v.unread ? 'hot' : 'soft', words));
    text.appendChild(meta);
    main.appendChild(text);
    box.appendChild(main);
    var plus = el('button', 'plus', '+1');
    plus.setAttribute('aria-label', 'Mark one more chapter of ' + item.title + ' read');
    plus.onclick = function () { setRead(item, Math.floor(Number(item.read)) + 1); };
    box.appendChild(plus);
    return box;
  }

  var toastTimer;
  function setRead(item, read) {
    var before = item.read;
    item.read = read;
    send('save', { item: item });
    var toast = $('#toast');
    toast.querySelector('span').textContent = item.title + ': chapter ' + read + ' read';
    toast.querySelector('button').onclick = function () {
      toast.hidden = true;
      item.read = before;
      send('save', { item: item });
    };
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 5000);
  }

  /* ---------- dialogs ---------- */

  function open(item) {
    editing = item;
    var form = $('#editor form'), f = form.elements, info = item ? item.info || {} : {};
    var v = item ? Logic.view(item, today()) : { cover: null, latest: null };
    form.reset();
    $('#art h2').textContent = item ? item.title : 'Add a title';
    var img = $('#art img');
    img.hidden = !v.cover;
    if (v.cover) img.src = v.cover; else img.removeAttribute('src');
    $('#remove').hidden = !item;
    f.match.textContent = '';
    f.match.appendChild(new Option(info.name ? 'Keep: ' + info.name : 'Automatic', ''));
    (info.candidates || []).forEach(function (c) {
      f.match.appendChild(new Option([c.title, c.type, c.year].filter(Boolean).join(', '), c.muId));
    });
    if (item) {
      f.title.value = item.title;
      f.read.value = item.read;
      f.latest.value = item.latest == null ? '' : item.latest;
      f.date.value = item.date || '';
    }
    var all = $('#all');
    all.hidden = v.latest === null || !item || item.read >= v.latest;
    all.textContent = 'I’ve read up to chapter ' + v.latest;
    all.onclick = function () { f.read.value = v.latest; };
    var links = $('#links');
    links.textContent = '';
    [['MangaUpdates', info.url], ['MangaDex', info.mdUrl]].forEach(function (l) {
      if (!l[1] || l[1].indexOf('https://') !== 0) return;
      var a = el('a', '', 'View on ' + l[0]);
      a.href = l[1]; a.target = '_blank'; a.rel = 'noopener';
      links.appendChild(a);
    });
    $('#editor').returnValue = '';
    $('#editor').showModal();
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-step]'), function (b) {
    b.onclick = function () {
      var input = $('#editor [name=read]');
      input.value = Math.max(0, Math.floor(Number(input.value)) + Number(b.dataset.step));
    };
  });

  $('#editor').addEventListener('close', function () {
    if (this.returnValue !== 'save') return;
    var f = this.querySelector('form').elements;
    var title = f.title.value.trim();
    if (!title) return;
    var item = editing || { id: Logic.slug(title) + '-' + Date.now().toString(36) };
    var renamed = editing && editing.title !== title;
    if (renamed) { delete item.muId; delete item.alt; delete item.info; }
    var linked = Logic.idFromLink(f.link.value), chosen = linked || f.match.value;
    var relook = !editing || renamed || (chosen && chosen !== item.muId);
    item.title = title;
    item.read = Number(f.read.value);
    if (chosen) item.muId = chosen;
    item.latest = f.latest.value === '' ? '' : Number(f.latest.value);
    item.date = f.date.value;
    if (relook) delete item.checkedAt;
    if (!editing) items.push(item);
    var saved = send('save', { item: item });
    if (relook && saved) saved.then(function () { check(false); });
    if (f.link.value && !linked) note('That link was not a MangaUpdates series page.');
  });

  $('#remove').onclick = function () {
    if (!editing || !confirm('Delete “' + editing.title + '”?')) return;
    $('#editor').close('cancel');
    items = items.filter(function (i) { return i !== editing; });
    send('delete', { id: editing.id });
  };

  $('#import').onclick = function () {
    var d = $('#importer');
    d.querySelector('form').reset();
    d.returnValue = '';
    d.showModal();
  };
  $('#importer [name=file]').onchange = function () {
    var file = this.files[0];
    if (file) file.text().then(function (t) { $('#importer textarea').value = t; });
  };
  $('#importer').addEventListener('close', function () {
    if (this.returnValue !== 'import') return;
    var parsed;
    try { parsed = Logic.parseList(this.querySelector('textarea').value); }
    catch (e) { return note('That list could not be read.'); }
    if (!parsed.items.length) return note('No titles found. Write one per line, like “Nano machine - 342”.');
    showLoading('Putting ' + parsed.items.length + ' titles on the shelf…');
    api('import', { items: parsed.items }).then(function (r) {
      items = r.items;
      tab = null;
      cache();
      render();
      note(parsed.skipped.length ? 'Skipped lines without a chapter: ' + parsed.skipped.join('; ') : '');
      check(false);
    }).catch(function (e) { hideLoading(); note('Import failed: ' + e.message); });
  });

  function openGate() {
    var gate = $('#gate');
    gate.querySelector('form').reset();
    $('#gateError').textContent = '';
    gate.showModal();
  }
  $('#gate form').onsubmit = function (event) {
    event.preventDefault();
    var key = this.elements.key.value.trim(), button = this.querySelector('.solid');
    var error = $('#gateError');
    if (!key) { error.textContent = 'Type your passphrase first.'; return; }
    if (!API) { error.textContent = 'No script URL is set in config.js.'; return; }
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Opening…';
    store('key', key);
    api('list').then(function () {
      $('#gate').close();
      tab = null;
      start();
    }).catch(function (e) {
      store('key', '');
      error.textContent = e.message === 'Wrong passphrase' ? 'That passphrase didn’t work.' : 'Could not reach your sheet: ' + e.message;
    }).then(function () {
      button.disabled = false;
      button.textContent = 'Open my list';
    });
  };
  $('#demo').onclick = function () { $('#gate').close(); };
  $('#background').onclick = hideLoading;
  $('#loading').addEventListener('cancel', function () { quips = null; clearInterval(quipTimer); });
  $('#key').onclick = openGate;
  $('#lock').onclick = function () {
    store('key', '');
    store('cache', []);
    tab = null;
    start();
    openGate();
  };
  $('#add').onclick = function () { open(null); };
  $('#check').onclick = function () { check(true); };
  $('#search').oninput = render;
  start();
  if (demo) openGate();
})();
