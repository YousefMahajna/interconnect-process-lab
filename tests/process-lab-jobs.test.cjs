const { test } = require('node:test');
const assert = require('node:assert/strict');
const { embedUrl, createSchedule, INTERVAL } = require('../process-lab-jobs/report.js');
const config = require('../process-lab-jobs/report-config.json');
const policy = require('../access-policy.js');
const catalog = require('../platforms.json');

test('the report uses authenticated Power BI embedding without a public data export', () => {
  const url = new URL(embedUrl(config));
  assert.equal(url.origin, 'https://app.powerbi.com');
  assert.equal(url.pathname, '/reportEmbed');
  assert.equal(url.searchParams.get('reportId'), config.reportId);
  assert.equal(url.searchParams.get('autoAuth'), 'true');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['autoAuth', 'reportId']);
  for (const reportId of ['', 'https://example.com', 'javascript:alert(1)', undefined]) {
    assert.throws(() => embedUrl({ reportId }), /valid Power BI report ID/);
  }
  assert.throws(() => embedUrl({ ...config, groupId: 'not-a-workspace' }), /workspace ID/);
  assert.throws(() => embedUrl({ ...config, tenantId: 'not-a-tenant' }), /tenant ID/);
});

test('workspace, tenant and page settings are encoded for the intended report', () => {
  const url = new URL(embedUrl({ ...config, groupId: config.reportId, tenantId: config.reportId, pageName: 'Progress & Jobs' }));
  assert.equal(url.searchParams.get('groupId'), config.reportId);
  assert.equal(url.searchParams.get('ctid'), config.reportId);
  assert.equal(url.searchParams.get('pageName'), 'Progress & Jobs');
  assert.equal(url.searchParams.get('autoAuth'), 'true');
});

test('reload occurs after 30 minutes and catches up after a hidden tab returns', () => {
  const s = createSchedule();
  assert.equal(INTERVAL, 1800000);
  assert.equal(s.due(INTERVAL, true), false);
  s.requested(1000);
  assert.equal(s.due(1000 + INTERVAL - 1, true), false);
  assert.equal(s.due(1000 + INTERVAL, false), false);
  assert.equal(s.due(1000 + INTERVAL + 5000, true), true);
  s.requested(1000 + INTERVAL + 5000);
  assert.equal(s.due(1000 + INTERVAL + 5000, true), false);
});

test('manual reload resets the timer and disabling auto-refresh stays disabled', () => {
  const s = createSchedule();
  s.requested(0);
  s.requested(INTERVAL - 1000);
  assert.equal(s.due(INTERVAL, true), false);
  assert.equal(s.next(), 2 * INTERVAL - 1000);
  s.enable(false, INTERVAL);
  s.requested(INTERVAL + 1000);
  assert.equal(s.next(), null);
  assert.equal(s.due(10 * INTERVAL, true), false);
  s.enable(true, 10 * INTERVAL);
  assert.equal(s.next(), 11 * INTERVAL);
  assert.equal(s.due(11 * INTERVAL, true), true);
});

test('the new application preserves existing access policy and grants no general access', () => {
  const entry = catalog.platforms.find(p => p.id === 'process-lab-jobs');
  assert.ok(entry.url.endsWith('/interconnect-process-lab/process-lab-jobs/'));
  assert.equal(entry.icon, 'chart');
  assert.equal(policy.levelFor('ymahajna@nvidia.com', entry.id, catalog.access), 'admin');
  assert.equal(policy.levelFor('unlisted@nvidia.com', entry.id, catalog.access), null);
  assert.equal(policy.levelFor('person@example.com', entry.id, catalog.access), null);
});
