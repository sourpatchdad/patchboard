import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { probe, trustsAnyCertificate } from '../adapters/checks.ts';

test('service checks: private, tailnet and container names accept any certificate; public names do not', () => {
  for (const host of ['192.168.1.10', '10.0.0.2', '100.112.9.9', 'nas.local', 'nas.tail1234.ts.net', 'frigate', 'localhost']) assert.equal(trustsAnyCertificate(host), true, host);
  for (const host of ['example.com', 'status.example.org', '8.8.8.8']) assert.equal(trustsAnyCertificate(host), false, host);
});

// A real HTTPS server with a self-signed certificate, made by openssl for this run.
const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

test('service checks: a self-signed HTTPS app on a private address counts as answering', { skip: !hasOpenssl && 'openssl is not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-tls-'));
  const server = (() => {
    const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-days', '1', '-subj', '/CN=frigate'], { stdio: 'ignore' });
    assert.equal(made.status, 0, 'openssl could not make a certificate');
    return createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (req, res) => {
      res.writeHead(req.url === '/broken' ? 502 : 401);
      res.end();
    });
  })();
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    // Frigate's sign-in port answers 401 without a session: alive.
    const up = await probe('Frigate', new URL(`https://127.0.0.1:${port}/`));
    assert.deepEqual([up.ok, up.status, up.error], [true, 401, undefined]);
    // The certificate no longer hides a real failure behind it.
    const down = await probe('Frigate', new URL(`https://127.0.0.1:${port}/broken`), { ...up, fails: 1 });
    assert.deepEqual([down.ok, down.status, down.error, down.fails], [false, 502, 'HTTP 502', 2]);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
