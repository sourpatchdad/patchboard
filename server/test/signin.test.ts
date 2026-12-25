import './isolate.ts';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { config, withConfig } from '../config.ts';
import { hashPassword, passwordMatches } from '../security.ts';
import { composeMounted, helperArgs } from '../updater.ts';
import { isNewer, localDigests, parseRef } from '../selfcheck.ts';

test('the self-update helper reads the env file the stack was started with', () => {
  const args = helperArgs({ sock: '/var/run/docker.sock', dir: '/srv/pb', files: ['/srv/pb/compose.yml'], envFiles: ['/srv/values/prod.conf'], image: 'pb:edge', project: 'pb', service: 'pb', at: 9 });
  assert.equal(args[args.indexOf('--env-file') + 1], '/srv/values/prod.conf');
  assert.ok(args.indexOf('--env-file') < args.indexOf('up'));
  assert.ok(args.includes('/srv/values:/srv/values:ro'));
});

test('A password set in Settings is stored as a salted scrypt hash and checks out', async () => {
  const h = hashPassword('correct horse battery');
  assert.match(h, /^scrypt\$[\w-]+\$[\w-]+$/);
  assert.notEqual(h, hashPassword('correct horse battery'), 'each hash gets its own salt');
  assert.equal(h.includes('correct'), false);
  await withConfig({ AUTH: 'password', PATCHBOARD_PASSWORD_HASH: h }, async () => {
    assert.equal(config.auth.mode, 'password');
    assert.equal(passwordMatches('correct horse battery'), true);
    assert.equal(passwordMatches('correct horse batter'), false);
    assert.equal(passwordMatches(''), false);
  });
});

test('No password or a malformed hash never matches', async () => {
  await withConfig({ AUTH: 'password' }, async () => assert.equal(passwordMatches(''), false));
  await withConfig({ AUTH: 'password', PATCHBOARD_PASSWORD_HASH: 'plain-text' }, async () => assert.equal(passwordMatches('plain-text'), false));
});

test('Updates turn on when a compose folder is mounted where Docker says it is', () => {
  const at = (workingDir: string) => ({ id: 'x', name: 'x', image: 'x', state: 'running', status: '', health: null, workingDir });
  assert.equal(composeMounted([at(process.cwd())]), true);
  assert.equal(composeMounted([at('/nowhere/compose/app')]), false);
  assert.equal(composeMounted([at('relative/dir')]), false);
  assert.equal(composeMounted([]), false);
});

test('Patchboard updates itself through a one-off helper with the socket and its compose folder', () => {
  const args = helperArgs({ sock: '/var/run/docker.sock', dir: '/mnt/tank/compose/patchboard', files: ['/mnt/tank/compose/patchboard/docker-compose.yml'], image: 'ghcr.io/sourpatchdad/patchboard:edge', project: 'patchboard', service: 'patchboard', at: 1 });
  assert.deepEqual(args, [
    'run', '-d', '--rm', '--name', 'patchboard-self-update-1', '--user', '0:0',
    '-v', '/var/run/docker.sock:/var/run/docker.sock',
    '-v', '/mnt/tank/compose/patchboard:/mnt/tank/compose/patchboard:ro',
    '-w', '/mnt/tank/compose/patchboard', '--entrypoint', 'env', 'ghcr.io/sourpatchdad/patchboard:edge',
    '-i', 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', `HOME=${process.getuid?.() === 0 ? '/root' : '/tmp'}`, 'docker', 'compose', '-p', 'patchboard', '-f', '/mnt/tank/compose/patchboard/docker-compose.yml',
    'up', '-d', '--no-deps', '--pull', 'never', 'patchboard',
  ]);
});

test('with the host\'s own Compose, the helper mounts it and runs it in place of docker compose', () => {
  const args = helperArgs({ sock: '/var/run/docker.sock', dir: '/srv/patchboard', files: ['/srv/patchboard/compose.yml'], image: 'pb:edge', project: 'patchboard', service: 'patchboard', at: 2, compose: '/usr/libexec/docker/cli-plugins/docker-compose' });
  assert.deepEqual(args, [
    'run', '-d', '--rm', '--name', 'patchboard-self-update-2', '--user', '0:0',
    '-v', '/var/run/docker.sock:/var/run/docker.sock',
    '-v', '/srv/patchboard:/srv/patchboard:ro',
    '-v', '/usr/libexec/docker/cli-plugins/docker-compose:/usr/local/bin/host-compose:ro',
    '-w', '/srv/patchboard', '--entrypoint', 'env', 'pb:edge',
    '-i', 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', `HOME=${process.getuid?.() === 0 ? '/root' : '/tmp'}`, '/usr/local/bin/host-compose', '-p', 'patchboard', '-f', '/srv/patchboard/compose.yml',
    'up', '-d', '--no-deps', '--pull', 'never', 'patchboard',
  ]);
});

test('the helper sees the host folders Patchboard sees, once each and read-only, and nothing else of its own', () => {
  const m = (Source: string, Destination = Source, Type = 'bind') => ({ Type, Source, Destination });
  const args = helperArgs({ sock: '/var/run/docker.sock', dir: '/mnt/tank/compose/pb', files: ['/mnt/tank/compose/pb/compose.yml'], image: 'pb:edge', project: 'pb', service: 'pb', at: 4, compose: '/opt/dc', mounts: [m('/var/run/docker.sock'), m('/mnt/tank/compose'), m('/mnt/tank/compose/pb'), m('/srv/data', '/data'), m('/opt/dc', '/usr/local/bin/host-compose'), m('/vol', '/vol', 'volume')] });
  assert.deepEqual(args.filter((_, i) => args[i - 1] === '-v'), ['/var/run/docker.sock:/var/run/docker.sock', '/mnt/tank/compose/pb:/mnt/tank/compose/pb:ro', '/mnt/tank/compose:/mnt/tank/compose:ro', '/opt/dc:/usr/local/bin/host-compose:ro']);
});

// What the helper's container starts, run for real with the variables its image sets.
test('the helper gives Compose none of its image\'s own variables', { skip: process.platform === 'win32' && 'runs env' }, () => {
  const image = { DATA_DIR: '/data', PORT: '3200', NODE_ENV: 'production', NODE_OPTIONS: '--no-warnings', CATALOG_PATH: '/app/x', STATIC_DIR: '/app/y', PATCHBOARD_BUILD: 'abc', NODE_VERSION: '26', HOSTNAME: 'f00d', HOME: '/root', PATCHBOARD_SECRET_KEY: 'made-up' };
  for (const compose of [undefined, '/usr/libexec/docker/cli-plugins/docker-compose']) {
    const args = helperArgs({ sock: '/var/run/docker.sock', dir: '/srv/patchboard', files: ['/srv/patchboard/compose.yml'], image: 'pb:edge', project: 'patchboard', service: 'patchboard', at: 3, compose });
    const entry = args[args.indexOf('--entrypoint') + 1];
    const rest = args.slice(args.indexOf('pb:edge') + 1);
    // Up to Compose itself, which here is a second `env` that prints what it was given.
    const upTo = rest.findIndex((a) => a === 'docker' || a === '/usr/local/bin/host-compose');
    assert.ok(upTo >= 0);
    const r = spawnSync(entry, [...rest.slice(0, upTo), 'env'], { env: { PATH: process.env.PATH, ...image }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split('\n').map((l) => l.split('=')[0]).sort(), ['HOME', 'PATH']);
  }
});

test('Patchboard reads its own image reference and spots a newer digest', () => {
  assert.deepEqual(parseRef('ghcr.io/sourpatchdad/patchboard:edge'), { registry: 'ghcr.io', repo: 'sourpatchdad/patchboard', tag: 'edge' });
  assert.deepEqual(parseRef('sourpatchdad/patchboard'), { registry: 'registry-1.docker.io', repo: 'sourpatchdad/patchboard', tag: 'latest' });
  assert.deepEqual(parseRef('nginx:1.27'), { registry: 'registry-1.docker.io', repo: 'library/nginx', tag: '1.27' });
  assert.equal(parseRef('lscr.io/linuxserver/sonarr:latest'), null, 'only registries it knows how to ask');
  const local = localDigests(['ghcr.io/sourpatchdad/patchboard@sha256:aaa']);
  assert.equal(isNewer('sha256:aaa', local), false);
  assert.equal(isNewer('sha256:bbb', local), true);
  assert.equal(isNewer(null, local), false, 'a private image never claims an update');
  assert.equal(isNewer('sha256:bbb', []), false, 'a locally built image has nothing to compare');
});

test('A webhook turned away for its token raises a warning until one gets in', async () => {
  const { Hono } = await import('hono');
  const { requireAuth, hookTurnedAway } = await import('../security.ts');
  const { computeAlerts } = await import('../alerts.ts');
  await withConfig({ AUTH: 'password', PATCHBOARD_PASSWORD_HASH: hashPassword('pw'), HOOK_TOKEN: 'right-token-123' }, async () => {
    const app = new Hono().use('/api/*', requireAuth()).post('/api/hooks/diun', (c) => c.json({ ok: true }));
    const call = (q = '') => app.request(`/api/hooks/diun${q}`, { method: 'POST' });
    assert.equal((await call()).status, 401);
    assert.deepEqual([hookTurnedAway()?.hook, hookTurnedAway()?.token], ['diun', 'missing']);
    const alert = computeAlerts({}, { groups: [] } as never).find((a) => a.id === 'hook-turned-away');
    assert.equal(alert?.title, 'Patchboard turned away a webhook from Diun');
    assert.equal((await call('?token=wrong-token-123')).status, 401);
    assert.equal(hookTurnedAway()?.token, 'wrong');
    assert.equal((await call('?token=right-token-123')).status, 200);
    assert.equal(hookTurnedAway(), undefined);
  });
});
