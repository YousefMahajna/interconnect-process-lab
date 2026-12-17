const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateSnapshot, isStale, INTERVAL } = require('../process-lab-jobs/report.js');
const catalog = require('../platforms.json');
const snapshot = require('../process-lab-jobs/snapshot.json');

test('snapshot metadata cannot redirect the viewer to arbitrary image URLs', () => {
  const now = Date.parse(snapshot.capturedAt);
  assert.equal(validateSnapshot(snapshot, now).image, 'table.png');
  for (const image of ['https://example.com/private.png', '../other.png', 'javascript:alert(1)', '']) {
    assert.throws(() => validateSnapshot({ ...snapshot, image }, now), /could not be verified/);
  }
  assert.throws(() => validateSnapshot({ ...snapshot, capturedAt: 'bad date' }, now));
  assert.throws(() => validateSnapshot({ ...snapshot, capturedAt: new Date(now + 120000).toISOString() }, now));
  assert.throws(() => validateSnapshot({ ...snapshot, width: 0 }, now));
});
test('viewers are warned when the publisher stops updating', () => {
  assert.equal(INTERVAL, 1800000);
  assert.equal(isStale(0, 30 * 60000), false);
  assert.equal(isStale(0, 46 * 60000), true);
});
test('the approved public picture opens without Power BI or a hub email', () => {
  const entry = catalog.platforms.find(p => p.id === 'process-lab-jobs');
  assert.equal(entry.publicSnapshot, true);
  assert.equal(catalog.platforms.filter(p => p.publicSnapshot).length, 1);
  const page = fs.readFileSync(require.resolve('../process-lab-jobs/index.html'), 'utf8');
  assert.ok(page.includes('src="table.png"'));
  assert.ok(!page.includes('<iframe'));
  assert.ok(!page.includes('firebase'));
});
