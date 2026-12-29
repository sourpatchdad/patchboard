import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Hono } from 'hono';
import { securityHeaders } from '../security.ts';

test('the page may show its own copies of camera frames, and nothing runs from elsewhere', async () => {
  const app = new Hono();
  app.use('*', securityHeaders('<html><script>boot()</script></html>'));
  app.get('/', (c) => c.text('ok'));
  const csp = (await app.request('/')).headers.get('Content-Security-Policy') ?? '';
  const directive = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';
  // Camera frames swap in as blob: images; without it every new frame is blocked.
  assert.match(directive('img-src'), /\bblob:/);
  assert.doesNotMatch(directive('script-src'), /blob:|unsafe-inline|\*/);
  assert.match(directive('object-src'), /'none'/);
});

test('no page passes its address on, except where a route sets a policy of its own', async () => {
  const app = new Hono();
  app.use('*', securityHeaders(null));
  app.get('/', (c) => c.text('ok'));
  app.get('/own', (c) => (c.header('Referrer-Policy', 'same-origin'), c.text('ok')));
  assert.equal((await app.request('/')).headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal((await app.request('/own')).headers.get('Referrer-Policy'), 'same-origin');
});

test('search engines are asked to leave every page out', async () => {
  const app = new Hono();
  app.use('*', securityHeaders(null));
  app.get('/', (c) => c.text('ok'));
  assert.equal((await app.request('/')).headers.get('X-Robots-Tag'), 'noindex');
});
