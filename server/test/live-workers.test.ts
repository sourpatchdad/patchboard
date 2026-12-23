import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { allPassed, EXIT, type Line, readWorker, runWorker, sideBySide, tally, written } from '../../scripts/workers.ts';

// check-live.mjs --jobs runs each app in a process of its own. However one
// ends, the total must say so: these are real processes, ended each way.

const say = (...lines: string[]) => lines.map((l) => `console.log(${JSON.stringify(l)});`).join('');
const ok = written('ok', 'App 1.0', 'read 3 things');
const bad = written('FAIL', 'App 2.0 [latest]', 'expected 3, got 0');
const SCRIPTS: Record<string, string> = {
  passes: `${say(ok, allPassed(1))}process.exit(0)`,
  fails: `${say(ok, bad)}process.exit(1)`,
  nothing: `${say(written('none', 'nothing', 'nothing pinned to check'))}process.exit(3)`,
  killed: `${say(ok)}setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50); setInterval(() => {}, 1000)`,
  crashes: `${say(ok)}throw new Error('halfway')`,
  silent: 'process.exit(0)',
  leaves: `${say(ok)}process.exit(0)`,
  waits: `${say(ok)}await new Promise(() => {})`,
  usage: 'process.exit(2)',
};
const run = async (name: string): Promise<Line[]> => (await runWorker(name, name === 'missing' ? 'no-such-program-here' : process.execPath, ['--input-type=module', '-e', SCRIPTS[name] ?? ''])).lines;
const total = async (names: string[], jobs = 3) => tally(names, await sideBySide(names, jobs, run));

test('a pass, a failure and nothing at this level are told apart', async () => {
  const t = await total(['passes', 'fails', 'nothing']);
  assert.deepEqual([t.passed.length, t.failures.map((l) => l.target), t.none, t.exit], [2, ['App 2.0 [latest]'], ['nothing'], EXIT.failed]);
  assert.equal((await total(['passes', 'nothing'])).exit, EXIT.passed, 'a level an app does not have fails nobody');
});

const ENDINGS = [
  // Windows has no signals: there a killed process has an exit code.
  ['killed', /stopped (by SIGKILL|with exit code)/],
  ['crashes', /exit code 1/],
  ['silent', /ended before it was done/],
  ['leaves', /ended before it was done/],
  ['waits', /exit code 13/],
  ['usage', /exit code 2/],
  ['missing', /did not start/],
] as const;
for (const [name, why] of ENDINGS) {
  test(`${name}: fails the run, beside others that pass`, async () => {
    const t = await total(['passes', name, 'nothing']);
    assert.equal(t.exit, EXIT.failed);
    assert.equal(t.failures.length, 1);
    assert.match(t.failures[0].target, why);
  });
}

test('no exit code is not a clean exit, whatever had been printed', () => {
  const printed = `${ok}\n${allPassed(1)}\n`;
  assert.deepEqual(readWorker('a', printed, { code: 0, signal: null }).map((l) => l.result), ['ok']);
  assert.equal(readWorker('a', printed, { code: null, signal: 'SIGKILL' }).at(-1)!.target, 'a (stopped by SIGKILL)');
  assert.equal(readWorker('a', printed, { code: null, signal: null }).at(-1)!.result, 'FAIL');
  assert.equal(readWorker('a', bad, { code: null, signal: 'SIGTERM' }).length, 2, 'the failure it found, and being cut short');
  assert.equal(readWorker('a', ok, { code: 1, signal: null }).at(-1)!.result, 'FAIL', 'an exit code with no failure named');
  assert.equal(readWorker('a', written('none', 'a', 'nothing'), { code: 1, signal: null }).at(-1)!.result, 'FAIL', 'nothing to check, and then a crash');
});

test('nothing checked is not a pass, and an app that never reported is a failure', async () => {
  assert.equal((await total(['nothing'])).exit, EXIT.nothing);
  assert.equal(tally([], []).exit, EXIT.nothing);
  const t = tally(['a', 'b'], [{ result: 'ok', name: 'a', target: 'A' }]);
  assert.deepEqual([t.exit, t.failures[0].target], [EXIT.failed, 'b (never reported)']);
});
