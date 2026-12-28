// The decisions Patchboard makes on its own: what raises an alert, which
// links get checked, and how Diun notices map to containers.

import './isolate.ts';
import { nextPollIn } from '../hub.ts';
import { reasonIn } from '../http.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Catalog, Container, SourceId, SourceState } from '../../shared/types.ts';
import { checkUrl } from '../adapters/checks.ts';
import { auditCatalog, guessFromImage } from '../catalog-audit.ts';
import { mergeCatalog, pickLabels } from '../labels.ts';
import { DEFAULT_BOARD, validateBoard } from '../../shared/board.ts';
import { computeAlerts, IGNORABLE_ALERT, IGNORED_ALERTS, stoppedDetail } from '../alerts.ts';
import { kvGet, kvSet } from '../db.ts';
import { normalizeImage, pendingUpdates, recordDiunNotice, settleUpdates } from '../updates.ts';

const ctr = (name: string, over: Partial<Container> = {}): Container => ({
  id: name.slice(0, 12),
  name,
  image: `example/${name}:latest`,
  state: 'running',
  status: 'Up 2 days',
  health: null,
  ...over,
});
const down = (name: string, over: Partial<Container> = {}) => ctr(name, { state: 'exited', status: 'Exited (1) 5 minutes ago', ...over });

const sources = (s: Partial<Record<SourceId, unknown>>): Partial<Record<SourceId, SourceState>> =>
  Object.fromEntries(Object.entries(s).map(([id, data]) => [id, { id: id as SourceId, label: id, ok: true, updatedAt: Date.now(), data }]));

const catalog = (services: Catalog['groups'][number]['services'] = []): Catalog => ({ groups: [{ name: 'G', services }], dock: [] });

test('healthy containers raise nothing', () => {
  const alerts = computeAlerts(sources({ docker: { containers: [ctr('plex'), ctr('sonarr')] } }), catalog());
  assert.deepEqual(alerts, []);
});

test('a stopped container is critical; expectStopped ones are not', () => {
  const alerts = computeAlerts(
    sources({ docker: { containers: [down('unpackerr'), down('recyclarr', { status: 'Exited (0) 9 hours ago' })] } }),
    catalog([{ name: 'Recyclarr', container: 'recyclarr', expectStopped: true }]),
  );
  assert.deepEqual(alerts.map((a) => a.id), ['ctr-down-unpackerr']);
  assert.equal(alerts[0].level, 'critical');
  assert.equal(alerts[0].href, '/c/unpackerr');
});

test('a problem title carries its template, so a browser can say it in another language', () => {
  const [a] = computeAlerts(sources({ docker: { containers: [down('unpackerr')] } }), catalog());
  assert.deepEqual(a.say, { key: '{name} is not running', vars: { name: 'unpackerr' } });
  assert.equal(a.title, 'unpackerr is not running');
});

test('a stop from Patchboard is a note at once, not after the grace for unexplained stops', () => {
  const now = Date.now();
  kvSet('parked', ['sonarr']);
  kvSet('container-track', { states: {}, images: {}, pending: { sonarr: { at: now - 5_000, status: 'Up 2 days' }, radarr: { at: now - 5_000, status: 'Up 2 days' } } });
  try {
    const alerts = computeAlerts(sources({ docker: { containers: [down('sonarr', { status: 'Exited (0) 5 seconds ago' }), down('radarr')] } }), catalog(), {}, now);
    // Sonarr was stopped here: a note now. Radarr stopped by itself moments ago: still settling.
    assert.deepEqual(alerts.map((a) => a.id), ['ctr-parked-sonarr']);
  } finally {
    kvSet('parked', null);
    kvSet('container-track', null);
  }
});

test('an ignored container stays out of Needs attention until it runs again', () => {
  kvSet('ignored', ['bentopdf']);
  try {
    assert.deepEqual(computeAlerts(sources({ docker: { containers: [down('bentopdf'), down('unpackerr')] } }), catalog()).map((a) => a.id), ['ctr-down-unpackerr']);
    // Running again ends the ignore, so the next stop is reported.
    const up: Container = { ...down('bentopdf'), state: 'running', status: 'Up 1 minute' };
    computeAlerts(sources({ docker: { containers: [up] } }), catalog());
    assert.deepEqual(computeAlerts(sources({ docker: { containers: [down('bentopdf')] } }), catalog()).map((a) => a.id), ['ctr-down-bentopdf']);
  } finally {
    kvSet('ignored', null);
  }
});

test('a dependency stopped from Patchboard never hides a dependent that crashed', () => {
  kvSet('parked', ['radarr']);
  try {
    const alerts = computeAlerts(sources({ docker: { containers: [down('radarr', { status: 'Exited (0) 1 minute ago' }), down('unpackerr', { dependsOn: ['radarr'] })] } }), catalog());
    assert.deepEqual(alerts.map((a) => a.id).sort(), ['ctr-down-unpackerr', 'ctr-parked-radarr']);
  } finally {
    kvSet('parked', null);
  }
});

test('root-cause folding: dependents fold under the container they depend on', () => {
  const containers = [
    down('immich-postgres'),
    down('immich-server', { dependsOn: ['immich-postgres', 'immich-redis'] }),
    down('immich-machine-learning', { dependsOn: ['immich-server'] }),
    ctr('immich-redis'),
  ];
  const alerts = computeAlerts(sources({ docker: { containers } }), catalog());
  assert.deepEqual(alerts.map((a) => a.id), ['ctr-down-immich-postgres']);
  assert.match(alerts[0].detail ?? '', /Also down because of it: immich-server, immich-machine-learning/);
});

test('a dependency loop does not hang the folding', () => {
  const containers = [down('a', { dependsOn: ['b'] }), down('b', { dependsOn: ['a'] })];
  const alerts = computeAlerts(sources({ docker: { containers } }), catalog());
  assert.ok(alerts.length >= 1);
});

test('service checks: two misses raise a warning, one does not', () => {
  const svc = [{ name: 'Sonarr', container: 'sonarr', href: 'http://10.0.0.2:8989' }];
  const check = (fails: number) => ({ services: { Sonarr: { name: 'Sonarr', target: '10.0.0.2:8989', ok: false, status: 502, ms: 20, at: Date.now(), fails, error: 'HTTP 502' } } });
  const one = computeAlerts(sources({ docker: { containers: [ctr('sonarr')] }, checks: check(1) }), catalog(svc));
  assert.equal(one.length, 0);
  const two = computeAlerts(sources({ docker: { containers: [ctr('sonarr')] }, checks: check(2) }), catalog(svc));
  assert.deepEqual(two.map((a) => a.title), ["Sonarr isn't answering"]);
  assert.match(two[0].detail ?? '', /HTTP 502 from 10\.0\.0\.2:8989, though its container is running/);
});

test('service checks: a stopped container is reported once, not twice', () => {
  const svc = [{ name: 'Sonarr', container: 'sonarr', href: 'http://10.0.0.2:8989' }];
  const checks = { services: { Sonarr: { name: 'Sonarr', target: '10.0.0.2:8989', ok: false, status: null, ms: null, at: Date.now(), fails: 5, error: 'Connection refused' } } };
  const alerts = computeAlerts(sources({ docker: { containers: [down('sonarr')] }, checks }), catalog(svc));
  assert.deepEqual(alerts.map((a) => a.id), ['ctr-down-sonarr']);
});

test('backups: a failed item and a missed night both warn', () => {
  const H = 3_600_000;
  const run = (ago: number, failed?: string) => ({
    startedAt: Date.now() - ago,
    finishedAt: Date.now() - ago + 60_000,
    items: ['Immich', 'Joplin'].map((label) => ({ label, ok: label !== failed })),
  });
  const failing = computeAlerts(sources({ backups: { db: [run(5 * H, 'Joplin')], files: [run(5 * H)] } }), catalog());
  assert.deepEqual(failing.map((a) => a.title), ["Last night's database backup failed for Joplin"]);
  const stale = computeAlerts(sources({ backups: { db: [run(40 * H)], files: [run(5 * H)] } }), catalog());
  assert.deepEqual(stale.map((a) => a.id), ['bk-db-stale']);
});

test('stoppedDetail drops the time Docker repeats', () => {
  assert.equal(stoppedDetail('Exited (1) 2 hours ago', 'golift/unpackerr:latest'), 'Exited with code 1. golift/unpackerr:latest');
  assert.equal(stoppedDetail('Exited (0) 9 hours ago', 'x:1'), 'Exited cleanly. x:1');
  assert.equal(stoppedDetail('Exited (143) 2 minutes ago', 'x:1'), 'Exited cleanly. x:1', "Docker's own stop signal is a clean stop");
  assert.equal(stoppedDetail('Exited (137) 2 minutes ago', 'x:1'), "Killed when it didn't stop in time. x:1");
});

test('checkUrl: private and tailnet addresses are checked, public sites are not', () => {
  const url = (href: string, check?: boolean | string) => checkUrl({ name: 'x', href, check })?.host ?? null;
  assert.equal(url('http://192.168.1.10:30113'), '192.168.1.10:30113');
  assert.equal(url('http://192.168.1.136'), '192.168.1.136');
  assert.equal(url('http://nas.tail1234.ts.net:8080'), 'nas.tail1234.ts.net:8080');
  assert.equal(url('https://github.com'), null);
  assert.equal(url('https://app.example.org/x'), 'app.example.org'); // CHECK_DOMAINS=example.org in the test env
  assert.equal(url('http://192.168.1.10:1', false), null);
  assert.equal(url('https://github.com', true), 'github.com');
  assert.equal(url('https://public.example.com', 'http://10.0.0.5:9000/health'), '10.0.0.5:9000');
});

test('normalizeImage treats registry spellings of one image as equal', () => {
  assert.equal(normalizeImage('docker.io/library/postgres:16'), 'postgres:16');
  assert.equal(normalizeImage('postgres'), 'postgres:latest');
  assert.equal(normalizeImage('lscr.io/linuxserver/sonarr:latest'), 'lscr.io/linuxserver/sonarr:latest');
  assert.equal(normalizeImage('ghcr.io/x/y:1@sha256:abcd'), 'ghcr.io/x/y:1');
});

test('Diun notices flag matching containers and clear once the image changes', () => {
  const sonarr = ctr('sonarr', { image: 'lscr.io/linuxserver/sonarr:latest', imageId: 'aaa' });
  const radarr = ctr('radarr', { image: 'lscr.io/linuxserver/radarr:latest', imageId: 'bbb' });
  assert.deepEqual(recordDiunNotice({ status: 'new', image: 'lscr.io/linuxserver/sonarr:latest' }, [sonarr, radarr]), []);
  assert.deepEqual(recordDiunNotice({ status: 'update', image: 'lscr.io/linuxserver/sonarr:latest', hub_link: 'https://x' }, [sonarr, radarr]), ['sonarr']);
  assert.ok(pendingUpdates().sonarr);
  assert.equal(settleUpdates([sonarr, radarr]), false);
  assert.equal(settleUpdates([{ ...sonarr, imageId: 'ccc' }, radarr]), true);
  assert.equal(pendingUpdates().sonarr, undefined);
});

test('an update mark outlasts a recreate with the same image and a host that does not answer', () => {
  kvSet('image-updates', {});
  const H = 3_600_000;
  const sonarr = ctr('sonarr', { image: 'lscr.io/linuxserver/sonarr:latest', imageId: 'aaa' });
  recordDiunNotice({ status: 'update', image: 'lscr.io/linuxserver/sonarr:latest' }, [sonarr]);
  const t = Date.now();
  // Compose removes it, then creates it again from the same image.
  assert.equal(settleUpdates([], t), false);
  assert.ok(pendingUpdates().sonarr, 'kept while it is missing');
  assert.equal(settleUpdates([sonarr], t + 5000), false);
  assert.ok(pendingUpdates().sonarr, 'kept: the same image came back');
  // Missing for a day: it was removed for good.
  settleUpdates([], t + H);
  assert.equal(settleUpdates([], t + 26 * H), true);
  assert.equal(pendingUpdates().sonarr, undefined);
});

test('catalog audit: flags dead entries, finds unlisted apps, skips plumbing', () => {
  const containers = [
    ctr('sonarr', { image: 'lscr.io/linuxserver/sonarr:latest' }),
    ctr('jellyfin', { image: 'jellyfin/jellyfin:latest' }),
    ctr('notes-api', { image: 'notes-api-notes-api', project: 'notes-api' }),
    ctr('immich-server', { image: 'ghcr.io/immich-app/immich-server:release', dependsOn: ['immich-postgres'] }),
    ctr('immich-postgres', { image: 'ghcr.io/immich-app/postgres:15' }),
    ctr('app-redis', { image: 'redis:7-alpine' }),
    ctr('acme-scheduler', { image: 'ghcr.io/x/acme:latest' }),
    ctr('feed-feed-run-5a852e2da326', { image: 'feed-feed', project: 'feed', oneoff: true }),
    ctr('patchboard', { image: 'ghcr.io/sourpatchdad/patchboard:latest' }),
    down('old-thing'),
  ];
  const cat = catalog([
    { name: 'Sonarr', container: 'sonarr' },
    { name: 'Immich', container: 'immich-server' },
    { name: 'Ghost', container: 'ghost' },
  ]);
  const ports = (n: string) => (n === 'jellyfin' ? [{ container: '8096/tcp', host: '8096' }] : undefined);
  const a = auditCatalog(cat, containers, ports, '10.0.0.2');
  assert.deepEqual(a.missing, [{ service: 'Ghost', container: 'ghost' }]);
  assert.deepEqual(
    a.discovered.map((d) => [d.container, d.name, d.href]),
    [
      ['jellyfin', 'Jellyfin', 'http://10.0.0.2:8096'],
      ['notes-api', 'Notes API', undefined],
    ],
  );
});

test('guessFromImage: product names from images, container names for local builds', () => {
  assert.deepEqual(guessFromImage('adguard/adguardhome:latest', 'adguard'), { name: 'AdGuard Home', icon: 'adguard-home.png' });
  assert.deepEqual(guessFromImage('portainer/portainer-ce:2.21', 'portainer'), { name: 'Portainer', icon: 'portainer.png' });
  assert.deepEqual(guessFromImage('ghcr.io/paperless-ngx/paperless-ngx:latest', 'paperless'), { name: 'Paperless-ngx', icon: 'paperless-ngx.png' });
  assert.deepEqual(guessFromImage('lscr.io/linuxserver/sabnzbd:latest', 'sabnzbd'), { name: 'SABnzbd', icon: 'sabnzbd.png' });
  assert.deepEqual(guessFromImage('plexinc/pms-docker:latest', 'plex'), { name: 'Plex', icon: 'plex.png' });
  assert.deepEqual(guessFromImage('lscr.io/linuxserver/sonarr:latest', 'sonarr'), { name: 'Sonarr', icon: 'sonarr.png' });
  assert.equal(guessFromImage('trivia-night-web', 'trivia-night-web').name, 'Trivia Night');
  assert.deepEqual(guessFromImage('automorph-arm64:local', 'automorph@oracle3'), { name: 'Automorph', icon: 'automorph.png' });
});

test('labels: patchboard.* beats homepage.*, and widget credentials are never kept', () => {
  const l = pickLabels({
    'homepage.name': 'Old name',
    'homepage.group': 'Media',
    'homepage.widget.key': 'secret-api-key',
    'patchboard.name': 'Sonarr',
    'com.docker.compose.project': 'arr',
  });
  assert.deepEqual(l, { name: 'Sonarr', group: 'Media' });
});

test('labels: join a YAML group by name, start new groups after, never shadow YAML', () => {
  const containers = [
    ctr('sonarr', { labels: { name: 'Sonarr (labels)', group: 'media' } }),
    ctr('bazarr', { labels: { name: 'Bazarr', group: 'media' } }),
    ctr('caddy', { labels: { name: 'Caddy', group: 'Edge', check: 'false' } }),
    ctr('plain'),
  ];
  const yaml = catalog([{ name: 'Sonarr', container: 'sonarr' }]);
  yaml.groups[0].name = 'Media';
  const m = mergeCatalog(yaml, containers);
  assert.deepEqual(
    m.groups.map((g) => [g.name, g.services.map((s) => `${s.name}:${s.source ?? 'yaml'}`)]),
    [
      ['Media', ['Sonarr:yaml', 'Bazarr:labels']],
      ['Edge', ['Caddy:labels']],
    ],
  );
  assert.equal(m.groups[1].services[0].check, false);
});

test('board: the default is valid, and a board may leave Needs attention off', () => {
  const ok = validateBoard(DEFAULT_BOARD);
  assert.ok('board' in ok);
  const v = validateBoard({ widgets: [{ id: 'feeds', type: 'feeds', size: 'l' }] });
  assert.ok('board' in v);
  if ('board' in v) assert.deepEqual(v.board.widgets.map((w) => w.type), ['feeds']);
});

test('board: keeps a type from a newer version, rejects malformed ones, duplicates and bad container names; fixes bad sizes', () => {
  assert.ok('board' in validateBoard({ widgets: [{ id: 'x', type: 'nope', size: 'm' }] }));
  assert.ok('error' in validateBoard({ widgets: [{ id: 'x', type: '../etc', size: 'm' }] }));
  assert.ok('error' in validateBoard({ widgets: [{ id: 'x', type: 'constructor', size: 'm' }] }));
  assert.ok('error' in validateBoard({ widgets: [{ id: 'a', type: 'feeds', size: 'm' }, { id: 'b', type: 'feeds', size: 'm' }] }));
  assert.ok('error' in validateBoard({ widgets: [{ id: 'c', type: 'container', size: 's', config: { container: '../etc' } }] }));
  const two = { widgets: [{ id: 'apps', type: 'apps', size: 's' }, { id: 'c1', type: 'container', size: 's', config: { container: 'plex', extra: 'newer' } }] };
  const v = validateBoard(two);
  assert.ok('board' in v);
  if ('board' in v) {
    assert.equal(v.board.widgets.find((w) => w.id === 'apps')?.size, 'xl');
    assert.deepEqual(v.board.widgets.find((w) => w.id === 'c1')?.config, { container: 'plex', extra: 'newer' });
    const plain = validateBoard(two, false);
    assert.deepEqual('board' in plain && plain.board.widgets.find((w) => w.id === 'c1')?.config, { container: 'plex' });
  }
});

test('json widget: secrets only from WIDGET_* variables', async () => {
  const { validateJsonConfig } = await import('../../shared/jsonwidget.ts');
  const base = { title: 'x', fields: [{ label: 'n', path: 'a', format: 'number' }] };
  assert.ok('error' in validateJsonConfig({ ...base, url: 'http://h/?k=${env:TRUENAS_API_KEY}' }));
  assert.ok('error' in validateJsonConfig({ ...base, url: 'http://h/', headers: { Authorization: 'Bearer ${env:FASTMAIL_TOKEN}' } }));
  assert.ok('config' in validateJsonConfig({ ...base, url: 'http://h/', headers: { 'X-Api-Key': '${env:WIDGET_PIHOLE}' } }));
  assert.ok('error' in validateJsonConfig({ ...base, url: 'file:///etc/passwd' }));
  assert.ok('error' in validateJsonConfig({ ...base, url: 'http://h/', fields: [] }));
});

test('json widget: reads paths and applies thresholds in either direction', async () => {
  const { readPath, toneFor } = await import('../../shared/jsonwidget.ts');
  const data = { a: { list: [{ n: 5 }, { n: 9 }] } };
  assert.equal(readPath(data, 'a.list[1].n'), 9);
  assert.equal(readPath(data, 'a.list.0.n'), 5);
  assert.equal(readPath(data, 'a.missing.x'), undefined);
  const hot = { label: 't', path: 'x', format: 'number' as const, warn: 70, crit: 90 };
  assert.deepEqual([toneFor(hot, 50), toneFor(hot, 75), toneFor(hot, 95)], ['ok', 'warn', 'crit']);
  const low = { label: 'f', path: 'x', format: 'number' as const, warn: 20, crit: 5 };
  assert.deepEqual([toneFor(low, 50), toneFor(low, 10), toneFor(low, 3)], ['ok', 'warn', 'crit']);
});

test('json widget: refuses cloud metadata and link-local addresses', async () => {
  const { fetchJsonWidget } = await import('../jsonwidget.ts');
  const r = await fetchJsonWidget({ title: 't', url: 'http://169.254.169.254/latest/meta-data/', headers: {}, interval: 60, fields: [{ label: 'x', path: 'x', format: 'text' }] });
  assert.equal(r.error, 'That address is blocked');
});

test('board: an API numbers widget keeps only validated settings', () => {
  const json = JSON.stringify({ title: 'Pi-hole', url: 'http://10.0.0.2/api/stats', fields: [{ label: 'Blocked', path: 'blocked', format: 'percent', warn: 'x' }] });
  const v = validateBoard({ widgets: [{ id: 'j1', type: 'json', size: 's', config: { json } }] });
  assert.ok('board' in v);
  if ('board' in v) {
    const cfg = JSON.parse(v.board.widgets.find((w) => w.id === 'j1')!.config!.json);
    assert.equal(cfg.fields[0].warn, undefined);
    assert.equal(cfg.interval, 60);
  }
  assert.ok('error' in validateBoard({ widgets: [{ id: 'j2', type: 'json', size: 's', config: { json: '{"url":"ftp://x"}' } }] }));
});

test('Uptime Kuma: a down monitor needs attention; retrying waits; a stopped container speaks for it', () => {
  const kuma = (status: string, name = 'Nextcloud') => ({
    link: 'http://kuma/status/home',
    monitors: [{ id: 7, name, group: 'Files', status, msg: 'connect ECONNREFUSED.', since: 1, beats: [] }],
  });
  const one = computeAlerts(sources({ docker: { containers: [] }, uptimekuma: kuma('down') }), catalog());
  assert.equal(one.length, 1);
  assert.equal(one[0].title, 'Nextcloud is down');
  assert.equal(one[0].detail, 'connect ECONNREFUSED. Seen by Uptime Kuma.');
  assert.equal(one[0].href, 'http://kuma/status/home');
  assert.equal(computeAlerts(sources({ uptimekuma: kuma('pending') }), catalog()).length, 0);
  const folded = computeAlerts(sources({ docker: { containers: [down('nextcloud')] }, uptimekuma: kuma('down') }), catalog());
  assert.deepEqual(folded.map((a) => a.id), ['ctr-down-nextcloud']);
});

test('Speed tests: a failed newest test, or a slow one by your thresholds, needs attention', () => {
  const run = { at: 1000, down: 90, up: 9, ping: 30, healthy: false };
  const slow = computeAlerts(sources({ speedtest: { latest: run, runs: [run] } }), catalog());
  assert.deepEqual(slow.map((a) => [a.id, a.detail]), [['speed-slow', '90 Mbps down, 9 up, 30 ms ping in the last test.']]);
  const failed = computeAlerts(sources({ speedtest: { latest: { ...run, healthy: true }, lastFailed: 2000, runs: [] } }), catalog());
  assert.deepEqual(failed.map((a) => a.id), ['speed-failed']);
  assert.equal(computeAlerts(sources({ speedtest: { latest: { ...run, healthy: true }, runs: [] } }), catalog()).length, 0);
});

test('an unreachable integration is mentioned quietly, and only after two minutes of failing', () => {
  const t = 1_800_000_000_000;
  const jf = (failingSince: number): Partial<Record<SourceId, SourceState>> => ({
    jellyfin: { id: 'jellyfin', label: 'Jellyfin', ok: false, error: 'HTTP 403', failingSince, updatedAt: null, data: null },
  });
  assert.equal(computeAlerts(jf(t - 30_000), catalog(), {}, t).length, 0, 'a restart is not news');
  const late = computeAlerts(jf(t - 3 * 60_000), catalog(), {}, t);
  assert.equal(late.length, 1);
  assert.equal(late[0].level, 'info');
  assert.equal(late[0].since, t - 3 * 60_000);
  assert.equal(late[0].href, '/settings?tab=connections&setup=jellyfin');
});

test('Scrutiny: a failed SMART check is critical, a threshold warning is a warning, healthy drives stay quiet', () => {
  const drive = (name: string, status: 'ok' | 'warn' | 'failed') => ({ id: name, name, model: 'WD Red', capacity: 0, status });
  const alerts = computeAlerts(sources({ scrutiny: { webUrl: 'http://scrutiny', drives: [drive('sda', 'ok'), drive('sdb', 'warn'), drive('sdc', 'failed')] } }), catalog());
  assert.deepEqual(alerts.filter((a) => a.source === 'scrutiny').map((a) => [a.subject, a.level]), [['sdc', 'critical'], ['sdb', 'warn']]);
});

test('Glances: a host that stops answering warns; a disk past the storage thresholds warns, then alarms', () => {
  const host = (name: string, pct: number, ok = true) => ({ url: `http://${name}`, ok, name, os: '', cpuPct: 5, memPct: 20, memUsed: 0, memTotal: 0, disks: [{ mount: '/', used: pct, size: 100, pct }], rx: 0, tx: 0 });
  const alerts = computeAlerts(sources({ glances: { hosts: [host('pi', 40), host('nas', 88), host('vm', 97), host('old', 0, false)] } }), catalog());
  assert.deepEqual(
    alerts.filter((a) => a.source === 'glances').map((a) => [a.subject, a.level]),
    [['vm', 'critical'], ['nas', 'warn'], ['old', 'warn']],
  );
});

test('NUT: on battery is critical with the minutes left; a battery due for replacement warns', () => {
  const ups = (name: string, f: Record<string, boolean>) => ({ name, model: 'UPS', onBattery: false, lowBattery: false, replaceBattery: false, charging: false, charge: 80, runtimeSec: 1200, ...f });
  const alerts = computeAlerts(sources({ nut: { ups: [ups('rack', { onBattery: true }), ups('desk', { replaceBattery: true }), ups('fine', {})] } }), catalog());
  const mine = alerts.filter((a) => a.source === 'nut');
  assert.deepEqual(mine.map((a) => [a.subject, a.level]), [['rack', 'critical'], ['desk', 'warn']]);
  assert.match(mine[0].detail ?? '', /20 minutes/);
});

test('storage systems: one rule set for Unraid, Synology and QNAP, following the Settings, Alerts thresholds', () => {
  const nas = {
    platform: 'Unraid',
    name: 'tower',
    webUrl: 'http://tower',
    state: 'The array is stopped',
    volumes: [{ name: 'Array', used: 96, total: 100 }, { name: 'cache', used: 10, total: 100 }],
    disks: [{ name: 'disk1', status: 'failed', detail: 'dsbl' }, { name: 'disk2', status: 'ok', tempC: 52 }, { name: 'disk3', status: 'ok', tempC: 30 }],
  };
  const mine = computeAlerts(sources({ unraid: nas }), catalog()).filter((a) => a.source === 'unraid');
  assert.deepEqual(
    mine.map((a) => [a.subject, a.level]),
    [['tower', 'critical'], ['Array', 'critical'], ['disk1', 'critical'], ['disk2', 'warn']],
  );
});

test('Portainer: a down environment is critical; unhealthy containers warn', () => {
  const env = (id: number, name: string, up: boolean, unhealthy: number) => ({ id, name, up, running: 3, stopped: 0, unhealthy, stacks: 1 });
  const alerts = computeAlerts(sources({ portainer: { webUrl: 'http://pt', envs: [env(1, 'local', true, 0), env(2, 'pi', true, 2), env(3, 'old', false, 0)] } }), catalog());
  assert.deepEqual(alerts.filter((a) => a.source === 'portainer').map((a) => [a.subject, a.level]), [['old', 'critical'], ['pi', 'warn']]);
});

test('Grafana: its firing alerts join Needs attention like the other monitors, linked to its alert list', () => {
  const alerts = computeAlerts(sources({ grafana: { webUrl: 'http://grafana/alerting/list?view=state', alerts: [{ id: 'ec81', name: 'Disk nearly full', severity: 'critical' }, { id: 'cbab', name: 'Backup is late', severity: 'warn' }] } }), catalog());
  assert.deepEqual(alerts.filter((a) => a.source === 'grafana').map((a) => [a.id, a.title, a.level, a.href]), [['grafana-ec81', 'Disk nearly full', 'critical', 'http://grafana/alerting/list?view=state'], ['grafana-cbab', 'Backup is late', 'warn', 'http://grafana/alerting/list?view=state']]);
});

test('Netdata and Prometheus: firing alerts join Needs attention at their own severity, linked back', () => {
  const alerts = computeAlerts(
    sources({
      netdata: { webUrl: 'http://nd', alerts: [{ id: 'ram', name: 'System RAM usage', severity: 'warn', instance: 'nas' }] },
      prometheus: { webUrl: 'http://prom', alerts: [{ id: 'hd', name: 'Host down', severity: 'critical', instance: 'pi:9100' }] },
    }),
    catalog(),
  );
  const mine = alerts.filter((a) => a.source === 'netdata' || a.source === 'prometheus');
  assert.deepEqual(mine.map((a) => [a.title, a.level, a.href]), [['Host down on pi:9100', 'critical', 'http://prom'], ['System RAM usage on nas', 'warn', 'http://nd']]);
});

test('UniFi and Tailscale: an offline device warns; a key expiring within a week warns, an expired one alarms', () => {
  const day = 86_400_000;
  const alerts = computeAlerts(
    sources({
      unifi: { clients: 3, sites: 1, webUrl: 'http://u', devices: [{ id: 'a', name: 'Garage AP', online: false, site: 'Default' }, { id: 'b', name: 'Switch', online: true, site: 'Default' }] },
      tailscale: { devices: [{ id: '1', name: 'pi', online: false, update: false, keyExpires: Date.now() - day }, { id: '2', name: 'laptop', online: true, update: false, keyExpires: Date.now() + 3 * day }, { id: '3', name: 'nas', online: true, update: false }] },
    }),
    catalog(),
  );
  const mine = alerts.filter((a) => a.source === 'unifi' || a.source === 'tailscale');
  assert.deepEqual(mine.map((a) => [a.subject, a.level]), [['pi', 'critical'], ['Garage AP', 'warn'], ['laptop', 'warn']]);
});

test('UniFi: an ignored offline device stays quiet until it is online again, then its next drop is reported', () => {
  const unifi = (online: boolean) => sources({ unifi: { clients: 3, sites: 1, webUrl: 'http://u', devices: [{ id: 'a', name: 'Garage AP', online, site: 'Default' }, { id: 'b', name: 'Shed AP', online: false, site: 'Default' }] } });
  const offline = (online: boolean) => computeAlerts(unifi(online), catalog()).filter((a) => a.source === 'unifi').map((a) => a.subject);
  try {
    // 'unifi-gone' is a device since removed from the console: its ignore goes too.
    kvSet(IGNORED_ALERTS, ['unifi-a', 'unifi-gone']);
    assert.deepEqual(offline(false), ['Shed AP']);
    assert.deepEqual(kvGet(IGNORED_ALERTS), ['unifi-a']);
    // UniFi not answering says nothing about the device: the ignore holds.
    computeAlerts(sources({}), catalog());
    assert.deepEqual(kvGet(IGNORED_ALERTS), ['unifi-a']);
    assert.deepEqual(offline(true), ['Shed AP']);
    assert.deepEqual(kvGet(IGNORED_ALERTS), []);
    assert.deepEqual(offline(false), ['Garage AP', 'Shed AP']);
  } finally {
    kvSet(IGNORED_ALERTS, null);
  }
  // Only an offline UniFi device takes an Ignore.
  assert.deepEqual(['unifi-a', 'unifi-28:70:4e:aa:bb:cc', 'unifi-', 'ctr-down-plex', 'unifi-a/../b', `unifi-${'x'.repeat(121)}`].map((id) => IGNORABLE_ALERT.test(id)), [true, true, false, false, false, false]);
});

test('the whole *arr family raises stuck imports and health errors under its own name', () => {
  const arr = (msg: string) => ({ upcoming: [], queueTotal: 1, problems: [{ title: 'X', message: msg }], health: [{ level: 'error', message: 'down' }] });
  const alerts = computeAlerts(sources({ lidarr: arr('no files'), prowlarr: { upcoming: [], queueTotal: 0, problems: [], health: [{ level: 'error', message: 'Indexer failing' }] } }), catalog());
  assert.deepEqual(alerts.filter((a) => a.source === 'lidarr' || a.source === 'prowlarr').map((a) => a.title), ["Lidarr can't import a download", 'Lidarr health check', 'Prowlarr health check']);
});

test("an integration that can't be reached links to its own settings, not the top of the list", () => {
  const failing = (id: SourceId): SourceState => ({ id, label: id, ok: false, error: 'Unreachable (ECONNREFUSED)', failingSince: Date.now() - 10 * 60_000, updatedAt: 0, data: null });
  const alerts = computeAlerts({ sonarr: failing('sonarr'), stats: failing('stats') }, catalog());
  assert.equal(alerts.find((a) => a.id === 'src-sonarr')?.href, '/settings?tab=connections&setup=sonarr');
  // Patchboard's own sources have no settings row to open.
  assert.equal(alerts.find((a) => a.id === 'src-stats')?.href, '/settings?tab=connections');
});

test('a failed poll retries sooner, never faster than the source polls anyway', () => {
  assert.equal(nextPollIn(15 * 60_000, 0), 15 * 60_000);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => nextPollIn(15 * 60_000, n) / 1000), [30, 60, 120, 240, 480, 900]);
  assert.equal(nextPollIn(5_000, 1), 5_000, 'a fast source keeps its own pace');
});

test("an app's error reason joins the message, with any address masked", async () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 503, headers: { 'content-type': 'application/json' } });
  assert.equal(await reasonIn(json({ error: true, reason: 'Too many requests, see https://x.example/a?apikey=SECRET' })), 'Too many requests, see (address)');
  assert.equal(await reasonIn(json({ message: 'Invalid API key' })), 'Invalid API key');
  assert.equal(await reasonIn(new Response('<html>busy</html>', { status: 503, headers: { 'content-type': 'text/html' } })), '');
});
