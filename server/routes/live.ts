// The snapshot every page starts from, and the event stream that keeps it
// current. A household device gets both without what it may not see.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { householdOf } from '../household.ts';
import { config } from '../config.ts';
import { streamSSE } from 'hono/streaming';
import { headOnly, openLine, untilClosed } from './util.ts';

export function registerLive(app: Hono, { hub }: RouteDeps): void {
  // A household device gets the same picture with every control turned off,
  // except the lights and scenes it may still switch.
  // What a household device never receives: the inbox is yours, not the family's.
  const HOUSEHOLD_HIDDEN = new Set<string>(['fastmail']);
  const withoutHidden = <T extends Record<string, unknown>>(sources: T): T => Object.fromEntries(Object.entries(sources).filter(([id]) => !HOUSEHOLD_HIDDEN.has(id))) as T;

  app.get('/api/snapshot', (c) => {
    const device = householdOf(c);
    const snap = hub.snapshot();
    return c.json(
      device ? { ...snap, sources: withoutHidden(snap.sources), readOnly: true, household: { ...device, lights: !config.readOnly } } : snap,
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
        if (e.type === 'household' && e.id !== device?.id) return;
        if (device && e.type === 'source' && HOUSEHOLD_HIDDEN.has(e.state.id)) return;
        const sent = device && e.type === 'sources' ? { ...e, sources: withoutHidden(e.sources) } : e;
        void stream.writeSSE({ data: JSON.stringify(sent) });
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
