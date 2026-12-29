// No test may touch a data folder somebody uses. Run on its own, without what
// `npm test` sets, a test file once opened ./data in the checkout.

import './isolate.ts';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from '../config.ts';

const here = dirname(fileURLToPath(import.meta.url));
const server = resolve(here, '..');
const scripts = resolve(server, '../scripts');

/** Every file this one loads, now or later: `import`, `export from` and `import()`. Types load nothing. */
function loads(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  let text: string;
  try {
    text = readFileSync(file, 'utf8').replace(/^import type .*$/gm, '');
  } catch {
    return seen; // Not a file of ours: a path inside a string.
  }
  seen.add(file);
  for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+\.(?:ts|mjs))['"]/g)) loads(resolve(dirname(file), m[1]), seen);
  return seen;
}

test('this process has a temporary data folder', () => {
  assert.ok(resolve(config.dataDir).startsWith(resolve(tmpdir()) + sep), config.dataDir);
});

/** The files in a folder that can reach the config or the database, and don't import isolate.ts before anything else. */
function unprotected(dir: string, name: RegExp, first: string) {
  const reach = readdirSync(dir)
    .filter((f) => name.test(f))
    .filter((f) => {
      const all = loads(join(dir, f));
      return all.has(join(server, 'config.ts')) || all.has(join(server, 'db.ts'));
    });
  return { reach, without: reach.filter((f) => /^(?:import|export)\b.*$/m.exec(readFileSync(join(dir, f), 'utf8'))?.[0].trim() !== first) };
}

test('every test that can reach the config or the database sets its own folder first', () => {
  const first = "import './isolate.ts';";
  const { reach, without } = unprotected(here, /\.test\.ts$/, first);
  assert.ok(reach.length > 50, `the search still finds them: ${reach.length}`);
  assert.deepEqual(without, [], `Make "${first}" the first import in these`);
});

test('so does every check script that runs server code itself', () => {
  // Scratch files (_*) aren't in the repository. What check-live loads by name is covered by its own import.
  const first = "import '../server/test/isolate.ts';";
  const { reach, without } = unprotected(scripts, /^(?!_).*\.(?:mjs|ts)$/, first);
  assert.ok(reach.includes('check-live.mjs'));
  assert.deepEqual(without, [], `Make "${first}" the first import in these`);
});

test('a test without its own folder is stopped before it opens one, however it reaches the database', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'pb-forgot-'));
  try {
    const at = (f: string) => JSON.stringify(pathToFileURL(join(server, f)).href);
    const forgot: Record<string, string> = {
      plain: `await import(${at('db.ts')});`,
      key: `await import(${at('vault.ts')});`,
      hidden: `/*\nimport './isolate.ts';\n*/\nconst f = 'db'; await import(${at('')} + \`/\${f}.ts\`);`,
      spawns: `import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(' + JSON.stringify(${at('db.ts')}) + ')'], { encoding: 'utf8' });
if (r.status) throw new Error(r.stderr);`,
      cleaned: `import { spawnSync } from 'node:child_process';
const { cleanVars } = await import(${JSON.stringify(pathToFileURL(join(scripts, 'start-server.ts')).href)});
const r = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(' + JSON.stringify(${at('db.ts')}) + ')'], { encoding: 'utf8', env: cleanVars() });
if (r.status) throw new Error(r.stderr);`,
    };
    for (const [name, text] of Object.entries(forgot)) writeFileSync(join(cwd, `${name}.test.ts`), text);
    mkdirSync(join(cwd, 'used'));
    for (const given of [undefined, join(cwd, 'used')]) {
      const vars: Record<string, string | undefined> = { ...process.env, DATA_DIR: given };
      if (!given) delete vars.DATA_DIR;
      delete vars.NODE_TEST_CONTEXT;
      // A temp folder of its own: cwd is inside the real one, which would count as disposable.
      for (const k of ['TMPDIR', 'TEMP', 'TMP']) vars[k] = join(cwd, 'tmp');
      for (const name of Object.keys(forgot)) {
        for (const runner of ['spawns', 'cleaned'].includes(name) ? [['--test']] : [['--test'], []]) {
          const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', ...runner, `${name}.test.ts`], { cwd, env: vars, encoding: 'utf8', timeout: 60_000 });
          assert.notEqual(r.status, 0, `${name} ${runner} was let through`);
          assert.match(r.stdout + r.stderr, /A test tried to use a real data folder/, name);
        }
      }
    }
    assert.deepEqual(readdirSync(cwd).sort(), [...Object.keys(forgot).map((n) => `${n}.test.ts`), 'used'].sort(), 'nothing was made');
    assert.deepEqual(readdirSync(join(cwd, 'used')), []);
    // The same server code outside a test: unchanged.
    const vars: Record<string, string | undefined> = { ...process.env };
    delete vars.DATA_DIR;
    delete vars.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `await import(${at('db.ts')});`], { cwd, env: vars, encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(readdirSync(join(cwd, 'data')).includes('patchboard.db'), './data stays the default');
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('a test run by itself leaves ./data and the folder in DATA_DIR alone', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'pb-somebody-'));
  try {
    const look = () =>
      readdirSync(cwd, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => `${join(e.parentPath, e.name)} ${readFileSync(join(e.parentPath, e.name), 'utf8')}`)
        .sort();
    // No database at all in ./data, so one made there shows; a file in the other, so a change shows.
    mkdirSync(join(cwd, 'data'));
    mkdirSync(join(cwd, 'used'));
    writeFileSync(join(cwd, 'used', 'secret.key'), 'made-up');
    const before = look();
    for (const given of [undefined, join(cwd, 'used')]) {
      const env: Record<string, string | undefined> = { ...process.env, DATA_DIR: given };
      if (!given) delete env.DATA_DIR;
      // Left in, the inner run reports to this one instead of running on its own.
      delete env.NODE_TEST_CONTEXT;
      const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', join(here, 'firstrun.test.ts')], { cwd, env, encoding: 'utf8', timeout: 60_000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /pass [1-9]/);
      assert.deepEqual(look(), before, given ? 'the folder in DATA_DIR changed' : './data changed');
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
