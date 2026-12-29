// The built-in car drawings are served from server/car-art, wherever the
// route module itself lives. Moving the route into server/routes once broke
// every drawing while the car's data kept loading.

import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Hono } from 'hono';
import { registerCar } from '../routes/car.ts';
import { CAR_ART } from '../../shared/car-art.ts';
import type { RouteDeps } from '../routes/deps.ts';

const app = new Hono();
registerCar(app, { hub: {} } as unknown as RouteDeps);

test('every built-in car drawing is served as an image', async () => {
  for (const art of CAR_ART) {
    for (const { view } of art.views) {
      const res = await app.request(`/api/car-art/${art.id}/${view}.webp`);
      assert.equal(res.status, 200, `${art.id}/${view}`);
      assert.equal(res.headers.get('content-type'), 'image/webp');
      assert.ok((await res.arrayBuffer()).byteLength > 100, `${art.id}/${view} has a body`);
    }
  }
});

test('a drawing the catalog does not list is refused', async () => {
  assert.equal((await app.request('/api/car-art/model3-2017/nope.webp')).status, 404);
  assert.equal((await app.request('/api/car-art/..%2Fpackage/side.webp')).status, 404);
});
