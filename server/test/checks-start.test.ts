import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { knownFlags, pick } from '../../scripts/pick.ts';
import { cleanVars, ServerStopped, startServer } from '../../scripts/start-server.ts';

// What the browser checks and the start-up tests lean on: a server that is
// ready, or an error that says why not, and flags that never pick nothing.

const dir = mkdtempSync(join(tmpdir(), 'pb-start-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const script = (name: string, text: string): string => {
  const file = join(dir, name);
  writeFileSync(file, text);
  return file;
};

test('a ready server answers at once, and stopping it takes its folder along', async () => {
  const s = await startServer({ only: cleanVars(), vars: { DEMO: '1' } });
  assert.equal((await fetch(`${s.base}/healthz`)).status, 200);
  await s.stop();
  assert.equal(existsSync(s.dir), false);
});

test('a server that refuses to start fails at once, with its own words', async () => {
  await assert.rejects(startServer({ only: cleanVars(), vars: { AUTH: 'passwrd' } }), (e: Error) => {
    assert.ok(e instanceof ServerStopped);
    assert.equal(e.code, 1);
    assert.match(e.message, /exit code 1/);
    assert.match(e.message, /isn't a sign-in mode/);
    return true;
  });
});

test('one that never gets ready is a different error, after the time it was given', async () => {
  const entry = script('slow.mjs', "console.log('still loading'); setInterval(() => {}, 1000);");
  await assert.rejects(startServer({ entry, only: cleanVars(), timeout: 1500 }), (e: Error) => {
    assert.ok(!(e instanceof ServerStopped));
    assert.match(e.message, /still starting after 1\.5 seconds/);
    assert.match(e.message, /still loading/);
    return true;
  });
});

test('a process the server leaves behind, still holding its output, does not hold up stopping it', async () => {
  const child = "setTimeout(() => {}, 15000)";
  const entry = script('leaves.mjs', `import { spawn } from 'node:child_process';
spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref();
console.log('patchboard: listening on :1');
setInterval(() => {}, 1000);`);
  const s = await startServer({ entry, only: cleanVars() });
  const from = Date.now();
  await s.stop('SIGKILL');
  assert.ok(Date.now() - from < 10_000, 'stopped without waiting for the other one');
});

test('a flag picks what it names, and a name that is not there stops the check', () => {
  const all = ['/', '/media', '/server'];
  assert.deepEqual(pick([], '--only', all, 'page'), all);
  assert.deepEqual(pick(['--only=/server,/'], '--only', all, 'page'), ['/', '/server']);
  assert.throws(() => pick(['--only=/medai'], '--only', all, 'page'), /no page "\/medai".* There is: \/, \/media, \/server/);
  assert.throws(() => pick(['--only=/media,/nope'], '--only', all, 'page'), /"\/nope"/, 'one good name does not hide a bad one');
  assert.throws(() => pick(['--only='], '--only', all, 'page'), /no page ""/);
  assert.throws(() => pick(['--only=/', '--only=/media'], '--only', all, 'page'), /2 times/);
  assert.throws(() => pick(['--only=C:/Program Files/Git/media'], '--only', all, 'page'), /MSYS_NO_PATHCONV/);
  assert.throws(() => knownFlags(['--onyl=/'], ['--full'], ['--only']), /No such flag: --onyl=\/.*--full, --only=\.\.\./);
  assert.doesNotThrow(() => knownFlags(['--full', '--only=/'], ['--full'], ['--only']));
});

test('the browser checks refuse a page, size or look they do not have, before anything starts', () => {
  for (const [file, ...args] of [
    ['check-fit', '--only=/nowhere'],
    ['check-fit', '--size=iphone,kiosk'],
    ['check-fit', '--look=paper'],
    ['check-fit', '--page=/media'],
    ['check-wall', '--only=wall-nowhere'],
    ['check-household', '--only=nowhere'],
    ['check-steady', '--only=/nowhere'],
  ]) {
    const r = spawnSync(process.execPath, [`scripts/${file}.mjs`, ...args], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.status, 1, `${file} ${args} fails: ${r.stdout}`);
    assert.match(r.stderr, /no (page|size|look|wall layout) "|No such flag/, `${file} ${args}`);
  }
});
