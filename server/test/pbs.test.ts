import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromPbs } from '../adapters/monitors.ts';

test('proxmox backup server: datastores and the last run of each job become monitors', () => {
  const m = fromPbs(
    [
      { store: 'tank', total: 1000, used: 400 },
      { store: 'full', total: 1000, used: 925 },
      { store: 'gone', error: 'unable to open datastore at nfs://10.0.0.5/pbs today' },
    ],
    [
      // Failed, then ran clean: over.
      { worker_type: 'verificationjob', worker_id: 'tank:v-1', endtime: 100, status: 'chunk verification failed' },
      { worker_type: 'verificationjob', worker_id: 'tank:v-1', endtime: 200, status: 'OK' },
      // Ran clean, then failed: a problem now.
      { worker_type: 'syncjob', worker_id: 'tank:s-1', endtime: 150, status: 'OK' },
      { worker_type: 'syncjob', worker_id: 'tank:s-1', endtime: 300, status: 'client error (Connect)' },
      { worker_type: 'garbage_collection', worker_id: 'full', endtime: 250, status: 'no space left on device' },
      { worker_type: 'prunejob', worker_id: 'tank:p-1', endtime: 260, status: 'WARNINGS: 2' },
      // Still running: nothing to say yet.
      { worker_type: 'backup', worker_id: 'tank:vm/100', starttime: 400 },
    ],
  );
  assert.deepEqual(
    m.map((x) => [x.id, x.name, x.status, x.msg]),
    [
      ['pbs-store-full', 'Datastore full', 'down', '92% full'],
      ['pbs-store-gone', 'Datastore gone', 'down', 'unable to open datastore at (address) today'],
      ['pbs-store-tank', 'Datastore tank', 'up', undefined],
      ['pbs-tasks', 'Backup jobs', 'down', '2 failed, the latest syncjob tank:s-1: client error (Connect)'],
    ],
  );
  assert.equal(m[3].since, 300_000);
  assert(m.every((x) => x.group === 'Proxmox Backup Server'));
  const one = fromPbs([], [{ worker_type: 'garbage_collection', worker_id: 'tank', endtime: 9, status: 'no space left' }]);
  assert.deepEqual([one[0].status, one[0].msg], ['down', 'Failed, garbage collection tank: no space left']);
  assert.deepEqual(fromPbs([], [{ worker_type: 'backup', worker_id: 'x', endtime: 9, status: 'OK' }]).map((x) => [x.status, x.msg]), [['up', undefined]]);
});
