(function () {
  var API = (window.MANHWA_CONFIG || {}).apiUrl;
  var $ = function (s) { return document.querySelector(s); };
  var items = [], data = { series: {} }, filter = 'all', editing = null;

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
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }
  function api(action, extra) {
    var body = Object.assign({ key: store('key'), action: action }, extra);
    // No Content-Type header: keeps this a simple request that Apps Script accepts.
    return fetch(API, { method: 'POST', body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (r) { if (!r.ok) throw new Error(r.error); return r; });
  }
  var synced = function () { return API && store('key'); };

  function load() {
    Promise.all([getJSON('data/series.json'), getJSON('data/library.json')]).then(function (res) {
      data = res[0];
      items = store('items') || res[1];
      $('#updated').textContent = data.updatedAt
        ? 'Last checked ' + new Date(data.updatedAt).toLocaleString() + '.'
        : 'Chapters have not been fetched yet.';
      render();
      if (synced()) pull();
    }).catch(function (e) { note('Could not load: ' + e.message); });
  }

  // The sheet is the master copy. An empty sheet is filled from this browser.
  function pull() {
    note('Syncing…');
    return api('list').then(function (r) {
      if (r.items.length) return r.items;
      return api('import', { items: items }).then(function () { return items; });
    }).then(function (list) {
      items = list; store('items', items); note(''); render();
    }).catch(function (e) { note('Sync failed: ' + e.message); });
  }

  function persist(action, payload) {
    store('items', items);
    render();
    if (synced()) api(action, payload).then(function () { note(''); })
      .catch(function (e) { note('Not saved to the sheet: ' + e.message); });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function ago(date) {
    var days = Math.round((Date.parse(today()) - Date.parse(date)) / 86400000);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 31) return days + ' days ago';
    var months = Math.floor(days / 30.44);
    if (months < 12) return Math.max(1, months) + ' mo ago';
    return Math.floor(days / 365) + ' yr ago';
  }

  var FILTERS = [['all', 'All'], ['unread', 'Unread'], ['caught', 'Caught up'], ['hiatus', 'Hiatus'], ['completed', 'Completed']];
  function matches(v, f) {
    if (f === 'unread') return v.unread > 0;
    if (f === 'caught') return v.latest !== null && v.unread === 0;
    if (f === 'hiatus' || f === 'completed') return v.state === f;
    return true;
  }

  function render() {
    var all = items.map(function (item) {
      return { item: item, v: Logic.view(item, data.series[item.id], today()) };
    });
    var nav = $('#filters');
    nav.textContent = '';
    FILTERS.forEach(function (f) {
      var count = all.filter(function (x) { return matches(x.v, f[0]); }).length;
      var b = el('button', filter === f[0] ? 'on' : '', f[1] + ' ' + count);
      b.onclick = function () { filter = f[0]; render(); };
      nav.appendChild(b);
    });
    var q = $('#search').value.trim().toLowerCase(), sort = $('#sort').value;
    var shown = all.filter(function (x) {
      return matches(x.v, filter) && x.item.title.toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) {
      if (sort === 'behind' && a.v.unread !== b.v.unread) return b.v.unread - a.v.unread;
      if (sort === 'recent' && a.v.date !== b.v.date) return (b.v.date || '').localeCompare(a.v.date || '');
      return a.item.title.localeCompare(b.item.title);
    });
    var grid = $('#grid');
    grid.textContent = '';
    shown.forEach(function (x) { grid.appendChild(card(x.item, x.v)); });
    if (!shown.length) grid.appendChild(el('p', 'empty', 'Nothing here.'));
  }

  function card(item, v) {
    var box = el('article');
    var cover = el('button', 'cover');
    cover.setAttribute('aria-label', 'Edit ' + item.title);
    cover.onclick = function () { open(item); };
    cover.appendChild(el('span', 'initial', item.title.charAt(0)));
    if (v.cover) {
      var img = el('img');
      img.src = v.cover; img.alt = ''; img.loading = 'lazy';
      img.onerror = function () { img.remove(); };
      cover.appendChild(img);
    }
    if (v.state === 'hiatus') cover.appendChild(el('span', 'pill hiatus', '⏸ Hiatus'));
    if (v.state === 'completed') cover.appendChild(el('span', 'pill done', '✓ Completed'));
    if (v.unread) cover.appendChild(el('span', 'pill new', v.unread + ' unread'));
    box.appendChild(cover);
    box.appendChild(el('h2', '', item.title));
    box.appendChild(el('p', 'count', 'Ch ' + item.read + ' / ' + (v.latest === null ? '?' : v.latest)));
    var when = v.date ? 'Latest ' + ago(v.date) : v.pending ? 'Waiting for next update' : 'Release date unknown';
    var p = el('p', 'when', v.mismatch ? 'Check the match or numbering' : when);
    if (v.date) p.title = v.date;
    box.appendChild(p);
    var plus = el('button', 'plus', '+1 read');
    plus.onclick = function () {
      item.read = Math.floor(Number(item.read)) + 1;
      persist('save', { item: item });
    };
    box.appendChild(plus);
    return box;
  }

  function open(item) {
    editing = item;
    var form = $('#editor form'), info = item ? data.series[item.id] || {} : {};
    form.reset();
    $('#editorHead').textContent = item ? 'Edit' : 'Add a title';
    $('#remove').hidden = !item;
    var sel = form.elements.match;
    sel.textContent = '';
    sel.appendChild(new Option(info.name ? 'Keep: ' + info.name : 'Automatic', ''));
    (info.candidates || []).forEach(function (c) {
      sel.appendChild(new Option([c.title, c.type, c.year].filter(Boolean).join(' · '), c.muId));
    });
    if (item) {
      form.elements.title.value = item.title;
      form.elements.read.value = item.read;
      form.elements.latest.value = item.latest == null ? '' : item.latest;
      form.elements.date.value = item.date || '';
    }
    var links = $('#links');
    links.textContent = '';
    [['MangaUpdates', info.url], ['MangaDex', info.mdUrl]].forEach(function (l) {
      if (!l[1]) return;
      var a = el('a', '', 'Open on ' + l[0]);
      a.href = l[1]; a.target = '_blank'; a.rel = 'noopener';
      links.appendChild(a);
    });
    $('#editor').returnValue = '';
    $('#editor').showModal();
  }

  $('#editor').addEventListener('close', function () {
    if (this.returnValue !== 'save') return;
    var f = this.querySelector('form').elements;
    var title = f.title.value.trim();
    if (!title) return;
    var item = editing || {
      id: (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'title') + '-' + Date.now().toString(36)
    };
    if (editing && editing.title !== title) { delete item.muId; delete item.alt; }
    item.title = title;
    item.read = Number(f.read.value);
    var linked = Logic.idFromLink(f.link.value), chosen = linked || f.match.value;
    if (chosen) item.muId = chosen;
    item.latest = f.latest.value === '' ? '' : Number(f.latest.value);
    item.date = f.date.value;
    if (!editing) items.push(item);
    persist('save', { item: item });
    if (f.link.value && !linked) note('That link was not a MangaUpdates series page.');
  });
  $('#remove').onclick = function () {
    if (!editing || !confirm('Delete "' + editing.title + '"?')) return;
    $('#editor').close('cancel');
    items = items.filter(function (i) { return i !== editing; });
    persist('delete', { id: editing.id });
  };
  $('#add').onclick = function () { open(null); };
  $('#search').oninput = render;
  $('#sort').onchange = function () { store('sort', this.value); render(); };
  if (store('sort')) $('#sort').value = store('sort');
  if (API) {
    $('#sync').hidden = false;
    $('#sync').onclick = function () {
      var key = prompt('Passphrase (the APP_KEY you set in Apps Script)', store('key') || '');
      if (key === null) return;
      store('key', key.trim());
      if (key.trim()) pull(); else note('Sync is off on this device.');
    };
  }
  load();
})();
