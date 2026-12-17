(function (root) {
  'use strict';
  var INTERVAL = 60 * 1000;
  var MAX_AGE = 29 * 60 * 1000;
  var CACHE_KEY = 'ipl-jobs-last-picture-v1';
  var RAW_BASE = 'https://raw.githubusercontent.com/YousefMahajna/interconnect-process-lab/main/process-lab-jobs/';
  function validateSnapshot(value, now) {
    var captured = value && Date.parse(value.capturedAt);
    if (!value || value.image !== 'table.png' || !Number.isFinite(captured) || captured > now + 60000 ||
        !Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 600 || value.height < 600) {
      throw new Error('The picture details could not be verified.');
    }
    return { image: value.image, capturedAt: value.capturedAt, capturedTime: captured, width: value.width, height: value.height };
  }
  function isStale(captured, now) { return now - captured >= MAX_AGE; }
  function readCache(storage, now) {
    try {
      var value = JSON.parse(storage.getItem(CACHE_KEY));
      if (!value || typeof value.dataUrl !== 'string' || value.dataUrl.length > 4000000 ||
          !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value.dataUrl)) return null;
      return { snapshot: validateSnapshot(value.snapshot, now), dataUrl: value.dataUrl };
    } catch (_) { return null; }
  }
  function writeCache(storage, value, now) {
    try {
      var previous = readCache(storage, now);
      var clean = validateSnapshot(value.snapshot, now);
      if (previous && previous.snapshot.capturedTime > clean.capturedTime) return false;
      var json = JSON.stringify({ snapshot: clean, dataUrl: value.dataUrl });
      if (!value.dataUrl || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value.dataUrl) || value.dataUrl.length > 4000000) return false;
      storage.setItem(CACHE_KEY, json);
      return true;
    } catch (_) { return false; }
  }
  function start(doc, win) {
    if (!doc.getElementById('table-picture')) { win.location.replace('picture.html'); return; }
    var image = doc.getElementById('table-picture');
    var status = doc.getElementById('status');
    var refresh = doc.getElementById('refresh');
    var auto = doc.getElementById('auto-refresh');
    var zoom = doc.getElementById('zoom');
    var shell = doc.getElementById('report-shell');
    var open = doc.getElementById('open-picture');
    var format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    var busy = false, lastCheck = 0, snapshot = null, checkFailed = false;
    function age() { return Math.max(0, Math.floor((Date.now() - snapshot.capturedTime) / 60000)); }
    function showCaptured() {
      doc.getElementById('captured-at').textContent = 'Saved picture: ' + format.format(new Date(snapshot.capturedTime)) + ' (' + age() + ' min ago)';
    }
    function describe() {
      if (!snapshot) return;
      showCaptured();
      status.textContent = isStale(snapshot.capturedTime, Date.now())
        ? 'The saved picture is ' + age() + ' minutes old. A new capture is overdue; showing the last saved picture.'
        : checkFailed ? 'Update check failed. Showing the last saved picture (' + age() + ' min old).'
        : 'Showing the last saved picture. A newer picture will replace it only after it loads successfully.';
    }
    function applyPicture(result) {
      if (snapshot && result.snapshot.capturedTime < snapshot.capturedTime) return false;
      snapshot = result.snapshot;
      image.src = result.dataUrl || result.url;
      open.href = result.url || 'table.png?v=' + encodeURIComponent(snapshot.capturedAt);
      showCaptured();
      describe();
      return true;
    }
    function rememberPicture(result) {
      try { var cached = readCache(win.localStorage, Date.now()); if (cached && cached.snapshot.capturedTime >= result.snapshot.capturedTime) return; } catch (_) {}
      var controller = new win.AbortController();
      var timeout = win.setTimeout(function () { controller.abort(); }, 10000);
      win.fetch(result.url, { cache: 'force-cache', signal: controller.signal }).then(function (response) {
        if (!response.ok) throw new Error('Picture cache unavailable');
        return response.blob();
      }).then(function (blob) {
        if (blob.type !== 'image/png' || blob.size > 2900000) return;
        var reader = new win.FileReader();
        reader.onload = function () { try { writeCache(win.localStorage, { snapshot: result.snapshot, dataUrl: reader.result }, Date.now()); } catch (_) {} };
        reader.readAsDataURL(blob);
      }).catch(function () {}).finally(function () { win.clearTimeout(timeout); });
    }
    function loadMetadata(base) {
      var controller = new win.AbortController();
      var timeout = win.setTimeout(function () { controller.abort(); }, 10000);
      return win.fetch(base + 'snapshot.json?check=' + Date.now(), { cache: 'no-store', signal: controller.signal }).then(function (response) {
        if (!response.ok) throw new Error('Picture update unavailable.');
        return response.json();
      }).then(function (value) { return { snapshot: validateSnapshot(value, Date.now()), base: base }; })
        .finally(function () { win.clearTimeout(timeout); });
    }
    function check() {
      if (busy) return;
      busy = true; refresh.disabled = true;
      lastCheck = Date.now();
      status.textContent = snapshot ? 'Showing the saved picture while checking for a newer one…' : 'Checking for a newer picture…';
      loadMetadata(RAW_BASE).catch(function () { return loadMetadata(''); }).then(function (result) {
        // Keep the old image until the replacement has actually loaded.
        return new Promise(function (resolve, reject) {
          var candidate = new win.Image();
          var url = result.base + 'table.png?v=' + encodeURIComponent(result.snapshot.capturedAt);
          var timeout = win.setTimeout(function () { reject(new Error('Picture download timed out.')); }, 20000);
          candidate.onload = function () { win.clearTimeout(timeout); resolve({ snapshot: result.snapshot, url: url }); };
          candidate.onerror = function () { win.clearTimeout(timeout); reject(new Error('The latest picture could not be downloaded.')); };
          candidate.src = url;
        });
      }).then(function (result) {
        checkFailed = false;
        if (applyPicture(result)) rememberPicture(result);
        lastCheck = Date.now();
        doc.getElementById('last-checked').textContent = 'Last checked: ' + format.format(new Date(lastCheck));
        describe();
      }).catch(function () {
        checkFailed = true;
        if (!snapshot) doc.getElementById('captured-at').textContent = 'Capture time unavailable';
        status.textContent = 'Could not check for a newer picture. Showing the last available image; try Refresh picture again.';
        if (snapshot) describe();
      }).finally(function () { busy = false; refresh.disabled = false; });
    }
    function automaticCheck() {
      if (auto.checked && !doc.hidden && Date.now() - lastCheck >= INTERVAL) check();
      else if (!busy) describe();
    }
    refresh.addEventListener('click', check);
    auto.addEventListener('change', automaticCheck);
    doc.addEventListener('visibilitychange', automaticCheck);
    zoom.addEventListener('click', function () {
      var expanded = shell.classList.toggle('zoomed');
      zoom.setAttribute('aria-pressed', String(expanded));
      zoom.textContent = expanded ? 'Fit to width' : 'Zoom in';
    });
    var fullscreen = doc.getElementById('fullscreen');
    fullscreen.hidden = !doc.fullscreenEnabled;
    fullscreen.addEventListener('click', function () {
      Promise.resolve().then(function () { return doc.fullscreenElement ? doc.exitFullscreen() : shell.requestFullscreen(); })
        .catch(function () { status.textContent = 'Full screen is unavailable. Use Open picture instead.'; });
    });
    image.addEventListener('error', function () { status.textContent = 'The picture could not be loaded. Try Refresh picture.'; });
    // A failed request waits for the next interval rather than retrying continuously.
    var timer = win.setInterval(function () {
      if (auto.checked && !doc.hidden) { if (!busy && Date.now() - lastCheck >= INTERVAL) { lastCheck = Date.now(); check(); } else describe(); }
    }, INTERVAL);
    var ageTimer = win.setInterval(function () { if (!busy) describe(); }, 15000);
    win.addEventListener('pagehide', function () { win.clearInterval(timer); win.clearInterval(ageTimer); });
    win.addEventListener('pageshow', function (event) { if (event.persisted) win.location.reload(); });
    try {
      var saved = readCache(win.localStorage, Date.now());
      if (saved) {
        var restored = new win.Image();
        restored.onload = function () { if (restored.naturalWidth === saved.snapshot.width && restored.naturalHeight === saved.snapshot.height) applyPicture(saved); };
        restored.src = saved.dataUrl;
      }
    } catch (_) {}
    check();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { validateSnapshot: validateSnapshot, isStale: isStale, readCache: readCache, writeCache: writeCache, INTERVAL: INTERVAL, MAX_AGE: MAX_AGE };
  else start(root.document, root);
})(typeof globalThis !== 'undefined' ? globalThis : this);
