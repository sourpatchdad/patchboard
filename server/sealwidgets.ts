// API numbers widgets take a URL and headers, and people paste keys into
// both. A board travels: to every browser, into setup exports. So before a
// board is stored, any key typed into a widget moves into the encrypted key
// store and the widget keeps a ${secret:NAME} reference in its place, which
// only the server resolves.

import type { Board } from '../shared/board.ts';
import { type JsonWidgetConfig, validateJsonConfig } from '../shared/jsonwidget.ts';
import { sealConfig } from '../shared/sealconfig.ts';
import { setSecret } from './secrets.ts';

/** A board with every API numbers widget's typed-in keys moved to the key store. */
export function sealBoard(boardId: string, board: Board, save: (name: string, value: string) => void = setSecret): Board {
  let changed = false;
  const widgets = board.widgets.map((w) => {
    if (w.type !== 'json' || !w.config?.json) return w;
    const v = validateJsonConfig(JSON.parse(w.config.json));
    if ('error' in v) return w;
    const sealed = sealConfig(v.config, boardId, w.id, save);
    if (!sealed) return w;
    changed = true;
    return { ...w, config: { ...w.config, json: JSON.stringify(sealed) } };
  });
  return changed ? { ...board, widgets } : board;
}

/** App live numbers with typed-in keys moved to the key store, as boards get. */
export function sealOrder<T extends { stats?: Record<string, JsonWidgetConfig> }>(order: T, save: (name: string, value: string) => void = setSecret): T {
  if (!order.stats) return order;
  let changed = false;
  const stats: Record<string, JsonWidgetConfig> = {};
  for (const [app, cfg] of Object.entries(order.stats)) {
    const sealed = sealConfig(cfg, 'apps', app, save);
    if (sealed) changed = true;
    stats[app] = sealed ?? cfg;
  }
  return changed ? { ...order, stats } : order;
}
