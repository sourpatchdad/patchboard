import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { validateOrder } from '../../shared/order.ts';
import { adoptAll, mergeApp } from '../../web/lib/adopt.ts';

test('Add all groups by stack, shares a group for single-app stacks, and avoids name clashes', () => {
  const found = [
    { container: 'sonarr', project: 'arr', name: 'Sonarr', icon: 'sonarr' },
    { container: 'radarr', project: 'arr', name: 'Radarr', icon: 'radarr' },
    { container: 'immich-server', project: 'immich', name: 'Immich', icon: 'immich' },
    { container: 'immich-ml', project: 'media_stack', name: 'Immich', icon: 'immich' },
    { container: 'jellyfin', project: 'media_stack', name: 'Jellyfin', icon: 'jellyfin' },
  ];
  const out = adoptAll(found, null);
  assert.deepEqual(out.groups, ['Arr', 'Apps', 'Media Stack']);
  assert.deepEqual(out.apps['Media Stack'], ['immich-ml', 'Jellyfin']);
  assert.deepEqual(out.apps.Apps, ['Immich']);
  assert.ok('order' in validateOrder(out), 'the layout it builds is one the server accepts');
  // Running it again adds nothing twice.
  assert.equal(adoptAll(found, out).added?.length, out.added?.length);
});

test("an app's sheet keeps what someone else changed meanwhile, and says when both changed one thing", () => {
  const was = { app: { name: 'Plex', href: 'http://a.example', icon: 'plex.png', source: 'ui' as const }, group: 'Media' };
  const theirs = { app: { ...was.app, href: 'http://b.example', description: 'Films' }, group: 'Media' };
  const icon = mergeApp(was, { ...was, app: { ...was.app, icon: 'plex-2.png' } }, theirs);
  assert.deepEqual(icon, { merged: { app: { name: 'Plex', href: 'http://b.example', icon: 'plex-2.png', source: 'ui', description: 'Films' }, group: 'Media', stat: undefined }, clash: false });
  const link = mergeApp(was, { ...was, app: { ...was.app, href: 'http://c.example' } }, theirs);
  assert.equal(link.clash, true);
  assert.equal(link.merged.app.href, 'http://c.example');
  assert.equal(mergeApp(was, theirs, theirs).clash, false, 'both made the same change');
  const cleared = mergeApp(was, { ...was, app: { name: 'Plex', icon: 'plex.png', source: 'ui' as const } }, was);
  assert.ok(!('href' in cleared.merged.app), 'a link taken away stays away');
});
