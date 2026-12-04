// Proxmox Backup Server for scripts/check-live.mjs. The check adds a
// datastore and a token with the Audit role, as the setup text tells a user
// to, reads them through the adapter, then makes a sync fail on purpose and
// reads again.
import assert from 'node:assert/strict';

export const targets = [{ name: 'Proxmox Backup Server latest', url: 'https://127.0.0.1:38311' }];

// Nothing listens here.
const DEAD = 'https://127.0.0.1:38319';

export async function ready(target) {
  // Its certificate is its own, so Node's fetch won't talk to it: any answer from the port will do.
  const { fetchText } = await import('../../server/http.ts');
  return fetchText(`${target.url}/api2/json/version`, { verifyTls: false }).then(() => true, (err) => /401|Unauthorized/.test(err.message));
}

export async function check(target, { withSettings, exec }) {
  const { pbsAdapter } = await import('../../server/adapters/monitors.ts');
  const sh = (script) => exec('latest', 'sh', '-c', script);
  // A run leaves these behind when --keep holds the server up: start clean.
  sh('proxmox-backup-manager user delete-token reader@pbs patchboard 2>/dev/null; proxmox-backup-manager remote remove dead 2>/dev/null; true');
  sh('proxmox-backup-manager datastore list | grep -q store1 || { mkdir -p /backups/store1 && chown backup:backup /backups/store1 && proxmox-backup-manager datastore create store1 /backups/store1; }');
  sh('proxmox-backup-manager user list | grep -q reader@pbs || proxmox-backup-manager user create reader@pbs');
  const made = sh('proxmox-backup-manager user generate-token reader@pbs patchboard 2>&1');
  const secret = /"value":\s*"([^"]+)"/.exec(made)?.[1];
  assert(secret, `no token secret in: ${made.slice(0, 200)}`);
  sh('proxmox-backup-manager acl update / Audit --auth-id "reader@pbs!patchboard" && proxmox-backup-manager acl update / Audit --auth-id reader@pbs');

  const read = (values = {}) => withSettings({ PBS_URL: `${target.url}/`, PBS_TOKEN_ID: 'reader@pbs!patchboard', PBS_SECRET: secret, ...values }, () => pbsAdapter().fetch());
  const rows = (data) => data.monitors.map((m) => [m.name, m.status, m.msg]);

  const before = await read();
  assert.equal(before.link, target.url);
  assert.deepEqual(rows(before).filter(([name]) => name !== 'Backup jobs'), [['Datastore store1', 'up', undefined]]);

  // A sync from a server that isn't there fails, and stays the last word on that job.
  const started = Date.now();
  sh('proxmox-backup-manager remote create dead --host 127.0.0.1 --port 9 --auth-id root@pam --password x && { proxmox-backup-manager pull dead nostore store1 2>&1; true; }');
  const after = await read();
  assert.deepEqual(rows(after), [
    ['Datastore store1', 'up', undefined],
    ['Backup jobs', 'down', 'Failed, sync store1: client error (Connect)'],
  ]);
  const jobs = after.monitors.at(-1);
  assert(jobs.since > started - 60_000 && jobs.since <= Date.now() + 5000, `the failure is dated ${jobs.since}`);
  assert(after.monitors.every((m) => m.group === 'Proxmox Backup Server' && String(m.id).startsWith('pbs-')));

  // With the certificate checked, its self-signed one is refused.
  const strict = await read({ PBS_VERIFY_TLS: '1' }).then(() => null, (err) => err);
  assert(strict && !strict.message.includes('127.0.0.1'), `checking the certificate answered: ${strict?.message}`);
  // A wrong secret and a wrong address each say what is wrong, without the address.
  const denied = await read({ PBS_SECRET: 'wrong' }).then(() => null, (err) => err);
  assert(denied && /401|Unauthorized|authentication/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a wrong secret answered: ${denied?.message}`);
  const dead = await read({ PBS_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  const version = sh('proxmox-backup-manager versions 2>&1').match(/running version: (\S+)/)?.[1];
  return `a datastore and a failed sync read exactly with an Audit token (it reports ${version})`;
}
