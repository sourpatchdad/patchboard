// What the Server page and container details read: the catalog audit,
// runbook sections, daily health, another host's numbers from Beszel, and
// chart history.

import { purposes } from '../../shared/stopped.ts';
import { meantSpans } from '../meant.ts';
import { unwatched } from '../watched.ts';
import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { getCatalog, getYamlCatalog } from '../catalog.ts';
import { visitorHost, auditCatalog, draftYaml } from '../catalog-audit.ts';
import type { ContainerDetail } from '../../shared/types.ts';
import { config } from '../config.ts';
import { demoInspect, demoRunbook, demoHostDetail } from '../demo.ts';
import { inspectContainer } from '../adapters/docker.ts';
import { iconIdx } from '../icon-store.ts';
import { kvGet, series } from '../db.ts';
import type { AppOrder } from '../../shared/order.ts';
import { NAME } from './util.ts';
import { runbookFor } from '../notes.ts';
import { uptimeDays } from '../uptime.ts';
import { beszelHostDetail } from '../adapters/beszel.ts';

export function registerServerInfo(app: Hono, { hub }: RouteDeps): void {
  // Catalog audit: entries pointing at nothing, and running apps not listed.
  app.get('/api/catalog/audit', async (c) => {
    const containers = hub.containers();
    // Hidden apps still count as listed: hiding one shouldn't make it "new".
    const full = getCatalog();
    const catalog = { ...full, groups: [...full.groups, { name: 'Hidden', services: (full.hiddenApps ?? []).map((h) => h.service) }] };
    const hrefHost = catalog.groups
      .flatMap((g) => g.services)
      .map((s) => (s.href ? /^https?:\/\/(?!127\.|0\.)(\d+\.\d+\.\d+\.\d+)/.exec(s.href)?.[1] : undefined))
      .find(Boolean);
    // With no app addresses yet, the address this browser used to reach
    // Patchboard is the server's: links built from it work from a phone too.
    const hostGuess = hrefHost ?? visitorHost(c.req.header('host'));
    // Ports need an inspect per container; only fetch them for candidates.
    const first = auditCatalog(catalog, containers, () => undefined, hostGuess);
    const ports = new Map<string, ContainerDetail['ports']>();
    await Promise.all(
      first.discovered.map(async (d) => {
        try {
          const detail = config.demo ? demoInspect(d.container, containers) : await inspectContainer(d.container, containers);
          if (detail) ports.set(d.container, detail.ports);
        } catch {
          // Gone since the list was taken.
        }
      }),
    );
    const audit = auditCatalog(catalog, containers, (n) => ports.get(n), hostGuess);
    // Each found app's icon: the first of its image, container and service names either icon set draws.
    await Promise.all(
      audit.discovered.map(async (d) => {
        const ctr = containers.find((x) => x.name === d.container);
        const repo = ctr?.image.replace(/@sha256:.*/, '').replace(/:[^/]+$/, '').split('/').pop();
        const r = await iconIdx.resolve([d.icon.replace(/\.png$/, ''), repo ?? '', d.container, ctr?.service ?? '', d.name].filter(Boolean));
        if (r) d.icon = `${r.ref}.png`;
      }),
    );
    // What services.yaml still holds that Patchboard hasn't copied in.
    const saved = kvGet<AppOrder>('app-order');
    const savedApps = new Set((saved?.added ?? []).map((a) => a.name));
    const savedLinks = new Set((saved?.addedLinks ?? []).map((b) => b.name));
    const yamlCat = getYamlCatalog();
    const yamlApps = yamlCat.groups.flatMap((g) => g.services).filter((s) => !savedApps.has(s.name)).length;
    const yamlLinks = yamlCat.dock.filter((b) => !savedLinks.has(b.name)).length;
    return c.json({ ...audit, yaml: draftYaml(audit.discovered), yamlApps, yamlLinks });
  });

  // Runbook sections that name this container's app or compose stack.
  app.get('/api/runbook/:name', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (config.demo) return c.json({ available: true, sections: demoRunbook(name) });
    const ctr = hub.containers().find((x) => x.name === name);
    const svc = hub.snapshot().catalog.groups.flatMap((g) => g.services).find((s) => s.container === name);
    return c.json({ available: !!config.docsPath, sections: await runbookFor([name, ctr?.project, svc?.name]) });
  });

  // Daily health squares per container: /api/uptime?days=30
  app.get('/api/uptime', (c) => {
    const days = Math.min(Math.max(Number(c.req.query('days') ?? 30) || 30, 1), 30);
    const snap = hub.snapshot();
    return c.json(uptimeDays(hub.containers(), days, purposes(snap.catalog).scheduled, Date.now(), meantSpans(), unwatched));
  });

  // Another Docker host's CPU by hour, busiest containers and disks, from Beszel (Server page, ?host=).
  app.get('/api/hosts/:name/beszel', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad host name' }, 400);
    try {
      const detail = config.demo ? demoHostDetail(name) : await beszelHostDetail(name);
      return detail ? c.json(detail) : c.json({ error: 'Beszel has no system by this name' }, 404);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  // Time series for charts: /api/history?key=cpu&key=ctr.mem:plex&hours=24
  app.get('/api/history', (c) => {
    const keys = c.req.queries('key') ?? [];
    const hours = Math.min(Math.max(Number(c.req.query('hours') ?? 24) || 24, 1), 24 * 120);
    const points = Math.min(Math.max(Number(c.req.query('points') ?? 240) || 240, 10), 1000);
    const out: Record<string, [number, number][]> = {};
    for (const k of keys.slice(0, 12)) {
      if (/^[\w.:-]+$/.test(k)) out[k] = series(k, hours * 3_600_000, points);
    }
    return c.json(out);
  });
}
