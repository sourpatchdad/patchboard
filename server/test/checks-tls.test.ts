import './isolate.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { forgetPin, pins, probe, trustsAnyCertificate } from '../adapters/checks.ts';

test('service checks: private, tailnet and container names accept any certificate; public names do not', () => {
  for (const host of ['192.168.1.10', '10.0.0.2', '100.64.0.10', 'nas.local', 'nas.tail1234.ts.net', 'frigate', 'localhost']) assert.equal(trustsAnyCertificate(host), true, host);
  for (const host of ['example.com', 'status.example.org', '8.8.8.8']) assert.equal(trustsAnyCertificate(host), false, host);
});

// Real HTTPS servers with self-signed certificates, made by openssl for this run.
// Without openssl these skip on a person's machine and fail on CI, where a skip would go unseen.
const hasOpenssl = !!process.env.CI || spawnSync('openssl', ['version']).status === 0;

function selfSigned(dir: string, name: string) {
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, `${name}.key`), '-out', join(dir, `${name}.pem`), '-days', '1', '-subj', '/CN=frigate'], { stdio: 'ignore' });
  assert.equal(made.status, 0, 'openssl could not make a certificate');
  return createServer({ key: readFileSync(join(dir, `${name}.key`)), cert: readFileSync(join(dir, `${name}.pem`)) }, (req, res) => {
    res.writeHead(req.url === '/broken' ? 502 : 401);
    res.end();
  });
}

const listen = (server: ReturnType<typeof createServer>, port = 0) => new Promise<number>((resolve) => server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
const close = (server: ReturnType<typeof createServer>) => new Promise<void>((resolve) => server.close(() => resolve()));

test('service checks: a self-signed certificate on a private address is trusted on first use, and only that one', { skip: !hasOpenssl && 'openssl is not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-tls-'));
  const first = selfSigned(dir, 'first');
  try {
    const port = await listen(first);
    const target = `127.0.0.1:${port}`;
    forgetPin(target);
    // Frigate's sign-in port answers 401 without a session: alive, over the certificate it trusted just now.
    const up = await probe('Frigate', new URL(`https://${target}/`));
    assert.deepEqual([up.ok, up.status, up.error], [true, 401, undefined]);
    assert.match(up.pinned ?? '', /^([0-9A-F]{2}:){3}[0-9A-F]{2}$/);
    assert.ok(pins()[target], 'the certificate is remembered');
    // The certificate no longer hides a real failure behind it.
    const down = await probe('Frigate', new URL(`https://${target}/broken`), { ...up, fails: 1 });
    assert.deepEqual([down.ok, down.status, down.error, down.fails], [false, 502, 'HTTP 502', 2]);

    // Something else answers at the same address with its own certificate: not trusted.
    await close(first);
    const second = selfSigned(dir, 'second');
    await listen(second, port);
    try {
      const swapped = await probe('Frigate', new URL(`https://${target}/`));
      assert.deepEqual([swapped.ok, swapped.error, swapped.certChanged], [false, 'Certificate changed', true]);
      // You say it's yours: the next check trusts the new one.
      assert.equal(forgetPin(target), true);
      const again = await probe('Frigate', new URL(`https://${target}/`));
      assert.deepEqual([again.ok, again.status], [true, 401]);
      assert.notEqual(again.pinned, up.pinned);
    } finally {
      await close(second);
      forgetPin(target);
    }
  } finally {
    first.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('service checks: a link with a user name or password never reaches a self-signed certificate', { skip: !hasOpenssl && 'openssl is not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-tls-'));
  const server = selfSigned(dir, 'creds');
  let asked = false;
  server.on('request', () => (asked = true));
  try {
    const port = await listen(server);
    forgetPin(`127.0.0.1:${port}`);
    const r = await probe('NAS', new URL(`https://admin:secret@127.0.0.1:${port}/`));
    assert.equal(r.ok, false);
    assert.equal(asked, false, 'no request carried the password');
    assert.equal(pins()[`127.0.0.1:${port}`], undefined);
  } finally {
    await close(server);
    rmSync(dir, { recursive: true, force: true });
  }
});
