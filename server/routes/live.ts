// The snapshot every page starts from, and the event stream that keeps it
// current. A household device gets both without what it may not see.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { householdOf } from '../household.ts';
import { householdEvent, householdSnapshot } from '../viewers.ts';
import { config } from '../config.ts';
import { streamSSE } from 'hono/streaming';
import { headOnly, openLine, untilClosed } from './util.ts';

export function registerLive(app: Hono, { hub }: RouteDeps): void {
  // A household device gets the same picture with every control turned off,
  // except the lights and scenes it may still switch.
  app.get('/api/snapshot', (c) => {
    const device = householdOf(c);
    const snap = hub.snapshot();
    return c.json(
      device ? { ...householdSnapshot(snap), readOnly: true, household: { ...device, lights: !config.readOnly } } : snap,
    );
  });

  app.get('/api/events', (c) => {
    // nginx holds a response back until its buffer fills unless told not to.
    c.header('X-Accel-Buffering', 'no');
    if (headOnly(c)) return c.body(null, 200);
    const line = openLine(c);
    return streamSSE(c, async (stream) => {
      // A household device's own view changes reach that device and no one else.
      const device = householdOf(c);
      const unsubscribe = hub.subscribe((e) => {
        const sent = device ? householdEvent(e, device.id) : e.type === 'household' ? null : e;
        if (sent) void stream.writeSSE({ data: JSON.stringify(sent) });
      });
      // A ping every 25 s keeps proxies from closing an idle line, and lets
      // the page tell a quiet line from a dead one (web/lib/live.ts). Named,
      // so a page from before it ignores it; never empty, or the browser drops it.
      // The first goes now: a page counts its line as working once a word gets through.
      void stream.writeSSE({ event: 'ping', data: '1' });
      line.onRenew(() => void stream.writeSSE({ event: 'renew', data: '1' }));
      const ping = setInterval(() => void stream.writeSSE({ event: 'ping', data: '1' }), 25_000);
      try {
        await untilClosed(stream, line.signal);
      } finally {
        line.close();
        clearInterval(ping);
        unsubscribe();
      }
    });
  });
}
