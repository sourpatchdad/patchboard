// Nginx Proxy Manager for scripts/check-live.mjs. The check adds three proxy
// hosts (one healthy, one switched off, one nginx refuses to load) and a
// certificate that runs out in three days, then reads them back through the
// adapter with the name and password a user signs in with.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const targets = [{ name: 'Nginx Proxy Manager latest', url: 'http://127.0.0.1:38301' }];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38309';
// Throwaways, set in npm.yml.
const LOGIN = { identity: 'check@example.com', secret: 'patchboard-live-check' };

export async function ready(target) {
  const res = await fetch(`${target.url}/api/`, { signal: AbortSignal.timeout(4000) });
  return res.ok && (await res.json()).status === 'OK';
}

export async function check(target, { withSettings }) {
  const { npmAdapter } = await import('../../server/adapters/monitors.ts');
  const { token } = await (await fetch(`${target.url}/api/tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(LOGIN) })).json();
  assert(token, 'the throwaway admin could not sign in');
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const form = body instanceof FormData;
    const res = await fetch(`${target.url}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(form ? {} : { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    assert(res.ok, `${method} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
  };
  const read = (values = {}) => withSettings({ NPM_URL: `${target.url}/`, NPM_USERNAME: LOGIN.identity, NPM_PASSWORD: LOGIN.secret, ...values }, () => npmAdapter().fetch());

  // A run leaves its hosts behind when --keep holds the server up: start clean.
  for (const h of await api('/api/nginx/proxy-hosts')) await api(`/api/nginx/proxy-hosts/${h.id}`, undefined, 'DELETE');
  for (const c of await api('/api/nginx/certificates')) await api(`/api/nginx/certificates/${c.id}`, undefined, 'DELETE');

  // A certificate of our own that runs out in three days.
  const dir = mkdtempSync(join(tmpdir(), 'patchboard-npm-'));
  let cert;
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3', '-subj', '/CN=soon.test', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
    cert = await api('/api/nginx/certificates', { provider: 'other', nice_name: 'Soon' });
    const form = new FormData();
    form.append('certificate', new Blob([readFileSync(join(dir, 'cert.pem'))]), 'cert.pem');
    form.append('certificate_key', new Blob([readFileSync(join(dir, 'key.pem'))]), 'key.pem');
    await api(`/api/nginx/certificates/${cert.id}/upload`, form);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const host = (domain, extra = {}) => ({ domain_names: [domain], forward_scheme: 'http', forward_host: '127.0.0.1', forward_port: 81, ...extra });
  await api('/api/nginx/proxy-hosts', host('good.test', { certificate_id: cert.id }));
  const off = await api('/api/nginx/proxy-hosts', host('off.test'));
  await api(`/api/nginx/proxy-hosts/${off.id}/disable`, {});
  await api('/api/nginx/proxy-hosts', host('broken.test', { advanced_config: 'not_a_directive on;' }));

  const data = await read();
  assert.equal(data.link, target.url);
  assert.deepEqual(
    data.monitors.map((m) => [m.name, m.status, m.msg?.replace(/\/\d+\.conf:\d+$/, '/N.conf')]),
    [
      ['broken.test', 'down', 'unknown directive "not_a_directive" in /data/nginx/proxy_host/N.conf'],
      ['good.test', 'up', undefined],
      // Three days ahead, less the moments since it was made.
      ['Certificate Soon', 'down', 'Expires in 2 days'],
    ],
  );
  assert(data.monitors.every((m) => m.group === 'Nginx Proxy Manager' && String(m.id).startsWith('npm-')));

  // A wrong password and a wrong address each say what is wrong, without the address.
  const denied = await read({ NPM_PASSWORD: 'wrong' }).then(() => null, (err) => err);
  assert(denied && /400|401|Invalid|password/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a wrong password answered: ${denied?.message}`);
  const dead = await read({ NPM_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  const { version } = await (await fetch(`${target.url}/api/`)).json();
  return `2 hosts and a certificate read exactly, the switched-off host left out (it reports ${version.major}.${version.minor}.${version.revision})`;
}
