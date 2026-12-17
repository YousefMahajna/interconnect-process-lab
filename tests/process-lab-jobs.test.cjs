const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateSnapshot, isStale, readCache, writeCache, INTERVAL, MAX_AGE } = require('../process-lab-jobs/report.js');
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
  assert.equal(INTERVAL, 60000);
  assert.equal(MAX_AGE, 29 * 60000);
  assert.equal(isStale(0, 29 * 60000 - 1), false);
  assert.equal(isStale(0, 29 * 60000), true);
});
test('the approved public picture opens without Power BI or a hub email', () => {
  const entry = catalog.platforms.find(p => p.id === 'process-lab-jobs');
  assert.equal(entry.publicSnapshot, true);
  assert.equal(catalog.platforms.filter(p => p.publicSnapshot).length, 1);
  const page = fs.readFileSync(require.resolve('../process-lab-jobs/index.html'), 'utf8');
  assert.ok(page.includes('src="table.png?v=saved-2"'));
  assert.ok(!page.includes('<iframe'));
  assert.ok(!page.includes('firebase'));
});

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
const pictureData = 'data:image/png;base64,' + fs.readFileSync(require.resolve('../process-lab-jobs/table.png')).toString('base64');

test('the last good image and its real capture time survive a page reload without network', () => {
  const disk = storage();
  const now = Date.parse(snapshot.capturedAt);
  assert.equal(writeCache(disk, { snapshot, dataUrl: pictureData }, now), true);
  const restored = readCache(disk, now + 60000);
  assert.equal(restored.dataUrl, pictureData);
  assert.equal(restored.snapshot.capturedAt, snapshot.capturedAt);
  assert.equal(restored.snapshot.width, snapshot.width);
});

test('an older response cannot replace a more recent saved picture', () => {
  const disk = storage();
  const now = Date.parse(snapshot.capturedAt);
  const newer = { ...snapshot, capturedAt: new Date(now + 60000).toISOString() };
  assert.equal(writeCache(disk, { snapshot: newer, dataUrl: pictureData }, now + 60000), true);
  assert.equal(writeCache(disk, { snapshot, dataUrl: pictureData }, now + 60000), false);
  assert.equal(readCache(disk, now + 60000).snapshot.capturedAt, newer.capturedAt);
});

test('invalid images and unavailable storage do not destroy the saved image', () => {
  const disk = storage();
  const now = Date.parse(snapshot.capturedAt);
  assert.equal(writeCache(disk, { snapshot, dataUrl: pictureData }, now), true);
  for (const dataUrl of ['javascript:alert(1)', 'data:text/html;base64,AA==', 'https://example.com/image.png', '']) {
    assert.equal(writeCache(disk, { snapshot, dataUrl }, now), false);
    assert.equal(readCache(disk, now).dataUrl, pictureData);
  }
  disk.setItem = () => { throw new Error('quota'); };
  assert.equal(writeCache(disk, { snapshot, dataUrl: pictureData }, now), false);
  assert.equal(readCache(disk, now).dataUrl, pictureData);
  assert.equal(readCache({ getItem() { throw new Error('blocked'); } }, now), null);
});
