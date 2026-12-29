// Hono as the server sees it, except that every app is remembered, and the
// largest one's routes (the main app, with mounted apps merged in) are written
// to ROUTE_TABLE_OUT as "METHOD path" lines, in registration order.
import { writeFileSync } from 'node:fs';
import { Hono as Real } from 'hono';

export * from 'hono';

const out = process.env.ROUTE_TABLE_OUT;
const apps = [];
let last = '';
if (out) {
  setInterval(() => {
    const app = apps.reduce((a, b) => (b.routes.length > (a?.routes.length ?? -1) ? b : a), null);
    const table = app ? app.routes.map((r) => `${r.method} ${r.path}`).join('\n') : '';
    if (table !== last) writeFileSync(out, (last = table));
  }, 25).unref();
}

export class Hono extends Real {
  constructor(...args) {
    super(...args);
    apps.push(this);
  }
}
