// The container's first process. Patchboard itself is server/index.ts, and
// this file only imports it, unless the server is a public demo that starts
// over on a schedule (DEMO=1 with DEMO_RESET_MINUTES). Then this process
// stays up and runs the demo as a child: on the schedule it stops the child,
// empties the demo's data folder and starts a fresh one, so the container
// never restarts and Docker's health check keeps answering.
//
// The folder is emptied only when it holds the mark this process left in it
// when it found the folder empty, so a demo pointed at a real install's data
// never deletes anything. A child that stops on its own is a failure, logged
// as one and started again; three within ten minutes stop the container
// with an error, for Docker's restart policy and whoever watches its logs.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const demo = env.DEMO === '1' || env.DEMO === 'true';
const minutes = Math.max(0, Math.min(24 * 60, Number(env.DEMO_RESET_MINUTES) || 0));

if (!demo || !minutes) {
  // A folder this server now keeps is no longer a demo's to empty, even if
  // a demo once marked it.
  try {
    if (!demo) rmSync(join(resolve(env.DATA_DIR ?? './data'), '.patchboard-demo'), { force: true });
  } catch {}
  await import('./index.ts');
} else {
  supervise(minutes);
}

function supervise(every: number): void {
  const say = (line: string) => console.log(`patchboard demo: ${line}`);
  const period = every === 1 ? 'every minute' : `every ${every} minutes`;
  const dataDir = resolve(env.DATA_DIR ?? './data');
  const MARK = '.patchboard-demo';
  const mark = join(dataDir, MARK);
  const server = fileURLToPath(new URL('./index.ts', import.meta.url));

  mkdirSync(dataDir, { recursive: true });
  // Create the mark only in an empty folder, in one step ('wx' fails if it already exists).
  if (readdirSync(dataDir).length === 0) {
    try { writeFileSync(mark, 'Patchboard demo data: emptied at every scheduled reset.\n', { flag: 'wx' }); } catch {}
  }
  const ours = existsSync(mark);
  if (!ours) say(`${dataDir} holds files this demo did not write, so it is left alone and the demo will not reset. Point DATA_DIR at an empty folder.`);

  let child: ChildProcess | null = null;
  let resets = 0;
  let stopping = false;
  let expected = false;
  const failures: number[] = [];

  const empty = () => {
    if (!ours) return;
    for (const name of readdirSync(dataDir)) if (name !== MARK) rmSync(join(dataDir, name), { recursive: true, force: true });
  };

  const start = () => {
    expected = false;
    // The child serves the demo and never resets it itself: this process does.
    child = spawn(process.execPath, [...process.execArgv, server], { stdio: 'inherit', env: { ...env, DEMO_RESET_MINUTES: '0' } });
    child.on('exit', (code, signal) => {
      child = null;
      if (stopping) process.exit(0);
      if (expected) return;
      const now = Date.now();
      failures.push(now);
      while (failures.length && now - failures[0] > 10 * 60_000) failures.shift();
      say(`the server stopped unexpectedly (${signal ? `signal ${signal}` : `exit code ${code}`}), failure ${failures.length} of 3 allowed in ten minutes`);
      if (failures.length >= 3) {
        say('giving up: the container stops with an error');
        process.exit(1);
      }
      empty();
      setTimeout(start, 1000);
    });
  };

  // Stops the child, then calls back once it is gone; a child that does not
  // leave in five seconds is killed.
  const stop = (then: () => void) => {
    const c = child;
    if (!c) return then();
    expected = true;
    const kill = setTimeout(() => c.kill('SIGKILL'), 5000);
    c.once('exit', () => {
      clearTimeout(kill);
      then();
    });
    c.kill('SIGTERM');
  };

  const reset = () => {
    if (!ours) return;
    resets += 1;
    const began = Date.now();
    say(`scheduled reset ${resets} (${period})`);
    stop(() => {
      try {
        empty();
      } catch (e) {
        // Starting on the old data is better than no demo: the next reset
        // tries again.
        say(`scheduled reset ${resets} could not empty ${dataDir}: ${(e as Error).message}`);
      }
      start();
      say(`scheduled reset ${resets} done in ${Date.now() - began} ms`);
      setTimeout(reset, every * 60_000);
    });
  };

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      stopping = true;
      say(`${signal}, stopping`);
      if (!child) process.exit(0);
      child.kill('SIGTERM');
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }

  say(`resets ${period}`);
  empty();
  start();
  // Each wait counts from the end of the last reset.
  if (ours) setTimeout(reset, every * 60_000);
}
