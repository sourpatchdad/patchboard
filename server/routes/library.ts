// The Library page and its neighbors: Sonarr and Radarr (the queue, what's
// missing, searching, adding), Prowlarr's indexers and Bazarr's subtitles.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { config } from '../config.ts';
import { demoArrControl, demoIndexers, demoSubtitles } from '../demo.ts';
import { arrControls } from '../adapter-registry.ts';
import type { ArrData, LibraryItem, WantedList, ArrQueueItem, ArrOptions, ArrApp, HistoryItem, ShowDetail, SubtitleItem, IndexerList, SubtitleKind, SubtitleList } from '../../shared/types.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import { type ArrLibrary, arrLibrary } from '../adapters/library.ts';
import { demoLibrary } from '../demo-library.ts';
import type { Context } from 'hono';
import { libSeen, libFail, libName } from './seen.ts';
import { prowlarrControl } from '../adapters/indexers.ts';
import { bazarrControl } from '../adapters/subtitles.ts';

export function registerLibrary(app: Hono, { hub }: RouteDeps): void {
  // Sonarr and Radarr: try another release for a stuck download, search for
  // everything missing, or search for one episode or film. Queue items and
  // releases must be ones Patchboard last saw.
  app.post('/api/arr/:id/:action/:item?', async (c) => {
    const id = c.req.param('id');
    const action = c.req.param('action');
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (id !== 'sonarr' && id !== 'radarr') return c.json({ error: 'Unknown app' }, 404);
    const control = config.demo ? demoArrControl() : arrControls.get(id);
    if (!control) return c.json({ error: `${id === 'sonarr' ? 'Sonarr' : 'Radarr'} is not set up` }, 404);
    const data = hub.snapshot().sources[id]?.data as ArrData | undefined;
    const n = Number(c.req.param('item'));
    let what = '';
    try {
      if (action === 'retry') {
        const q = data?.queue?.find((x) => x.id === n);
        if (!q) return c.json({ error: 'That download left the queue' }, 404);
        what = q.title;
        await control.retry(n);
      } else if (action === 'search-missing') {
        what = 'missing';
        await control.searchMissing();
      } else if (action === 'search') {
        const r = data?.upcoming.find((x) => x.searchId === n);
        if (!r) return c.json({ error: 'That release is no longer on the calendar' }, 404);
        what = r.title;
        await control.search(n);
      } else {
        return c.json({ error: 'Unknown action' }, 400);
      }
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `arr.${action}`, id, what);
    void hub.pollNow(id);
    return c.json({ ok: true });
  });

  // The Library page: every show or film, what's missing, the whole queue,
  // and adding something. Read straight from Sonarr or Radarr while the page
  // is open. Anything acted on must be in what the page was last sent.
  const libraryOf = (app: string): ArrLibrary | undefined =>
    app !== 'sonarr' && app !== 'radarr' ? undefined : config.demo ? demoLibrary(app) : config[app] ? arrLibrary(app) : undefined;
  const appName = (app: string) => (app === 'sonarr' ? 'Sonarr' : 'Radarr');

  async function libRead<T>(c: Context, part: 'items' | 'wanted' | 'queue' | 'options', names?: (got: T) => [number, string][]) {
    const app = c.req.param('app')!;
    const lib = libraryOf(app);
    if (!lib) return c.json({ error: `${appName(app)} is not set up` }, 404);
    try {
      const got = (await lib[part]()) as T;
      if (names) libSeen.set(`${app}:${part}`, { at: Date.now(), ids: new Map(names(got)) });
      return c.json(got);
    } catch (err) {
      return libFail(c, err);
    }
  }

  app.get('/api/library/:app/items', (c) => libRead<LibraryItem[]>(c, 'items', (l) => l.map((i) => [i.id, i.title])));
  app.get('/api/library/:app/wanted', (c) => libRead<WantedList>(c, 'wanted', (w) => w.items.map((i) => [i.id, `${i.title} ${i.subtitle ?? ''}`.trim()])));
  app.get('/api/library/:app/queue', (c) => libRead<ArrQueueItem[]>(c, 'queue', (q) => q.map((i) => [i.id, i.title])));
  app.get('/api/library/:app/options', (c) => libRead<ArrOptions>(c, 'options'));
  app.get('/api/library/:app/find', async (c) => {
    const app = c.req.param('app');
    const lib = libraryOf(app);
    if (!lib) return c.json({ error: `${appName(app)} is not set up` }, 404);
    const term = (c.req.query('q') ?? '').trim().slice(0, 100);
    if (!term) return c.json([]);
    try {
      const found = await lib.find(term);
      libSeen.set(`${app}:found`, { at: Date.now(), ids: new Map(found.map((f) => [f.key, f.title])) });
      return c.json(found);
    } catch (err) {
      return libFail(c, err);
    }
  });

  const LIB_ACTIONS: Record<string, { part: string; run: (lib: ArrLibrary, id: number, body: Record<string, unknown>) => Promise<unknown> }> = {
    'items:monitor': { part: 'items', run: (lib, id, b) => lib.monitor(id, b.on === true) },
    'items:search': { part: 'items', run: (lib, id) => lib.searchItem(id) },
    'wanted:search': { part: 'wanted', run: (lib, id) => lib.searchWanted(id) },
    'episodes:search': { part: 'episodes', run: (lib, id) => lib.searchWanted(id) },
    'queue:retry': { part: 'queue', run: (lib, id) => lib.retry(id) },
    'queue:remove': { part: 'queue', run: (lib, id) => lib.remove(id) },
  };

  app.post('/api/library/:app/:part/:id/:action', async (c) => {
    const { app: name, part, action } = c.req.param();
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const lib = libraryOf(name);
    if (!lib) return c.json({ error: `${appName(name)} is not set up` }, 404);
    const step = LIB_ACTIONS[`${part}:${action}`];
    if (!step) return c.json({ error: 'Unknown action' }, 400);
    const id = Number(c.req.param('id'));
    const what = libName(name, step.part, id);
    if (!what) return c.json({ error: 'That is no longer on the list. Reload and try again.' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      await step.run(lib, id, body);
    } catch (err) {
      return libFail(c, err);
    }
    recordAudit(who(c), `library.${part}.${action}${action === 'monitor' ? (body.on === true ? '.on' : '.off') : ''}`, name, what);
    if (part === 'queue') void hub.pollNow(name as ArrApp);
    return c.json({ ok: true });
  });

  app.get('/api/library/:app/history', async (c) => {
    const app = c.req.param('app');
    const lib = libraryOf(app);
    if (!lib) return c.json({ error: `${appName(app)} is not set up` }, 404);
    try {
      return c.json((await lib.history()) satisfies HistoryItem[]);
    } catch (err) {
      return libFail(c, err);
    }
  });

  /** Adds to what the page was sent, so two shows open at once both stay actionable. */
  function libRemember(app: string, part: string, names: [number, string][]) {
    const old = libSeen.get(`${app}:${part}`);
    const ids = old && Date.now() - old.at < 600_000 ? old.ids : new Map<number, string>();
    for (const [id, name] of names) ids.set(id, name);
    libSeen.set(`${app}:${part}`, { at: Date.now(), ids });
  }

  // A show opened up: its seasons and episodes, straight from Sonarr.
  app.get('/api/library/:app/items/:id/show', async (c) => {
    const app = c.req.param('app');
    const lib = libraryOf(app);
    if (!lib?.show) return c.json({ error: 'Only Sonarr has seasons' }, 404);
    const id = Number(c.req.param('id'));
    const title = libName(app, 'items', id);
    if (!title) return c.json({ error: 'That is no longer on the list. Reload and try again.' }, 404);
    try {
      const show = await lib.show(id);
      const code = (s: number, e: number) => `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
      libRemember(app, 'episodes', show.episodes.map((e) => [e.id, `${title} ${code(e.season, e.number)}`]));
      libRemember(app, 'seasons', show.seasons.map((s) => [id * 1000 + s.number, `${title} season ${s.number}`]));
      return c.json(show satisfies ShowDetail);
    } catch (err) {
      return libFail(c, err);
    }
  });

  app.post('/api/library/:app/items/:id/season/:season/:action', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const app = c.req.param('app');
    const lib = libraryOf(app);
    if (!lib?.monitorSeason || !lib.searchSeason) return c.json({ error: 'Only Sonarr has seasons' }, 404);
    const action = c.req.param('action');
    if (action !== 'monitor' && action !== 'search') return c.json({ error: 'Unknown action' }, 400);
    const id = Number(c.req.param('id'));
    const season = Number(c.req.param('season'));
    const what = Number.isInteger(season) && season >= 0 && season < 1000 ? libName(app, 'seasons', id * 1000 + season) : undefined;
    if (!what) return c.json({ error: 'That is no longer on the list. Reload and try again.' }, 404);
    const on = ((await c.req.json().catch(() => ({}))) as { on?: unknown }).on === true;
    try {
      if (action === 'monitor') await lib.monitorSeason(id, season, on);
      else await lib.searchSeason(id, season);
    } catch (err) {
      return libFail(c, err);
    }
    recordAudit(who(c), `library.season.${action}${action === 'monitor' ? (on ? '.on' : '.off') : ''}`, app, what);
    return c.json({ ok: true });
  });

  app.post('/api/library/:app/search-all', async (c) => {
    const name = c.req.param('app');
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const lib = libraryOf(name);
    if (!lib) return c.json({ error: `${appName(name)} is not set up` }, 404);
    try {
      await lib.searchAll();
    } catch (err) {
      return libFail(c, err);
    }
    recordAudit(who(c), 'library.search-all', name);
    return c.json({ ok: true });
  });

  // Prowlarr's indexers and Bazarr's missing subtitles, on the Library page.
  // Read live while the page is open; acting needs something the page was
  // just sent, the same as the rest of Library.
  const indexersOf = () => (config.demo ? demoIndexers : prowlarrControl());
  const subtitlesOf = () => (config.demo ? demoSubtitles : bazarrControl());
  const indexerSeen = { at: 0, names: new Map<number, string>() };
  const subtitleSeen = new Map<string, { at: number; item: SubtitleItem }>();
  /** Searches Bazarr is still running, so a second press doesn't start another. */
  const subtitleSearching = new Set<string>();
  const fresh = (at: number) => Date.now() - at < 600_000;

  app.get('/api/indexers', async (c) => {
    const ctl = indexersOf();
    if (!ctl) return c.json({ error: 'Prowlarr is not set up' }, 404);
    try {
      const indexers = await ctl.list();
      indexerSeen.at = Date.now();
      indexerSeen.names = new Map(indexers.map((i) => [i.id, i.name]));
      return c.json({ indexers } satisfies IndexerList);
    } catch (err) {
      return libFail(c, err);
    }
  });

  app.post('/api/indexers/test-all', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const ctl = indexersOf();
    if (!ctl) return c.json({ error: 'Prowlarr is not set up' }, 404);
    try {
      const results = await ctl.testAll();
      recordAudit(who(c), 'indexers.test-all', 'prowlarr', `${results.filter((r) => !r.ok).length} failed`);
      return c.json({ results });
    } catch (err) {
      return libFail(c, err);
    }
  });

  app.post('/api/indexers/:id/:action', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const ctl = indexersOf();
    if (!ctl) return c.json({ error: 'Prowlarr is not set up' }, 404);
    const action = c.req.param('action');
    if (!['test', 'enable', 'disable'].includes(action)) return c.json({ error: 'Unknown action' }, 400);
    const id = Number(c.req.param('id'));
    const name = fresh(indexerSeen.at) ? indexerSeen.names.get(id) : undefined;
    if (!name) return c.json({ error: 'That is no longer on the list. Reload and try again.' }, 404);
    try {
      if (action === 'test') await ctl.test(id);
      else await ctl.enable(id, action === 'enable');
    } catch (err) {
      // A failed test is an answer, not a fault: say what Prowlarr said.
      return c.json({ error: (err as Error).message }, action === 'test' ? 422 : 502);
    }
    recordAudit(who(c), `indexers.${action}`, 'prowlarr', name);
    if (action !== 'test') void hub.pollNow('prowlarr');
    return c.json({ ok: true });
  });

  const SUB_KINDS = ['episodes', 'movies'] as const;
  app.get('/api/subtitles/:kind', async (c) => {
    const kind = c.req.param('kind') as SubtitleKind;
    if (!SUB_KINDS.includes(kind)) return c.json({ error: 'Unknown list' }, 404);
    const ctl = subtitlesOf();
    if (!ctl) return c.json({ error: 'Bazarr is not set up' }, 404);
    try {
      const list = await ctl.wanted(kind);
      const at = Date.now();
      for (const item of list.items) subtitleSeen.set(`${kind}:${item.id}`, { at, item });
      return c.json(list satisfies SubtitleList);
    } catch (err) {
      return libFail(c, err);
    }
  });

  app.post('/api/subtitles/:kind/search-all', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const kind = c.req.param('kind') as SubtitleKind;
    if (!SUB_KINDS.includes(kind)) return c.json({ error: 'Unknown list' }, 404);
    const ctl = subtitlesOf();
    if (!ctl) return c.json({ error: 'Bazarr is not set up' }, 404);
    try {
      await ctl.searchAll(kind);
    } catch (err) {
      return libFail(c, err);
    }
    recordAudit(who(c), 'subtitles.search-all', 'bazarr', kind);
    return c.json({ ok: true });
  });

  app.post('/api/subtitles/:kind/:id/search', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const kind = c.req.param('kind') as SubtitleKind;
    if (!SUB_KINDS.includes(kind)) return c.json({ error: 'Unknown list' }, 404);
    const ctl = subtitlesOf();
    if (!ctl) return c.json({ error: 'Bazarr is not set up' }, 404);
    const seen = subtitleSeen.get(`${kind}:${c.req.param('id')}`);
    if (!seen || !fresh(seen.at)) return c.json({ error: 'That is no longer on the list. Reload and try again.' }, 404);
    const { item } = seen;
    const key = `${kind}:${item.id}`;
    if (subtitleSearching.has(key)) return c.json({ ok: true, waiting: true });
    recordAudit(who(c), 'subtitles.search', 'bazarr', [item.title, item.subtitle].filter(Boolean).join(' '));
    // Bazarr answers once every provider has been asked, which can take a
    // minute. Past a few seconds, the page hears that it's still looking.
    subtitleSearching.add(key);
    const search = ctl
      .search(kind, item)
      .then(
        () => 'done' as const,
        (err: Error) => err,
      )
      .finally(() => subtitleSearching.delete(key));
    const got = await Promise.race([search, new Promise<'waiting'>((r) => setTimeout(() => r('waiting'), 8000))]);
    if (got instanceof Error) return libFail(c, got);
    return c.json({ ok: true, waiting: got === 'waiting' });
  });

  // Add a show or film found by name, with a quality profile and folder that
  // Sonarr or Radarr offered.
  app.post('/api/library/:app/add', async (c) => {
    const name = c.req.param('app');
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const lib = libraryOf(name);
    if (!lib) return c.json({ error: `${appName(name)} is not set up` }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { key?: unknown; profile?: unknown; folder?: unknown; search?: unknown };
    const key = Number(b.key);
    if (!libName(name, 'found', key)) return c.json({ error: 'Search for it again, then add it.' }, 404);
    try {
      const options = await lib.options();
      const profile = options.profiles.find((p) => p.id === Number(b.profile));
      const folder = options.folders.find((f) => f.path === b.folder);
      if (!profile || !folder) return c.json({ error: 'Pick a quality and a folder.' }, 400);
      const title = await lib.add({ key, profile: profile.id, folder: folder.path, search: b.search !== false });
      recordAudit(who(c), 'library.add', name, title);
    } catch (err) {
      return libFail(c, err);
    }
    void hub.pollNow(name as ArrApp);
    return c.json({ ok: true });
  });
}
