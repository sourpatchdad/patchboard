import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hoursMinutes } from '../../shared/duration.ts';

test('minutes round before they are split into hours', () => {
  assert.deepEqual(hoursMinutes(119.6), { h: 2, m: 0 });
  assert.deepEqual(hoursMinutes(119.4), { h: 1, m: 59 });
  assert.deepEqual(hoursMinutes(59.7), { h: 1, m: 0 });
  assert.deepEqual(hoursMinutes(0), { h: 0, m: 0 });
});
