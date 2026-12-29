import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromAuthentik } from '../adapters/monitors.ts';

test('authentik: outposts and the workers become monitors', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const m = fromAuthentik(
    [
      { outpost: { pk: 'a', name: 'authentik Embedded Outpost' }, health: [{ last_seen: '2026-12-04T11:59:50Z' }] },
      // Two instances, one long gone: one reporting in is enough.
      { outpost: { pk: 'b', name: 'ldap' }, health: [{ last_seen: '2026-12-01T00:00:00Z' }, { last_seen: '2026-12-04T11:58:00Z' }] },
      { outpost: { pk: 'c', name: 'proxy at home' }, health: [{ last_seen: '2026-12-04T11:00:00Z' }] },
      { outpost: { pk: 'd', name: 'never' }, health: [] },
    ],
    [{ worker_id: 'w' }],
    now,
  );
  assert.deepEqual(
    m.map((x) => [x.id, x.name, x.status, x.msg, x.since]),
    [
      ['authentik-outpost-a', 'Embedded Outpost', 'up', undefined, undefined],
      ['authentik-outpost-b', 'ldap', 'up', undefined, undefined],
      ['authentik-outpost-d', 'never', 'down', 'Not connected', undefined],
      ['authentik-outpost-c', 'proxy at home', 'down', 'Not connected', Date.parse('2026-12-04T11:00:00Z')],
      ['authentik-workers', 'Workers', 'up', undefined, undefined],
    ],
  );
  assert.deepEqual(fromAuthentik([], [], now).map((x) => [x.name, x.status, x.msg]), [['Workers', 'down', 'No worker is running']]);
});
