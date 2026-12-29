// Integration setup from the UI: what can be set up, saving and testing a
// connection, signing in to services that use OAuth, the catalog check, the
// digest and notification tests, and trusting a check's certificate.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { describeSetup, setupIntegration, checkValues, missing, candidate, saveValues, adoptEnvironment, clearIntegration } from '../setup.ts';
import { config, withConfig } from '../config.ts';
import { recordAudit, kvGet, kvSet, transaction } from '../db.ts';
import { who } from './util.ts';
import { fieldLabel } from '../../shared/setup.ts';
import { sourceOf } from '../../shared/feeds.ts';
import { type FactoryId, realAdapters, FACTORIES } from '../adapter-registry.ts';
import { channels, send, anyNotifier } from '../notify.ts';
import { digestSettings, composeDigest, gatherDigest, saveDigest } from '../digest.ts';
import { demoDigestInput } from '../demo.ts';
import { canFindKey, keyContainer, keyAddresses, findKey } from '../keyfind.ts';
import { request, getJson } from '../http.ts';
import { validateOrder, adoptYaml, type AppOrder } from '../../shared/order.ts';
import { getCatalog, getYamlCatalog, setCatalogOrder } from '../catalog.ts';
import { sealOrder } from '../sealwidgets.ts';
import { fromHomepage, planHomepage } from '../homepage.ts';
import type { HomepageSummary } from '../../shared/homepage.ts';
import { boardId } from '../../shared/board.ts';
import { cleanBrand } from '../../shared/brand.ts';
import { boardList, putBoard } from '../boards.ts';
import { plexSections } from '../adapters/media-control.ts';
import { traktStatus, startDeviceFlow, traktDisconnect } from '../trakt-auth.ts';
import type { ChecksData } from '../../shared/types.ts';
import { forgetPin } from '../adapters/checks.ts';

export function registerConnections(app: Hono, { hub }: RouteDeps): void {
  // ---------- Integration setup from the UI ----------
  // Saving and testing need sign-in (when it's on) and the action header, like
  // every other change. READ_ONLY refuses both. Secret values go in and never
  // come back out; tests run on a scoped copy of the settings.

  app.get('/api/setup/integrations', (c) => c.json({ integrations: describeSetup(), demo: config.demo }));

  const lastTest = new Map<string, number>();

  app.post('/api/setup/integrations/:id/test', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const i = setupIntegration(c.req.param('id'));
    if (!i) return c.json({ error: 'That integration is set up in the environment only' }, 404);
    // One test per integration every two seconds: enough for a person, useless for a port scan.
    if (Date.now() - (lastTest.get(i.id) ?? 0) < 2000) return c.json({ error: 'One test at a time. Try again in a moment.' }, 429);
    const checked = checkValues(i, (await c.req.json<{ values?: unknown }>().catch(() => null))?.values ?? {});
    if ('error' in checked) return c.json({ ok: false, error: checked.error });
    const gaps = missing(i, checked.values);
    if (gaps.length) return c.json({ ok: false, error: fillIn(gaps) });
    // Only a test that reaches out counts toward the pause between tests.
    lastTest.set(i.id, Date.now());
    recordAudit(who(c), 'setup.test', i.id);
    if (config.demo) return c.json({ ok: true, summary: 'The address and key are filled in. Demo mode has nothing to connect to.' });
    try {
      const summary = await withConfig(candidate(checked.values), () => testIntegration(i.id));
      return c.json({ ok: true, summary });
    } catch (err) {
      return c.json({ ok: false, error: (err as Error).message });
    }
  });

  /** "Fill in the address and API key first.": the fields' own names, not environment variables. */
  function fillIn(gaps: string[]): string {
    // "Address" reads "the address"; a name (Goodreads, Patchboard) keeps its capital.
    const names = [...new Set(gaps.map((g) => fieldLabel(g)).map((l) => (/^(Goodreads|Patchboard|Tailnet)\b/.test(l) ? l : l.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()))))];
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    return `Fill in the ${list} first.`;
  }

  app.put('/api/setup/integrations/:id', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const i = setupIntegration(c.req.param('id'));
    if (!i) return c.json({ error: 'That integration is set up in the environment only' }, 404);
    if (config.demo) return c.json({ error: "Demo mode doesn't save integration settings." }, 400);
    const checked = checkValues(i, (await c.req.json<{ values?: unknown }>().catch(() => null))?.values ?? {});
    if ('error' in checked) return c.json({ error: checked.error }, 400);
    const gaps = missing(i, checked.values);
    if (gaps.length) return c.json({ error: fillIn(gaps) }, 400);
    saveValues(checked.values);
    recordAudit(who(c), 'setup.save', i.id, Object.keys(checked.values).join(', '));
    hub.replaceAdapters(realAdapters());
    // Save says whether it connects, so a typo shows now instead of as a quiet Off.
    // Notification channels skip it: their test sends you a message.
    let check: { ok: boolean; text: string } | undefined;
    if (!NOTIFY_IDS.includes(i.id)) {
      try {
        check = { ok: true, text: await testIntegration(i.id) };
      } catch (err) {
        check = { ok: false, text: (err as Error).message };
      }
    }
    return c.json({ integrations: describeSetup(), ...(check ? { check } : {}) });
  });
  const NOTIFY_IDS = ['ntfy', 'gotify', 'pushover', 'email', 'discord', 'webhook'];

  // The weekly summary: its settings, and what it would say now.
  app.get('/api/digest', (c) => {
    const now = Date.now();
    const { lastSent: _, ...settings } = digestSettings();
    const preview = composeDigest(config.demo ? demoDigestInput(hub.digestNow()) : gatherDigest(now, hub.digestNow()));
    return c.json({ ...settings, preview: { title: preview.title, body: preview.body }, channels: channels() });
  });
  app.put('/api/digest', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const r = saveDigest(await c.req.json().catch(() => null));
    if ('error' in r) return c.json(r, 400);
    recordAudit(who(c), 'digest.save', r.on ? `weekly, day ${r.day} at ${r.hour}:00` : 'off');
    const { lastSent: _, ...settings } = r;
    return c.json(settings);
  });
  // Send one now, to see it where it lands.
  app.post('/api/digest/send', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!anyNotifier()) return c.json({ error: 'Set up a way to be told first, under Where alerts go.' }, 400);
    // One a minute: enough to see it land, too slow to flood a channel.
    if (Date.now() - lastDigestTry < 60_000) return c.json({ error: 'Sent one a moment ago. Try again in a minute.' }, 429);
    lastDigestTry = Date.now();
    try {
      await send(composeDigest(config.demo ? demoDigestInput(hub.digestNow()) : gatherDigest(Date.now(), hub.digestNow())));
      recordAudit(who(c), 'digest.send', 'now');
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });
  let lastDigestTry = 0;

  // Connect an *arr app with the key in its own settings (server/keyfind.ts).
  // The key goes from the container to the encrypted store and nowhere else:
  // it's tested first, saved only if the app answers, and the browser hears
  // the outcome. Each try counts toward the same pause as Test.
  app.post('/api/setup/integrations/:id/find-key', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const i = setupIntegration(c.req.param('id'));
    if (!i || !canFindKey(i.id)) return c.json({ error: "Patchboard can't read this app's key." }, 404);
    if (config.demo) return c.json({ error: 'Demo mode has no settings file to read. Paste a key to try the form.' }, 400);
    if (Date.now() - (lastTest.get(i.id) ?? 0) < 2000) return c.json({ error: 'One try at a time. Try again in a moment.' }, 429);
    const body = (await c.req.json().catch(() => null)) as { container?: unknown; url?: unknown } | null;
    const which = keyContainer(i.id, body?.container, hub.containers());
    if ('error' in which) return c.json({ error: which.error }, 400);
    const [urlVar, keyVar] = i.env;
    lastTest.set(i.id, Date.now());
    let key: string;
    let addresses: string[];
    try {
      // Where the key may go comes from Docker, never from the request.
      addresses = await keyAddresses(i.id, which.container.name);
      if (!addresses.length) throw new Error(`${which.container.name} publishes no port Patchboard can reach, and shares no network with it. Fill in its address and key by hand.`);
      key = await findKey(i.id, which.container.name);
    } catch (err) {
      recordAudit(who(c), 'setup.find-key', i.id, `from ${which.container.name}: not found`);
      return c.json({ error: (err as Error).message }, 400);
    }
    // The first of its own addresses that answers with the key is the one kept.
    let values: Record<string, string> | null = null;
    let why = '';
    for (const url of addresses) {
      try {
        await withConfig(candidate({ [urlVar]: url, [keyVar]: key }), () => testIntegration(i.id));
        values = { [urlVar]: url, [keyVar]: key };
        break;
      } catch (err) {
        why = (err as Error).message;
      }
    }
    if (!values) {
      recordAudit(who(c), 'setup.find-key', i.id, `from ${which.container.name}: found, did not connect`);
      return c.json({ error: `Found the key, but ${i.name} didn't answer at ${addresses.join(' or ')}. ${why}`.trim() }, 400);
    }
    saveValues(values);
    recordAudit(who(c), 'setup.find-key', i.id, `from ${which.container.name}: saved`);
    hub.replaceAdapters(realAdapters());
    return c.json({ integrations: describeSetup(), check: { ok: true, text: await testIntegration(i.id).catch(() => 'Connected.') } });
  });

  // Copy every integration value from the environment into Patchboard, so the
  // .env lines can be removed. Values never leave the server.
  app.post('/api/setup/adopt-env', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ error: "Demo mode doesn't save integration settings." }, 400);
    const copied = adoptEnvironment();
    recordAudit(who(c), 'setup.adopt-env', 'integrations', copied.join(', ') || 'nothing new');
    return c.json({ copied, integrations: describeSetup() });
  });

  // Copy services.yaml into Patchboard's own app list, so the file can go.
  // Groups, order, links, icons and checks come along; the file isn't touched.
  app.post('/api/catalog/adopt', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ error: "Demo mode doesn't save apps." }, 400);
    const v = validateOrder(adoptYaml(getYamlCatalog(), kvGet<AppOrder>('app-order')));
    if ('error' in v) return c.json({ error: v.error }, 400);
    kvSet('app-order', sealOrder(v.order));
    setCatalogOrder(v.order);
    hub.emitCatalog();
    const n = getYamlCatalog().groups.reduce((k, g) => k + g.services.length, 0);
    recordAudit(who(c), 'apps.adopt-yaml', 'apps', `${n} apps, ${getYamlCatalog().dock.length} links`);
    return c.json({ apps: n, links: getYamlCatalog().dock.length });
  });

  // A Homepage setup, pasted in: says what would come over and what wouldn't,
  // then adds it beside what is saved. Nothing saved is replaced, and it all
  // lands together or not at all.
  app.post('/api/catalog/import-homepage', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (Number(c.req.header('content-length') ?? 0) > 1_000_000) return c.json({ error: 'That is more than 1 MB of YAML.' }, 413);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const text = (k: string) => (typeof body?.[k] === 'string' ? (body[k] as string) : '');
    if (!text('services').trim() && !text('bookmarks').trim()) return c.json({ error: "Paste Homepage's services.yaml first." }, 400);
    let found;
    try {
      found = fromHomepage({ services: text('services'), bookmarks: text('bookmarks'), settings: text('settings'), widgets: text('widgets') });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
    const prev = kvGet<AppOrder>('app-order') ?? null;
    if (prev && 'error' in validateOrder(prev)) return c.json({ error: "This Patchboard can't read the saved apps. A newer version saved them, or the saved copy is damaged. Nothing has changed." }, 409);
    const cat = getCatalog();
    const plan = planHomepage(
      found,
      {
        order: prev,
        apps: new Map([...cat.groups.flatMap((g) => g.services.map((s) => [s.name, g.name] as const)), ...(cat.hiddenApps ?? []).map((h) => [h.service.name, h.group] as const)]),
        links: [...cat.dock, ...(cat.hiddenDock ?? [])].map((b) => b.name),
        boards: boardList(),
      },
      { boards: body?.boards !== false },
    );
    const sources = hub.snapshot().sources as Record<string, unknown>;
    const summary: HomepageSummary = {
      apps: plan.apps,
      links: plan.links,
      boards: plan.boards.map((b) => b.name!),
      tabs: found.tabs.map((t) => t.name),
      ...(found.title ? { title: found.title } : {}),
      integrations: found.integrations.filter((id) => !sources[id]),
      notes: plan.notes,
    };
    if (body?.apply !== true) return c.json(summary);
    if (config.demo) return c.json({ error: "Demo mode doesn't save apps." }, 400);
    const v = validateOrder(plan.order);
    if ('error' in v) return c.json({ error: v.error }, 400);
    const brand = body.name === true && found.title ? cleanBrand({ name: found.title.slice(0, 40) }) : null;
    try {
      transaction(() => {
        kvSet('app-order', sealOrder(v.order));
        for (const b of plan.boards) {
          const put = putBoard(boardId(b.name!, boardList().map((x) => x.id)), b);
          if ('error' in put) throw new Error(put.error);
        }
        if (brand && !('error' in brand)) kvSet('brand', { ...kvGet<Record<string, unknown>>('brand'), ...brand });
      });
    } catch (e) {
      console.error('patchboard: the Homepage import failed, nothing changed:', (e as Error).message);
      return c.json({ error: "Patchboard couldn't save the import, so nothing has changed. Try again." }, 500);
    }
    setCatalogOrder(v.order);
    hub.emitCatalog();
    if (plan.boards.length) hub.emitBoards();
    if (brand && !('error' in brand)) hub.emitBrand(kvGet('brand') ?? {});
    const n = plan.apps.reduce((k, g) => k + g.apps.length, 0);
    recordAudit(who(c), 'apps.import-homepage', 'apps', `${n} apps, ${plan.links.length} links, ${plan.boards.length} boards`);
    return c.json({ ...summary, saved: true });
  });

  app.delete('/api/setup/integrations/:id', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const i = setupIntegration(c.req.param('id'));
    if (!i) return c.json({ error: 'That integration is set up in the environment only' }, 404);
    if (config.demo) return c.json({ error: "Demo mode doesn't save integration settings." }, 400);
    clearIntegration(i);
    recordAudit(who(c), 'setup.remove', i.id);
    hub.replaceAdapters(realAdapters());
    return c.json({ integrations: describeSetup() });
  });

  /** One fetch with the candidate settings, summed up in a line. Runs inside withConfig. */
  async function testIntegration(id: string): Promise<string> {
    if (id === 'dockerhosts') {
      const hosts = config.dockerHosts;
      if (!hosts.length) throw new Error('No host read. Use name=tcp://address:port, such as pi=tcp://192.168.1.20:2375.');
      const lines = await Promise.all(
        hosts.map(async (h) => {
          try {
            const v = await getJson<{ Version?: string }>(`http://${h.host}:${h.port}/version`, {}, 6000);
            return `${h.name}: Docker ${v.Version ?? ''}`.trim();
          } catch (err) {
            throw new Error(`${h.name} didn't answer at ${h.host}:${h.port}. ${(err as Error).message}`);
          }
        }),
      );
      return `${lines.join(', ')}.`;
    }
    if (id === 'wake') {
      const n = config.wake.devices.length;
      if (!n) throw new Error('No machine parsed. Use Name=aa:bb:cc:dd:ee:ff, comma-separated.');
      return `${n} machine${n === 1 ? '' : 's'} ready: ${config.wake.devices.map((d) => d.name).join(', ')}.`;
    }
    if (id === 'ntfy' || id === 'gotify' || id === 'pushover' || id === 'email' || id === 'discord' || id === 'webhook') {
      if (!config.notify[id]) throw new Error("Patchboard couldn't use these settings. Check the address starts with http:// or https:// and the other values for typos.");
      // Only the one being tested, so a broken Gotify doesn't fail an ntfy test.
      await send({ title: 'Patchboard can reach you here', body: 'Problems that last two minutes will show up like this, and again when they clear.', level: 'test' }, id);
      return id === 'email'
        ? 'Sent a test email. Check your inbox (and spam).'
        : id === 'discord'
          ? 'Sent a test message. Check the channel.'
          : id === 'webhook'
            ? 'Your webhook took the test.'
            : 'Sent a test notification. Check your phone.';
    }
    if (id === 'plex') {
      const n = (await plexSections()).length;
      return `Connected: ${n} ${n === 1 ? 'library' : 'libraries'}.`;
    }
    if (id === 'dozzle') {
      await request(config.dozzleUrl!, {}, 8000);
      return 'Dozzle answered.';
    }
    // Hardcover and Goodreads share one source.
    const made = FACTORIES[sourceOf(id) as FactoryId]?.();
    if (!made) throw new Error("Patchboard couldn't use these settings. Check the address starts with http:// or https:// and the other values for typos.");
    const data = await Promise.race([
      made.adapter.fetch(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No answer in 15 seconds')), 15_000)),
    ]);
    return summarize(data);
  }

  function summarize(data: unknown): string {
    const d = (data ?? {}) as Record<string, unknown>;
    const n = (k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]).length : undefined);
    const bits: string[] = [];
    if (n('streams') !== undefined) bits.push(`${n('streams')} streaming`);
    if (n('recent') !== undefined) bits.push(`${n('recent')} recently added`);
    if (n('upcoming') !== undefined) bits.push(`${n('upcoming')} upcoming`);
    if (typeof d.bookmarks === 'number') bits.push(`${(d.bookmarks as number).toLocaleString('en-US')} bookmarks`);
    if (typeof d.unread === 'number') bits.push(`${d.unread} unread`);
    if (typeof d.total === 'number' && n('entities') !== undefined) bits.push(`${d.total} entities`);
    if (n('cars') !== undefined) bits.push(`${n('cars')} car${n('cars') === 1 ? '' : 's'}`);
    if (typeof d.downloading === 'number') bits.push(`${d.downloading} downloading`);
    if (n('cameras') !== undefined) bits.push(`${n('cameras')} cameras`);
    if (typeof d.queries === 'number') bits.push(`${(d.queries as number).toLocaleString('en-US')} queries today`);
    if (n('runs') !== undefined) bits.push(`${n('runs')} speed tests today`);
    if (n('requests') !== undefined) bits.push(`${typeof d.pending === 'number' ? d.pending : n('requests')} waiting for approval`);
    if (n('monitors') !== undefined) bits.push(`${n('monitors')} monitor${n('monitors') === 1 ? '' : 's'}`);
    if (n('pools') !== undefined) bits.push(`${n('pools')} pools`);
    if (n('days') !== undefined) bits.push('forecast loaded');
    return bits.length ? `Connected: ${bits.join(', ')}.` : 'Connected.';
  }

  // Trakt sign-in (device flow). Same action header as container actions.
  app.get('/api/trakt', (c) =>
    c.json(config.demo ? { configured: true, canConnect: true, connected: true, user: 'demo' } : traktStatus()),
  );
  app.post('/api/trakt/connect', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ error: 'Not available in the demo' }, 400);
    recordAudit(who(c), 'trakt.connect', 'trakt');
    try {
      return c.json(await startDeviceFlow());
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });
  app.post('/api/trakt/disconnect', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!config.demo) traktDisconnect();
    recordAudit(who(c), 'trakt.disconnect', 'trakt');
    return c.json({ ok: true });
  });

  // Trust the certificate an app shows now, after it changed: forget the old
  // one, and the next check trusts what it finds there.
  app.post('/api/checks/trust', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    const name = typeof body?.name === 'string' ? body.name : '';
    const ck = (hub.snapshot().sources.checks?.data as ChecksData | null | undefined)?.services[name];
    if (!ck) return c.json({ error: 'No such check' }, 404);
    if (!ck.certChanged) return c.json({ error: 'Its certificate has not changed' }, 409);
    forgetPin(ck.target);
    recordAudit(who(c), 'check.trust', name, ck.target);
    await hub.pollNow('checks');
    return c.json({ ok: true });
  });
}
