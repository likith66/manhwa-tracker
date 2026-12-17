(function () {
  var API = (window.MANHWA_CONFIG || {}).apiUrl;
  var STALE_MS = 6 * 3600000, POLL_MS = 15000, GIVE_UP_MS = 10 * 60000;
  var $ = function (s) { return document.querySelector(s); };
  var items = [], demo = true, tab = null, editing = null, checking = 0, saving = Promise.resolve();
  var quips = null, quipTimer;
  var VIEWS = { wall: '#000000', cards: '#101014', list: '#000000' }, layout = 'wall', page = 'library', dayShown = 0;

  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem('manhwa.' + key));
      localStorage.setItem('manhwa.' + key, JSON.stringify(value));
    } catch (e) { return null; }
  }
  // Only for things that went wrong: a short pop-up at the bottom, never a line on the page.
  function note(text) {
    if (!text) return;
    var toast = $('#toast');
    toast.querySelector('span').textContent = text;
    toast.querySelector('button').hidden = true;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 6000);
  }
  function busy(on) { $('#gear').classList.toggle('busy', on); }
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
    $('#import').hidden = $('#lock').hidden = demo;
    $('#check').hidden = true;
    $('#key').hidden = !demo;
    if (demo) {
      items = JSON.parse(JSON.stringify(window.MANHWA_DEMO));
      render();
      return;
    }
    items = store('cache') || [];
    render();
    busy(false);
    // Only offer "Check now" when the script is able to start a fetch.
    fetch(API).then(function (r) { return r.json(); })
      .then(function (r) { $('#check').hidden = demo || !r.canStartFetch; })
      .catch(function () {});
    if (!items.length) showLoading('Opening your sheet…');
    api('list').then(function (r) {
      if (r.version !== 3) throw new Error('Update Code.gs in Apps Script and deploy a new version.');
      hideLoading();
      items = r.items;
      cache();
      render();
      check(false);
    }).catch(function (e) {
      hideLoading();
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
    function stop(text) { checking = 0; busy(false); hideLoading(); note(text); }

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
          return stop(); // anything that failed is tried again next time
        }
        if (Date.now() - run > GIVE_UP_MS) return stop('Still not finished. Look at the Actions tab on GitHub.');
        progress(due.length - left, due.length);
        setTimeout(poll, POLL_MS);
      }).catch(function (e) { stop('Stopped checking: ' + e.message); });
    }

    busy(true);
    saving.then(function () { return api('refresh', { all: !!everything }); }).then(function (r) {
      if (!r.started) return stop();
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

  function sticker(words, name) {
    var box = el('div', 'nothing');
    var img = el('img');
    img.alt = '';
    img.onerror = function () { img.onerror = null; img.src = 'stickers/empty.gif'; }; // no GIF of its own
    img.src = 'stickers/empty-' + name + '.gif';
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

  var TABS = [['unread', 'Updates'], ['caught', 'Caught up'], ['hiatus', 'Hiatus'], ['finished', 'Finished'], ['all', 'All']];
  function inTab(v, t) {
    if (t === 'unread') return v.unread > 0; // a break doesn't hide what you haven't read
    if (t === 'caught') return v.unread === 0 && v.state !== 'hiatus' && !v.finished;
    if (t === 'finished') return v.finished;
    if (t === 'hiatus') return v.state === 'hiatus';
    return true;
  }

  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function renderWeek() {
    var box = $('#week');
    box.textContent = '';
    var week = Logic.schedule(items, today());
    var picker = el('nav', 'days');
    picker.setAttribute('aria-label', 'Day');
    week.forEach(function (d, n) {
      var b = el('button');
      b.type = 'button';
      b.appendChild(el('span', '', n ? DAYS[d.day].slice(0, 3) : 'Today'));
      b.appendChild(el('b', '', String(d.entries.length)));
      b.setAttribute('aria-pressed', String(n === dayShown));
      b.setAttribute('aria-label', DAYS[d.day] + ', ' + d.entries.length + ' expected');
      b.onclick = function () { dayShown = n; renderWeek(); };
      picker.appendChild(b);
    });
    box.appendChild(picker);
    var d = week[dayShown];
    box.appendChild(el('h2', '', (dayShown === 0 ? 'Today, ' : dayShown === 1 ? 'Tomorrow, ' : '') + DAYS[d.day]));
    d.entries.forEach(function (x) {
      var row = opener('due', x.item);
      row.appendChild(cover(x.item, x.v));
      var text = el('span', 'text');
      text.appendChild(el('strong', '', x.item.title));
      var chips = el('span', 'chips');
      chips.appendChild(el('span', 'chip', 'Ch ' + x.v.latest));
      chips.appendChild(el('span', 'chip', ago(x.v.date)));
      if (x.v.unread) chips.appendChild(el('span', 'chip hot', x.v.unread + ' new'));
      text.appendChild(chips);
      row.appendChild(text);
      box.appendChild(row);
    });
    if (!d.entries.length) box.appendChild(sticker('Nothing here. No releases expected ' + (dayShown ? 'on ' + DAYS[d.day] : 'today') + '.', 'schedule'));
  }

  function render() {
    var library = page === 'library';
    $('#tabs').hidden = $('#search').hidden = $('#list').hidden = $('#views').hidden = !library;
    $('#week').hidden = library;
    if (!library) return renderWeek();
    var all = items.map(function (item) { return { item: item, v: Logic.view(item, today()) }; })
      .sort(function (a, b) {
        return (b.v.date || '').localeCompare(a.v.date || '') || a.item.title.localeCompare(b.item.title);
      });
    if (!tab && all.length) tab = all.some(function (x) { return inTab(x.v, 'unread'); }) ? 'unread' : 'all';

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
    if (layout === 'list') {
      groups(shown).forEach(function (g) {
        list.appendChild(el('h3', '', g[0]));
        g[1].forEach(function (x) { list.appendChild(listRow(x.item, x.v)); });
      });
    } else {
      shown.forEach(function (x) { list.appendChild((layout === 'cards' ? card : poster)(x.item, x.v)); });
    }
    if (!shown.length) list.appendChild(sticker(q ? 'Nothing here by that name.' : EMPTY[tab || 'all'], q ? 'search' : tab === 'unread' ? 'updates' : tab || 'all'));
  }

  function groups(shown) {
    var out = [['Updated this week', []], ['More to read', []], ['Caught up', []], ['On hiatus', []], ['Finished', []]];
    shown.forEach(function (x) {
      var n = x.v.finished ? 4 : x.v.unread ? (x.v.date && daysSince(x.v.date) <= 7 ? 0 : 1) : x.v.state === 'hiatus' ? 3 : 2;
      out[n][1].push(x);
    });
    return out.filter(function (g) { return g[1].length; });
  }

  // Anything that needs a word beyond the numbers.
  function problem(v) {
    if (v.unmatched) return 'No match, tap to fix';
    if (v.ahead) return 'You’re ahead of the source';
    if (v.latest === null) return demo ? 'Sample title' : 'Waiting to be checked';
    return '';
  }
  function chapters(item, v) { return 'Ch ' + item.read + ' / ' + (v.latest === null ? '?' : v.latest); }
  function status(v, short) {
    if (v.state === 'hiatus') return el('span', 'pill hiatus', 'Hiatus');
    if (v.state === 'completed') return el('span', 'pill done', short ? 'Done' : 'Completed');
    return null;
  }
  function opener(cls, item) {
    var b = el('button', cls);
    b.type = 'button';
    b.onclick = function () { open(item); };
    return b;
  }
  function nextChapter(item) { return Math.floor(Number(item.read)) + 1; }

  // Wall: covers edge to edge.
  function poster(item, v) {
    var b = opener('poster', item);
    var c = cover(item, v);
    var pill = status(v, true);
    if (pill) c.appendChild(pill);
    if (v.unread) c.appendChild(el('span', 'badge', String(v.unread)));
    var shade = el('span', 'shade');
    shade.appendChild(el('strong', '', item.title));
    shade.appendChild(el('small', '', problem(v) || chapters(item, v)));
    c.appendChild(shade);
    b.appendChild(c);
    return b;
  }

  // Cards: a few large entries with a button to mark the next chapter.
  function card(item, v) {
    var box = el('article', 'card');
    if (v.cover) {
      var back = el('img', 'backdrop');
      back.alt = ''; back.loading = 'lazy'; back.referrerPolicy = 'no-referrer'; back.src = v.cover;
      box.appendChild(back);
    }
    var art = opener('art', item);
    art.setAttribute('aria-label', 'Edit ' + item.title);
    art.appendChild(cover(item, v));
    box.appendChild(art);
    var text = el('div', 'text');
    var title = opener('title', item);
    title.textContent = item.title;
    text.appendChild(title);
    text.appendChild(el('p', '', problem(v) || chapters(item, v)));
    var chips = el('div', 'chips');
    if (v.latest !== null) chips.appendChild(el('span', v.unread ? 'chip hot' : 'chip ok', v.unread ? v.unread + ' new' : 'Caught up'));
    if (v.date) chips.appendChild(el('span', 'chip', ago(v.date)));
    var pill = status(v);
    if (pill) chips.appendChild(pill);
    text.appendChild(chips);
    if (v.unread || v.latest === null) {
      var mark = el('button', 'mark', 'Mark chapter ' + nextChapter(item) + ' read');
      mark.onclick = function () { setRead(item, nextChapter(item)); };
      text.appendChild(mark);
    }
    box.appendChild(text);
    return box;
  }

  // List: compact rows, grouped by what happened recently.
  function listRow(item, v) {
    var box = el('article', 'row');
    var main = opener('main', item);
    main.appendChild(cover(item, v));
    var text = el('span', 'text');
    text.appendChild(el('strong', '', item.title));
    text.appendChild(el('span', 'soft', problem(v) || 'Chapter ' + item.read + ' of ' + v.latest));
    main.appendChild(text);
    if (v.unread) main.appendChild(el('span', 'new', v.unread + ' new'));
    box.appendChild(main);
    if (v.unread) {
      var plus = el('button', 'plus', '+1');
      plus.setAttribute('aria-label', 'Mark chapter ' + nextChapter(item) + ' of ' + item.title + ' read');
      plus.onclick = function () { setRead(item, nextChapter(item)); };
      box.appendChild(plus);
    }
    return box;
  }

  var toastTimer;
  function setRead(item, read) {
    var before = item.read;
    item.read = read;
    send('save', { item: item });
    var toast = $('#toast');
    toast.querySelector('span').textContent = item.title + ': chapter ' + read + ' read';
    toast.querySelector('button').hidden = false;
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
    // Chips under the title: how far along, and the state.
    var chips = $('#state');
    chips.textContent = '';
    if (item) {
      chips.appendChild(el('span', 'chip', 'Ch ' + item.read + ' / ' + (v.latest === null ? '?' : v.latest)));
      if (v.unread) chips.appendChild(el('span', 'chip hot', v.unread + ' new'));
      var s = status(v);
      if (s) chips.appendChild(s);
    }
    // A saved series is renamed under "Fix"; a new one asks for its title first.
    var titleField = form.querySelector('.titleField');
    if (item) $('#rename').appendChild(titleField); else $('#art').after(titleField);
    asking(false);
    $('#fix').hidden = true;
    $('#edit').setAttribute('aria-expanded', 'false');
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
    var quick = $('#quick');
    quick.hidden = !item || !(v.unread || v.latest === null);
    if (item) quick.textContent = 'Mark chapter ' + nextChapter(item) + ' read';
    quick.onclick = function () { $('#editor').close('cancel'); setRead(item, nextChapter(item)); };
    var all = $('#all');
    all.hidden = v.latest === null || !item || item.read >= v.latest;
    all.textContent = 'I’ve read up to chapter ' + v.latest;
    all.onclick = function () { f.read.value = v.latest; };
    var links = $('#links');
    links.textContent = '';
    [['MangaUpdates', info.url], ['MangaDex', info.mdUrl]].forEach(function (l) {
      if (!l[1] || l[1].indexOf('https://') !== 0) return;
      var a = el('a', '', l[0]);
      a.setAttribute('aria-label', 'View on ' + l[0]);
      a.href = l[1]; a.target = '_blank'; a.rel = 'noopener';
      links.appendChild(a);
    });
    $('#editor').returnValue = '';
    var sheet = $('#editor');
    sheet.classList.remove('closing');
    if (!sheet.open) sheet.showModal();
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

  // The two sheets slide down before they close.
  var nativeClose = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.close = function (value) {
    var d = this;
    var sheet = d.id === 'editor' || d.id === 'importer';
    if (!d.open || !sheet || d.classList.contains('closing') || matchMedia('(prefers-reduced-motion: reduce)').matches) return nativeClose.call(d, value);
    d.classList.add('closing');
    setTimeout(function () {
      if (!d.classList.contains('closing')) return; // reopened in the meantime
      d.classList.remove('closing');
      nativeClose.call(d, value);
    }, 180);
  };

  // Tap outside the sheet, or the ×, to close.
  Array.prototype.forEach.call(document.querySelectorAll('dialog'), function (d) {
    d.addEventListener('click', function (e) {
      var r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close('cancel');
    });
  });
  $('#edit').onclick = function () {
    var box = $('#fix');
    box.hidden = !box.hidden;
    this.setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  $('#importClose').onclick = function () { $('#importer').close('cancel'); };
  $('#close').onclick = function () { $('#editor').close('cancel'); };

  // Delete asks once inside the popup, then offers Undo.
  function asking(on) {
    $('#editor .actions').classList.toggle('sure', on);
    $('#keep').hidden = $('#sure').hidden = !on;
  }
  $('#remove').onclick = function () { if (editing) asking(true); };
  $('#keep').onclick = function () { asking(false); };
  // The sheet is only told after the Undo window, so Undo never has to rebuild a row.
  var pending = null;
  function flushDelete() {
    if (!pending) return;
    clearTimeout(pending.timer);
    var id = pending.item.id;
    pending = null;
    send('delete', { id: id });
  }
  // Leaving the page counts as "yes, delete".
  function leaving() {
    if (!pending || demo || !navigator.sendBeacon) return;
    clearTimeout(pending.timer);
    navigator.sendBeacon(API, JSON.stringify({ key: store('key'), action: 'delete', id: pending.item.id }));
    pending = null;
  }
  window.addEventListener('pagehide', leaving);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') leaving(); });

  $('#sure').onclick = function () {
    var gone = editing, at = items.indexOf(gone);
    if (!gone) return;
    flushDelete(); // a delete still waiting is final once another begins
    $('#editor').close('cancel');
    items = items.filter(function (i) { return i !== gone; });
    cache();
    render();
    pending = { item: gone, timer: setTimeout(flushDelete, 7000) };
    var toast = $('#toast');
    toast.querySelector('span').textContent = gone.title + ' deleted';
    toast.querySelector('button').hidden = false;
    toast.querySelector('button').onclick = function () {
      if (!pending || pending.item !== gone) return;
      clearTimeout(pending.timer);
      pending = null;
      toast.hidden = true;
      items.splice(Math.min(at, items.length), 0, gone);
      cache();
      render();
    };
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 7000);
  };

  $('#import').onclick = function () {
    var d = $('#importer');
    d.querySelector('form').reset();
    d.returnValue = '';
    d.classList.remove('closing');
    if (!d.open) d.showModal();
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
  $('#check').onclick = function () {
    showLoading('Looking for new chapters…');
    $('#background').hidden = false; // the fetch takes minutes, so never trap anyone here
    check(true);
  };
  $('#search').oninput = render;

  /* ---------- library and schedule ---------- */

  function turnPage() {
    page = page === 'library' ? 'schedule' : 'library';
    var name = page === 'library' ? 'Library' : 'Schedule';
    $('#title span').textContent = name;
    $('#title').setAttribute('aria-label', name + '. Swipe or press to switch page.');
    document.body.dataset.page = page;
    dayShown = 0; // the schedule always opens on today
    showMenu(false);
    render();
    window.scrollTo(0, 0);
  }
  // Swipe the title either way to switch; a tap or Enter does the same.
  var startX = null, swiped = false;
  $('#title').addEventListener('pointerdown', function (e) {
    startX = e.clientX;
    swiped = false;
    this.setPointerCapture(e.pointerId);
  });
  $('#title').addEventListener('pointerup', function (e) {
    if (startX !== null && Math.abs(e.clientX - startX) > 30) { swiped = true; turnPage(); }
    startX = null;
  });
  $('#title').addEventListener('pointercancel', function () { startX = null; });
  $('#title').onclick = function () {
    if (swiped) { swiped = false; return; } // the swipe already turned the page
    turnPage();
  };

  /* ---------- layout switcher ---------- */

  function setLayout(name) {
    layout = VIEWS[name] ? name : 'wall';
    document.body.dataset.view = layout;
    $('meta[name=theme-color]').content = VIEWS[layout];
    Array.prototype.forEach.call(document.querySelectorAll('#viewMenu button'), function (b) {
      var on = b.dataset.view === layout;
      b.setAttribute('aria-checked', String(on));
      if (on) $('#viewToggle').innerHTML = b.querySelector('svg').outerHTML;
    });
  }
  // The circle opens into the three choices, then shrinks back.
  function showMenu(open) {
    $('#views').classList.toggle('open', open);
    $('#viewMenu').hidden = !open;
    $('#viewToggle').hidden = open;
    $('#viewToggle').setAttribute('aria-expanded', String(open));
  }
  $('#viewToggle').onclick = function () {
    showMenu(true);
    $('#viewMenu [aria-checked=true]').focus();
  };
  Array.prototype.forEach.call(document.querySelectorAll('#viewMenu button'), function (b) {
    b.onclick = function () {
      setLayout(b.dataset.view);
      store('view', layout);
      showMenu(false);
      render();
      $('#viewToggle').focus();
    };
  });

  function showSettings(open) {
    $('#menu').hidden = !open;
    $('#gear').setAttribute('aria-expanded', String(open));
  }
  $('#gear').onclick = function () { showSettings($('#menu').hidden); };
  $('#menu').addEventListener('click', function (e) { if (e.target.closest('button, a')) showSettings(false); });

  // Close an open menu when you touch, scroll or tab anywhere else.
  // (iPhones send no click for taps on empty space, so watch the touch itself.)
  var MENUS = [['#views', showMenu], ['#settings', showSettings]];
  function closeOthers(target) {
    MENUS.forEach(function (m) { if (!target || !$(m[0]).contains(target)) m[1](false); });
  }
  document.addEventListener('pointerdown', function (e) { closeOthers(e.target); });
  document.addEventListener('focusin', function (e) { closeOthers(e.target); });
  window.addEventListener('scroll', function () { closeOthers(); }, { passive: true });
  window.addEventListener('blur', function () { closeOthers(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeOthers(); });
  setLayout(store('view'));
  start();
  if (demo) openGate();
})();
