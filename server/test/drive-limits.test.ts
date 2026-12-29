import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { driveLimits, solidFromModel } from '../../shared/types.ts';
import { toSynology } from '../adapters/synology.ts';
import { toDisks } from '../adapters/qnap.ts';
import { toUnraid } from '../adapters/unraid.ts';

const limits = { diskWarnC: 50, diskCritC: 58, ssdWarnC: 65, ssdCritC: 75 };

test('Drive limits: an SSD gets the SSD pair; a hard drive or a drive of unknown kind gets the hard drive pair', () => {
  assert.deepEqual(driveLimits(limits, true), { warnC: 65, critC: 75 });
  assert.deepEqual(driveLimits(limits, false), { warnC: 50, critC: 58 });
  assert.deepEqual(driveLimits(limits, undefined), { warnC: 50, critC: 58 });
  // A snapshot from a server older than the SSD pair falls back to its defaults.
  assert.deepEqual(driveLimits({ diskWarnC: 50, diskCritC: 58 }, true), { warnC: 65, critC: 75 });
});

test('Drive kind from a model name: SSD or NVMe means solid-state; anything else stays unknown', () => {
  assert.equal(solidFromModel('Samsung SSD 980 PRO 1TB'), true);
  assert.equal(solidFromModel('CT1000P3SSD8'), true);
  assert.equal(solidFromModel('KIOXIA NVMe EXCERIA'), true);
  assert.equal(solidFromModel('WDC WD80EFZZ-68BTXN0'), undefined);
  assert.equal(solidFromModel('ST1000LX015 SSHD'), undefined);
  assert.equal(solidFromModel(undefined), undefined);
});

test('Unraid: rotational and transport mark SSDs; an older API without them leaves the kind unknown', () => {
  const n = toUnraid(
    {
      array: {
        parities: [{ name: 'parity', status: 'DISK_OK', temp: 33, rotational: true, transport: 'ata' }],
        disks: [{ name: 'disk1', status: 'DISK_OK', temp: 35 }],
        caches: [
          { name: 'cache', status: 'DISK_OK', temp: 58, rotational: false, transport: 'nvme' },
          { name: 'cache2', status: 'DISK_OK', temp: 52, rotational: null, transport: 'nvme' },
          { name: 'cache3', status: 'DISK_OK', temp: 41, rotational: false, transport: 'ata' },
        ],
      },
    },
    'http://tower.local',
  );
  assert.deepEqual(n.disks.map((d) => [d.name, d.solid]), [['parity', false], ['disk1', undefined], ['cache', true], ['cache2', true], ['cache3', true]]);
});

test('Synology: isSsd decides; without it the model name does', () => {
  const n = toSynology(
    {
      disks: [
        { id: 'sata1', longName: 'Drive 1', model: 'HAT5300', temp: 38, status: 'normal', isSsd: false },
        { id: 'nvme1', longName: 'M.2 Drive 1', model: 'SNV3410-400G', temp: 55, status: 'normal', isSsd: true },
        { id: 'sata2', longName: 'Drive 2', model: 'Samsung SSD 870 EVO', temp: 40, status: 'normal' },
      ],
    },
    'nas',
    'https://nas:5001',
  );
  assert.deepEqual(n.disks.map((d) => d.solid), [false, true, true]);
});

test('QNAP: the model name decides whether a drive is an SSD', () => {
  const smart = `<QDocRoot><Disk_Info><entry><HDNo>1</HDNo><Model><![CDATA[WD80EFZZ]]></Model><Health>OK</Health><Temperature><oC>36</oC></Temperature></entry>
    <entry><HDNo>2</HDNo><Model><![CDATA[Samsung SSD 990 PRO]]></Model><Health>OK</Health><Temperature><oC>60</oC></Temperature></entry></Disk_Info></QDocRoot>`;
  assert.deepEqual(toDisks(smart).map((d) => [d.name, d.solid]), [['Drive 1', undefined], ['Drive 2', true]]);
});
