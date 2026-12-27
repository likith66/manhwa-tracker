(function () {
  var API = (window.MANHWA_CONFIG || {}).apiUrl;
  var STALE_MS = 6 * 3600000, POLL_MS = 15000, GIVE_UP_MS = 10 * 60000;
  var $ = function (s) { return document.querySelector(s); };
  var items = [], wishlist = [], wishTabs = [null], wishReady = true, wishGenre = null, wishing = null, demo = true, tab = null, editing = null, checking = 0, saving = Promise.resolve();
  var quips = null, quipTimer;
  var VIEWS = { wall: '#000000', cards: '#101014', list: '#000000' }, layout = 'wall', page = 'library', dayShown = 0;
  var PAGES = [['library', 'Library'], ['schedule', 'Schedule'], ['wishlist', 'Wishlist']];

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
  function cache() { if (!demo) { store('cache', items); store('wcache', wishlist); } }

  /* ---------- data ---------- */

  function start() {
    demo = !(API && store('key'));
    checking = 0;
    $('#import').hidden = $('#lock').hidden = demo;
    $('#check').hidden = true;
    $('#key').hidden = !demo;
    if (demo) {
      items = JSON.parse(JSON.stringify(window.MANHWA_DEMO));
      wishlist = JSON.parse(JSON.stringify(window.MANHWA_WISH_DEMO || []));
      render();
      return;
    }
    items = store('cache') || [];
    wishlist = store('wcache') || [];
    render();
    // Only offer "Check now" when the script is able to start a fetch.
    fetch(API).then(function (r) { return r.json(); })
      .then(function (r) { $('#check').hidden = demo || !r.canStartFetch; })
      .catch(function () {});
    if (!items.length) showLoading('Opening your sheet…');
    api('list').then(function (r) {
      if (!(r.version >= 3)) throw new Error('Update Code.gs in Apps Script and deploy a new version.');
      hideLoading();
      items = r.items;
      wishReady = !!r.wishlist; // the wishlist needs Code.gs version 4
      if (r.wishlist) wishlist = r.wishlist;
      cache();
      render();
      check(false);
    }).catch(function (e) {
      hideLoading();
      note('Could not open your sheet: ' + e.message);
      if (e.message === 'Wrong passphrase') { store('key', ''); store('cache', []); store('wcache', []); start(); openGate(); }
    });
  }

  // A GitHub job does the fetching. Start it, then watch the sheet fill in.
  function check(everything) {
    if (demo || checking) return;
    var before = {};
    items.concat(wishlist).forEach(function (i) {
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
        [[items, r.items], [wishlist, r.wishlist || []]].forEach(function (pair) {
          pair[1].forEach(function (fresh) {
            var item = pair[0].filter(function (i) { return i.id === fresh.id; })[0];
            if (item && item.title === fresh.title && String(item.muId || '') === String(fresh.muId || '')) {
              item.info = fresh.info;
              item.checkedAt = fresh.checkedAt;
            }
          });
        });
        cache();
        render();
        var left = items.concat(wishlist).filter(function (i) { return i.id in before && (i.checkedAt || '') === before[i.id]; }).length;
        if (!left) {
          return stop(); // anything that failed is tried again next time
        }
        if (Date.now() - run > GIVE_UP_MS) return stop('Still not finished. Look at the Actions tab on GitHub.');
        progress(due.length - left, due.length);
        setTimeout(poll, POLL_MS);
      }).catch(function (e) { stop('Stopped checking: ' + e.message); });
    }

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
  var lastDay = null;
  // The red marker is a jelly. Its two edges are springs: the front edge hurries to the new day, the back edge
  // lags behind (so it stretches), and both overshoot and wobble before they settle.
  function jelly(picker, from, to) {
    var mover = picker.querySelector('.mover'), btn = picker.querySelectorAll('button'), target = btn[to];
    if (!target || !target.offsetWidth) return;
    var st = picker._jelly || (picker._jelly = { L: target.offsetLeft, R: target.offsetLeft + target.offsetWidth, vL: 0, vR: 0, raf: 0 });
    st.Lt = target.offsetLeft;
    st.Rt = target.offsetLeft + target.offsetWidth;
    st.w = target.offsetWidth;
    var calm = from === null || from === to || !mover.animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
    function draw() {
      var width = Math.max(st.w * 0.72, st.R - st.L); // never thinner than a squeezed jelly
      var tall = Math.min(1.14, Math.max(0.86, Math.sqrt(st.w / width))); // squeezed sideways, so it swells up and down
      mover.style.left = st.L + 'px';
      mover.style.width = width + 'px';
      mover.style.transform = 'scaleY(' + tall.toFixed(3) + ')';
    }
    if (calm) { cancelAnimationFrame(st.raf); st.raf = 0; st.L = st.Lt; st.R = st.Rt; st.vL = st.vR = 0; draw(); return; }
    var right = st.Lt > st.L || (st.Lt === st.L && st.Rt > st.R);
    // [stiffness, damping]: the leading edge is stiff and quick, the trailing edge soft and slow.
    st.kL = right ? [170, 15] : [380, 21];
    st.kR = right ? [380, 21] : [170, 15];
    if (st.raf) return; // already moving: the springs just pick up the new target
    var last = performance.now();
    (function step(now) {
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      for (var t = 0; t < dt; t += 1 / 240) {
        var h = Math.min(1 / 240, dt - t);
        st.vL += (-st.kL[0] * (st.L - st.Lt) - st.kL[1] * st.vL) * h;
        st.vR += (-st.kR[0] * (st.R - st.Rt) - st.kR[1] * st.vR) * h;
        st.L += st.vL * h;
        st.R += st.vR * h;
      }
      draw();
      var resting = Math.abs(st.L - st.Lt) < 0.05 && Math.abs(st.R - st.Rt) < 0.05 && Math.abs(st.vL) < 0.5 && Math.abs(st.vR) < 0.5;
      if (resting) { st.L = st.Lt; st.R = st.Rt; st.vL = st.vR = 0; st.raf = 0; draw(); return; }
      st.raf = requestAnimationFrame(step);
    })(last);
  }
  window.addEventListener('resize', function () {
    var picker = document.querySelector('#week .days');
    if (picker && page === 'schedule') jelly(picker, null, dayShown);
  });
  function renderWeek() {
    var box = $('#week');
    var week = Logic.schedule(items, today());
    var picker = box.querySelector('.days'), body = box.querySelector('.dayBody');
    var first = !picker;
    if (first) { // built once, so the red marker can slide from day to day
      box.textContent = '';
      picker = el('nav', 'days');
      picker.setAttribute('aria-label', 'Day');
      picker.appendChild(el('span', 'mover'));
      week.forEach(function (d, n) {
        var b = el('button');
        b.type = 'button';
        b.appendChild(el('b', ''));
        b.onclick = function () { dayShown = n; renderWeek(); };
        picker.appendChild(b);
      });
      body = el('div', 'dayBody');
      box.appendChild(picker);
      box.appendChild(body);
    }
    jelly(picker, first ? null : lastDay, dayShown);
    Array.prototype.forEach.call(picker.querySelectorAll('button'), function (b, n) {
      var d = week[n];
      b.firstChild.textContent = n ? DAYS[d.day].slice(0, 3) : 'Today';
      b.lastChild.textContent = String(d.entries.length);
      b.setAttribute('aria-pressed', String(n === dayShown));
      b.setAttribute('aria-label', DAYS[d.day] + ', ' + d.entries.length + ' expected');
    });
    body.textContent = '';
    var d = week[dayShown];
    body.appendChild(el('h2', '', (dayShown === 0 ? 'Today, ' : dayShown === 1 ? 'Tomorrow, ' : '') + DAYS[d.day]));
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
      body.appendChild(row);
    });
    if (!d.entries.length) body.appendChild(sticker('Nothing here. No releases expected ' + (dayShown ? 'on ' + DAYS[d.day] : 'today') + '.', 'schedule'));
    // The list eases in from the side the marker is heading to.
    if (!first && lastDay !== null && lastDay !== dayShown) slideIn(body, dayShown > lastDay ? 1 : -1);
    lastDay = dayShown;
  }
  // The header stays put; the schedule's day picker parks right under it.
  (function () {
    var top = $('#top');
    function measure() { document.documentElement.style.setProperty('--top', top.offsetHeight + 'px'); }
    measure();
    if (window.ResizeObserver) new ResizeObserver(measure).observe(top);
    window.addEventListener('resize', measure);
  })();

  // A short fade with a small nudge, so the page itself never shifts.
  function slideIn(node, step, still) {
    if (!node.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    node.animate([{ opacity: 0, transform: still ? 'none' : 'translateX(' + step * 14 + 'px)' }, { opacity: 1, transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }

  // Tab buttons stay in place between renders, so only the pill and the count change.
  function setTabs(nav, defs) {
    var btns = Array.prototype.slice.call(nav.querySelectorAll('button'));
    var same = btns.length === defs.length && btns.every(function (b, i) { return b.dataset.l === defs[i].label && b.dataset.page === page; });
    if (!same) {
      nav.textContent = '';
      btns = defs.map(function (d) {
        var b = el('button', '', d.label);
        b.dataset.l = d.label; b.dataset.page = page;
        nav.appendChild(b);
        return b;
      });
    }
    defs.forEach(function (d, i) {
      var b = btns[i];
      b.setAttribute('aria-pressed', String(d.on));
      b.onclick = d.go;
    });
    nav.classList.toggle('many', defs.length > 6);
    slidePill(nav, !same);
  }

  // One red pill that eases toward the chosen tab, and follows it while the tab's width changes.
  var pill = null, pillX = 0, pillW = 0, pillHold = null, pillUntil = 0, pillBusy = false, pillNav = null;
  function slidePill(nav, snap) {
    if (!pill) { pill = el('i', 'pillbg'); pill.setAttribute('aria-hidden', 'true'); }
    pillNav = nav;
    if (pill.parentNode !== nav) nav.insertBefore(pill, nav.firstChild);
    var on = nav.querySelector('[aria-pressed=true]');
    pill.style.opacity = on ? 1 : 0;
    if (!on) return;
    if (snap || pill.dataset.page !== page || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pillX = on.offsetLeft; pillW = on.offsetWidth; paintPill();
    }
    pill.dataset.page = page;
    followPill();
  }
  function paintPill() {
    pill.style.width = pillW + 'px';
    pill.style.transform = 'translateX(' + pillX + 'px)';
  }
  function followPill() {
    pillUntil = Date.now() + 450;
    if (pillBusy) return;
    pillBusy = true;
    (function tick() {
      var go = pillHold || (pillNav && pillNav.querySelector('[aria-pressed=true]'));
      if (!go || drag && !drag.settling) { pillBusy = false; return; }
      var dx = go.offsetLeft - pillX, dw = go.offsetWidth - pillW;
      pillX += dx * 0.24; pillW += dw * 0.24;
      if (Math.abs(dx) < 0.4 && Math.abs(dw) < 0.4) { pillX = go.offsetLeft; pillW = go.offsetWidth; }
      paintPill();
      if (Date.now() < pillUntil || Math.abs(dx) >= 0.4 || Math.abs(dw) >= 0.4) requestAnimationFrame(tick); else pillBusy = false;
    })();
  }

  function libAll() {
    return items.map(function (item) { return { item: item, v: Logic.view(item, today()) }; })
      .sort(function (a, b) {
        return (b.v.date || '').localeCompare(a.v.date || '') || a.item.title.localeCompare(b.item.title);
      });
  }

  // Switching to a shorter tab must not shrink the page: the browser would clamp the scroll
  // position and slide its address bar and everything fixed on screen. So the page keeps the
  // tallest height seen while the same view is open.
  var keepKey = '', keepH = 0;
  function keepHeight() {
    var key = [page, page === 'wishlist' ? wishLayout : layout, $('#search').value, items.length, wishlist.length].join('|');
    if (key !== keepKey) { keepKey = key; keepH = 0; document.body.style.minHeight = ''; }
    keepH = Math.max(keepH, document.documentElement.scrollHeight);
    document.body.style.minHeight = keepH + 'px';
  }

  function render() {
    keepHeight();
    var library = page === 'library';
    $('#list').hidden = !library;
    $('#views').hidden = page === 'schedule';
    applyLayout();
    showLast();
    $('#tabs').hidden = $('#find').hidden = page === 'schedule';
    if (page === 'schedule' && !$('#finder').hidden) searchBox(false);
    $('#week').hidden = page !== 'schedule';
    $('#wishes').hidden = page !== 'wishlist';
    $('#search').placeholder = library ? 'Search your titles' : 'Search titles or genres';
    if (page === 'schedule') return renderWeek();
    if (page === 'wishlist') return renderWish();
    var all = libAll();
    if (!tab && all.length) tab = all.some(function (x) { return inTab(x.v, 'unread'); }) ? 'unread' : 'all';

    var nav = $('#tabs');
    setTabs(nav, TABS.map(function (t) {
      return { label: t[1], on: tab === t[0], go: function () { tab = t[0]; render(); },
        count: String(all.filter(function (x) { return inTab(x.v, t[0]); }).length) };
    }));
    fillLibrary($('#list'), tab || 'all', all);
  }

  // Fill a container with one tab's titles (also used for the page that slides in beside a swipe).
  function fillLibrary(list, t, all) {
    var q = $('#search').value.trim().toLowerCase();
    var shown = all.filter(function (x) {
      return q ? x.item.title.toLowerCase().indexOf(q) !== -1 : inTab(x.v, t); // search looks everywhere
    });
    list.textContent = '';
    if (layout === 'list') {
      groups(shown).forEach(function (g) {
        list.appendChild(el('h3', '', g[0]));
        g[1].forEach(function (x) { list.appendChild(listRow(x.item, x.v)); });
      });
    } else {
      shown.forEach(function (x) { list.appendChild((layout === 'cards' ? card : poster)(x.item, x.v)); });
    }
    if (!shown.length) list.appendChild(sticker(q ? 'Nothing here by that name.' : EMPTY[t], q ? 'search' : t === 'unread' ? 'updates' : t));
  }

  /* ---------- wishlist ---------- */

  function wishAbout(item) { return item.info || {}; }
  function wishChips(info, full) {
    var chips = el('span', 'chips');
    if (info.rating) chips.appendChild(el('span', 'chip rate', 'Rated ' + info.rating));
    if (info.type) chips.appendChild(el('span', 'chip', info.type));
    if (info.year) chips.appendChild(el('span', 'chip', String(info.year)));
    if (info.latest) chips.appendChild(el('span', 'chip', info.latest + ' chapters'));
    if (info.completed) chips.appendChild(el('span', 'pill done', 'Completed'));
    else if (info.onHiatus) chips.appendChild(el('span', 'pill hiatus', 'Hiatus'));
    return chips;
  }
  function wishRow(item) {
    var info = wishAbout(item);
    var b = el('button', 'wish');
    b.type = 'button';
    b.onclick = function () { openWish(item); };
    b.appendChild(cover(item, { cover: info.cover }));
    var text = el('span', 'text');
    text.appendChild(el('strong', '', item.title));
    if (info.muId === null) text.appendChild(el('span', 'blurb', 'No match found. Tap to fix.'));
    else if (!item.checkedAt) text.appendChild(el('span', 'blurb', demo ? '' : 'Details arrive with the next check.'));
    else {
      text.appendChild(wishChips(info));
      var tags = el('span', 'chips');
      (info.genres || []).slice(0, 3).forEach(function (g) { tags.appendChild(el('span', 'tag', g)); });
      if (tags.children.length) text.appendChild(tags);
      if (info.description) text.appendChild(el('span', 'blurb', info.description));
    }
    b.appendChild(text);
    return b;
  }
  function wishPoster(item) {
    var info = wishAbout(item);
    var b = el('button', 'poster');
    b.type = 'button';
    b.onclick = function () { openWish(item); };
    var c = cover(item, { cover: info.cover });
    var pill = wishChips(info).firstChild;
    if (pill) { pill.classList.add('pill'); c.appendChild(pill); }
    var shade = el('span', 'shade');
    shade.appendChild(el('strong', '', item.title));
    c.appendChild(shade);
    b.appendChild(c);
    return b;
  }
  function renderWish() {
    var box = $('#wishes');
    box.textContent = '';
    var all = wishlist.slice().reverse(); // newest first
    var counts = {};
    all.forEach(function (i) { (wishAbout(i).genres || []).forEach(function (g) { counts[g] = (counts[g] || 0) + 1; }); });
    var genres = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); }).slice(0, 14);
    if (wishGenre && !counts[wishGenre]) wishGenre = null;
    wishTabs = [null].concat(genres);
    var nav = $('#tabs');
    nav.hidden = !genres.length;
    setTabs(nav, [null].concat(genres).map(function (g) {
      return { label: g || 'All', on: wishGenre === g, go: function () { wishGenre = g; render(); },
        count: String(g ? counts[g] : all.length) };
    }));
    fillWish(box, wishGenre, all);
  }
  function fillWish(box, genre, all) {
    box.textContent = '';
    var q = $('#search').value.trim().toLowerCase();
    var shown = all.filter(function (i) {
      var info = wishAbout(i), hay = [i.title].concat(info.genres || [], info.tags || []).join(' ').toLowerCase();
      return (!genre || (info.genres || []).indexOf(genre) !== -1) && (!q || hay.indexOf(q) !== -1);
    });
    shown.forEach(function (i) { box.appendChild(wishLayout === 'wall' ? wishPoster(i) : wishRow(i)); });
    if (!shown.length) {
      var words = !wishReady && !demo ? 'Update Code.gs in Apps Script to use the wishlist.'
        : q || genre ? 'Nothing here that matches.' : 'Nothing here. Add a title you want to read!';
      box.appendChild(sticker(words, q || genre ? 'search' : 'wishlist'));
    }
  }

  function openWish(item) {
    wishing = item;
    var form = $('#wish form'), f = form.elements, info = item ? wishAbout(item) : {};
    form.reset();
    $('#wArt h2').textContent = item ? item.title : 'Add to wishlist';
    var img = $('#wArt img');
    img.hidden = !info.cover;
    if (info.cover) img.src = info.cover; else img.removeAttribute('src');
    var chips = $('#wChips');
    chips.textContent = '';
    if (item) Array.prototype.slice.call(wishChips(info).children).forEach(function (c) { chips.appendChild(c); });
    var tags = $('#wTags');
    tags.textContent = '';
    (info.genres || []).forEach(function (g) { tags.appendChild(el('span', 'tag', g)); });
    (info.tags || []).forEach(function (g) { tags.appendChild(el('span', 'tag dim', g)); });
    $('#wSynopsis').textContent = info.description || (item && info.muId === null ? 'No match found. Tap the pencil to fix it.' : item && !demo ? 'The synopsis arrives with the next check.' : '');
    $('#wMeta').textContent = [info.authors && info.authors.length ? 'By ' + info.authors.join(', ') : '',
      info.rating && info.votes ? info.rating + ' from ' + Number(info.votes).toLocaleString() + ' votes' : ''].filter(Boolean).join(' · ');
    var links = $('#wLinks');
    links.textContent = '';
    [['MangaUpdates', info.url], ['MangaDex', info.mdUrl]].forEach(function (l) {
      if (!l[1] || l[1].indexOf('https://') !== 0) return;
      var a = el('a', '', l[0]);
      a.href = l[1]; a.target = '_blank'; a.rel = 'noopener';
      links.appendChild(a);
    });
    f.match.textContent = '';
    f.match.appendChild(new Option(info.name ? 'Keep: ' + info.name : 'Automatic', ''));
    (info.candidates || []).forEach(function (c) {
      f.match.appendChild(new Option([c.title, c.type, c.year].filter(Boolean).join(', '), c.muId));
    });
    if (item) f.title.value = item.title;
    wishMode(item ? 'view' : 'new');
    var sheet = $('#wish');
    sheet.classList.remove('closing');
    if (!sheet.open) sheet.showModal();
    if (!item) f.title.focus();
  }
  // view: read about it, then start it. fix and new: change the title or match, then save.
  var wMode = 'view';
  function wishMode(mode) {
    wMode = mode;
    var editing = mode !== 'view';
    $('#wFix').hidden = !editing;
    $('#wish .titleField').hidden = false;
    $('#wRemove').hidden = !wishing;
    $('#wEdit').hidden = !wishing;
    $('#wEdit').setAttribute('aria-expanded', String(mode === 'fix'));
    $('#wMain').textContent = editing ? 'Save' : 'Start reading';
    ['#wTags', '#wSynopsis', '#wMeta', '#wLinks'].forEach(function (id) { $(id).hidden = editing && mode === 'new'; });
    $('#wish .actions').classList.remove('sure');
    $('#wKeep').hidden = $('#wSure').hidden = true;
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
    var sheet = d.id === 'editor' || d.id === 'importer' || d.id === 'wish';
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

  /* ---------- wishlist popup ---------- */

  $('#wishClose').onclick = function () { $('#wish').close('cancel'); };
  $('#wEdit').onclick = function () { wishMode(wMode === 'fix' ? 'view' : 'fix'); if (wMode === 'fix') $('#wFix').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  $('#wRemove').onclick = function () {
    $('#wish .actions').classList.add('sure');
    $('#wKeep').hidden = $('#wSure').hidden = false;
  };
  $('#wKeep').onclick = function () { wishMode(wMode); };
  $('#wMain').onclick = function () {
    var f = $('#wish form').elements;
    if (wMode === 'view') { // start reading: it moves to the library with nothing read
      var item = wishing;
      if (!item) return;
      $('#wish').close('cancel');
      wishlist = wishlist.filter(function (i) { return i !== item; });
      items.push({ id: item.id, title: item.title, muId: item.muId, read: 0, info: item.info, checkedAt: item.checkedAt });
      send('promote', { id: item.id });
      note(item.title + ' is in your library now.');
      return;
    }
    var title = f.title.value.trim();
    if (!title) { f.title.focus(); return; }
    var entry = wishing || { id: Logic.slug(title) + '-' + Date.now().toString(36) };
    var renamed = wishing && wishing.title !== title;
    if (renamed) { delete entry.muId; delete entry.info; }
    var linked = Logic.idFromLink(f.link.value), chosen = linked || f.match.value;
    var relook = !wishing || renamed || (chosen && chosen !== String(entry.muId || ''));
    entry.title = title;
    if (chosen) entry.muId = chosen;
    if (relook) delete entry.checkedAt;
    if (!wishing) wishlist.push(entry);
    $('#wish').close('cancel');
    var saved = send('wsave', { item: entry });
    if (relook && saved) saved.then(function () { check(false); });
    if (f.link.value && !linked) note('That link was not a MangaUpdates series page.');
  };
  $('#wSure').onclick = function () {
    var gone = wishing, at = wishlist.indexOf(gone);
    if (!gone) return;
    flushDelete();
    $('#wish').close('cancel');
    wishlist = wishlist.filter(function (i) { return i !== gone; });
    cache();
    render();
    pending = { item: gone, kind: 'wish', timer: setTimeout(flushDelete, 7000) };
    var toast = $('#toast');
    toast.querySelector('span').textContent = gone.title + ' removed';
    toast.querySelector('button').hidden = false;
    toast.querySelector('button').onclick = function () {
      if (!pending || pending.item !== gone) return;
      clearTimeout(pending.timer);
      pending = null;
      toast.hidden = true;
      wishlist.splice(Math.min(at, wishlist.length), 0, gone);
      cache();
      render();
    };
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 7000);
  };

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
    var id = pending.item.id, kind = pending.kind;
    pending = null;
    send(kind === 'wish' ? 'wdelete' : 'delete', { id: id });
  }
  // Leaving the page counts as "yes, delete".
  function leaving() {
    if (!pending || demo || !navigator.sendBeacon) return;
    clearTimeout(pending.timer);
    navigator.sendBeacon(API, JSON.stringify({ key: store('key'), action: pending.kind === 'wish' ? 'wdelete' : 'delete', id: pending.item.id }));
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
    pending = { item: gone, kind: 'library', timer: setTimeout(flushDelete, 7000) };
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
    store('wcache', []);
    tab = null;
    start();
    openGate();
  };
  $('#add').onclick = function () { if (page === 'wishlist') openWish(null); else open(null); };
  $('#check').onclick = function () {
    showLoading('Looking for new chapters…');
    $('#background').hidden = false; // the fetch takes minutes, so never trap anyone here
    check(true);
  };
  // The search is a round icon that opens into a field over the header.
  var searchOpen = false;
  function searchBox(open) {
    var box = $('#finder'), find = $('#find'), head = $('header');
    if (open === searchOpen) return;
    searchOpen = open;
    find.setAttribute('aria-expanded', String(open));
    head.classList.toggle('searching', open);
    var from = find.offsetLeft;
    if (open) {
      box.style.transition = 'none';
      box.style.left = from + 'px';
      box.style.width = find.offsetWidth + 'px';
      box.hidden = false;
      box.offsetWidth;
      box.style.transition = '';
      box.style.left = '0px';
      box.style.width = head.clientWidth + 'px';
      setTimeout(function () { $('#search').focus(); }, 120);
    } else {
      $('#search').blur();
      box.style.left = from + 'px';
      box.style.width = find.offsetWidth + 'px';
      setTimeout(function () { if (!searchOpen) box.hidden = true; }, 300);
      if ($('#search').value) { $('#search').value = ''; render(); }
    }
  }
  $('#find').onclick = function () { searchBox(true); };
  $('#findClose').onclick = function () { searchBox(false); };
  $('#search').addEventListener('keydown', function (e) { if (e.key === 'Escape') searchBox(false); });
  $('#search').addEventListener('blur', function () { if (!this.value) searchBox(false); });
  window.addEventListener('resize', function () { if (searchOpen) $('#finder').style.width = $('header').clientWidth + 'px'; });
  $('#search').oninput = render;

  /* ---------- library and schedule ---------- */

  function turnPage(step) {
    var at = PAGES.map(function (p) { return p[0]; }).indexOf(page);
    var next = PAGES[(at + (step || 1) + PAGES.length) % PAGES.length];
    page = next[0];
    $('#title span').textContent = next[1];
    $('#title').setAttribute('aria-label', next[1] + '. Swipe or press to switch page.');
    document.body.dataset.page = page;
    dayShown = 0; // the schedule always opens on today
    $('#week').textContent = '';
    lastDay = null;
    showMenu(false);
    render();
    window.scrollTo(0, 0);
  }
  // Swipe the title left for the next page, right for the one before; a tap or Enter goes to the next.
  var startX = null, swiped = false;
  $('#title').addEventListener('pointerdown', function (e) {
    startX = e.clientX;
    swiped = false;
    this.setPointerCapture(e.pointerId);
  });
  $('#title').addEventListener('pointerup', function (e) {
    if (startX !== null && Math.abs(e.clientX - startX) > 30) { swiped = true; turnPage(e.clientX < startX ? 1 : -1); }
    startX = null;
  });
  $('#title').addEventListener('pointercancel', function () { startX = null; });
  $('#title').onclick = function () {
    if (swiped) { swiped = false; return; } // the swipe already turned the page
    turnPage(1);
  };

  // Swipe the page sideways to move to the neighbouring tab (or day, on the schedule).
  // On the library and wishlist the neighbouring tab is dragged in beside the finger and
  // snaps in or back depending on how far it was pulled.
  var touch = null, drag = null;
  document.addEventListener('touchstart', function (e) {
    var t = e.touches[0];
    touch = e.touches.length === 1 && !e.target.closest('#tabs, .days, input, textarea, select, dialog, #views, #settings, header')
      ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
    if (drag && drag.done) drag.done();
  }, { passive: true });

  function neighbour(step) {
    if (page === 'wishlist') {
      var at = wishTabs.indexOf(wishGenre) + step;
      return at >= 0 && at < wishTabs.length ? { id: wishTabs[at] } : null;
    }
    var ids = TABS.map(function (t) { return t[0]; }), here = ids.indexOf(tab || 'all') + step;
    return here >= 0 && here < ids.length ? { id: ids[here] } : null;
  }
  function startDrag(step) {
    var wish = page === 'wishlist', cur = $(wish ? '#wishes' : '#list'), next = neighbour(step);
    var ghost = null, clip = null;
    if (next) {
      ghost = cur.cloneNode(false);
      ghost.removeAttribute('id');
      ghost.classList.add('ghost');
      // Fixed, so the incoming list never changes the page's own height or width.
      var r = cur.getBoundingClientRect();
      ghost.style.cssText = 'position:absolute;top:0;left:0;width:100%;margin:0;align-content:start;pointer-events:none';
      clip = document.createElement('div');
      clip.style.cssText = 'position:fixed;z-index:1;overflow:hidden;pointer-events:none;top:' + r.top + 'px;left:' + r.left + 'px;width:' + r.width + 'px;height:' + Math.max(0, innerHeight - r.top) + 'px';
      clip.appendChild(ghost);
      cur.parentNode.insertBefore(clip, cur.nextSibling);
      if (wish) fillWish(ghost, next.id, wishlist.slice().reverse());
      else fillLibrary(ghost, next.id, libAll());
    }
    var nav = $('#tabs'), btns = Array.prototype.slice.call(nav.querySelectorAll('button'));
    var from = btns.indexOf(nav.querySelector('[aria-pressed=true]'));
    return { btns: btns, from: from, to: next && from >= 0 ? from + step : -1, step: step, cur: cur, ghost: ghost, clip: clip, next: next, width: (cur.offsetWidth || innerWidth) + 28, dx: 0, wish: wish };
  }
  function dragTo(d, dx) {
    // Pulling toward a tab that doesn't exist only stretches a little.
    d.dx = d.next ? dx : dx * 0.25;
    d.cur.style.transform = 'translateX(' + d.dx + 'px)';
    if (d.ghost) d.ghost.style.transform = 'translateX(' + (d.dx + d.step * d.width) + 'px)';
    if (pill && d.to >= 0 && d.btns[d.to]) pillBetween(d.btns[d.from], d.btns[d.to], Math.min(1, Math.abs(d.dx) / d.width));
  }
  // The pill follows the finger from one tab to the next.
  function pillBetween(a, b, p) {
    pillW = a.offsetWidth + (b.offsetWidth - a.offsetWidth) * p;
    pillX = a.offsetLeft + (b.offsetLeft - a.offsetLeft) * p;
    paintPill();
  }
  function endDrag(d, commit) {
    var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var to = commit ? -d.step * d.width : 0, ms = calm ? 0 : 200;
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      drag = null;
      pillHold = null;
      d.cur.style.transform = '';
      if (d.clip) d.clip.remove();
      if (commit) {
        if (d.wish) wishGenre = d.next.id; else tab = d.next.id;
        render();
        var on = document.querySelector('#tabs [aria-pressed=true]');
        if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
      }
    }
    d.done = finish;
    var ease = 'transform ' + ms + 'ms cubic-bezier(.2, .8, .2, 1)';
    d.cur.style.transition = d.ghost ? ease : ease;
    if (d.ghost) d.ghost.style.transition = ease;
    requestAnimationFrame(function () {
      if (pill && d.to >= 0 && d.btns[d.to]) { pillHold = d.btns[commit ? d.to : d.from]; d.settling = true; followPill(); }
      d.cur.style.transform = 'translateX(' + to + 'px)';
      if (d.ghost) d.ghost.style.transform = 'translateX(' + (to + d.step * d.width) + 'px)';
    });
    setTimeout(function () { d.cur.style.transition = ''; finish(); }, ms + 30);
  }

  document.addEventListener('touchmove', function (e) {
    if (!touch || page === 'schedule' || !e.touches.length) return;
    var t = e.touches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    if (!drag) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      drag = startDrag(dx < 0 ? 1 : -1);
    }
    // Pulling back past the start just closes the gap instead of flipping sides.
    if (dx * drag.step > 0) dx = 0;
    dragTo(drag, dx);
  }, { passive: true });

  document.addEventListener('touchend', function (e) {
    if (!touch) return;
    var t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    var fast = Math.abs(dx) / Math.max(1, Date.now() - touch.at) > 0.5;
    touch = null;
    if (drag) {
      var far = Math.abs(drag.dx) > drag.width * 0.3 || (fast && Math.abs(drag.dx) > 30);
      endDrag(drag, !!(far && drag.next));
      return;
    }
    if (page !== 'schedule' || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return; // a scroll, not a swipe
    var day = dayShown + (dx < 0 ? 1 : -1);
    if (day < 0 || day > 6) return;
    dayShown = day;
    render();
    var on = document.querySelector('.days [aria-pressed=true]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, { passive: true });
  document.addEventListener('touchcancel', function () {
    touch = null;
    if (drag) endDrag(drag, false);
  }, { passive: true });

  /* ---------- layout switcher ---------- */

  var wishLayout = store('wview') === 'wall' ? 'wall' : 'list';
  function setLayout(name) {
    var wish = page === 'wishlist';
    if (wish) wishLayout = name === 'wall' ? 'wall' : 'list';
    else layout = VIEWS[name] ? name : 'wall';
    var now = wish ? wishLayout : layout;
    if (setLayout.key === now + wish) return;
    setLayout.key = now + wish;
    document.body.dataset.view = now;
    $('meta[name=theme-color]').content = VIEWS[now];
    $('#views').classList.toggle('two', wish);
    Array.prototype.forEach.call(document.querySelectorAll('#viewMenu button'), function (b) {
      var on = b.dataset.view === now;
      b.hidden = wish && b.dataset.view === 'cards';
      b.setAttribute('aria-checked', String(on));
      if (on) $('#viewToggle').innerHTML = b.querySelector('svg').outerHTML;
    });
  }
  function applyLayout() { setLayout(page === 'wishlist' ? wishLayout : layout); }
  function showLast() {
    var t = 0;
    items.concat(wishlist).forEach(function (i) { var d = Date.parse(i.checkedAt); if (d > t) t = d; });
    var p = $('#last');
    p.hidden = !t;
    if (!t) return;
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    p.textContent = mins < 2 ? 'Checked just now' : mins < 60 ? 'Checked ' + mins + ' min ago'
      : mins < 1440 ? 'Checked ' + Math.round(mins / 60) + ' h ago' : 'Checked ' + Math.round(mins / 1440) + ' d ago';
    p.title = new Date(t).toLocaleString();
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
      if (page === 'wishlist') store('wview', wishLayout); else store('view', layout);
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
