import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { backupJobs, inTrouble } from '../../shared/backups.ts';
import type { BackupRun } from '../../shared/types.ts';
import { fromBackrest, fromHealthchecks } from '../adapters/monitors.ts';

const H = 3_600_000;
const now = Date.parse('2026-12-28T12:00:00Z');
const run = (hoursAgo: number, bad: string[] = [], finished = true): BackupRun => ({ startedAt: now - hoursAgo * H, finishedAt: finished ? now - hoursAgo * H + 60_000 : null, items: ['Immich', 'Nextcloud', 'Paperless'].map((label) => ({ label, ok: !bad.includes(label) })) });
const one = (runs: BackupRun[]) => backupJobs({ backups: { db: runs, files: [] } }, now)[0];

test('the backup scripts: what the last run did, by the marks Needs attention uses', () => {
  const failed = one([run(34), run(10, ['Nextcloud'])]);
  assert.deepEqual([failed.state, failed.failed, failed.done, failed.total, failed.past], ['failed', ['Nextcloud'], 2, 3, ['up', 'down']]);
  assert.equal(one([run(34, ['Nextcloud']), run(10)]).state, 'ok', 'a later good run ends it');
  assert.equal(one([run(35)]).state, 'ok');
  assert.equal(one([run(37)]).state, 'late');
  assert.deepEqual([one([run(25), run(1, [], false)]).state, one([run(25), run(1, [], false)]).past], ['running', ['up']]);
  assert.deepEqual([one([run(25), run(3, [], false)]).state, one([run(25), run(3, [], false)]).past], ['failed', ['up', 'down']], 'started and never finished');
  assert.equal(one([...Array(20)].map((_, i) => run(24 * (20 - i)))).past.length, 14);
  assert.deepEqual(backupJobs({ backups: { db: [], files: [] } }, now), []);
});

test('Backrest and Healthchecks: failed, late and never run are told apart, and trouble comes first', () => {
  const backrest = { link: 'http://backrest.lan', monitors: fromBackrest([{ id: 'photos', recentBackups: { timestampMs: [String(now - 5 * H)], status: ['STATUS_SUCCESS'] } }, { id: 'documents', recentBackups: { timestampMs: [String(now - 2 * H)], status: ['STATUS_ERROR'] } }, { id: 'new' }]) };
  const at = (h: number) => new Date(now - h * H).toISOString();
  const healthchecks = {
    link: 'https://healthchecks.io',
    monitors: fromHealthchecks(
      [
        { name: 'Nightly backup', slug: 'a', status: 'up', last_ping: at(9), timeout: 86400, grace: 3600 },
        { name: 'restic', slug: 'b', tags: 'back-up nas', status: 'down', last_ping: at(90), timeout: 86400, grace: 3600 },
        { name: 'Backup offsite', slug: 'c', status: 'down', last_ping: at(1), timeout: 86400, grace: 3600 },
        { name: 'Backup old', slug: 'e', status: 'paused' },
        { name: 'Certificates', slug: 'd', status: 'down', last_ping: at(1), timeout: 86400, grace: 3600 },
      ],
      now,
    ),
  };
  const jobs = backupJobs({ backups: { db: [run(5)], files: [] }, backrest, healthchecks }, now);
  assert.deepEqual(
    jobs.map((j) => [j.name || j.set, j.state, j.at && (now - j.at) / H]),
    [
      ['documents', 'failed', 2],
      ['Backup offsite', 'failed', 1],
      ['restic', 'late', 90],
      ['new', 'never', undefined],
      ['databases', 'ok', 5],
      ['photos', 'ok', 5],
      ['Nightly backup', 'ok', 9],
      ['Backup old', 'paused', undefined],
    ],
  );
  assert.equal(jobs[0].why, 'The last backup failed');
  assert.equal(jobs.filter(inTrouble).length, 3);
  assert(backupJobs({ healthchecks }, now, true).some((j) => j.name === 'Certificates'), 'every check, when asked for');
});
