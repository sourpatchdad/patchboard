import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { AutobrrData } from '../../shared/types.ts';
import { grabRows } from '../../web/lib/grabs.ts';

const H = 3_600_000;
const NOW = Date.parse('2026-12-18T07:00:00Z');
const push = (id: number, hoursAgo: number) => ({ id, name: `Example.Show.S01E0${id}.1080p.WEB.h264-GRP`, client: 'qBittorrent', at: NOW - hoursAgo * H });
const autobrr = (over: Partial<AutobrrData>): AutobrrData => ({ webUrl: 'http://autobrr:7474', networks: [], filters: 1, feeds: 0, staleFeeds: [], grabbedToday: 0, recent: [], ...over });

test('Changes: every grab of the last 48 hours when they fit, nothing older', () => {
  const rows = grabRows(autobrr({ grabbedToday: 1, grabbedTwoDays: 2, recent: [push(3, 2), push(2, 30), push(1, 50)] }), NOW, 3);
  assert.deepEqual(rows.map((r) => (r.kind === 'grab' ? r.push.id : r.kind)), [3, 2]);
  assert.deepEqual(grabRows(autobrr({ recent: [push(1, 50)] }), NOW, 3), []);
  assert.deepEqual(grabRows(null, NOW, 3), [], 'no rows while Autobrr is not connected');
});

test('Changes: a busy night shows the newest grabs and one line that counts the rest', () => {
  const recent = [push(5, 1), push(4, 2), push(3, 3), push(2, 4), push(1, 5)];
  const rows = grabRows(autobrr({ grabbedToday: 9, grabbedTwoDays: 12, recent }), NOW, 3);
  assert.deepEqual(rows.map((r) => (r.kind === 'grab' ? r.push.id : r.kind)), [5, 4, 'more']);
  const more = rows[2];
  assert.ok(more.kind === 'more' && more.n === 10 && !more.plus && !more.all && more.at === recent[1].at, 'the count sits under the last grab shown');
  // Room for one line: the count alone.
  const one = grabRows(autobrr({ grabbedTwoDays: 50, grabbedTwoDaysMore: true, recent }), NOW, 1);
  assert.equal(one.length, 1);
  assert.ok(one[0].kind === 'more' && one[0].all && one[0].n === 50 && one[0].plus);
});
