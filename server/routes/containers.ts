// One container: its logs, details, notes and update history, starting and
// stopping it, and the Needs attention state around containers (the monitor
// feed, mutes, ignored alerts).

import { looping, type Track } from '../transitions.ts';
import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { NAME, headOnly, openLine, untilClosed, who } from './util.ts';
import { since, repoOf, releaseNotes } from '../release-notes.ts';
import { streamSSE } from 'hono/streaming';
import { config } from '../config.ts';
import { demoLogs, demoNotes, demoInspect, demoContainerAction } from '../demo.ts';
import { followLogs, inspectContainer, containerAction, type ContainerAction } from '../adapters/docker.ts';
import { redact } from '../redact.ts';
import { ProblemFeed, type ProblemLine } from '../problems.ts';
import { householdNames, householdOf } from '../household.ts';
import { isPatchboard, meetAll, nameless } from '../viewers.ts';
import { updateHistory } from '../update-history.ts';
import type { ContainerDetail, FeedMute } from '../../shared/types.ts';
import { eligibility } from '../updater.ts';
import { kvGet, kvSet, recordAudit, recordEvent } from '../db.ts';
import { feedMuted, withMute } from '../../shared/feed.ts';
import { FEED_MUTES } from '../hub.ts';
import { meantSpans } from '../meant.ts';
import { containerHistory } from '../uptime.ts';
import { unwatched } from '../watched.ts';
import { HOLD_MS, purposes } from '../../shared/stopped.ts';
import { IGNORABLE_ALERT, IGNORED_ALERTS } from '../alerts.ts';

export function registerContainers(app: Hono, { hub }: RouteDeps): void {
  app.get('/api/logs/:name', (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    const tail = Math.min(Number(c.req.query('tail') ?? 300) || 300, 2000);
    const since = Math.floor(Number(c.req.query('since'))) || undefined;
    if (headOnly(c)) return c.body(null, 200);
    const line = openLine(c);
    return streamSSE(c, async (stream) => {
      const ac = new AbortController();
      void untilClosed(stream, line.signal).then(() => ac.abort());
      const follow = config.demo ? demoLogs : followLogs;
      try {
        // Keys an app writes into its own logs are masked before they leave the server.
        // A stopped container's logs arrive all at once and the stream ends: wait for every
        // line to go out before closing, or the last ones are lost.
        const writes: Promise<void>[] = [];
        await follow(name, tail, (l) => void writes.push(stream.writeSSE({ data: JSON.stringify({ ...l, text: redact(l.text) }) })), ac.signal, since);
        await Promise.all(writes);
      } catch (err) {
        if (!line.signal.aborted) await stream.writeSSE({ event: 'failure', data: JSON.stringify({ message: (err as Error).message }) });
      } finally {
        line.close();
      }
    });
  });

  // The Monitor page's feed: warning and error lines from every running
  // container, one shared set of followers for every screen watching.
  const problems = new ProblemFeed(
    () => hub.containers().filter((c) => c.state === 'running').map((c) => c.name),
    config.demo ? demoLogs : followLogs,
  );
  /** A line as a household device gets it: without names, unless it may see them. A muted one is left out here, where the whole line is known. */
  const problemFor = (l: ProblemLine): ProblemLine | null =>
    householdNames() ? l : feedMuted(kvGet<FeedMute[]>(FEED_MUTES) ?? undefined, l.container, l.text) ? null : { ...l, text: nameless(l.text, true) };
  app.get('/api/monitor/feed', (c) => {
    if (headOnly(c)) return c.body(null, 200);
    const line = openLine(c);
    return streamSSE(c, async (stream) => {
      // Listening for the end first: a screen that leaves while the backlog
      // goes out still lets its followers go.
      const closed = untilClosed(stream, line.signal);
      const household = !!householdOf(c);
      if (household) meetAll(hub.snapshot());
      // Patchboard's own log is for whoever runs it, like the alerts marked admin.
      const openTo = (l: ProblemLine): ProblemLine | null =>
        !household ? l : isPatchboard(hub.containers().find((x) => x.name === l.container), hub.snapshot().self?.container) ? null : problemFor(l);
      const { backlog, unsubscribe } = problems.subscribe((l) => {
        const sent = openTo(l);
        if (sent) void stream.writeSSE({ data: JSON.stringify(sent) });
      });
      try {
        for (const l of backlog) {
          if (stream.aborted || line.signal.aborted) break;
          const sent = openTo(l);
          if (sent) await stream.writeSSE({ data: JSON.stringify(sent) });
        }
        await closed;
      } finally {
        line.close();
        unsubscribe();
      }
    });
  });

  // One container's detail: inspect (without env), plus who depends on it.
  // What an update to this container brings: the releases of the project its
  // image names as its source, newer than the version it runs. GitHub only.
  // A container's updates and rollbacks, newest first: what ran when, kept past a restart.
  app.get('/api/containers/:name/updates', (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    return c.json({ updates: updateHistory(name) });
  });

  // One container's last 30 days, for its own page: each day, and what happened.
  app.get('/api/containers/:name/history', (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    const ctr = hub.containers().find((x) => x.name === name);
    if (!ctr) return c.json({ error: 'No such container' }, 404);
    return c.json(containerHistory(ctr, purposes(hub.snapshot().catalog).scheduled.has(name), Date.now(), meantSpans()[name], unwatched(ctr.host)));
  });

  app.get('/api/containers/:name/notes', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (config.demo) return c.json(demoNotes(name));
    let detail: ContainerDetail;
    try {
      detail = await inspectContainer(name, hub.containers());
    } catch {
      return c.json({ error: 'No such container' }, 404);
    }
    const repo = repoOf(detail.source);
    if (!repo) return c.json({ repo: null, running: detail.version ?? null, releases: [] });
    const notes = await releaseNotes(repo);
    return c.json({ repo, running: detail.version ?? null, releases: notes ? since(notes, detail.version, repo) : null });
  });

  app.get('/api/containers/:name', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (config.demo) {
      const d = demoInspect(name, hub.containers());
      if (d) d.update = name.includes('@') ? { ok: false, reason: "Updates run on Patchboard's own host." } : { ok: true };
      return d ? c.json(d) : c.json({ error: 'No such container' }, 404);
    }
    try {
      const ctr = hub.containers().find((x) => x.name === name);
      const [detail, update] = await Promise.all([inspectContainer(name, hub.containers()), ctr ? eligibility(ctr) : ({ ok: false, reason: 'Not in the container list.' } as const)]);
      detail.update = update;
      return c.json(detail);
    } catch (err) {
      const msg = (err as Error).message;
      return c.json({ error: msg.includes('404') ? 'No such container' : msg }, msg.includes('404') ? 404 : 502);
    }
  });

  // Ignore a stopped container, or stop ignoring it: Needs attention leaves it
  // out until it runs again, or with `always` every time it stops
  // (server/alerts.ts). Same action header as below.
  app.post('/api/containers/:name/ignore', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.readOnly) return c.json({ error: 'Read-only' }, 403);
    const { ignore, always } = await c.req.json<{ ignore?: unknown; always?: unknown }>().catch(() => ({ ignore: undefined, always: undefined }));
    if (typeof ignore !== 'boolean') return c.json({ error: 'Say ignore: true or false' }, 400);
    if (always !== undefined && typeof always !== 'boolean') return c.json({ error: 'Say always: true or false' }, 400);
    // On one list at most. An older Patchboard reads only the first, so there the container alerts again.
    for (const [key, on] of [['ignored', ignore && !always], ['ignored-always', ignore && !!always]] as const) {
      const list = new Set(kvGet<string[]>(key) ?? []);
      if (on) list.add(name);
      else list.delete(name);
      kvSet(key, [...list]);
    }
    // Pressed while it keeps crashing, it holds until that is over. Pressed on one that is simply down, it ends at the next start.
    const mid = new Set(kvGet<string[]>('ignored-in-loop') ?? []);
    if (ignore && !always && (looping(kvGet<Track>('container-track')).includes(name) || hub.containers().some((x) => x.name === name && x.state === 'restarting'))) mid.add(name);
    else mid.delete(name);
    kvSet('ignored-in-loop', [...mid]);
    recordAudit(who(c), ignore ? 'container.ignore' : 'container.unignore', name, ignore && always ? 'always' : undefined);
    hub.refreshAlerts(true);
    return c.json({ ok: true });
  });

  // Mute a container in the Monitor feed, or one message from it, or unmute it.
  // Every screen follows. Home and alerts still see everything.
  app.post('/api/monitor/mutes', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.readOnly) return c.json({ error: 'Read-only' }, 403);
    const b = await c.req.json<{ who?: unknown; shape?: unknown; sample?: unknown; mute?: unknown }>().catch(() => ({}) as Record<string, unknown>);
    const name = typeof b.who === 'string' ? b.who.trim() : '';
    if (!name || name.length > 128) return c.json({ error: 'Say which container: who' }, 400);
    if (typeof b.mute !== 'boolean') return c.json({ error: 'Say mute: true or false' }, 400);
    if (b.shape !== undefined && (typeof b.shape !== 'string' || !b.shape.startsWith(`${name}|`) || b.shape.length > 300)) return c.json({ error: 'That message shape is not from this container' }, 400);
    const sample = typeof b.sample === 'string' ? b.sample.slice(0, 200) : undefined;
    const list = withMute(kvGet<FeedMute[]>(FEED_MUTES) ?? [], { who: name, shape: b.shape as string | undefined, sample }, b.mute, Date.now());
    kvSet(FEED_MUTES, list);
    recordAudit(who(c), b.mute ? 'feed.mute' : 'feed.unmute', b.shape ? `${name}: ${sample ?? ''}` : name);
    hub.emitFeedMutes(list);
    return c.json({ ok: true, mutes: list });
  });

  // The same for an alert that isn't a container: an offline UniFi device stays
  // out of Needs attention until it is online again.
  app.post('/api/alerts/:id/ignore', async (c) => {
    const id = c.req.param('id');
    if (!IGNORABLE_ALERT.test(id)) return c.json({ error: "This alert can't be ignored" }, 400);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.readOnly) return c.json({ error: 'Read-only' }, 403);
    const { ignore } = await c.req.json<{ ignore?: boolean }>().catch(() => ({ ignore: undefined }));
    if (typeof ignore !== 'boolean') return c.json({ error: 'Say ignore: true or false' }, 400);
    const list = new Set(kvGet<string[]>(IGNORED_ALERTS) ?? []);
    if (ignore) list.add(id);
    else list.delete(id);
    kvSet(IGNORED_ALERTS, [...list]);
    recordAudit(who(c), ignore ? 'alert.ignore' : 'alert.unignore', id);
    hub.refreshAlerts(true);
    return c.json({ ok: true });
  });

  // Start, stop or restart. The custom header can't be sent by a cross-site form
  // or a plain link, so another page can't trigger this through the browser.
  app.post('/api/containers/:name/action', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const { action } = await c.req.json<{ action?: string }>().catch(() => ({ action: undefined }));
    if (action !== 'start' && action !== 'stop' && action !== 'restart') return c.json({ error: 'Unknown action' }, 400);
    if (!hub.containers().some((x) => x.name === name)) return c.json({ error: 'No such container' }, 404);
    recordEvent('container.action', name, action);
    recordAudit(who(c), `container.${action}`, name);
    // Stopped on purpose here: Needs attention treats it as a note until it runs again.
    const parked = new Set(kvGet<string[]>('parked') ?? []);
    if (action === 'stop') {
      parked.add(name);
      // Stopping it ends a crash loop too: started again, it begins with a clean slate.
      const track = kvGet<Track>('container-track');
      if (track?.loops?.[name]) {
        delete track.loops[name];
        kvSet('container-track', track);
      }
    }
    else {
      parked.delete(name);
      // Started again: a plain ignore is over now, not once it's seen running. It may die before anyone looks.
      for (const key of ['ignored', 'ignored-in-loop']) kvSet(key, (kvGet<string[]>(key) ?? []).filter((n) => n !== name));
    }
    kvSet('parked', [...parked]);
    if (config.demo) demoContainerAction(name, action);
    else {
      try {
        await containerAction(name, action as ContainerAction);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 502);
      }
    }
    void hub.pollNow('docker');
    // Looked at again once it has had time to fall over: other hosts and some socket proxies tell nothing by themselves.
    if (action !== 'stop') setTimeout(() => void hub.pollNow('docker'), HOLD_MS + 500).unref();
    hub.refreshChanges();
    return c.json({ ok: true });
  });
}
