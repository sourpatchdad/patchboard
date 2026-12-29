// The alerts as a household device set to "What the house uses" gets them:
// "Photos aren't working", with no container, no address and no English
// error. Everything else wrong with the server is for whoever runs it.

import { houseApps } from '../shared/house.ts';
import type { Alert, Container, Snapshot } from '../shared/types.ts';
import { say } from './alerts.ts';

/** Monitors of whole apps, under the app's own name. */
const MONITORS = new Set<string>(['uptimekuma', 'gatus', 'healthchecks']);

/** `told`: the alerts somebody has been sent, so the words never claim it for one that wasn't. */
export function houseAlerts(alerts: Alert[], snap: Pick<Snapshot, 'catalog' | 'sources'>, told: ReadonlySet<string>): Alert[] {
  const containers = new Map(((snap.sources.docker?.data as { containers?: Container[] } | null | undefined)?.containers ?? []).map((c) => [c.name, c]));
  const byId = new Map(alerts.map((a) => [a.id, a]));
  /** The alert for a container this one waits on that is down, if any. */
  const root = (name: string, seen = new Set<string>()): Alert | undefined => {
    for (const dep of containers.get(name)?.dependsOn ?? []) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      const a = byId.get(`ctr-down-${dep}`) ?? root(dep, seen);
      if (a) return a;
    }
    return undefined;
  };
  const out: Alert[] = [];
  for (const app of houseApps(snap.catalog, snap.sources)) {
    const c = app.container;
    const own = c ? byId.get(`ctr-down-${c}`) : undefined;
    const dep = c && !own ? root(c) : undefined;
    const silent = byId.get(`check-${app.service}`) ?? alerts.find((a) => MONITORS.has(a.source) && a.subject?.toLowerCase() === app.service.toLowerCase());
    const sick = c ? byId.get(`ctr-unhealthy-${c}`) : undefined;
    const off = c ? byId.get(`ctr-parked-${c}`) : undefined;
    const running = c ? containers.get(c)?.state === 'running' : true;
    const down = own ?? silent ?? (dep && !running ? dep : undefined);
    const from = down ?? sick ?? dep ?? off;
    if (!from) continue;
    const name = { name: app.word };
    out.push({
      id: `house-${app.service}`,
      subject: app.service,
      house: true,
      source: 'patchboard',
      level: down ? 'critical' : from === off ? 'info' : 'warn',
      ...(down ? (app.many ? say("{name} aren't working", name) : say("{name} isn't working", name))
        : from === off ? (app.many ? say('{name} are turned off for now', name) : say('{name} is turned off for now', name))
        : say('{name} may not be working', name)),
      ...(from.since ? { since: from.since } : {}),
      ...(from.stale ? { stale: from.stale } : {}),
      ...(told.has(from.id) ? { told: true } : {}),
    });
  }
  // A camera that went dark says so in plain words already.
  for (const a of alerts) if (a.id.startsWith('cam-')) out.push({ id: a.id, level: a.level, title: a.title, say: a.say, subject: a.subject, since: a.since, stale: a.stale, source: a.source, ...(told.has(a.id) ? { told: true } : {}) });
  return out;
}
