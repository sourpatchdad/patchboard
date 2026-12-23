// Runs an adapter against the real app, in throwaway containers on this
// machine. Fixtures prove the mapping; this proves the app still answers the
// request, which is what breaks when an app retires an API version.
//
//   node scripts/check-live.mjs paperless          start, check, remove
//   node scripts/check-live.mjs paperless --keep   leave it running to look at
//   node scripts/check-live.mjs                    every app in scripts/live/
//   node scripts/check-live.mjs --pinned           only the releases named by version
//   node scripts/check-live.mjs --latest           only what each app published last
//   node scripts/check-live.mjs --jobs=3           three apps side by side
//
// The two levels answer different questions. A pinned release doesn't change,
// so a failure there is Patchboard's. A failure on the latest alone is the
// app's news: it changed something, and the pinned one says what still works.
// A target is the latest when its service in the compose file has
// `pull_policy: always`, or `build` for an app built from its main branch.
//
// Needs Docker. Each app is two files in scripts/live/: <name>.yml, a compose
// file whose ports bind to 127.0.0.1, and <name>.mjs, which exports `targets`
// ({ name, url }), `ready(target)` and `check(target, tools)`. `check` fills
// the app with known data, calls the adapter and asserts what it reads. The
// tools: `until(test, what, seconds)` waits for something to become true,
// `withSettings(values, fn)` runs fn with those settings in place of saved
// ones (so an adapter factory reads them), and `exec(service, ...command)`
// runs a command in one of the app's containers and returns what it printed.
// Not part of CI: the images are large and the answer depends on what the
// app's authors published today. Run it when you touch an adapter it covers.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { withConfig } from '../server/config.ts';
import { knownFlags } from './pick.ts';

const here = join(dirname(fileURLToPath(import.meta.url)), 'live');
const args = process.argv.slice(2);
knownFlags(args.filter((a) => a.startsWith('--')), ['--keep', '--pinned', '--latest'], ['--jobs']);
const keep = args.includes('--keep');
const level = args.includes('--pinned') ? 'pinned' : args.includes('--latest') ? 'latest' : null;
if (args.includes('--pinned') && args.includes('--latest')) throw new Error('--pinned and --latest are the two halves. Leave both out to run everything.');
const jobs = Number(args.find((a) => a.startsWith('--jobs='))?.slice(7) ?? 1);
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 6) throw new Error('--jobs takes a number from 1 to 6.');
const known = readdirSync(here).filter((f) => f.endsWith('.yml')).map((f) => f.slice(0, -4)).sort();
const names = args.filter((a) => !a.startsWith('--'));
const wanted = names.length ? names : known;

const unknown = wanted.filter((n) => !known.includes(n) || !existsSync(join(here, `${n}.mjs`)));
if (unknown.length || !wanted.length) {
  console.error(`No live check for: ${unknown.join(', ') || '(none given)'}. There is one for: ${known.join(', ') || 'nothing yet'}.`);
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Asks every two seconds until `test` says yes, or fails after `seconds` saying what never happened. */
async function until(test, what, seconds = 120) {
  const end = Date.now() + seconds * 1000;
  let last = '';
  for (;;) {
    try {
      if (await test()) return;
    } catch (err) {
      last = err.message;
    }
    if (Date.now() > end) throw new Error(`Waited ${seconds}s and never saw: ${what}${last ? ` (${last})` : ''}`);
    await sleep(2000);
  }
}

function compose(name, ...rest) {
  const res = spawnSync('docker', ['compose', '-p', `patchboard-live-${name}`, '-f', join(here, `${name}.yml`), ...rest], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (res.error) throw new Error(`Docker did not run: ${res.error.message}`);
  return res.status ?? 1;
}

/** A command inside one of the app's containers: what it printed, or an error with its complaint. */
function execIn(name, service, ...command) {
  const res = spawnSync('docker', ['compose', '-p', `patchboard-live-${name}`, '-f', join(here, `${name}.yml`), 'exec', '-T', service, ...command], { encoding: 'utf8' });
  if (res.error) throw new Error(`Docker did not run: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${command[0]} in ${service} exited ${res.status}: ${(res.stderr || res.stdout).trim().slice(0, 300)}`);
  return res.stdout;
}

/** The services of a compose file, with the port each answers on and whether it follows the app's latest. */
function services(name) {
  const file = parse(readFileSync(join(here, `${name}.yml`), 'utf8'), { merge: true });
  return Object.entries(file.services).map(([id, s]) => ({ id, latest: ['always', 'build'].includes(s.pull_policy), ports: (s.ports ?? []).map((p) => /127\.0\.0\.1:(\d+):/.exec(p)?.[1]) }));
}
const lines = [];
const say = (result, name, target, text) => {
  lines.push({ result, name, target });
  console.log(`${result.padEnd(5)} ${target}: ${text}`);
};

async function run(name) {
  const app = await import(pathToFileURL(join(here, `${name}.mjs`)).href);
  const tools = { until, withSettings: withConfig, exec: (service, ...command) => execIn(name, service, ...command) };
  const all = services(name);
  const every = app.targets.map((t) => ({ ...t, from: all.find((s) => s.ports.includes(new URL(t.url).port)) }));
  const lost = every.find((t) => !t.from);
  if (lost) return say('FAIL', name, lost.name, `no service in ${name}.yml answers on ${new URL(lost.url).port}, so its level is unknown`);
  const targets = every.filter((t) => !level || (t.from.latest ? 'latest' : 'pinned') === level);
  console.log(`\n== ${name}`);
  if (!targets.length) return say('none', name, name, `nothing ${level} to check`);
  // Everything but the other level's own servers: a helper, such as a worker, serves without being named.
  const left = every.filter((t) => !targets.includes(t)).map((t) => t.from.id);
  const wantedServices = left.length ? all.map((s) => s.id).filter((id) => !left.includes(id)) : [];
  // Always from empty, so a check asserts exact counts.
  compose(name, 'down', '--volumes', '--remove-orphans');
  try {
    if (compose(name, 'up', '--detach', '--quiet-pull', ...wantedServices) !== 0) throw new Error('docker compose up failed');
    for (const target of targets) {
      try {
        await until(() => app.ready(target), `${target.name} answering`, 240);
        say('ok', name, target.name, await app.check(target, tools));
      } catch (err) {
        say('FAIL', name, `${target.name} [${target.from.latest ? 'latest' : 'pinned'}]`, err.message);
      }
    }
  } catch (err) {
    say('FAIL', name, name, err.message);
  } finally {
    if (keep) console.log(`Left running. Remove with: docker compose -p patchboard-live-${name} -f scripts/live/${name}.yml down --volumes`);
    else compose(name, 'down', '--volumes', '--remove-orphans');
  }
}

/** The same in a process of its own, printed in one piece: settings are one per process, so apps can't share one side by side. */
function apart(name) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url), name, ...args.filter((a) => a.startsWith('--') && !a.startsWith('--jobs='))], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.once('close', (code) => {
      // Docker's own progress is worth reading only when something went wrong.
      const results = out.split('\n').filter((l) => /^(ok|FAIL|none) /.test(l));
      console.log(code && !results.some((l) => l.startsWith('none')) ? out : `\n== ${name}\n${results.join('\n')}`);
      for (const l of results) lines.push({ result: l.slice(0, 5).trim(), name, target: l.slice(6).split(': ')[0] });
      // Nothing at this level is not a failure; stopping without a word is.
      if (code && !results.some((l) => /^(FAIL|none)/.test(l))) lines.push({ result: 'FAIL', name, target: `${name} (stopped with exit code ${code})` });
      resolve();
    });
  });
}

if (jobs === 1 || wanted.length === 1) for (const name of wanted) await run(name);
else {
  const queue = [...wanted];
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (queue.length) await apart(queue.shift());
  }));
}
const passed = lines.filter((l) => l.result === 'ok');
const failures = lines.filter((l) => l.result === 'FAIL');
const none = lines.filter((l) => l.result === 'none').map((l) => l.name);
if (none.length) console.log(`\nNothing ${level} to check for: ${none.join(', ')}.`);
if (failures.length) console.log(`\n${failures.length} of ${failures.length + passed.length} live checks failed:\n${failures.map((l) => `  ${l.name}: ${l.target}`).join('\n')}`);
if (failures.length && failures.every((l) => l.target.endsWith('[latest]')))
  console.log(level === 'latest' ? '\nRun these with --pinned too: if that passes, the app changed and Patchboard has to follow.' : "\nOnly the newest releases failed, so look at what those apps changed. .github/CONTRIBUTING.md says how to follow them.");
if (!failures.length && !passed.length) console.log('\nNo live check ran.');
else if (!failures.length) console.log(`\nAll ${passed.length} live checks passed.`);
process.exit(failures.length || !passed.length ? 1 : 0);
