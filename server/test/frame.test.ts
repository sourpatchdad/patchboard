import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBoard } from '../../shared/board.ts';
import { frameOrigins, frameUrl, framingAllowed } from '../../shared/fields.ts';

test('web page widget: only http and https addresses, with no sign-in in them', () => {
  assert.equal(frameUrl(' https://grafana.example.com/d/home?kiosk '), 'https://grafana.example.com/d/home?kiosk');
  assert.equal(frameUrl('http://192.168.1.10:3000'), 'http://192.168.1.10:3000/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'grafana.example.com', 'https://me:secret@example.com/', `https://example.com/${'a'.repeat(600)}`]) assert.equal(frameUrl(bad), null, bad);
});

test('web page widget: a board keeps a good address and drops a bad one', () => {
  const made = validateBoard({ widgets: [{ id: 'a', type: 'frame', size: 'm', config: { url: 'https://example.com/x', height: 'tall' } }, { id: 'b', type: 'frame', size: 'm', config: { url: 'javascript:alert(1)', height: 'huge' } }] });
  assert('board' in made);
  assert.deepEqual(made.board.widgets.map((w) => w.config), [{ url: 'https://example.com/x', height: 'tall' }, undefined]);
});

test('web page widget: the sites a page may frame are the ones its boards name', () => {
  assert.deepEqual(
    frameOrigins([
      { type: 'frame', config: { url: 'https://b.example.com/one' } },
      { type: 'frame', config: { url: 'https://b.example.com/two' } },
      { type: 'frame', config: { url: 'http://192.168.1.10:3000/d/x' } },
      { type: 'frame', config: { url: 'javascript:alert(1)' } },
      { type: 'frame' },
      // Another widget's address is not a site to frame.
      { type: 'search', config: { url: 'https://search.example.com/?q=%s' } },
    ]),
    ['http://192.168.1.10:3000', 'https://b.example.com'],
  );
});

test('web page widget: whether a site allows being framed, from its headers', () => {
  const page = 'https://app.example.com/x';
  const dash = 'https://dash.example.com';
  const ok = (h: { xfo?: string; csp?: string }, from: string | undefined = dash, p = page) => framingAllowed(h, p, from);
  assert.equal(ok({}), true);
  assert.equal(ok({ xfo: 'DENY' }), false);
  assert.equal(ok({ xfo: 'SAMEORIGIN' }), false);
  assert.equal(ok({ xfo: 'sameorigin' }, 'https://app.example.com'), true);
  assert.equal(ok({ csp: "default-src 'self'" }), true);
  assert.equal(ok({ csp: "default-src 'self'; frame-ancestors 'none'" }), false);
  assert.equal(ok({ csp: "frame-ancestors 'self'" }), false);
  assert.equal(ok({ csp: "frame-ancestors 'self'" }, 'https://app.example.com'), true);
  assert.equal(ok({ csp: 'frame-ancestors *' }), true);
  assert.equal(ok({ csp: 'frame-ancestors https://dash.example.com' }), true);
  assert.equal(ok({ csp: 'frame-ancestors https://*.example.com' }), true);
  assert.equal(ok({ csp: 'frame-ancestors https://*.example.org' }), false);
  assert.equal(ok({ csp: 'frame-ancestors https:' }), true);
  assert.equal(ok({ csp: 'frame-ancestors http:' }), false);
  assert.equal(ok({ csp: 'frame-ancestors dash.example.com:8443' }), false);
  // The rule wins over the older header, either way round.
  assert.equal(ok({ xfo: 'DENY', csp: 'frame-ancestors *' }), true);
  assert.equal(ok({ xfo: '', csp: "frame-ancestors 'none'" }), false);
  // Two policies: both have to agree.
  assert.equal(ok({ csp: "frame-ancestors *, frame-ancestors 'none'" }), false);
  // Nobody said where the dashboard is: only a rule for everyone lets it in.
  assert.equal(framingAllowed({ csp: 'frame-ancestors https://dash.example.com' }, page, undefined), false);
  assert.equal(framingAllowed({ csp: 'frame-ancestors *' }, page, undefined), true);
});
