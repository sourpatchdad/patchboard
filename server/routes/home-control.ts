// Switching things in the house and the rack: Proxmox guests, Home
// Assistant entities, lists and history, Chores widgets and Wake-on-LAN.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { type GuestAction, proxmoxControl } from '../adapters/proxmox.ts';
import type { ProxmoxData, HaEntity } from '../../shared/types.ts';
import { config } from '../config.ts';
import { demoProxmoxAct, demoHaList, demoHaHistory, demoTodo, demoTodoChange, demoHaAction } from '../demo.ts';
import { recordAudit, kvGet, kvSet } from '../db.ts';
import { who } from './util.ts';
import { haEntityList, pinnedAnywhere, haHistory, haTodoItems, haTodoChange, haEntity, haCall } from '../adapters/homeassistant.ts';
import { getBoard } from '../boards.ts';
import { parseChores } from '../../shared/fields.ts';
import { type HaAction, haActionFor, haAllows } from '../../shared/ha.ts';
import { sendWake } from '../wake.ts';

export function registerHomeControl(app: Hono, { hub }: RouteDeps): void {
  // Proxmox: start, shut down or reboot a guest Proxmox itself reported.
  app.post('/api/proxmox/:vmid/:action', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const vmid = Number(c.req.param('vmid'));
    const action = c.req.param('action') as GuestAction;
    if (!['start', 'shutdown', 'reboot'].includes(action)) return c.json({ error: 'Unknown action' }, 400);
    const guest = (hub.snapshot().sources.proxmox?.data as ProxmoxData | null)?.guests.find((g) => g.vmid === vmid);
    if (!guest) return c.json({ error: 'Proxmox has no guest with that ID' }, 404);
    try {
      if (config.demo) demoProxmoxAct(vmid, action);
      else await proxmoxControl(guest.node, guest.kind, vmid, action);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `proxmox.${action}`, `${guest.name} (${vmid})`);
    setTimeout(() => void hub.pollNow('proxmox'), 3000);
    return c.json({ ok: true });
  });

  // Home Assistant: every entity, for the widget's picker.
  app.get('/api/ha/entities', async (c) => {
    if (config.demo) return c.json({ entities: demoHaList() });
    if (!config.homeassistant) return c.json({ error: 'Home Assistant is not configured' }, 404);
    try {
      return c.json({ entities: await haEntityList() });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  // Chores: when each one on a Chores widget was last done. Keyed by board and
  // widget, so two boards keep their own. Household devices may mark one done;
  // that's what a chore chart on the wall is for.
  type ChoreTimes = Record<string, Record<string, number>>;
  const choreWidget = (board: string, id: string) => getBoard(board)?.board.widgets.find((w) => w.id === id && w.type === 'chores');
  app.get('/api/chores/:board/:id', (c) => {
    const w = choreWidget(c.req.param('board'), c.req.param('id'));
    if (!w) return c.json({ error: 'No such Chores widget' }, 404);
    return c.json({ done: (kvGet<ChoreTimes>('chores') ?? {})[`${c.req.param('board')}/${w.id}`] ?? {} });
  });
  app.post('/api/chores/:board/:id', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const board = c.req.param('board');
    const w = choreWidget(board, c.req.param('id'));
    if (!w) return c.json({ error: 'No such Chores widget' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; at?: unknown };
    const chore = parseChores(w.config?.chores).find((x) => x.name === body.name);
    if (!chore) return c.json({ error: 'That chore is not on this widget' }, 400);
    // Done now, or put back to when it was done before (Undo). Never in the future.
    const at = body.at === null ? null : typeof body.at === 'number' && body.at > 0 && body.at <= Date.now() ? body.at : Date.now();
    const all = kvGet<ChoreTimes>('chores') ?? {};
    const key = `${board}/${w.id}`;
    const mine = { ...(all[key] ?? {}) };
    if (at === null) delete mine[chore.name];
    else mine[chore.name] = at;
    kvSet('chores', { ...all, [key]: mine });
    recordAudit(who(c), 'chores.done', key, chore.name);
    return c.json({ ok: true, done: mine });
  });

  // The last day of the sensors pinned to a Rooms widget, for its strips.
  // Asked of Home Assistant at most every five minutes for the same set.
  const roomHistory = new Map<string, { at: number; value: Promise<Record<string, [number, number][]>> }>();
  app.get('/api/ha/history', async (c) => {
    const pinned = pinnedAnywhere();
    const ids = [...new Set((c.req.query('ids') ?? '').split(','))].filter((id) => id.startsWith('sensor.') && pinned.has(id)).slice(0, 24);
    if (!ids.length) return c.json({ history: {} });
    if (config.demo) return c.json({ history: demoHaHistory(ids) });
    if (!config.homeassistant) return c.json({ error: 'Home Assistant is not configured' }, 404);
    const key = ids.sort().join(',');
    const hit = roomHistory.get(key);
    if (!hit || Date.now() - hit.at > 5 * 60_000) {
      if (roomHistory.size > 50) roomHistory.clear();
      roomHistory.set(key, { at: Date.now(), value: haHistory(ids).catch((err) => (roomHistory.delete(key), Promise.reject(err))) });
    }
    try {
      return c.json({ history: await roomHistory.get(key)!.value });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  // A Home Assistant to-do list pinned to a List widget: its items, then adding
  // one or ticking one off. Household devices may do both; that's the point of
  // a shopping list on the fridge.
  const isTodo = (entity: string) => entity.startsWith('todo.') && pinnedAnywhere().has(entity);
  app.get('/api/ha/todo/:entity', async (c) => {
    const entity = c.req.param('entity');
    if (!isTodo(entity)) return c.json({ error: 'Pin that list to a List widget first' }, 403);
    try {
      if (config.demo) return c.json({ items: demoTodo(entity) });
      if (!config.homeassistant) return c.json({ error: 'Home Assistant is not configured' }, 404);
      return c.json({ items: await haTodoItems(entity) });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });
  app.post('/api/ha/todo/:entity', async (c) => {
    const entity = c.req.param('entity');
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!isTodo(entity)) return c.json({ error: 'Pin that list to a List widget first' }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { add?: unknown; done?: unknown; undo?: unknown };
    const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : undefined);
    const change = { add: text(body.add, 200), done: text(body.done, 200), undo: text(body.undo, 200) };
    if (!change.add && !change.done && !change.undo) return c.json({ error: 'Say what to add or tick off' }, 400);
    try {
      if (config.demo) demoTodoChange(entity, change);
      else if (config.homeassistant) await haTodoChange(entity, change);
      else return c.json({ error: 'Home Assistant is not configured' }, 404);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), change.add ? 'ha.todo.add' : 'ha.todo.tick', entity, change.add ?? '');
    return c.json({ ok: true });
  });

  // Toggle a light, run a scene, set a thermostat or move a shade. Only
  // entities pinned on the saved board, and only what shared/ha.ts allows, so a
  // stolen session can't open a lock or a garage door.
  const HA_ACTIONS = new Set(['toggle', 'run', 'set', 'open', 'close', 'stop']);
  app.post('/api/ha/:entity/:action', async (c) => {
    const entity = c.req.param('entity');
    const action = c.req.param('action') as HaAction;
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!HA_ACTIONS.has(action)) return c.json({ error: 'Unknown action' }, 400);
    if (!pinnedAnywhere().has(entity)) return c.json({ error: 'Pin that entity to a Home Assistant widget first' }, 403);
    const extra: Record<string, number> = {};
    if (action === 'toggle' || action === 'run') {
      if (haActionFor(entity) !== action) return c.json({ error: 'Patchboard does not change that kind of entity' }, 403);
    } else {
      // Its class and range come from Home Assistant now, not from the browser.
      let e: HaEntity | undefined;
      try {
        e = config.demo ? demoHaList().find((x) => x.id === entity) : config.homeassistant ? await haEntity(entity) : undefined;
      } catch (err) {
        return c.json({ error: (err as Error).message }, 502);
      }
      if (!e) return c.json({ error: 'Home Assistant has no such entity' }, 404);
      if (!haAllows(entity, action, e.deviceClass)) return c.json({ error: 'Patchboard does not change that kind of entity' }, 403);
      if (action === 'set') {
        const body = (await c.req.json().catch(() => ({}))) as { temperature?: unknown };
        const t = Number(body.temperature);
        const min = e.attrs?.min ?? 7;
        const max = e.attrs?.max ?? 35;
        if (!Number.isFinite(t) || t < min || t > max) return c.json({ error: `Pick a temperature from ${min} to ${max}` }, 400);
        extra.temperature = Math.round(t * 2) / 2;
      }
    }
    try {
      if (config.demo) demoHaAction(entity, action, extra);
      else if (config.homeassistant) await haCall(entity, action, extra);
      else return c.json({ error: 'Home Assistant is not configured' }, 404);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `ha.${action}`, entity, extra.temperature != null ? `to ${extra.temperature}` : '');
    void hub.pollNow('homeassistant');
    return c.json({ ok: true });
  });

  // Wake-on-LAN by device name. The MAC never leaves the server.
  app.post('/api/wake/:name', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const name = c.req.param('name');
    if (config.demo) {
      recordAudit(who(c), 'wake', name);
      return c.json({ ok: true });
    }
    const device = config.wake.devices.find((d) => d.name === name);
    if (!device) return c.json({ error: 'No such device in WOL_DEVICES' }, 404);
    try {
      await sendWake(device.mac, config.wake.broadcast);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'wake', name);
    return c.json({ ok: true });
  });
}
