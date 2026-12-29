// Container updates: updating, rolling back and checking one service, updating
// everything, the Diun hook, and holding or dismissing an update mark.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { NAME, headOnly, openLine, untilClosed, who } from './util.ts';
import { recordAudit } from '../db.ts';
import type { Container, UpdateJob } from '../../shared/types.ts';
import { config } from '../config.ts';
import { startDemoUpdate, startUpdate, getBatch, watchBatchEnd, whoAmI, startBatch, stopBatch, startDemoRollback, startRollback, getJob, latestJobFor, watchJob, checkSelfImage, selfCheckStatus } from '../updater.ts';
import { demoContainerAction } from '../demo.ts';
import { getCatalog } from '../catalog.ts';
import { checkUrl } from '../adapters/checks.ts';
import { registrySummary } from '../imagewatch.ts';
import { notifyUpdateRun } from '../notify.ts';
import { pendingUpdates, heldContainers, type DiunNotice, recordDiunNotice, setHold, clearUpdate } from '../updates.ts';
import { streamSSE } from 'hono/streaming';
import { APP_VERSION } from '../hub.ts';
import { demoSelfReleases, selfReleases } from '../self-releases.ts';

export function registerUpdates(app: Hono, { hub }: RouteDeps): void {
  // Updates: pull and recreate one service, streamed as a job.
  app.post('/api/containers/:name/update', async (c) => {
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const ctr = hub.containers().find((x) => x.name === name);
    if (!ctr) return c.json({ error: 'No such container' }, 404);
    recordAudit(who(c), 'container.update', name);
    try {
      return c.json(await beginUpdate(ctr));
    } catch (err) {
      return c.json({ error: (err as Error).message }, 409);
    }
  });

  /** Begin one container's update, or throw with the reason it can't be updated from here. */
  async function beginUpdate(ctr: Container): Promise<UpdateJob> {
    const name = ctr.name;
    const done = () => {
      hub.emitUpdates();
      void hub.pollNow('docker');
      void hub.pollNow('checks');
      hub.refreshChanges();
    };
    // An update recreates the container and starts it, stopped or not, as compose does.
    if (config.demo) {
      if (name.includes('@')) throw new Error("Updates run on Patchboard's own host.");
      return startDemoUpdate(name, () => (demoContainerAction(name, 'start', 0), done()));
    }
    // "Answering" is checked live during the wait, not from the last minute's result.
    const svc = getCatalog().groups.flatMap((g) => g.services).find((s) => s.container === name);
    const url = svc ? checkUrl(svc) : null;
    const answering = async () => {
      if (!url) return null;
      try {
        const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
        void res.body?.cancel();
        return res.status < 500;
      } catch {
        return false;
      }
    };
    return startUpdate(ctr, answering, done);
  }

  // Update all: every container with an update waiting, one after another.
  // Held ones are left alone. Patchboard goes last, since its own update
  // restarts the server that is keeping count.
  app.get('/api/updates/batch', (c) => c.json(getBatch()));

  // Patchboard's own last look at the registries, for Settings.
  app.get('/api/updates/registry', (c) =>
    c.json(
      config.demo
        ? { at: Date.now() - 2 * 3_600_000, checked: 38, newer: ['sonarr'], unknown: [{ name: 'homepage-custom', reason: 'Built here, so there is nothing to compare.' }] }
        : registrySummary(),
    ),
  );
  watchBatchEnd((b) => void notifyUpdateRun(b));

  app.post('/api/updates/all', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const going = getBatch();
    if (going?.active) return c.json(going);
    const pending = pendingUpdates();
    const held = heldContainers();
    const self = config.demo ? null : await whoAmI();
    const list = hub
      .containers()
      .filter((x) => (pending[x.name] || x.staleImage) && !held.has(x.name))
      .sort((a, b) => Number(a.name === self) - Number(b.name === self));
    if (!list.length) return c.json({ error: 'Nothing is waiting for an update.' }, 409);
    const user = who(c);
    return c.json(
      await startBatch(list, async (ctr) => {
        const j = await beginUpdate(ctr);
        recordAudit(user, 'container.update', ctr.name);
        return j;
      }),
    );
  });

  app.post('/api/updates/batch/stop', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    return c.json(stopBatch());
  });

  app.post('/api/jobs/:id/rollback', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    recordAudit(who(c), 'container.rollback', c.req.param('id'));
    try {
      return c.json(
        await (config.demo ? startDemoRollback : startRollback)(c.req.param('id'), () => {
          // The demo's container comes back recreated, as a real one does.
          if (config.demo) {
            const ctr = getJob(c.req.param('id'))?.container;
            if (ctr) demoContainerAction(ctr, 'start', 0);
          }
          void hub.pollNow('docker');
          hub.refreshChanges();
        }),
      );
    } catch (err) {
      return c.json({ error: (err as Error).message }, 409);
    }
  });

  app.get('/api/containers/:name/job', (c) => c.json(latestJobFor(c.req.param('name')) ?? null));

  app.get('/api/jobs/:id', (c) => {
    const id = c.req.param('id');
    if (!getJob(id)) return c.json({ error: 'No such job' }, 404);
    if (headOnly(c)) return c.body(null, 200);
    const line = openLine(c);
    return streamSSE(c, async (stream) => {
      const closed = untilClosed(stream, line.signal);
      let finished = false;
      const stop = watchJob(id, (j) => {
        void stream.writeSSE({ data: JSON.stringify(j) });
        if (j.status === 'done' || j.status === 'failed' || j.status === 'cancelled') finished = true;
      });
      await new Promise<void>((resolve) => {
        const t = setInterval(() => finished && done(), 500);
        const done = () => {
          clearInterval(t);
          resolve();
        };
        void closed.then(done);
      });
      line.close();
      stop();
    });
  });

  // Patchboard's releases with their notes, so Home can say what an update brings.
  app.get('/api/self/releases', async (c) => c.json({ version: APP_VERSION, releases: config.demo ? demoSelfReleases(APP_VERSION) : await selfReleases(APP_VERSION) }));

  // Check for a newer Patchboard now, instead of waiting for the hourly look.
  // The answer also settles the update mark, both ways.
  app.post('/api/self/check', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ check: { at: Date.now(), state: 'current' } });
    if (await checkSelfImage(hub.containers())) hub.emitUpdates();
    return c.json({ check: selfCheckStatus() });
  });

  // Diun's webhook notifier posts here (see compose/diun). Tailnet-only, like
  // the rest of the API; the body is matched to containers and stored.
  app.post('/api/hooks/diun', async (c) => {
    const body = await c.req.json<DiunNotice>().catch(() => null);
    if (!body?.image) return c.json({ error: 'Expected a Diun notification' }, 400);
    const flagged = recordDiunNotice(body, hub.containers());
    if (flagged.length) hub.emitUpdates();
    return c.json({ ok: true, flagged });
  });
}

export function registerUpdateMarks(app: Hono, { hub }: RouteDeps): void {
  // Dismiss an image-update mark you know is wrong (a re-published tag).
  // Hold a container at the version it runs, or release it: a held one shows no
  // update anywhere until released. Updating it by hand still works.
  app.post('/api/updates/:name/hold', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const name = c.req.param('name');
    if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
    if (!hub.containers().some((x) => x.name === name)) return c.json({ error: 'No such container' }, 404);
    const on = ((await c.req.json().catch(() => null)) as { on?: unknown } | null)?.on === true;
    if (setHold(name, on)) {
      recordAudit(who(c), on ? 'update.hold' : 'update.release', name);
      void hub.pollNow('docker');
      hub.emitUpdates();
    }
    return c.json({ ok: true, held: on });
  });

  app.delete('/api/updates/:name', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const name = c.req.param('name');
    if (!clearUpdate(name)) return c.json({ error: 'No update mark for that container' }, 404);
    hub.emitUpdates();
    recordAudit(who(c), 'update.dismiss', name);
    return c.json({ ok: true });
  });
}
