// Updates end to end, against a stand-in Docker: an API on a socket that
// holds containers, images and tags, and a docker CLI that forwards each
// command to it. Pulls and recreates change that state as Docker would, so
// every path runs for real: success, already newest, failed pull, failed
// recreate, unhealthy then rollback, Patchboard updating itself, and two
// clicks at once.

import './isolate.ts';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, beforeEach, test } from 'node:test';
import { cleanVars } from '../../scripts/start-server.ts';
import type { Container, UpdateJob } from '../../shared/types.ts';
import { config, withConfig } from '../config.ts';
import { mountProblem, type ComposeFile, type Listed, type Mount } from '../update-guards.ts';
import { clearUpdate, pendingUpdates, recordDiunNotice } from '../updates.ts';
import { changesLink } from '../selfcheck.ts';
import { checkSelfImage, eligibility, getBatch, latestJobFor, rememberSameImage, resetUpdaterForTests, restartUpdaterForTests, selfCheckStatus, startBatch, startRollback, startUpdate, stopBatch, useDockerForTests, watchBatchEnd, watchJob } from '../updater.ts';

const dir = mkdtempSync(join(tmpdir(), 'pb-update-'));
const composeFile = join(dir, 'compose.yml');
writeFileSync(composeFile, 'services: {}\n');
const sock = process.platform === 'win32' ? `\\\\.\\pipe\\pb-docker-${process.pid}` : join(dir, 'docker.sock');

// The stand-in CLI: posts its arguments to the stand-in API and exits as told.
const cli = join(dir, 'docker-cli.mjs');
writeFileSync(
  cli,
  `import http from 'node:http';
const [sock, ...args] = process.argv.slice(2);
const req = http.request({ socketPath: sock, method: 'POST', path: '/_cli' }, (res) => {
  let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { const r = JSON.parse(b); if (r.out) console.log(r.out); process.exit(r.code); });
});
req.end(JSON.stringify(args));
`,
);

type Ctr = { Id?: string; Name: string; Image: string; Config: { Image: string; Labels: Record<string, string>; Env?: string[] }; State: { Status: string; Health?: { Status: string } }; Mounts?: Mount[] };
const OLD = 'sha256:' + 'a'.repeat(64);
const NEW = 'sha256:' + 'b'.repeat(64);
const REF = 'lscr.io/linuxserver/sonarr:latest';

let containers: Record<string, Ctr>;
let images: Record<string, { Id: string; RepoDigests: string[]; Config?: { Env: string[] } }>;
let calls: string[][];
/** Containers beside the updatable ones, as Docker's list has them. Null: the list can't be read. */
let others: Listed[] | null;
/** What the next commands do. */
/** What `compose config` prints for the next checks; null: it fails. */
let resolves: ((service: string) => ComposeFile) | null;
/** The same file before its variables are filled in, and the variables set here. */
let raw: (service: string) => ComposeFile;
let setHere: string[];
/** Compose too old for --no-env-resolution, or a file out of reach with it. */
let oldCompose = false;
let plan: { onPull?: () => void; pullTo: string; pullFails?: boolean; upFails?: boolean; health?: string; slowUp?: number };

const labels = (service: string) => ({
  'com.docker.compose.project': 'media',
  'com.docker.compose.service': service,
  'com.docker.compose.project.working_dir': dir,
  'com.docker.compose.project.config_files': composeFile,
});

/** A container's id: its own, or one made from its name. */
const idOf = (c: Ctr) => c.Id ?? Buffer.from(c.Name).toString('hex').padEnd(64, '0');

function reset(): void {
  containers = {
    sonarr: { Name: '/sonarr', Image: OLD, Config: { Image: REF, Labels: labels('sonarr') }, State: { Status: 'running', Health: { Status: 'healthy' } } },
  };
  images = { [REF]: { Id: OLD, RepoDigests: [] }, [OLD]: { Id: OLD, RepoDigests: [] }, [NEW]: { Id: NEW, RepoDigests: [] } };
  calls = [];
  others = [];
  oldCompose = false;
  raw = (service) => ({ services: { [service]: {} } });
  setHere = [];
  resolves = (service) => ({ services: { [service]: {} } });
  plan = { pullTo: NEW, health: 'healthy' };
}

const server: Server = createServer((req, res) => {
  const url = new URL(req.url!, 'http://docker');
  const json = (code: number, body: unknown) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(body)));
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (url.pathname === '/containers/json') return others ? json(200, [...Object.values(containers).map((c) => ({ Id: idOf(c), Names: [c.Name], Labels: c.Config.Labels, HostConfig: { NetworkMode: 'media_default' } })), ...others]) : json(500, {});
    const ctr = /^\/containers\/([^/]+)\/json$/.exec(url.pathname);
    if (ctr) {
      const c = containers[decodeURIComponent(ctr[1])];
      return c ? json(200, { ...c, Id: idOf(c) }) : json(404, { message: 'No such container' });
    }
    const img = /^\/images\/(.+)\/json$/.exec(url.pathname);
    if (img) {
      const i = images[decodeURIComponent(img[1])];
      return i ? json(200, i) : json(404, { message: 'No such image' });
    }
    const tag = /^\/images\/(.+)\/tag$/.exec(url.pathname);
    if (tag && req.method === 'POST') {
      const i = images[decodeURIComponent(tag[1])];
      if (!i) return json(404, {});
      images[`${url.searchParams.get('repo')}:${url.searchParams.get('tag')}`] = i;
      return json(201, {});
    }
    if (url.pathname === '/_cli') {
      const args = JSON.parse(body) as string[];
      if (args.includes('--environment')) return json(200, { code: 0, out: ['PATH=/bin', 'HOME=/root', ...setHere.map((k) => `${k}=SECRET123`)].join('\n') });
      if (args.includes('--no-interpolate')) return json(200, { code: 0, out: JSON.stringify(raw(args.at(-1)!)) });
      if (args.includes('config')) return json(200, resolves && !(oldCompose && args.includes('--no-env-resolution')) ? { code: 0, out: JSON.stringify(resolves(args.at(-1)!)) } : { code: 1, out: 'invalid interpolation format for "SECRET123"' });
      calls.push(args);
      const service = args[args.length - 1];
      if (args.includes('pull')) {
        plan.onPull?.();
        if (plan.pullFails) return json(200, { code: 1, out: 'Error response from daemon: unauthorized, see https://registry.example/token?apikey=SECRET123' });
        images[REF] = images[plan.pullTo];
        return json(200, { code: 0, out: 'latest: Pulling from linuxserver/sonarr\nStatus: Downloaded newer image' });
      }
      if (args.includes('up')) {
        if (plan.upFails) return json(200, { code: 1, out: 'Error: port is already allocated' });
        const c = containers[service];
        const finish = () => {
          c.Image = images[c.Config.Image].Id;
          c.State = { Status: 'running', Health: plan.health ? { Status: plan.health } : undefined };
          json(200, { code: 0, out: ` Container ${service}  Recreated` });
        };
        return plan.slowUp ? setTimeout(finish, plan.slowUp) : finish();
      }
      if (args[0] === 'run') return json(200, { code: 0, out: 'f00d' });
      if (args.at(-1) === 'version') return json(200, { code: 0, out: 'Docker Compose version v2.40.0' });
      return json(200, { code: 1, out: `unexpected: docker ${args.join(' ')}` });
    }
    json(404, {});
  });
});

before(async () => {
  await new Promise<void>((ok) => server.listen(sock, ok));
  useDockerForTests({ command: process.execPath, prefix: [cli, sock], cli: true, pollMs: 15, healthMs: 400, autoRollback: false });
});
after(() => {
  server.close();
  useDockerForTests({ command: 'docker', prefix: [], pollMs: 3000, healthMs: 120_000 });
});
beforeEach(reset);

const ctr = (name: string): Container => ({ name, image: REF, imageId: containers[name]?.Image ?? OLD, state: 'running' }) as Container;
const docker = <T>(fn: () => Promise<T>) => withConfig({ DOCKER_SOCKET: sock }, fn);

/** The job once it stops running. */
function settled(first: UpdateJob): Promise<UpdateJob> {
  return new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error(`job still ${first.status}`)), 5000);
    const off = watchJob(first.id, (j) => {
      if (j.status === 'running' || j.status === 'queued') return;
      clearTimeout(t);
      queueMicrotask(() => off());
      ok(j);
    });
  });
}
const stepOf = (j: UpdateJob, key: string) => j.steps.find((s) => s.key === key)?.status;

test('an update pulls, recreates, waits for healthy, and says what changed', async () => {
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'done', j.error ?? '');
  assert.deepEqual(j.steps.map((s) => s.status), ['done', 'done', 'done']);
  assert.equal(j.from, 'a'.repeat(12));
  assert.equal(j.to, 'b'.repeat(12));
  assert.equal(containers.sonarr.Image, NEW);
  assert.deepEqual(
    calls.map((c) => c.slice(c.indexOf('-f') + 2).join(' ')),
    ['pull sonarr', 'up -d --no-deps --pull never sonarr'],
    'only this service, with the image just pulled',
  );
});

test('a second update waits for the first, says what for, and starts on its own', async () => {
  containers.radarr = { Name: '/radarr', Image: OLD, Config: { Image: REF, Labels: labels('radarr') }, State: { Status: 'running', Health: { Status: 'healthy' } } };
  plan.slowUp = 150;
  const first = await docker(() => startUpdate(ctr('sonarr'), async () => true, () => {}));
  const second = await docker(() => startUpdate(ctr('radarr'), async () => true, () => {}));
  assert.equal(first.status, 'running');
  assert.equal(second.status, 'queued');
  assert.equal(second.waitingFor, 'sonarr');
  const again = await docker(() => startUpdate(ctr('radarr'), async () => true, () => {}));
  assert.equal(again.id, second.id, 'pressing Update again follows the same job');
  const [a, b] = await Promise.all([settled(first), settled(second)]);
  assert.equal(a.status, 'done', a.error ?? '');
  assert.equal(b.status, 'done', b.error ?? '');
  assert.ok(b.startedAt >= (a.finishedAt ?? 0), 'one at a time');
  assert.equal(containers.radarr.Image, NEW);
});

test('a re-published tag: the pull finds nothing new, nothing restarts, and the update mark clears', async () => {
  recordDiunNotice({ image: REF, digest: 'sha256:c' } as never, [ctr('sonarr')]);
  assert.ok(pendingUpdates().sonarr, 'marked by Diun');
  plan.pullTo = OLD;
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'done');
  assert.deepEqual(j.steps.map((s) => s.status), ['done', 'skipped', 'skipped']);
  assert.equal(calls.length, 1, 'no recreate');
  assert.equal(pendingUpdates().sonarr, undefined);
});

test('a failed pull stops at the pull, masks keys in the output, and offers no rollback', async () => {
  plan.pullFails = true;
  const first = await docker(() => startUpdate(ctr('sonarr'), async () => true, () => {}));
  const j = await settled(first);
  assert.equal(j.status, 'failed');
  assert.equal(stepOf(j, 'pull'), 'failed');
  assert.equal(stepOf(j, 'recreate'), 'waiting');
  assert.match(j.error ?? '', /pull exited with 1/);
  assert.ok(j.log.some((l) => l.includes('apikey=••••')) && !j.log.some((l) => l.includes('SECRET123')), 'keys masked');
  assert.equal(containers.sonarr.Image, OLD, 'still on the old image');
  await assert.rejects(docker(() => startRollback(j.id, () => {})), /nothing to roll back/i);
});

test('a failed recreate is reported at that step, and the next update can start', async () => {
  plan.upFails = true;
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'failed');
  assert.equal(stepOf(j, 'recreate'), 'failed');
  plan.upFails = false;
  const again = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(again.status, 'done', 'the one-job slot was freed');
});

test('an unhealthy container fails the update, and rollback puts the old image back', async () => {
  plan.health = 'unhealthy';
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'failed');
  assert.equal(stepOf(j, 'healthy'), 'failed');
  assert.match(j.error ?? '', /Not healthy after .* \(unhealthy\)/);
  assert.equal(containers.sonarr.Image, NEW, 'running the bad image');

  plan.health = 'healthy';
  const rb = await docker(async () => settled(await startRollback(j.id, () => {})));
  assert.equal(rb.status, 'done', rb.error ?? '');
  assert.equal(rb.kind, 'rollback');
  assert.equal(images[REF].Id, OLD, 'the tag points at the previous image again');
  assert.equal(containers.sonarr.Image, OLD, 'and the container runs it');
});

test('a rollback still works after Patchboard restarts', async () => {
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'done', j.error ?? '');
  assert.equal(containers.sonarr.Image, NEW);
  restartUpdaterForTests();
  assert.equal(latestJobFor('sonarr')?.id, j.id, 'the page still finds the update, and offers to undo it');
  const rb = await docker(async () => settled(await startRollback(j.id, () => {})));
  assert.equal(rb.status, 'done', rb.error ?? '');
  assert.equal(containers.sonarr.Image, OLD, 'the previous image runs again');
});

/** Wait until this container's job reaches a step. */
async function until(container: string, key: string, status: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (latestJobFor(container)?.steps.find((s) => s.key === key)?.status === status) return;
    await new Promise((ok) => setTimeout(ok, 5));
  }
  throw new Error(`${container} never reached ${key} ${status}`);
}

for (const [stage, key] of [['recreating the container', 'recreate'], ['waiting for it to be healthy', 'healthy']] as const) {
  test(`an update cut off by a restart while ${stage} says so, and can still be rolled back`, async () => {
    if (key === 'recreate') plan.slowUp = 300;
    else plan.health = 'starting';
    const j = await docker(() => startUpdate(ctr('sonarr'), async () => true, () => {}));
    await until('sonarr', key, 'running');
    restartUpdaterForTests();
    const after = latestJobFor('sonarr');
    assert.equal(after?.id, j.id);
    assert.equal(after?.status, 'failed');
    assert.match(after?.error ?? '', /restarted before this finished/);
    assert.equal(stepOf(after!, key), 'failed', `${key} is where it stopped`);
    assert.ok(!after?.steps.some((s) => s.status === 'running'), 'no step is left spinning');
    // The process that was cut off is gone in real life; here it runs on, so let it end first.
    await new Promise((ok) => setTimeout(ok, 500));
    plan.slowUp = 0;
    plan.health = 'healthy';
    const rb = await docker(async () => settled(await startRollback(j.id, () => {})));
    assert.equal(rb.status, 'done', rb.error ?? '');
    assert.equal(containers.sonarr.Image, OLD, 'the previous image runs again');
  });
}

/** A job as Patchboard saves it. */
const savedJob = (id: string, o: Partial<UpdateJob> & { oldImageId?: string; compose?: string[] } = {}) => ({
  id, container: 'sonarr', kind: 'update', status: 'done', log: ['pulled'], startedAt: Date.now() - 60_000, finishedAt: Date.now() - 50_000, from: 'a'.repeat(12), to: 'b'.repeat(12),
  steps: [{ key: 'pull', label: 'Pull the image', status: 'done' }, { key: 'recreate', label: 'Recreate the container', status: 'done' }, { key: 'healthy', label: 'Wait', status: 'done' }],
  oldImageId: OLD, compose: ['compose', '-p', 'media', '-f', composeFile], ...o,
});
const cutOff = (id: string, o: Parameters<typeof savedJob>[1] = {}) =>
  savedJob(id, { status: 'running', finishedAt: undefined, startedAt: Date.now() - 1000, steps: [{ key: 'pull', label: 'Pull the image', status: 'done' }, { key: 'recreate', label: 'Recreate the container', status: 'running' }, { key: 'healthy', label: 'Wait', status: 'waiting' }], ...o });

test('an update cut off by a restart is recorded once, however many restarts follow', async () => {
  const { kvGet, kvSet } = await import('../db.ts');
  // A full history of real ones, for two containers.
  const real = Array.from({ length: 20 }, (_, i) => ({ at: 1_000_000 - i, kind: 'update', status: 'done', from: `old${i}`, to: `new${i}`, tookMs: 5 }));
  kvSet('update-history', { sonarr: real, radarr: real });
  kvSet('update-jobs', [cutOff('cut')]);
  type Kept = { sonarr: { status: string; at: number; error?: string }[]; radarr: object[] };
  let first = '';
  for (let i = 1; i <= 25; i++) {
    restartUpdaterForTests();
    const history = kvGet<Kept>('update-history')!;
    assert.equal(history.sonarr.filter((h) => h.status === 'failed').length, 1, `one record after restart ${i}`);
    const now = JSON.stringify([kvGet('update-jobs'), history]);
    first ||= now;
    assert.equal(now, first, `restart ${i} changed what was saved`);
    await new Promise((ok) => setTimeout(ok, 2));
  }
  const history = kvGet<Kept>('update-history')!;
  assert.match(history.sonarr[0].error!, /restarted before this finished/);
  assert.deepEqual(history.sonarr.slice(1), real.slice(0, 19), 'the real ones are all there but the oldest, which made room for it');
  assert.deepEqual(history.radarr, real, 'and the other container has all of its own');
  const [saved] = kvGet<ReturnType<typeof savedJob>[]>('update-jobs')!;
  assert.equal(saved.status, 'failed');
  assert.deepEqual([saved.oldImageId, saved.compose, saved.from, saved.to], [OLD, ['compose', '-p', 'media', '-f', composeFile], 'a'.repeat(12), 'b'.repeat(12)], 'what a rollback needs is kept');
  assert.deepEqual(saved.steps.map((s) => s.status), ['done', 'failed', 'waiting']);
  // Still undone after all those restarts.
  containers.sonarr.Image = NEW;
  const rb = await docker(async () => settled(await startRollback('cut', () => {})));
  assert.equal(rb.status, 'done', rb.error ?? '');
  assert.equal(containers.sonarr.Image, OLD);
});

test('a restart leaves finished updates as they are, and lets go of waiting ones for good', async () => {
  const { kvGet, kvSet } = await import('../db.ts');
  kvSet('update-history', null);
  const done = savedJob('done');
  const failed = savedJob('failed', { container: 'radarr', status: 'failed', error: 'exited 1' });
  kvSet('update-jobs', [done, failed]);
  const before = JSON.stringify(kvGet('update-jobs'));
  restartUpdaterForTests();
  restartUpdaterForTests();
  assert.equal(JSON.stringify(kvGet('update-jobs')), before, 'nothing was cut off, so nothing was written');
  assert.equal(kvGet('update-history'), null);

  // Sonarr's update is behind three that never ran: the newest two per
  // container is a rule for later, and a restart doesn't take the rollback.
  const waiting = [1, 2, 3].map((n) => cutOff(`waiting${n}`, { status: 'queued', waitingFor: 'plex', startedAt: Date.now() - n }));
  kvSet('update-jobs', [done, failed, ...waiting]);
  restartUpdaterForTests();
  const saved = JSON.stringify(kvGet('update-jobs'));
  await new Promise((ok) => setTimeout(ok, 5));
  restartUpdaterForTests();
  assert.equal(JSON.stringify(kvGet('update-jobs')), saved);
  const jobs = kvGet<UpdateJob[]>('update-jobs')!;
  assert.deepEqual(jobs.map((j) => [j.id, j.status]), [['done', 'done'], ['failed', 'failed'], ['waiting1', 'cancelled'], ['waiting2', 'cancelled'], ['waiting3', 'cancelled']]);
  assert.ok(jobs.slice(2).every((j) => j.finishedAt && !j.waitingFor));
  assert.equal(kvGet('update-history'), null, 'one that never started is no history');
  assert.equal(latestJobFor('sonarr')?.id, 'done');
  containers.sonarr.Image = NEW;
  const rb = await docker(async () => settled(await startRollback('done', () => {})));
  assert.equal(rb.status, 'done', rb.error ?? '');
});

test('the record and the mark that it was made land together', async () => {
  const { kvGet, kvSet } = await import('../db.ts');
  kvSet('update-history', null);
  kvSet('update-jobs', [cutOff('cut')]);
  const db = new DatabaseSync(join(config.dataDir, 'patchboard.db'));
  db.exec("create trigger no_jobs before insert on kv when new.k = 'update-jobs' begin select raise(abort, 'disk full'); end");
  try {
    assert.throws(restartUpdaterForTests, /disk full/);
    assert.equal(kvGet('update-history'), null, 'a start that fails between the two leaves neither');
  } finally {
    db.exec('drop trigger no_jobs');
    db.close();
  }
  restartUpdaterForTests();
  assert.equal(kvGet<{ sonarr: object[] }>('update-history')!.sonarr.length, 1);
});

for (const demo of [false, true]) {
  test(`three real starts ${demo ? 'in demo mode touch none of it' : 'after a cut-off update record it once'}`, () => {
    const data = mkdtempSync(join(tmpdir(), 'pb-restart-'));
    const url = (p: string) => new URL(p, import.meta.url).href;
    const start = (code: string) => {
      const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `const db = await import('${url('../db.ts')}'); ${code}; process.exit(0)`], {
        env: { ...cleanVars(), DATA_DIR: data, ...(demo ? { DEMO: '1' } : {}) }, encoding: 'utf8',
      });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const show = "console.log(JSON.stringify([db.kvGet('update-jobs'), db.kvGet('update-history') ?? null]))";
    const seeded = start(`db.kvSet('update-jobs', ${JSON.stringify([cutOff('cut')])}); ${show}`);
    const seen = [1, 2, 3].map(() => start(`await import('${url('../updater.ts')}'); ${show}`));
    if (demo) assert.deepEqual(seen, [seeded, seeded, seeded]);
    else {
      assert.deepEqual(seen, [seen[0], seen[0], seen[0]]);
      const [jobs, history] = JSON.parse(seen[0]) as [UpdateJob[], { sonarr: object[] }];
      assert.deepEqual([jobs[0].status, history.sonarr.length], ['failed', 1]);
    }
  });
}

test('finished jobs are kept per container, not forever', async () => {
  for (let i = 0; i < 4; i++) {
    containers.sonarr.Image = OLD;
    await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  }
  restartUpdaterForTests();
  const { kvGet } = await import('../db.ts');
  const saved = kvGet<{ container: string }[]>('update-jobs') ?? [];
  assert.equal(saved.filter((x) => x.container === 'sonarr').length, 2, 'the newest two');
});

test('an update that never comes back healthy puts the previous image back on its own', async () => {
  plan.health = 'unhealthy';
  useDockerForTests({ autoRollback: true });
  try {
    const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
    assert.equal(j.status, 'failed');
    assert.match(j.log.join('\n'), /putting the previous one back/);
    plan.health = 'healthy';
    // The rollback starts as the update ends: wait for it to finish, healthy, on the old image.
    const done = () => {
      const rb = latestJobFor('sonarr');
      return rb?.kind === 'rollback' && rb.status !== 'running' && rb.status !== 'queued' ? rb : null;
    };
    for (let i = 0; i < 300 && !done(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(done()?.status, 'done', 'the rollback ran to the end');
    assert.equal(containers.sonarr.Image, OLD, 'back on the image it ran before');
    assert.equal(images[REF].Id, OLD, 'and the tag points there again');
  } finally {
    useDockerForTests({ autoRollback: false });
  }
});

test('an app that never answers fails the update even when Docker calls it healthy', async () => {
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => false, () => {})));
  assert.equal(j.status, 'failed');
  assert.equal(stepOf(j, 'healthy'), 'failed');
});

test('two clicks at once start one update', async () => {
  plan.slowUp = 150;
  const [a, b] = await docker(() => Promise.allSettled([startUpdate(ctr('sonarr'), async () => true, () => {}), startUpdate(ctr('sonarr'), async () => true, () => {})]));
  assert.equal([a, b].filter((r) => r.status === 'fulfilled').length, 1);
  const rejected = [a, b].find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.match(String(rejected.reason), /This update is starting/);
  await settled((a.status === 'fulfilled' ? a : b as PromiseFulfilledResult<UpdateJob>).value);
});

test('Patchboard updating itself hands the recreate to a helper container from the new image', async () => {
  containers.patchboard = {
    Name: '/patchboard',
    Image: OLD,
    Config: { Image: REF, Labels: labels('patchboard') },
    State: { Status: 'running' },
    Mounts: [{ Source: '/var/run/docker.sock', Destination: '/var/run/docker.sock' }],
  };
  containers[hostname()] = containers.patchboard;
  useDockerForTests({}); // forget any earlier answer to "which container am I"
  const j = await docker(async () => settled(await startUpdate(ctr('patchboard'), async () => true, () => {})));
  assert.equal(j.status, 'done', j.error ?? '');
  assert.equal(stepOf(j, 'healthy'), 'skipped');
  const helper = calls.find((c) => c[0] === 'run')!;
  assert.ok(helper, 'a helper ran');
  assert.deepEqual(helper.slice(helper.indexOf('--entrypoint'), helper.indexOf('--entrypoint') + 4), ['--entrypoint', 'env', REF, '-i']);
  assert.ok(helper.includes('/var/run/docker.sock:/var/run/docker.sock'));
  assert.ok(!calls.some((c) => c.includes('up') && c[0] !== 'run'), 'Patchboard never recreates itself directly');
  delete containers[hostname()];
  useDockerForTests({});
});

test('what can be updated from here, and the reason when not', async () => {
  const why = async (patch: (c: Ctr) => void) => {
    reset();
    patch(containers.sonarr);
    return (await docker(() => eligibility(ctr('sonarr')))) as { ok: boolean; reason?: string };
  };
  assert.deepEqual(await why(() => {}), { ok: true });
  assert.match((await why((c) => (c.Config.Labels = {}))).reason!, /Not started by Docker Compose/);
  assert.match((await why((c) => (c.Config.Labels['com.docker.compose.project.working_dir'] = '/mnt/.ix-apps/app_mounts/sonarr'))).reason!, /TrueNAS Apps/);
  assert.match((await why((c) => (c.Config.Labels['com.docker.compose.project.config_files'] = 'compose.yml'))).reason!, /relative paths/);
  assert.match((await why((c) => (c.Config.Labels['com.docker.compose.project.config_files'] = join(dir, 'missing.yml')))).reason!, /Mount .* at the same path/);
  assert.match((await why((c) => (c.Config.Image = 'media-sonarr'))).reason!, /Built locally/);
  useDockerForTests({ cli: false });
  assert.match((await why(() => {})).reason!, /slim image/);
  useDockerForTests({ cli: true });
});

test('Patchboard spots a newer image of itself on the registry, and links to what changed', async () => {
  const PB = 'ghcr.io/sourpatchdad/patchboard:edge';
  containers.patchboard = { Name: '/patchboard', Image: OLD, Config: { Image: PB, Labels: labels('patchboard') }, State: { Status: 'running' } };
  containers[hostname()] = containers.patchboard;
  images[OLD] = { Id: OLD, RepoDigests: ['ghcr.io/sourpatchdad/patchboard@sha256:old'] };
  useDockerForTests({});
  const realFetch = globalThis.fetch;
  let served = 'sha256:old';
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://ghcr.io/token')) return new Response(JSON.stringify({ token: 't' }));
    if (u === 'https://ghcr.io/v2/sourpatchdad/patchboard/manifests/edge' && init?.method === 'HEAD') return served ? new Response(null, { headers: { 'docker-content-digest': served } }) : new Response(null, { status: 401 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  try {
    clearUpdate('patchboard');
    const me = { ...ctr('patchboard'), image: PB } as Container;
    assert.equal(await docker(() => checkSelfImage([me])), false, 'the registry serves the image it runs');
    assert.equal(selfCheckStatus()?.state, 'current');
    served = '';
    assert.equal(await docker(() => checkSelfImage([me])), false);
    assert.match(selfCheckStatus()?.reason ?? '', /sign-in/, 'a private image says why it cannot check');
    served = 'sha256:new';
    assert.equal(await docker(() => checkSelfImage([me])), true, 'a new digest on its tag');
    assert.equal(pendingUpdates().patchboard?.link, 'https://github.com/sourpatchdad/patchboard/commits/main');
    assert.equal(selfCheckStatus()?.state, 'newer');
    assert.equal(await docker(() => checkSelfImage([me])), false, 'flagged once, not every check');
    served = 'sha256:old';
    assert.equal(await docker(() => checkSelfImage([me])), true, 'a check that finds the image it runs clears the mark');
    assert.equal(pendingUpdates().patchboard, undefined);
    served = 'sha256:republished';
    rememberSameImage(OLD, 'sha256:republished');
    assert.equal(await docker(() => checkSelfImage([me])), false, 'a digest a pull proved is this image is not flagged again');
    assert.equal(selfCheckStatus()?.state, 'current');
    rememberSameImage('sha256:other', 'sha256:x');
    assert.equal(await docker(() => checkSelfImage([me])), true, 'what a pull proved holds only for that image');
  } finally {
    globalThis.fetch = realFetch;
    clearUpdate('patchboard');
    delete containers[hostname()];
    useDockerForTests({});
  }
});

test('what changed: release notes for a version, commits for edge and dev', () => {
  assert.equal(changesLink('ghcr.io/sourpatchdad/patchboard:latest'), 'https://github.com/sourpatchdad/patchboard/releases');
  assert.equal(changesLink('ghcr.io/sourpatchdad/patchboard:1.2'), 'https://github.com/sourpatchdad/patchboard/releases');
  assert.equal(changesLink('ghcr.io/sourpatchdad/patchboard:edge'), 'https://github.com/sourpatchdad/patchboard/commits/main');
  assert.equal(changesLink('ghcr.io/sourpatchdad/patchboard:dev'), 'https://github.com/sourpatchdad/patchboard/commits/dev');
  assert.equal(changesLink('sourpatchdad/patchboard:latest'), undefined, 'Docker Hub has no release page to point at');
});

test("each step keeps its own time on the server's clock, so the browser's clock can be off", async () => {
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'done', j.error ?? '');
  for (const s of j.steps.filter((x) => x.status === 'done')) {
    assert.ok(s.startedAt && s.endedAt && s.endedAt >= s.startedAt, `${s.key} has its own start and end`);
  }
  const pull = j.steps.find((s) => s.key === 'pull')!;
  const healthy = j.steps.find((s) => s.key === 'healthy')!;
  assert.ok(healthy.startedAt! >= pull.endedAt!, 'a later step starts its clock after the one before ends');
  assert.ok(typeof j.serverNow === 'number' && Math.abs(j.serverNow - Date.now()) < 5000, 'every copy says what time the server has');
});

test("a container's updates and rollbacks stay in its history, newest first, and a pull that found nothing isn't one", async () => {
  const { updateHistory } = await import('../update-history.ts');
  const before = updateHistory('sonarr').length;
  plan.health = 'healthy';
  const j = await docker(async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  const after = updateHistory('sonarr');
  if (j.to === j.from) assert.equal(after.length, before, 'nothing new: nothing recorded');
  else {
    // Twenty per container at most: earlier tests may have filled it.
    assert.equal(after.length, Math.min(before + 1, 20));
    assert.deepEqual([after[0].kind, after[0].status], ['update', 'done']);
    assert.equal(after[0].to, j.to);
    assert.ok(after.every((r, i) => i === 0 || r.at <= after[i - 1].at), 'newest first');
  }
});

const more = (...names: string[]) => {
  for (const n of names) containers[n] = { Name: `/${n}`, Image: OLD, Config: { Image: REF, Labels: labels(n) }, State: { Status: 'running', Health: { Status: 'healthy' } } };
};
const begin = (c: Container) => startUpdate(c, async () => true, () => {});
const batchEnds = async () => {
  for (let i = 0; i < 400 && getBatch()?.active; i++) await new Promise((r) => setTimeout(r, 20));
  return getBatch()!;
};

test('Update all runs each one in turn, skips what it cannot update with the reason, and carries on', async () => {
  resetUpdaterForTests();
  more('radarr');
  containers.plain = { Name: '/plain', Image: OLD, Config: { Image: REF, Labels: {} }, State: { Status: 'running' } };
  await docker(async () => {
    const started = await startBatch([ctr('sonarr'), ctr('plain'), ctr('radarr')], begin);
    assert.equal(started.active, true);
    assert.deepEqual(started.items.map((i) => i.status), ['running', 'skipped', 'queued']);
    assert.equal(started.items[1].reason, 'Not started by Docker Compose.');
    const again = await startBatch([ctr('sonarr')], begin);
    assert.equal(again.id, started.id, 'a second press follows the run already going');
    const end = await batchEnds();
    assert.deepEqual(end.items.map((i) => i.status), ['done', 'skipped', 'done']);
    assert.ok(end.finishedAt, 'it says when it ended');
    assert.equal(containers.radarr.Image, NEW);
    assert.equal(containers.plain.Image, OLD);
  });
});

test('Update all says which step the running one is on, and "current" when a pull found nothing newer', async () => {
  resetUpdaterForTests();
  plan.pullTo = OLD;
  await docker(async () => {
    const started = await startBatch([ctr('sonarr')], begin);
    assert.equal(started.items[0].step, 'pull');
    assert.ok(started.items[0].stepStartedAt);
    assert.deepEqual((await batchEnds()).items.map((i) => i.status), ['current']);
  });
});

test('stopping Update all lets the running update finish and leaves the rest untouched', async () => {
  resetUpdaterForTests();
  more('radarr', 'lidarr');
  plan.slowUp = 150;
  await docker(async () => {
    await startBatch([ctr('sonarr'), ctr('radarr'), ctr('lidarr')], begin);
    const stopping = stopBatch()!;
    assert.equal(stopping.stopping, true);
    assert.deepEqual(stopping.items.map((i) => i.status), ['running', 'cancelled', 'cancelled']);
    const end = await batchEnds();
    assert.deepEqual(end.items.map((i) => i.status), ['done', 'cancelled', 'cancelled']);
    assert.equal(containers.sonarr.Image, NEW);
    assert.equal(containers.radarr.Image, OLD, 'never pulled');
    assert.equal(latestJobFor('radarr'), undefined, 'a cancelled job is not its news');
    const later = await settled(await begin(ctr('radarr')));
    assert.equal(later.status, 'done', 'and it can be updated afterwards');
  });
});

test('a rollback after an unhealthy update holds the line: the next update waits for it', async () => {
  resetUpdaterForTests();
  more('radarr');
  plan.health = 'unhealthy';
  useDockerForTests({ autoRollback: true });
  try {
    await docker(async () => {
      const batch = await startBatch([ctr('sonarr'), ctr('radarr')], begin);
      assert.deepEqual(batch.items.map((i) => i.status), ['running', 'queued']);
      for (let i = 0; i < 300 && getBatch()!.items[0].status === 'running'; i++) await new Promise((r) => setTimeout(r, 10));
      plan.health = 'healthy';
      const end = await batchEnds();
      assert.deepEqual(end.items.map((i) => i.status), ['failed', 'done']);
      for (let i = 0; i < 300 && latestJobFor('sonarr')?.status === 'running'; i++) await new Promise((r) => setTimeout(r, 10));
      const rb = latestJobFor('sonarr')!;
      assert.deepEqual([rb.kind, rb.status], ['rollback', 'done'], rb.error ?? '');
      assert.equal(containers.sonarr.Image, OLD, 'back on the image it ran before');
      assert.ok(latestJobFor('radarr')!.startedAt >= rb.finishedAt!, 'the next one started after the rollback ended');
    });
  } finally {
    useDockerForTests({ autoRollback: false });
  }
});

test('an Update all run is announced once, when its last update ends', async () => {
  resetUpdaterForTests();
  more('radarr');
  const told: string[][] = [];
  watchBatchEnd((b) => told.push(b.items.map((i) => i.status)));
  await docker(async () => {
    await startBatch([ctr('sonarr'), ctr('radarr')], begin);
    assert.equal(told.length, 0, 'not while one is running');
    await batchEnds();
    await new Promise((r) => setTimeout(r, 50));
  });
  assert.equal(told.length, 1);
  assert.ok(told[0].every((s) => s === 'done' || s === 'current'));
  watchBatchEnd(null);
});


// The host's own Compose: a script standing in for the binary, which marks each call as its own.
test('with COMPOSE_BINARY, the update runs the host\'s Compose in place of the bundled one', { skip: process.platform === 'win32' && 'runs a script as a binary' }, async () => {
  const own = join(dir, 'host-compose');
  writeFileSync(
    own,
    `#!${process.execPath}
import http from 'node:http';
const req = http.request({ socketPath: ${JSON.stringify(sock)}, method: 'POST', path: '/_cli' }, (res) => {
  let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { const r = JSON.parse(b); if (r.out) console.log(r.out); process.exit(r.code); });
});
req.end(JSON.stringify(['host', ...process.argv.slice(2)]));
`,
  );
  chmodSync(own, 0o755);
  const j = await withConfig({ DOCKER_SOCKET: sock, COMPOSE_BINARY: own }, async () => settled(await startUpdate(ctr('sonarr'), async () => true, () => {})));
  assert.equal(j.status, 'done', j.error ?? '');
  assert.deepEqual(
    calls.filter((c) => c.at(-1) !== 'version').map((c) => [c[0], c[1], ...c.slice(c.indexOf('-f') + 2)].join(' ')),
    ['host -p pull sonarr', 'host -p up -d --no-deps --pull never sonarr'],
    'both steps ran the mounted binary, without the docker compose prefix',
  );
});

test('COMPOSE_BINARY that points at nothing stops an update before it starts', async () => {
  const e = await withConfig({ DOCKER_SOCKET: sock, COMPOSE_BINARY: join(dir, 'not-mounted') }, () => eligibility(ctr('sonarr')));
  assert.equal(e.ok, false);
  assert.match(e.reason ?? '', /COMPOSE_BINARY is .*not-mounted, and nothing is mounted there/);
});

// Docker mounts an empty folder when the host side of the mount doesn't exist.
test('COMPOSE_BINARY with a folder mounted there stops an update before it starts', async () => {
  const folder = join(dir, 'made-by-docker');
  mkdirSync(folder, { recursive: true });
  const e = await withConfig({ DOCKER_SOCKET: sock, COMPOSE_BINARY: folder }, () => eligibility(ctr('sonarr')));
  assert.equal(e.ok, false);
  assert.match(e.reason ?? '', /a folder is mounted there, so the host path in that mount doesn't exist/);
});

// A glibc build on an Alpine image: the file is there, but starting it fails with ENOENT.
// A script whose interpreter is missing fails the same way.
test('COMPOSE_BINARY that is there but cannot start stops an update before it starts', { skip: process.platform === 'win32' && 'runs a script as a binary' }, async () => {
  const own = join(dir, 'glibc-compose');
  writeFileSync(own, '#!/lib64/no-such-loader\n');
  chmodSync(own, 0o755);
  const e = await withConfig({ DOCKER_SOCKET: sock, COMPOSE_BINARY: own }, () => eligibility(ctr('sonarr')));
  assert.equal(e.ok, false);
  assert.match(e.reason ?? '', /can't start inside Patchboard's image/);
});

// Containers on another's network: an app behind a VPN container, say.
const onNetworkOf = (name: string, over: Partial<Listed> & { stack?: string } = {}): Listed => ({
  Id: 'd'.repeat(64),
  Names: ['/qbittorrent'],
  Labels: { 'com.docker.compose.project': over.stack ?? 'media', 'com.docker.compose.service': 'torrents' },
  HostConfig: { NetworkMode: `container:${idOf(containers[name])}` },
  ...over,
});
const untouched = (name = 'sonarr') => {
  assert.equal(containers[name].Image, OLD, 'still on its image');
  assert.ok(!calls.some((c) => c.includes('up')), 'nothing was recreated');
};

test("a container whose network another one uses is refused before anything is pulled", async () => {
  resetUpdaterForTests();
  others = [onNetworkOf('sonarr')];
  const el = (await docker(() => eligibility(ctr('sonarr')))) as { ok: boolean; reason: string };
  assert.equal(el.ok, false);
  assert.match(el.reason, /^qbittorrent uses this container's network and would lose it\. Update on the host instead, in .*: docker compose -p media pull, then docker compose -p media up -d, then docker compose -p media up -d --no-deps --force-recreate torrents\.$/);
  assert.ok(el.reason.includes(dir) && !/isn't in this stack/.test(el.reason));
  await assert.rejects(docker(() => startUpdate(ctr('sonarr'), async () => true, () => {})), /qbittorrent uses this container's network/);
  assert.deepEqual(calls, [], 'no pull, no recreate');
  assert.equal(latestJobFor('sonarr'), undefined, 'and no job');
});

test('the shared network is found by name, short id, from another stack and when stopped', async () => {
  const reason = async (list: Listed[]) => ((others = list), ((await docker(() => eligibility(ctr('sonarr')))) as { reason?: string }).reason);
  const id = idOf(containers.sonarr);
  assert.match((await reason([onNetworkOf('sonarr', { HostConfig: { NetworkMode: 'container:sonarr' } })]))!, /qbittorrent uses/);
  assert.match((await reason([onNetworkOf('sonarr', { HostConfig: { NetworkMode: `container:${id.slice(0, 12)}` } })]))!, /qbittorrent uses/);
  assert.match((await reason([onNetworkOf('sonarr', { stack: 'other' })]))!, /then docker compose -p media up -d\. Then recreate qbittorrent, which isn't in this stack\.$/);
  assert.match((await reason([onNetworkOf('sonarr', { Labels: null })]))!, /isn't in this stack/);
  assert.match((await reason([onNetworkOf('sonarr', { Names: ['/b'] }), onNetworkOf('sonarr', { Names: ['/a'], stack: 'x' }), onNetworkOf('sonarr', { Names: ['/c'], stack: 'x' })]))!, /^a, b and c use .* Then recreate a and c, which aren't in this stack\.$/);
  // Not this container's network.
  for (const mode of ['bridge', 'host', 'none', 'media_default', `container:${'e'.repeat(64)}`, 'container:sonarr2', 'container:']) {
    assert.equal(await reason([onNetworkOf('sonarr', { HostConfig: { NetworkMode: mode } })]), undefined, mode);
  }
  assert.match((await reason(null as never))!, /Couldn't check whether other containers use this one's network/);
});

test('a shared network that appears while an update waits, or during its pull, still stops it', async () => {
  resetUpdaterForTests();
  more('radarr');
  plan.slowUp = 60;
  await docker(async () => {
    const first = await startUpdate(ctr('sonarr'), async () => true, () => {});
    const second = await startUpdate(ctr('radarr'), async () => true, () => {});
    assert.equal(second.status, 'queued');
    others = [onNetworkOf('radarr')];
    assert.equal((await settled(first)).status, 'done');
    const j = await settled(second);
    assert.equal(j.status, 'failed');
    assert.equal(j.refused, true);
    assert.equal(stepOf(j, 'pull'), 'skipped');
    assert.match(j.error ?? '', /qbittorrent uses this container's network/);
    assert.ok(!calls.some((c) => c.at(-1) === 'radarr'), 'not even pulled');
  });
  reset();
  resetUpdaterForTests();
  plan.onPull = () => (others = [onNetworkOf('sonarr')]);
  await docker(async () => {
    const j = await settled(await startUpdate(ctr('sonarr'), async () => true, () => {}));
    assert.equal(j.status, 'failed');
    assert.equal(stepOf(j, 'recreate'), 'waiting');
    untouched();
    await assert.rejects(startRollback(j.id, () => {}), /nothing to roll back/i);
  });
});

test('Update all skips a container whose network another one uses, and updates the rest', async () => {
  resetUpdaterForTests();
  more('radarr');
  others = [onNetworkOf('sonarr')];
  await docker(async () => {
    await startBatch([ctr('sonarr'), ctr('radarr')], begin);
    const end = getBatch()?.active ? await batchEnds() : getBatch()!;
    assert.deepEqual(end.items.map((i) => i.status), ['skipped', 'done']);
    assert.match(end.items[0].reason ?? '', /qbittorrent uses this container's network/);
    assert.equal(containers.sonarr.Image, OLD);
    assert.equal(containers.radarr.Image, NEW);
  });
});

test('a rollback is refused too, before the tag moves, and gives its turn back', async () => {
  resetUpdaterForTests();
  await docker(async () => {
    const j = await settled(await startUpdate(ctr('sonarr'), async () => true, () => {}));
    assert.equal(j.status, 'done');
    others = [onNetworkOf('sonarr')];
    calls = [];
    await assert.rejects(startRollback(j.id, () => {}), /qbittorrent uses this container's network/);
    assert.equal(images[REF].Id, NEW, 'the tag stays');
    assert.equal(containers.sonarr.Image, NEW);
    assert.deepEqual(calls, []);
    others = [];
    assert.equal((await settled(await startRollback(j.id, () => {}))).status, 'done');
    assert.equal(containers.sonarr.Image, OLD);
  });
});

// Folders and volumes: what the file says from here against what the container has.
const web = (volumes: NonNullable<NonNullable<ComposeFile['services']>[string]>['volumes'], more: ComposeFile = {}): ComposeFile => ({ ...more, services: { web: { ...more.services?.web, volumes } } });
const bind = (source: string, target = '/config') => ({ type: 'bind', source, target });
const has = (Source: string, Destination = '/config'): Mount => ({ Type: 'bind', Source, Destination });

test('a folder or volume that would come out somewhere else is a problem, and the same place never is', () => {
  const says = (file: ComposeFile, ...mounts: Mount[]) => mountProblem('web', '/srv/media', mounts, file, 'docker compose -p media');
  // ~, $HOME and an unset shell variable all look like this: another host folder.
  const home = says(web([bind('/tmp/appdata')]), has('/root/appdata'))!;
  assert.match(home, /puts \/config in \/tmp\/appdata, but the running container has it in \/root\/appdata\. An update could start it without its data\./);
  assert.match(home, /write out the full path\. Otherwise run docker compose -p media up -d in \/srv\/media on the host once/);
  assert.match(says(web([bind('/g', '/g')]), has('/mnt/tank/g', '/g'))!, /puts \/g in \/g/);
  assert.match(says(web([bind('/tmp', '/tmp')]), has('/root', '/root'))!, /has nothing there/, 'the inside path moved too');
  assert.match(says(web([bind('/srv/a'), bind('/tmp/b', '/b')]), has('/srv/a'), has('/root/b', '/b'))!, /puts \/b in/, 'one of several');
  const vol = { type: 'volume', source: 'data', target: '/config' };
  const named: Mount = { Type: 'volume', Name: 'media_data', Source: '/var/lib/docker/volumes/media_data/_data', Destination: '/config' };
  assert.match(says(web([vol], { volumes: { data: { name: 'other_data' } } }), named)!, /in the volume other_data, but the running container has it in media_data/);
  assert.match(says(web([bind('/srv/a')]), named)!, /has it in media_data/, 'a folder in place of a volume');
  assert.match(says(web([vol], { volumes: { data: { name: 'media_data' } } }), has('/srv/a'))!, /the volume media_data/, 'a volume in place of a folder');
  assert.match(says(web([], { services: { web: { secrets: [{ source: 'key', target: '/run/secrets/key' }] } }, secrets: { key: { file: '/tmp/key' } } }), has('/root/key', '/run/secrets/key'))!, /\/run\/secrets\/key in \/tmp\/key/);
  assert.match(says({ services: { other: {} } })!, /no service named web/);
  // The same place, however it is written.
  assert.equal(says(web([bind('/root/appdata')]), has('/root/appdata')), undefined);
  assert.equal(says(web([bind('/srv/a/', '/config/')]), has('/srv/a')), undefined, 'trailing slashes');
  assert.equal(says(web([bind('/')]), has('/')), undefined);
  assert.equal(says(web([bind('/Users/me/a')]), has('/host_mnt/Users/me/a')), undefined, 'Docker Desktop');
  assert.equal(says(web([vol], { volumes: { data: { name: 'media_data' } } }), named), undefined);
  assert.equal(says(web([], { services: { web: { secrets: [{ source: 'key' }], configs: [{ source: 'c' }, { source: 'made' }] } }, secrets: { key: { file: '/srv/key' } }, configs: { c: { file: '/srv/c' }, made: {} } }), has('/srv/key', '/run/secrets/key'), has('/srv/c', '/c')), undefined);
  const dsock = has('/run/host-services/docker.proxy.sock', '/var/run/docker.sock');
  assert.equal(says(web([bind('/var/run/docker.sock', '/var/run/docker.sock')]), dsock), undefined, "Docker Desktop's socket");
  assert.match(says(web([bind('/srv/fake.sock', '/var/run/docker.sock')]), dsock)!, /puts/);
  assert.equal(says(web([bind('/srv/d$$x', '/d$$y')]), has('/srv/d$x', '/d$y')), undefined, 'compose config doubles a $');
  // Memory in place of files.
  assert.match(says({ services: { web: { tmpfs: ['/config:size=1m'] } } }, has('/srv/a'))!, /keeps \/config in memory/);
  assert.match(says(web([{ type: 'tmpfs', target: '/config' }]), named)!, /keeps \/config in memory/);
  assert.equal(says({ services: { web: { tmpfs: '/run' } } }, has('/srv/a')), undefined);
  // Not about data: anonymous volumes, memory, and a folder the file dropped.
  assert.equal(says(web([{ type: 'volume', target: '/anon' }, { type: 'tmpfs', target: '/t' }]), has('/srv/old', '/old')), undefined);
  assert.equal(says({ services: { web: { volumes: null } }, volumes: null }), undefined);
});

const elsewhere = (service: string): ComposeFile => ({ services: { [service]: { volumes: [bind('/tmp/appdata')] } } });

test('an update that would move a folder is refused before anything is pulled', async () => {
  resetUpdaterForTests();
  containers.sonarr.Mounts = [has('/root/appdata')];
  resolves = elsewhere;
  await docker(async () => {
    assert.match(((await eligibility(ctr('sonarr'))) as { reason: string }).reason, /puts \/config in \/tmp\/appdata/);
    await assert.rejects(startUpdate(ctr('sonarr'), async () => true, () => {}), /puts \/config in \/tmp\/appdata/);
    assert.deepEqual(calls, [], 'no pull, no recreate');
    // The same answer from a Compose that has to read the env files.
    oldCompose = true;
    assert.match(((await eligibility(ctr('sonarr'))) as { reason: string }).reason, /puts \/config in \/tmp\/appdata/);
    // The same folder, and it goes ahead.
    containers.sonarr.Mounts = [has('/tmp/appdata')];
    assert.equal((await settled(await startUpdate(ctr('sonarr'), async () => true, () => {}))).status, 'done');
  });
});

test("Compose files that can't be read stop the update, and what Compose printed stays out of the reason", async () => {
  resetUpdaterForTests();
  resolves = null;
  await docker(async () => {
    const { reason } = (await eligibility(ctr('sonarr'))) as { reason: string };
    assert.match(reason, /Docker Compose couldn't read its files here, so nothing was changed/);
    assert.ok(!reason.includes('SECRET123'));
    await assert.rejects(startUpdate(ctr('sonarr'), async () => true, () => {}), /couldn't read its files/);
    assert.deepEqual(calls, []);
  });
});

test('Update all skips a container whose folder would move, and a file edited during the pull still stops it', async () => {
  resetUpdaterForTests();
  more('radarr');
  containers.sonarr.Mounts = [has('/root/appdata')];
  resolves = (s) => (s === 'sonarr' ? elsewhere(s) : { services: { [s]: {} } });
  await docker(async () => {
    await startBatch([ctr('sonarr'), ctr('radarr')], begin);
    const end = getBatch()?.active ? await batchEnds() : getBatch()!;
    assert.deepEqual(end.items.map((i) => i.status), ['skipped', 'done']);
    assert.match(end.items[0].reason ?? '', /without its data/);
    reset();
    resetUpdaterForTests();
    plan.onPull = () => (resolves = elsewhere);
    const j = await settled(await startUpdate(ctr('sonarr'), async () => true, () => {}));
    assert.equal(j.status, 'failed');
    assert.equal(stepOf(j, 'recreate'), 'waiting');
    untouched();
  });
});

test('a rollback that would move a folder is refused before the tag moves', async () => {
  resetUpdaterForTests();
  containers.sonarr.Mounts = [has('/root/appdata')];
  resolves = (s) => ({ services: { [s]: { volumes: [bind('/root/appdata')] } } });
  await docker(async () => {
    const j = await settled(await startUpdate(ctr('sonarr'), async () => true, () => {}));
    assert.equal(j.status, 'done');
    resolves = elsewhere;
    await assert.rejects(startRollback(j.id, () => {}), /puts \/config in \/tmp\/appdata/);
    assert.equal(images[REF].Id, NEW);
    assert.equal(containers.sonarr.Image, NEW);
  });
});

test('Patchboard itself is held to the same: no helper starts when its data would move', async () => {
  resetUpdaterForTests();
  const sockMount = has('/var/run/docker.sock', '/var/run/docker.sock');
  containers.patchboard = { Name: '/patchboard', Image: OLD, Config: { Image: REF, Labels: labels('patchboard') }, State: { Status: 'running' }, Mounts: [sockMount, has('/mnt/real', '/data')] };
  containers[hostname()] = containers.patchboard;
  useDockerForTests({});
  resolves = (s) => ({ services: { [s]: { volumes: [bind('/data', '/data')] } } });
  await docker(async () => {
    await assert.rejects(startUpdate(ctr('patchboard'), async () => true, () => {}), /puts \/data in \/data, but the running container has it in \/mnt\/real/);
    assert.deepEqual(calls, []);
  });
  delete containers[hostname()];
  useDockerForTests({});
});

test("a service whose own env file is out of reach is refused before the pull, and an optional one isn't", async () => {
  resetUpdaterForTests();
  const gone = join(dir, 'gone.conf');
  const needs = (...env_file: { path: string; required?: boolean }[]) => (resolves = (s) => ({ services: { [s]: { env_file } } }));
  await docker(async () => {
    for (const e of [{ path: gone, required: true }, { path: gone }]) {
      needs({ path: composeFile, required: true }, e);
      const { reason } = (await eligibility(ctr('sonarr'))) as { reason: string };
      assert.ok(reason.includes(`needs ${gone}, which Patchboard can't read`), reason);
      await assert.rejects(startUpdate(ctr('sonarr'), async () => true, () => {}), /which Patchboard can't read/);
    }
    assert.deepEqual(calls, []);
    // Optional, and missing from a folder Patchboard sees: missing on the host too.
    needs({ path: composeFile, required: true }, { path: gone, required: false });
    assert.deepEqual(await eligibility(ctr('sonarr')), { ok: true });
    // Optional, in a folder Patchboard can't see: it may well be there.
    const hidden = join(tmpdir(), 'pb-not-mounted', 'app.conf');
    needs({ path: hidden, required: false });
    assert.match(((await eligibility(ctr('sonarr'))) as { reason: string }).reason, /uses .*app\.conf, which Patchboard can't read/);
    // Docker's empty folder in place of a file it couldn't mount.
    needs({ path: dir, required: true });
    assert.match(((await eligibility(ctr('sonarr'))) as { reason: string }).reason, /which Patchboard can't read/);
    assert.deepEqual(calls, []);
  });
});

test('values from the shell that started the stack are never dropped, and an edit to the file still goes through', async () => {
  resetUpdaterForTests();
  const reason = async () => ((await eligibility(ctr('sonarr'))) as { reason?: string }).reason;
  containers.sonarr.Config.Env = ['MODE=production', 'URL=real-SECRET123', 'BARE=x', 'PRICE=a$b', 'LIT=1', 'EMPTY=', 'FROM_IMAGE=1'];
  const file = (environment: Record<string, string | null>, image = REF): ((s: string) => ComposeFile) => (s) => ({ services: { [s]: { image, environment } } });
  await docker(async () => {
    resolves = file({ MODE: 'fallback', URL: '', BARE: null, PRICE: 'a$$b', LIT: '1', EMPTY: '' });
    // Both ways Compose gives a file back before filling it in.
    for (const environment of [{ MODE: '${MODE:-fallback}', URL: '${A:-${B}}', BARE: null, PRICE: 'a$$b' }, ['MODE=${MODE:-fallback}', 'URL=${A:-${B}}', 'BARE', 'PRICE=a$$b']]) {
      raw = (s) => ({ services: { [s]: { environment } } });
      const said = (await reason())!;
      assert.match(said, /^Its Compose file uses A, B, BARE and MODE, which aren't set here, so an update would change MODE, URL and BARE\. If the running values are right, put A, B, BARE and MODE in the project's environment file\. If the file is right, run docker compose -p media up -d in .* on the host once, then update here\.$/);
      assert.ok(!/SECRET123|production|fallback/.test(said), 'names only');
    }
    await assert.rejects(startUpdate(ctr('sonarr'), async () => true, () => {}), /so an update would change/);
    assert.deepEqual(calls, []);
    // Set in the project's environment file, whatever its value: theirs to change.
    setHere = ['MODE', 'A', 'B', 'BARE'];
    assert.equal(await reason(), undefined);
    // A plain value edited in the file, and one the container never had.
    setHere = [];
    resolves = file({ LIT: '2', ADDED: 'x' });
    raw = file({ LIT: '2', ADDED: '${ADDED:-x}' });
    assert.equal(await reason(), undefined);
    // Home here is Patchboard's, not the person's.
    resolves = file({ MODE: '/root/x' });
    raw = file({ MODE: '${HOME}/x' });
    assert.match((await reason())!, /uses HOME, which isn't set here the way your shell sets it, so an update would change MODE\. Write the value out in full where the file uses HOME\. If/);
    // Something else in the same value was edited: a default that was in use stays in use.
    const edited = async (was: string, text: string, now: string, ...set: string[]) => {
      containers.sonarr.Config.Env = [`V=${was}`];
      resolves = file({ V: now });
      raw = file({ V: text });
      setHere = set;
      return reason();
    };
    assert.equal(await edited('db://me:old@db/x', 'db://${USR}:${PW}@${DBHOST:-db}/x', 'db://me:new@db/x', 'USR', 'PW'), undefined);
    assert.equal(await edited('one', '${A:-${B:-x}}', 'two', 'A'), undefined);
    assert.equal(await edited('a$b.c', '${A}$$b.${B-c}${C:+never}', 'new$$b.c', 'A'), undefined);
    assert.equal(await edited('/root/old', '${HOME}/${A}', '/root/new', 'A'), undefined);
    assert.match((await edited('db://me:old@real/x', 'db://${USR}:${PW}@${DBHOST:-db}/x', 'db://me:new@db/x', 'USR', 'PW'))!, /uses DBHOST/);
    assert.match((await edited('typed', '${A:-${B:-x}}', 'x'))!, /uses A and B/);
    assert.match((await edited('/home/me/x', '${HOME}/${A}', '/root/x', 'A'))!, /uses HOME/);
    // Set here to SECRET123, with a shell's value right beside it.
    assert.match((await edited('SECRET123-typed', '${A}${SUFFIX:-}', 'SECRET123', 'A'))!, /uses SUFFIX/);
    assert.match((await edited('SECRET123-typed', '${A:-no}${SUFFIX}', 'SECRET123', 'A'))!, /uses SUFFIX/);
    assert.equal(await edited('old', '${A}${SUFFIX:-}', 'SECRET123', 'A'), undefined);
    assert.equal(await edited('old-h', '${A}${HOME:+-h}', 'new-h', 'A'), undefined, 'HOME is set everywhere');
    // A shell value inside what a set variable switches on.
    assert.match((await edited('SECRET123/typed', '${A}${A:+/${GONE:-x}}', 'SECRET123/x', 'A'))!, /uses GONE/);
    // Many gaps and a long value: one pass, not a search that grows with each.
    const many = Array.from({ length: 12 }, (_, i) => `V${i}`);
    const began = Date.now();
    assert.match((await edited(','.repeat(50_000), `${many.map((v) => `\${${v}}`).join(',')}\${GONE:-z}`, 'z', ...many))!, /uses GONE/);
    assert.ok(Date.now() - began < 1500, `${Date.now() - began} ms`);
    containers.sonarr.Config.Env = [];
    // The image's own tag.
    resolves = file({}, 'app:latest');
    raw = file({}, 'app:${TAG:-latest}');
    assert.match((await reason())!, /uses TAG, which isn't set here, so an update would change its image\./);
    setHere = ['TAG'];
    assert.equal(await reason(), undefined);
  });
});

test('proxy settings the Docker client on the host added are asked about, and ones from the image or the file are not', async () => {
  resetUpdaterForTests();
  const reason = async () => ((await eligibility(ctr('sonarr'))) as { reason?: string }).reason;
  images[OLD].Config = { Env: ['NO_PROXY=localhost'] };
  containers.sonarr.Config.Env = ['HTTP_PROXY=http://u:SECRET123@p', 'http_proxy=http://u:SECRET123@p', 'NO_PROXY=localhost', 'OTHER=1'];
  await docker(async () => {
    assert.match((await reason())!, /^This container has HTTP_PROXY and http_proxy, which its Compose file doesn't set\. .* Put them under environment in the Compose file\.$/);
    assert.ok(!(await reason())!.includes('SECRET123'));
    await assert.rejects(startUpdate(ctr('sonarr'), async () => true, () => {}), /HTTP_PROXY/);
    assert.deepEqual(calls, []);
    resolves = (s) => ({ services: { [s]: { environment: { HTTP_PROXY: 'http://u:SECRET123@p', http_proxy: 'http://u:SECRET123@p' } } } });
    assert.equal(await reason(), undefined);
  });
});

test('a variable that picks the env file is asked about when the values come out different', async () => {
  resetUpdaterForTests();
  const reason = async () => ((await eligibility(ctr('sonarr'))) as { reason?: string }).reason;
  images[OLD].Config = { Env: ['PATH=/bin'] };
  containers.sonarr.Config.Env = ['PATH=/bin', 'M=prod', 'ONLY_PROD=1'];
  let values: Record<string, string> = { M: 'dev' };
  resolves = (s) => ({ services: { [s]: { env_file: [{ path: composeFile, required: true }], environment: values } } });
  raw = (s) => ({ services: { [s]: { env_file: '${STAGE:-dev}.conf' } } });
  await docker(async () => {
    assert.match((await reason())!, /uses STAGE, which isn't set here, so an update would change M and ONLY_PROD\./);
    values = { M: 'prod', ONLY_PROD: '1' };
    assert.equal(await reason(), undefined, 'the same values');
    values = { M: 'dev' };
    setHere = ['STAGE'];
    assert.equal(await reason(), undefined, 'set in the project');
    raw = (s) => ({ services: { [s]: { env_file: ['app.conf'] } } });
    setHere = [];
    assert.equal(await reason(), undefined, 'an edited env file');
    raw = (s) => ({ services: { [s]: { env_file: '${PWD}/app.conf' } } });
    assert.equal(await reason(), undefined, "the stack's own folder");
  });
});

test('a stack started with --env-file is updated and rolled back with it, and refused when it is out of reach', async () => {
  resetUpdaterForTests();
  const given = join(dir, 'prod.conf');
  writeFileSync(given, 'MODE=production\n');
  const label = 'com.docker.compose.project.environment_file';
  containers.sonarr.Config.Labels = { ...labels('sonarr'), [label]: given };
  await docker(async () => {
    const j = await settled(await startUpdate(ctr('sonarr'), async () => true, () => {}));
    assert.equal(j.status, 'done', j.error);
    assert.equal((await settled(await startRollback(j.id, () => {}))).status, 'done');
    assert.equal(calls.length, 3);
    for (const c of calls) assert.equal(c[c.indexOf('--env-file') + 1], given, c.join(' '));
    calls = [];
    containers.sonarr.Config.Labels[label] = join(dir, 'moved.conf');
    assert.match(((await eligibility(ctr('sonarr'))) as { reason: string }).reason, /^The stack was started with .*moved\.conf, which Patchboard can't read/);
    await assert.rejects(startUpdate(ctr('sonarr'), async () => true, () => {}), /moved\.conf/);
    assert.deepEqual(calls, []);
  });
});

test('the commands to run on the host name the stack the way it was started', async () => {
  resetUpdaterForTests();
  others = [onNetworkOf('sonarr')];
  const said = async (more: Record<string, string>) => {
    containers.sonarr.Config.Labels = { ...labels('sonarr'), ...more };
    return /: (.*?) pull, then/.exec(((await eligibility(ctr('sonarr'))) as { reason: string }).reason)?.[1];
  };
  const odd = join(dir, "it's prod.yml");
  writeFileSync(odd, 'services: {}\n');
  await docker(async () => {
    assert.equal(await said({}), 'docker compose -p media', 'a file Compose finds by itself');
    assert.equal(await said({ 'com.docker.compose.project': 'renamed', 'com.docker.compose.project.config_files': odd }), `docker compose -p renamed -f '${odd.replace("'", "'\\''")}'`);
  });
});

test('Update all tells updated, already current, failed and refused apart, however late the refusal comes', async () => {
  resetUpdaterForTests();
  const { updateHistory } = await import('../update-history.ts');
  more('late', 'broken');
  containers.plain = { Name: '/plain', Image: OLD, Config: { Image: REF, Labels: {} }, State: { Status: 'running' } };
  plan.slowUp = 60;
  await docker(async () => {
    await startBatch([ctr('sonarr'), ctr('plain'), ctr('late'), ctr('broken')], begin);
    others = [onNetworkOf('late')];
    for (let i = 0; i < 300 && getBatch()!.items[0].status === 'running'; i++) await new Promise((r) => setTimeout(r, 10));
    plan.pullFails = true;
    const end = await batchEnds();
    assert.deepEqual(end.items.map((i) => i.status), ['done', 'skipped', 'skipped', 'failed']);
    assert.match(end.items[2].reason ?? '', /qbittorrent uses this container's network/);
    assert.equal(containers.late.Image, OLD);
    assert.equal(updateHistory('late').length, 0, 'nothing happened to it, so its history has nothing');
    assert.equal(updateHistory('broken')[0].status, 'failed');
  });
});
