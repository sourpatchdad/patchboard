import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startServer, type RunningServer } from '../../scripts/start-server.ts';

// A public demo starts over in place: server/start.ts stays up, and on the
// schedule stops its demo server, empties the data folder and starts a fresh
// one. Windows can't send the SIGTERM that lets it stop its child, so these
// run on Linux (CI and the image).
const skip = process.platform === 'win32' && 'Windows has no SIGTERM to send';

const run = (dir: string, minutes: string) => startServer({ dir, entry: 'server/start.ts', vars: { DEMO: '1', DEMO_RESET_MINUTES: minutes } });
/** Where the demo answers now: each fresh server gets a port of its own. */
const address = (s: RunningServer) => `http://127.0.0.1:${[...s.log().matchAll(/listening on :(\d+)/g)].at(-1)![1]}`;

const until = async (ok: () => boolean | Promise<boolean>, ms: number) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await ok()) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

const stop = async (s: RunningServer) => {
  const hung = setTimeout(() => s.child.kill('SIGKILL'), 8000);
  const code = await s.stop('SIGTERM');
  clearTimeout(hung);
  return code;
};

test('a demo resets twice in place, emptying only its own data folder', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-reset-'));
  const demo = await run(dir, '0.25');
  const { log } = demo;
  try {
    const started = async () => ((await (await fetch(`${address(demo)}/api/snapshot`)).json()) as { demoStarted?: number }).demoStarted;
    let first: number | undefined;
    assert.ok(await until(async () => !!(first = await started()), 30_000), 'the demo answers');
    assert.ok(existsSync(join(dir, '.patchboard-demo')), 'the demo marks the empty folder as its own');
    writeFileSync(join(dir, 'visitor.txt'), 'a change');
    for (const n of [1, 2]) {
      assert.ok(await until(() => log().includes(`scheduled reset ${n} done`), 40_000), `reset ${n} runs`);
      let next: number | undefined;
      assert.ok(await until(async () => (next = await started()) !== first, 30_000), `reset ${n} starts a fresh server`);
      first = next;
      assert.ok(!existsSync(join(dir, 'visitor.txt')), `reset ${n} empties the folder`);
      assert.ok(existsSync(join(dir, '.patchboard-demo')), `reset ${n} keeps the mark`);
      writeFileSync(join(dir, 'visitor.txt'), 'a change');
    }
    assert.doesNotMatch(log(), /stopped unexpectedly/);
  } finally {
    assert.equal(await stop(demo), 0);
  }
});

test('a demo pointed at data it did not write never resets or deletes it', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-reset-'));
  writeFileSync(join(dir, 'patchboard.db.real'), 'keep');
  const demo = await run(dir, '0.05');
  const { log } = demo;
  try {
    await new Promise((r) => setTimeout(r, 7000));
    assert.ok(existsSync(join(dir, 'patchboard.db.real')));
    assert.match(log(), /did not write/);
    assert.doesNotMatch(log(), /scheduled reset/);
  } finally {
    await stop(demo);
  }
});

test('a server that is not a demo takes a demo’s mark off its folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-reset-'));
  writeFileSync(join(dir, '.patchboard-demo'), 'old');
  const server = await startServer({ dir, entry: 'server/start.ts', vars: { DEMO: '', DEMO_RESET_MINUTES: '' } });
  await server.stop();
  assert.ok(!existsSync(join(dir, '.patchboard-demo')));
});
