(function (root) {
  'use strict';
  var INTERVAL = 30 * 60 * 1000;
  var GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function embedUrl(config) {
    if (!config || !GUID.test(config.reportId)) throw new Error('The report connection needs a valid Power BI report ID.');
    var url = new URL('https://app.powerbi.com/reportEmbed');
    url.searchParams.set('reportId', config.reportId);
    url.searchParams.set('autoAuth', 'true');
    if (config.groupId) {
      if (!GUID.test(config.groupId)) throw new Error('The Power BI workspace ID is invalid.');
      url.searchParams.set('groupId', config.groupId);
    }
    if (config.tenantId) {
      if (!GUID.test(config.tenantId)) throw new Error('The Power BI tenant ID is invalid.');
      url.searchParams.set('ctid', config.tenantId);
    }
    if (config.pageName) url.searchParams.set('pageName', config.pageName);
    return url.toString();
  }

  // The timer tracks reload requests, never claims a source-data refresh succeeded.
  function createSchedule() {
    var dueAt = null, enabled = true;
    return {
      requested: function (now) { dueAt = now + INTERVAL; },
      enable: function (value, now) { enabled = value; if (value) dueAt = now + INTERVAL; },
      due: function (now, visible) { return enabled && visible && dueAt !== null && now >= dueAt; },
      next: function () { return enabled ? dueAt : null; }
    };
  }

  function start(doc, win) {
    var status = doc.getElementById('status');
    var refresh = doc.getElementById('refresh');
    var fullscreen = doc.getElementById('fullscreen');
    var open = doc.getElementById('open-report');
    var host = doc.getElementById('report-host');
    var shell = doc.getElementById('report-shell');
    var auto = doc.getElementById('auto-refresh');
    var schedule = createSchedule(), url, timer, overdue;
    var time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

    function updateNext() {
      var next = schedule.next();
      doc.getElementById('next-refresh').textContent = next === null ? 'Automatic reload paused' : 'Next reload: ' + time.format(new Date(next));
    }
    function reload() {
      if (!url) return;
      if (overdue) win.clearTimeout(overdue);
      var frame = doc.createElement('iframe');
      frame.title = 'Process Lab Jobs — full Power BI report';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.addEventListener('load', function () {
        if (host.firstChild !== frame) return;
        win.clearTimeout(overdue);
        status.textContent = 'Power BI frame loaded. Sign in if prompted. If the report is unavailable, use Open in Power BI.';
      });
      frame.addEventListener('error', function () {
        if (host.firstChild === frame) status.textContent = 'The report could not be loaded. Try Refresh or Open in Power BI.';
      });
      status.textContent = 'Requesting the latest available report from Power BI…';
      frame.src = url;
      host.replaceChildren(frame);
      var now = Date.now();
      schedule.requested(now);
      doc.getElementById('last-refresh').textContent = 'Last reload requested: ' + time.format(new Date(now));
      updateNext();
      overdue = win.setTimeout(function () {
        status.textContent = 'Still waiting for Power BI. Check your connection, or open the report in Power BI to sign in.';
      }, 45000);
    }
    function check() { if (schedule.due(Date.now(), !doc.hidden)) reload(); }
    refresh.addEventListener('click', reload);
    auto.addEventListener('change', function () { schedule.enable(auto.checked, Date.now()); updateNext(); });
    doc.addEventListener('visibilitychange', check);
    fullscreen.addEventListener('click', function () {
      Promise.resolve().then(function () { return doc.fullscreenElement ? doc.exitFullscreen() : shell.requestFullscreen(); })
        .catch(function () { status.textContent = 'Full screen is unavailable here. Use Open in Power BI for a separate report view.'; });
    });
    win.addEventListener('pagehide', function () { win.clearInterval(timer); win.clearTimeout(overdue); });
    win.addEventListener('pageshow', function (event) {
      if (event.persisted && url) { timer = win.setInterval(check, 15000); check(); }
    });
    win.fetch('report-config.json', { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('The report connection could not be loaded.');
      return response.json();
    }).then(function (config) {
      url = embedUrl(config);
      open.href = url; open.hidden = false;
      refresh.disabled = false;
      fullscreen.disabled = !doc.fullscreenEnabled;
      schedule.enable(auto.checked, Date.now());
      reload();
      timer = win.setInterval(check, 15000);
    }).catch(function (error) {
      status.textContent = error.message + ' Please try reloading this page or contact the report owner.';
      auto.disabled = true;
    });
  }

  var api = { embedUrl: embedUrl, createSchedule: createSchedule, INTERVAL: INTERVAL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else start(root.document, root);
})(typeof globalThis !== 'undefined' ? globalThis : this);
