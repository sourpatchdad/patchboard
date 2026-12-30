import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
// @ts-expect-error a plain script
import { counts } from '../../scripts/style-counts.mjs';

test('the counters see a hand-written value, and nothing that comes from a scale', () => {
  const n = counts("/* 12px #fff */\n:root { --s8: 8px; --x: #abc; }\n.a { font: 500 13px/1.4 var(--f); padding: 3px var(--s8) 0 -2px; border-radius: 6px; color: #fff; transition: opacity 120ms ease; }\n@media (min-width: 760px) { .b { gap: 10px; animation: pop var(--dur-1); background: url('data:x;12px') } }", '<button className="x"><div role="dialog">');
  assert.deepEqual(n, { 'type sizes': 1, spaces: 3, corners: 1, durations: 1, colors: 1, '!important': 0, 'raw buttons': 1, 'hand-built dialogs': 1, 'browser dialogs': 0 });
});

test('no count is higher than it was', () => {
  const run = spawnSync(process.execPath, ['scripts/style-counts.mjs', '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});
