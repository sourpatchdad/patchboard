import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { OLD_AFTER, startAge, WAKE_FOR } from '../../web/lib/age.ts';

// When a page stops calling what it shows current (web/lib/age.ts), on a pretend clock.
function clock() {
  let now = 1000;
  let seq = 0;
  let seen = true;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const log: (number | null)[] = [];
  const age = startAge({
    now: () => now,
    setTimeout: (fn, ms) => (timers.set(++seq, { at: now + ms, fn }), seq),
    clearTimeout: (t) => void timers.delete(t as number),
    visible: () => seen,
    onOld: (at) => void log.push(at),
  });
  const run = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]);
      now = Math.max(now, next[1].at);
      next[1].fn();
    }
    now = end;
  };
  return { age, log, run, sleep: (ms: number) => (now += ms), see: (v: boolean) => (seen = v), now: () => now, timers };
}

test('a line that goes silent is old at 60 seconds, not before, and a ping keeps it current', () => {
  const c = clock();
  for (let i = 0; i < 10; i++) (c.run(25_000), c.age.heard());
  const last = c.now();
  c.run(OLD_AFTER - 1);
  assert.deepEqual(c.log, []);
  c.run(1);
  assert.deepEqual(c.log, [last], 'with the time it last heard anything');
  c.run(10 * OLD_AFTER);
  assert.equal(c.log.length, 1, 'said once');
  c.age.heard();
  assert.deepEqual(c.log, [last, null], 'and taken back once');
});

test('after a cut, only a fresh snapshot is current', () => {
  const c = clock();
  c.age.loaded();
  c.run(10_000);
  c.age.lost();
  c.run(OLD_AFTER);
  assert.deepEqual(c.log, [1000]);
  c.age.heard();
  assert.equal(c.log.length, 1, 'the line opened, and nothing was read yet');
  c.age.loaded();
  assert.deepEqual(c.log, [1000, null]);
});

test('a phone that wakes gets five seconds to reconnect', () => {
  for (const back of [true, false]) {
    const c = clock();
    c.see(false);
    c.sleep(3_600_000);
    c.see(true);
    c.age.shown();
    c.run(WAKE_FOR - 1);
    assert.deepEqual(c.log, []);
    if (back) c.age.loaded();
    c.run(1);
    assert.deepEqual(c.log, back ? [] : [1000]);
  }
  // Asleep without being told: the timer comes due hours late.
  const c = clock();
  c.sleep(3_600_000);
  c.run(0);
  assert.deepEqual(c.log, []);
  c.run(WAKE_FOR);
  assert.deepEqual(c.log, [1000]);
});

test('a page in the background says nothing until someone looks', () => {
  const c = clock();
  c.see(false);
  c.run(10 * OLD_AFTER);
  assert.deepEqual(c.log, []);
  c.see(true);
  c.age.shown();
  c.run(WAKE_FOR);
  assert.deepEqual(c.log, [1000]);
  c.age.stop();
  assert.equal(c.timers.size, 0);
});
