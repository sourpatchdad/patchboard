// Starts an image as a demo and checks it is whole: healthy, every packaged
// file served, the Docker CLI in the full image and not in the slim one, and
// for a release its version. CI runs it on the images it builds, and a
// release on each image it is about to publish, on both kinds of processor.
//
//   node scripts/check-image.ts <image> full|slim [version]

import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [image, target, version] = process.argv.slice(2);
if (!image || !['full', 'slim'].includes(target)) throw new Error('Name an image, then full or slim.');
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const problems: string[] = [];
const run = process.env.DEV_RUN;
const labels = run ? ['dev.disposable=1', 'dev.project=patchboard', `dev.run=${run}`].flatMap((l) => ['--label', l]) : [];
const id = docker('run', '-d', ...labels, '-e', 'DEMO=1', '-p', '127.0.0.1::3200', '--health-interval=2s', image);
try {
  const state = () => docker('inspect', '-f', '{{.State.Status}} {{.State.Health.Status}}', id);
  for (const end = Date.now() + 90_000; state() === 'running starting' && Date.now() < end; ) await new Promise((r) => setTimeout(r, 500));
  if (state() !== 'running healthy') throw new Error(`it did not become healthy (${state()})`);
  const base = `http://${docker('port', id, '3200/tcp').split('\n')[0]}`;
  if (spawnSync(process.execPath, [fileURLToPath(new URL('check-assets.mjs', import.meta.url)), base], { stdio: 'inherit' }).status !== 0) problems.push('its files are not all served');
  const has = (...cmd: string[]) => spawnSync('docker', ['exec', id, ...cmd], { stdio: 'ignore' }).status === 0;
  if (target === 'full' && !(has('docker', '--version') && has('docker', 'compose', 'version'))) problems.push('the Docker CLI or its compose plugin is missing');
  if (target === 'slim' && has('docker', '--version')) problems.push('the slim image has the Docker CLI in it');
  if (version) {
    const says = ((await (await fetch(`${base}/api/self/releases`)).json()) as { version: string }).version;
    if (says !== version) problems.push(`its version reads ${says}, not ${version}`);
  }
} catch (e) {
  problems.push((e as Error).message);
} finally {
  if (problems.length) spawnSync('docker', ['logs', id], { stdio: 'inherit' });
  docker('rm', '-f', '-v', id);
}
if (problems.length) {
  console.error(`${image} (${target}): ${problems.join('; ')}.`);
  process.exit(1);
}
console.log(`${image} (${target}) starts, and holds what it should.`);
