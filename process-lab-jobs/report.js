(function (root) {
  'use strict';
  var INTERVAL = 30 * 60 * 1000;
  var RAW_BASE = 'https://raw.githubusercontent.com/YousefMahajna/interconnect-process-lab/main/process-lab-jobs/';
  function validateSnapshot(value, now) {
    var captured = value && Date.parse(value.capturedAt);
    if (!value || value.image !== 'table.png' || !Number.isFinite(captured) || captured > now + 60000 ||
        !Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 600 || value.height < 600) {
      throw new Error('The picture details could not be verified.');
    }
    return { image: value.image, capturedAt: value.capturedAt, capturedTime: captured };
  }
  function isStale(captured, now) { return now - captured > 45 * 60 * 1000; }
  function start(doc, win) {
    var image = doc.getElementById('table-picture');
    var status = doc.getElementById('status');
    var refresh = doc.getElementById('refresh');
    var auto = doc.getElementById('auto-refresh');
    var zoom = doc.getElementById('zoom');
    var shell = doc.getElementById('report-shell');
    var open = doc.getElementById('open-picture');
    var format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    var busy = false, lastCheck = 0, snapshot = null;
    function describe() {
      if (!snapshot) return;
      status.textContent = isStale(snapshot.capturedTime, Date.now())
        ? 'The latest picture is more than 45 minutes old. The publishing PC may be offline. Showing the last available picture.'
        : 'Showing the latest published picture.';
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
      status.textContent = 'Checking for a newer picture…';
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
        snapshot = result.snapshot;
        image.src = result.url; open.href = result.url;
        doc.getElementById('captured-at').textContent = 'Picture captured: ' + format.format(new Date(snapshot.capturedTime));
        lastCheck = Date.now();
        doc.getElementById('last-checked').textContent = 'Last checked: ' + format.format(new Date(lastCheck));
        describe();
      }).catch(function () {
        if (!snapshot) doc.getElementById('captured-at').textContent = 'Capture time unavailable';
        status.textContent = 'Could not check for a newer picture. Showing the last available image; try Refresh picture again.';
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
    win.addEventListener('pagehide', function () { win.clearInterval(timer); });
    win.addEventListener('pageshow', function (event) { if (event.persisted) win.location.reload(); });
    check();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { validateSnapshot: validateSnapshot, isStale: isStale, INTERVAL: INTERVAL };
  else start(root.document, root);
})(typeof globalThis !== 'undefined' ? globalThis : this);
