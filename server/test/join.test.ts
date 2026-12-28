import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Hono } from 'hono';
import { addHouseholdDevice } from '../household.ts';
import { registerPublic } from '../routes/public.ts';
import { startSession } from '../security.ts';

// Which reads of a household link join at once, which are asked again from
// Patchboard's own page first, and which get the question.
const app = new Hono();
registerPublic(app, { hub: {} } as unknown as Parameters<typeof registerPublic>[1]);
app.get('/sign-in', (c) => (startSession(c, 'nathan'), c.text('ok')));

const made = addHouseholdDevice('Kitchen tablet') as { token: string };
const path = `/join/${made.token}`;
const cookies = (r: Response) => r.headers.getSetCookie().map((c) => c.split(';')[0]);
const open = (site: string | null, cookie = '', to = path) => app.request(to, { headers: { ...(site ? { 'Sec-Fetch-Site': site } : {}), ...(cookie ? { cookie } : {}) } });
const joined = (r: Response) => cookies(r).some((c) => c.startsWith('pb_household='));

test('a link typed, scanned or opened from Patchboard itself joins a browser that is not signed in', async () => {
  for (const site of ['none', 'same-origin']) {
    const r = await open(site);
    assert.equal(r.status, 302, site);
    assert.ok(joined(r), site);
  }
});

test('a link followed from another site, or with nothing said, is asked again from Patchboard, once', async () => {
  for (const site of ['cross-site', 'same-site', null]) {
    const first = await open(site);
    assert.equal(first.status, 200, String(site));
    assert.ok(!joined(first), 'nothing joined yet');
    assert.equal(first.headers.get('cache-control'), 'no-store');
    const again = /content="0;url=([^"]+)"/.exec(await first.text())?.[1];
    assert.ok(again?.startsWith(path), 'the page asks for the same link');
    const mark = first.headers.getSetCookie()[0];
    assert.match(mark, /SameSite=Strict/, 'only a request from Patchboard itself carries the mark');
    // Over plain http a browser says nothing about where a request came from.
    const second = await open(site === null ? null : 'same-origin', cookies(first).join('; '), again);
    assert.equal(second.status, 302, 'a tablet nobody signed in joins');
    assert.ok(joined(second));
  }
});

test('a signed-in browser gets the question even when its sign-in stayed behind on the first read', async () => {
  const session = cookies(await app.request('/sign-in'))[0];
  // Another site's link: the browser holds the Strict sign-in cookie back.
  const first = await open('cross-site');
  assert.ok(!joined(first));
  const again = /url=([^"]+)"/.exec(await first.text())![1];
  const second = await open('same-origin', [session, ...cookies(first)].join('; '), again);
  assert.equal(second.status, 200);
  assert.ok(!joined(second));
  assert.match(await second.text(), /Make this browser a household device\?/);
});

test('another site cannot skip the first page by asking for the second, and a browser without cookies never goes around', async () => {
  for (const site of ['cross-site', null]) {
    const r = await open(site, '', `${path}?again=1`);
    assert.equal(r.status, 200);
    assert.ok(!joined(r));
    const body = await r.text();
    assert.doesNotMatch(body, /http-equiv="refresh"/);
    assert.match(body, /cookies/);
  }
});

test('a link that no longer works says so without a detour', async () => {
  assert.equal((await open('cross-site', '', '/join/gone')).status, 404);
});
