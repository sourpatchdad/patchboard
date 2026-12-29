// The Downloads page: pausing and resuming clients and single downloads,
// what is inside a download, adding one, and alternative speed limits.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import type { DownloadClientId, DownloadList, EntryAction, DownloadEntry, FilePriority, TorrentDetail, TorrentChange, QbitData } from '../../shared/types.ts';
import { config } from '../config.ts';
import { demoAltSpeed, demoManager, demoDownloadControl, demoItemControl } from '../demo.ts';
import { altSpeedControls, downloadManagers, downloadControls, itemControls } from '../adapter-registry.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import { type DownloadManager, type NewDownload, DOWNLOAD_CLIENTS, type ItemAction } from '../adapters/downloads.ts';

export function registerDownloads(app: Hono, { hub }: RouteDeps): void {
  // qBittorrent's alternative speed limits, on or off. Registered before the
  // pause-everything route below, whose :action would otherwise catch it.
  app.post('/api/downloads/:id/altspeed', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const control = config.demo ? demoAltSpeed(id) : altSpeedControls.get(id);
    if (!control) return c.json({ error: 'That client has no alternative speed limits' }, 404);
    try {
      await control();
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'downloads.altspeed', id);
    void hub.pollNow(id);
    return c.json({ ok: true });
  });

  // The Downloads page: everything in one client, fetched only while the page
  // is open. The snapshot keeps its short summary.
  const lastLists = new Map<DownloadClientId, { at: number; list: DownloadList }>();
  const managerOf = (id: string): DownloadManager | undefined => (config.demo ? demoManager(id as DownloadClientId) : downloadManagers.get(id as DownloadClientId));

  app.get('/api/downloads/:id/list', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    const m = managerOf(id);
    if (!m) return c.json({ error: 'That client is not set up' }, 404);
    try {
      const list = await m.list();
      lastLists.set(id, { at: Date.now(), list });
      return c.json(list);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  // One download: pause, resume, remove, or remove with its files. Only one
  // the client listed, so a request can't name anything else.
  app.post('/api/downloads/:id/entries/:entry/:action', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    const action = c.req.param('action') as EntryAction;
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!['pause', 'resume', 'remove', 'delete'].includes(action)) return c.json({ error: 'Unknown action' }, 400);
    const m = managerOf(id);
    if (!m) return c.json({ error: 'That client is not set up' }, 404);
    try {
      let seen = lastLists.get(id);
      if (!seen || Date.now() - seen.at > 60_000) seen = { at: Date.now(), list: await m.list() };
      const entry = seen.list.entries.find((e) => e.id === c.req.param('entry'));
      if (!entry) return c.json({ error: 'That download is gone' }, 404);
      await m.act(entry, action);
      lastLists.delete(id);
      recordAudit(who(c), `downloads.entry.${action}`, id, entry.name);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    void hub.pollNow(id);
    return c.json({ ok: true });
  });

  // One torrent opened up: its files with their priority, its own speed limits
  // and its category. Only a download the client listed, and only files,
  // categories and limits that are really there.
  async function listedEntry(id: DownloadClientId, m: DownloadManager, entryId: string): Promise<DownloadEntry | undefined> {
    let seen = lastLists.get(id);
    if (!seen || Date.now() - seen.at > 60_000) seen = { at: Date.now(), list: await m.list() };
    return seen.list.entries.find((e) => e.id === entryId);
  }
  const PRIORITIES: FilePriority[] = ['skip', 'normal', 'high'];
  // qBittorrent keeps a torrent's limit in 32 bits: past this it wraps around.
  const MAX_LIMIT = 2_147_483_647;

  app.get('/api/downloads/:id/entries/:entry/detail', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    const m = managerOf(id);
    if (!m?.detail) return c.json({ error: 'That client can’t open a download' }, 404);
    try {
      const entry = await listedEntry(id, m, c.req.param('entry'));
      if (!entry) return c.json({ error: 'That download is gone' }, 404);
      return c.json((await m.detail(entry)) satisfies TorrentDetail);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.post('/api/downloads/:id/entries/:entry/set/:what', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const id = c.req.param('id') as DownloadClientId;
    const what = c.req.param('what');
    const m = managerOf(id);
    if (!m?.detail || !m.change) return c.json({ error: 'That client can’t change a download' }, 404);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      const entry = await listedEntry(id, m, c.req.param('entry'));
      if (!entry) return c.json({ error: 'That download is gone' }, 404);
      const detail = await m.detail(entry);
      let change: TorrentChange;
      let said: string;
      if (what === 'files') {
        const have = new Set(detail.files.map((f) => f.index));
        const files = Array.isArray(b.files) ? [...new Set(b.files.map(Number))] : [];
        const priority = b.priority as FilePriority;
        if (!files.length || !files.every((f) => have.has(f)) || !PRIORITIES.includes(priority)) return c.json({ error: 'Pick files from this download, and Skip, Normal or High.' }, 400);
        change = { files, priority };
        said = `${files.length} file${files.length === 1 ? '' : 's'} to ${priority}`;
      } else if (what === 'category') {
        const category = typeof b.category === 'string' ? b.category : '';
        if (!detail.categories || (category && !detail.categories.includes(category))) return c.json({ error: 'Pick one of the client’s categories.' }, 400);
        change = { category };
        said = category || 'no category';
      } else if (what === 'limits') {
        const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_LIMIT ? Math.round(v) : NaN);
        const lim = (b.limits ?? {}) as Record<string, unknown>;
        const down = n(lim.down);
        const up = n(lim.up);
        if (Number.isNaN(down) || Number.isNaN(up)) return c.json({ error: 'Limits are a speed, or none.' }, 400);
        change = { limits: { down, up } };
        said = `down ${down || 'none'}, up ${up || 'none'}`;
      } else return c.json({ error: 'Unknown change' }, 400);
      await m.change(entry, change, detail);
      lastLists.delete(id);
      recordAudit(who(c), `downloads.entry.${what}`, id, `${entry.name}: ${said}`);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    return c.json({ ok: true });
  });

  // Add a download: a magnet or web link, or a .torrent or .nzb file as base64.
  const DOWNLOAD_FILE_MAX = 10 * 1024 * 1024;
  app.post('/api/downloads/:id/add', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const m = managerOf(id);
    if (!m) return c.json({ error: 'That client is not set up' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { url?: unknown; name?: unknown; data?: unknown };
    let what: NewDownload;
    if (typeof body.url === 'string') {
      const url = body.url.trim();
      if (url.length > 8000 || !/^(magnet:\?|https?:\/\/)/i.test(url)) return c.json({ error: 'Paste a magnet link or a web address' }, 400);
      what = { url };
    } else if (typeof body.name === 'string' && typeof body.data === 'string') {
      const name = body.name.replace(/[^\w .()[\]-]/g, '_').slice(0, 200);
      if (!/\.(torrent|nzb)$/i.test(name)) return c.json({ error: 'Pick a .torrent or .nzb file' }, 400);
      const data = Buffer.from(body.data, 'base64');
      if (!data.length || data.length > DOWNLOAD_FILE_MAX) return c.json({ error: 'Files can be up to 10 MB' }, 413);
      what = { file: { name, data } };
    } else return c.json({ error: 'Send a link or a file' }, 400);
    try {
      await m.add(what);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'downloads.add', id, 'url' in what ? what.url.slice(0, 120) : what.file.name);
    lastLists.delete(id);
    void hub.pollNow(id);
    return c.json({ ok: true });
  });

  // Pause or resume every download in one client. Same action header as
  // container actions; READ_ONLY blocks it with every other write.
  app.post('/api/downloads/:id/:action', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    const action = c.req.param('action');
    if (!DOWNLOAD_CLIENTS.includes(id)) return c.json({ error: 'Unknown client' }, 404);
    if (action !== 'pause' && action !== 'resume') return c.json({ error: 'Unknown action' }, 400);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const control = config.demo ? demoDownloadControl(id) : downloadControls.get(id);
    if (!control) return c.json({ error: 'That client is not configured' }, 404);
    try {
      await control(action);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `downloads.${action}`, id);
    void hub.pollNow(id);
    return c.json({ ok: true });
  });

  // One download: pause, resume or remove (the files stay). Only an item the
  // client reported in its last poll, so a request can't name anything else.
  app.post('/api/downloads/:id/items/:item/:action', async (c) => {
    const id = c.req.param('id') as DownloadClientId;
    const item = c.req.param('item');
    const action = c.req.param('action') as ItemAction;
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!['pause', 'resume', 'remove'].includes(action)) return c.json({ error: 'Unknown action' }, 400);
    const control = config.demo ? demoItemControl(id) : itemControls.get(id);
    if (!control) return c.json({ error: "That client can't act on one download" }, 404);
    const items = (hub.snapshot().sources[id]?.data as QbitData | undefined)?.items ?? [];
    const found = items.find((i) => i.id === item);
    if (!found) return c.json({ error: 'That download is gone' }, 404);
    try {
      await control(item, action);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `downloads.item.${action}`, id, found.name);
    void hub.pollNow(id);
    return c.json({ ok: true });
  });
}
