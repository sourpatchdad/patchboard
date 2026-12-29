import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromBackrest } from '../adapters/monitors.ts';

test('backrest: each plan is a monitor, its last backup decides', () => {
  const m = fromBackrest(
    [
      { id: 'photos', recentBackups: { timestampMs: ['3000', '1000', '2000'], status: ['STATUS_SUCCESS', 'STATUS_ERROR', 'STATUS_SUCCESS'] } },
      { id: 'documents', recentBackups: { timestampMs: ['1000', '2000', '3000', '4000'], status: ['STATUS_SUCCESS', 'STATUS_ERROR', 'STATUS_ERROR', 'STATUS_INPROGRESS'] } },
      { id: 'media', recentBackups: { timestampMs: ['5000'], status: ['STATUS_WARNING'] } },
      { id: 'new' },
      {},
    ],
    { documents: 'path /srv/docs does not exist, tried sftp://nas.local/docs too' },
  );
  assert.deepEqual(
    m.map((x) => [x.id, x.name, x.status, x.msg, x.since, x.beats.join(' ')]),
    [
      ['backrest-documents', 'Backup documents', 'down', 'path /srv/docs does not exist, tried (address) too', 2000, 'up down down'],
      ['backrest-media', 'Backup media', 'up', undefined, 5000, 'up'],
      ['backrest-new', 'Backup new', 'unknown', 'No backup yet', undefined, ''],
      ['backrest-photos', 'Backup photos', 'up', undefined, 2000, 'down up up'],
    ],
  );
  assert.equal(m[0].reported, true);
  assert(m.every((x) => x.group === 'Backrest'));
  assert.equal(fromBackrest([{ id: 'a', recentBackups: { timestampMs: ['1'], status: ['STATUS_ERROR'] } }])[0].msg, 'The last backup failed');
});
