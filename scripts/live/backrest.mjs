// Backrest for scripts/check-live.mjs. The check adds a repository inside
// the container and two plans, one of a folder that isn't there, backs both
// up, and reads them through the adapter: first with sign-in off, as a new
// Backrest is, then with it on.
import assert from 'node:assert/strict';

export const targets = [{ name: 'Backrest latest', url: 'http://127.0.0.1:38351' }];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38359';
// Throwaways.
const NAME = 'check';
const PASSWORD = 'patchboard-live-check';
const BASIC = { Authorization: `Basic ${Buffer.from(`${NAME}:${PASSWORD}`).toString('base64')}` };

const call = async (target, method, body = {}, headers = {}) => {
  const res = await fetch(`${target.url}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  const text = await res.text();
  return { ok: res.ok, status: res.status, json: text.startsWith('{') ? JSON.parse(text) : {}, text };
};

export async function ready(target) {
  // 401 is an answer too: a run held up with --keep left sign-in on.
  const res = await fetch(`${target.url}/v1.Backrest/GetConfig`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(4000) });
  return res.ok || res.status === 401;
}

export async function check(target, { withSettings }) {
  const { backrestAdapter } = await import('../../server/adapters/monitors.ts');
  const read = (values = {}) => withSettings({ BACKREST_URL: `${target.url}/`, ...values }, () => backrestAdapter().fetch());
  const rows = (data) => data.monitors.map((m) => [m.name, m.status, m.msg, m.beats.join(' ')]);
  const must = async (method, body, headers) => {
    const r = await call(target, method, body, headers);
    assert(r.ok, `${method} answered ${r.status}: ${r.text.slice(0, 200)}`);
    return r.json;
  };

  // A run leaves sign-in on when --keep holds the server up: turn it off to start as new.
  const open = (await call(target, 'v1.Backrest/GetConfig')).ok;
  const cfg = await must('v1.Backrest/GetConfig', {}, open ? {} : BASIC);
  if (!open) await must('v1.Backrest/SetConfig', { ...cfg, auth: { disabled: true } }, BASIC);
  if (!cfg.repos?.length) {
    await must('v1.Backrest/SetConfig', { ...cfg, instance: 'check', auth: { disabled: true } });
    await must('v1.Backrest/AddRepo', { repo: { id: 'local', uri: '/repos/local', password: PASSWORD, prunePolicy: { schedule: { disabled: true } }, checkPolicy: { schedule: { disabled: true } } } });
    const now = await must('v1.Backrest/GetConfig');
    const plan = (id, path) => ({ id, repo: 'local', paths: [path], schedule: { disabled: true }, retention: { policyKeepLastN: 3 } });
    await must('v1.Backrest/SetConfig', { ...now, plans: [plan('good', '/etc/ssl'), plan('broken', '/no/such/folder'), plan('never', '/etc/ssl')] });
    await must('v1.Backrest/Backup', { value: 'good' });
    // This one is meant to fail, and Backrest answers the request with the failure.
    const failed = await call(target, 'v1.Backrest/Backup', { value: 'broken' });
    assert(!failed.ok && /does not exist/.test(failed.text), `backing up a missing folder answered ${failed.status}: ${failed.text.slice(0, 200)}`);
  }

  const expected = [
    ['Backup broken', 'down', 'path /no/such/folder does not exist: stat /no/such/folder: no such file or directory', 'down'],
    ['Backup good', 'up', undefined, 'up'],
    ['Backup never', 'unknown', 'No backup yet', ''],
  ];
  const data = await read();
  assert.equal(data.link, target.url);
  assert.deepEqual(rows(data), expected);
  assert(data.monitors.every((m) => m.group === 'Backrest' && String(m.id).startsWith('backrest-')));
  const broken = data.monitors[0];
  assert(broken.since > Date.now() - 10 * 60_000 && broken.since <= Date.now() + 5000, `the failure is dated ${broken.since}`);

  // Sign-in on: the same answer with the name and password, a plain refusal without or with a wrong one.
  const { value: hash } = await must('v1.Authentication/HashPassword', { value: PASSWORD });
  await must('v1.Backrest/SetConfig', { ...(await must('v1.Backrest/GetConfig')), auth: { disabled: false, users: [{ name: NAME, passwordBcrypt: hash }] } });
  assert.deepEqual(rows(await read({ BACKREST_USERNAME: NAME, BACKREST_PASSWORD: PASSWORD })), expected);
  for (const values of [{}, { BACKREST_USERNAME: NAME, BACKREST_PASSWORD: 'wrong' }]) {
    const denied = await read(values).then(() => null, (err) => err);
    assert(denied && /401|Unauthorized/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a missing or wrong sign-in answered: ${denied?.message}`);
  }
  const dead = await read({ BACKREST_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  return '3 plans read exactly, with sign-in off and on: one backed up, one failed with its reason, one never run';
}
