import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { houseApps, houseTitle, workingNow } from '../../shared/house.ts';
import type { Alert, Catalog, Container, Snapshot } from '../../shared/types.ts';
import { readingOf } from '../../shared/reading.ts';
import { drawPanel, PANEL_FORMAT, png } from '../panel.ts';
import { houseAlerts } from '../house-alerts.ts';
import { householdEvent, householdSnapshot } from '../viewers.ts';

const box = (name: string, image: string, more: Partial<Container> = {}): Container => ({ id: name, name, image, state: 'running', status: 'Up 3 days', health: null, ...more });
const catalog = {
  groups: [{ name: 'Home', services: [
    { name: 'Immich', container: 'immich-server' },
    { name: 'Plex', container: 'plex' },
    { name: 'Tunes', container: 'navidrome' },
    { name: 'Sonarr', container: 'sonarr' },
    { name: 'Paperless-ngx', container: 'paperless' },
    { name: 'Nextcloud', href: 'https://files.example.com' },
  ] }],
  dock: [],
} as unknown as Catalog;
const world = (containers: Container[], more: Record<string, unknown> = {}) =>
  ({ catalog, alerts: [], sources: { docker: { id: 'docker', label: 'Docker', ok: true, updatedAt: 1, data: { containers } }, checks: { id: 'checks', ok: true, data: { services: { Nextcloud: { ok: true } } } } }, ...more }) as unknown as Snapshot;
const all = [box('immich-server', 'ghcr.io/immich-app/immich-server:v1', { dependsOn: ['immich-db'] }), box('immich-db', 'postgres:16'), box('plex', 'plexinc/pms-docker'), box('navidrome', 'deluan/navidrome:latest'), box('sonarr', 'linuxserver/sonarr'), box('paperless', 'ghcr.io/paperless-ngx/paperless-ngx')];
const down = (name: string): Alert => ({ id: `ctr-down-${name}`, level: 'critical', subject: name, title: `${name} is not running`, detail: 'Exited (137), out of memory', href: `/c/${name}`, source: 'docker', since: 5 });
const said = (alerts: Alert[], snap = world(all), told: string[] = []) => houseAlerts(alerts, snap, new Set(told)).map((a) => a.title);

test('the house knows its apps by what they do, or by the name the owner gave them', () => {
  assert.deepEqual(houseApps(catalog, world(all).sources).map((a) => a.word), ['Photos', 'Plex', 'Tunes', 'Documents', 'Files']);
  // Two of a kind can't both be Photos.
  const two = { groups: [{ name: 'x', services: [{ name: 'Immich', container: 'a' }, { name: 'PhotoPrism', container: 'b' }] }], dock: [] } as unknown as Catalog;
  assert.deepEqual(houseApps(two, {}).map((a) => a.word), ['Immich', 'PhotoPrism']);
});

test('a problem with an app the house uses is said in its words, with nothing of the server in it', () => {
  const [a, ...more] = houseAlerts([down('immich-server'), down('sonarr'), { id: 'pool-full-tank', level: 'critical', title: 'Storage is 96% full', source: 'truenas' }], world(all), new Set());
  assert.equal(more.length, 0, 'Sonarr and the disks are for whoever runs the server');
  assert.equal(a.title, "Photos aren't working");
  assert.deepEqual([a.href, a.detail, a.told, a.since], [undefined, undefined, undefined, 5]);
  assert.doesNotMatch(JSON.stringify(a), /immich-server|137|\/c\//);
});

test('a database behind an app, a failed health check and a stop on purpose each say no more than is known', () => {
  assert.deepEqual(said([down('immich-db')]), ['Photos may not be working'], 'it still runs, but what it waits on is down');
  const stopped = world(all.map((c) => (c.name === 'immich-server' ? { ...c, state: 'exited' } : c)));
  assert.deepEqual(said([down('immich-db')], stopped), ["Photos aren't working"], 'folded under its database');
  assert.deepEqual(said([{ ...down('plex'), id: 'ctr-unhealthy-plex', level: 'warn' }]), ['Plex may not be working']);
  assert.deepEqual(said([{ ...down('plex'), id: 'ctr-parked-plex', level: 'info' }]), ['Plex is turned off for now']);
  assert.deepEqual(said([{ id: 'check-Nextcloud', subject: 'Nextcloud', level: 'warn', title: '', source: 'checks' }]), ["Files aren't working"]);
});

test('it says somebody was told only when a notification went out', () => {
  assert.equal(houseAlerts([down('plex')], world(all), new Set())[0].told, undefined);
  assert.equal(houseAlerts([down('plex')], world(all), new Set(['ctr-down-sonarr']))[0].told, undefined);
  assert.equal(houseAlerts([down('plex')], world(all), new Set(['ctr-down-plex']))[0].told, true);
});

test('what works now leaves out what is down, turned off, ignored, unhealthy or not answering, and is not guessed', () => {
  assert.deepEqual(workingNow(world(all)), ['Photos', 'Plex', 'Tunes', 'Documents', 'Files']);
  const mixed = all.map((c) => (c.name === 'plex' ? { ...c, state: 'exited' } : c.name === 'navidrome' ? { ...c, health: 'unhealthy' as const } : c));
  assert.deepEqual(workingNow(world(mixed, { ignored: ['plex'] })), ['Photos', 'Documents', 'Files']);
  const s = world(all);
  (s.sources.checks as unknown as { data: { services: Record<string, { ok: boolean }> } }).data.services.Nextcloud.ok = false;
  assert.deepEqual(workingNow(s), ['Photos', 'Plex', 'Tunes', 'Documents']);
  assert.deepEqual(workingNow({ ...s, alerts: houseAlerts([down('immich-db')], s, new Set()) }), ['Plex', 'Tunes', 'Documents']);
  s.sources.docker!.ok = false;
  assert.equal(workingNow(s), null, "Docker can't be read");
});

test('each device gets the problems it is set to, in the snapshot and live', () => {
  const snap = world(all, { alerts: [down('immich-server'), down('sonarr')] });
  const titles = (trouble?: 'here' | 'none') => householdSnapshot(snap, { trouble }).alerts.map((a) => a.title);
  assert.deepEqual(titles(), ['immich-server is not running', 'sonarr is not running'], 'a device from before this setting');
  assert.deepEqual(titles('here'), ["Photos aren't working"]);
  assert.deepEqual(titles('none'), []);
  const live = (trouble?: 'here' | 'none') => (householdEvent({ type: 'alerts', alerts: snap.alerts }, 'me', { trouble }, () => snap) as { alerts: Alert[] }).alerts.map((a) => a.title);
  for (const t of [undefined, 'here', 'none'] as const) assert.deepEqual(live(t), titles(t));
});

test('the sentence and the name in it are both said in the language of the device', () => {
  const de = JSON.parse(readFileSync('web/i18n/de.json', 'utf8')) as Record<string, string>;
  const t = (k: string, v?: Record<string, string | number>) => (de[k] ?? k).replace(/\{(\w+)\}/g, (m, x: string) => String(v?.[x] ?? m));
  assert.equal(houseTitle(houseAlerts([down('immich-server')], world(all), new Set())[0], t), 'Fotos: funktioniert gerade nicht');
});

test('a screen that leaves problems out never says all is well', () => {
  const one = (trouble?: 'none') => readingOf({ id: 'a', type: 'attention', size: 's' } as never, { sources: {}, alerts: [], unit: 'f', now: 0, history: {}, f: PANEL_FORMAT, trouble });
  assert.equal(one()?.sub, 'All quiet');
  assert.deepEqual(one('none'), { value: '-', sub: "Problems aren't shown here." });
  const words = (trouble?: 'none') => png(drawPanel(world(all), { w: 800, h: 480, f: true, clock24: false, invert: false, now: 1_700_000_000_000, trouble }));
  assert.notDeepEqual(words(), words('none'));
});
