// Ad blocking: pausing Pi-hole or AdGuard Home, the query log, and allowing
// or blocking a domain.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { PAUSE_MINUTES, cleanDomain } from '../adapters/dns.ts';
import { config } from '../config.ts';
import { demoDnsControl, demoDnsDomains } from '../demo.ts';
import { dnsControls, dnsDomains } from '../adapter-registry.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import type { DnsLog, DnsLists } from '../../shared/types.ts';

export function registerDns(app: Hono, { hub }: RouteDeps): void {
  // Ad blocking: pause for 5, 30 or 60 minutes, or turn it back on. A pause
  // always has a timer, so blocking comes back on its own.
  app.post('/api/dns/:id/:action', async (c) => {
    const id = c.req.param('id');
    const action = c.req.param('action');
    if (id !== 'pihole' && id !== 'adguard') return c.json({ error: 'Unknown blocker' }, 404);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const minutes = action === 'resume' ? null : Number(/^pause-(\d+)$/.exec(action)?.[1]);
    if (minutes !== null && !PAUSE_MINUTES.includes(minutes)) return c.json({ error: 'Pause for 5, 30 or 60 minutes' }, 400);
    const control = config.demo ? demoDnsControl(id) : dnsControls.get(id);
    if (!control) return c.json({ error: 'That blocker is not configured' }, 404);
    try {
      await control(minutes);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), minutes === null ? 'dns.resume' : `dns.pause.${minutes}m`, id);
    void hub.pollNow(id);
    return c.json({ ok: true });
  });

  // The Ad blocking page: the query log, read live while the page is open, and
  // your own allow and block lists, exact domains only.
  const domainsOf = (id: string) => (id !== 'pihole' && id !== 'adguard' ? undefined : config.demo ? demoDnsDomains(id) : dnsDomains.get(id));

  app.get('/api/dns/:id/log', async (c) => {
    const dom = domainsOf(c.req.param('id'));
    if (!dom) return c.json({ error: 'That blocker is not set up' }, 404);
    const search = (c.req.query('q') ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 100);
    try {
      return c.json({ queries: await dom.log({ search: search || undefined, blocked: c.req.query('blocked') === '1' }) } satisfies DnsLog);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.get('/api/dns/:id/domains', async (c) => {
    const dom = domainsOf(c.req.param('id'));
    if (!dom) return c.json({ error: 'That blocker is not set up' }, 404);
    try {
      return c.json((await dom.lists()) satisfies DnsLists);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  const DOMAIN_ACTION = { allow: 'allow', block: 'deny', forget: null } as const;
  app.post('/api/dns/:id/domains/:action', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const id = c.req.param('id');
    const dom = domainsOf(id);
    if (!dom) return c.json({ error: 'That blocker is not set up' }, 404);
    const action = c.req.param('action');
    if (!(action in DOMAIN_ACTION)) return c.json({ error: 'Unknown action' }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { domain?: unknown };
    const domain = typeof body.domain === 'string' ? cleanDomain(body.domain) : null;
    if (!domain) return c.json({ error: 'That isn’t a domain name. Try one like ads.example.com.' }, 400);
    try {
      await dom.put(domain, DOMAIN_ACTION[action as keyof typeof DOMAIN_ACTION]);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `dns.${action}`, id, domain);
    return c.json({ ok: true, domain });
  });
}
