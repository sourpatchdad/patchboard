// What a new integration or widget has to be added to, as one check over plain
// lists, so registration.test.ts can run it on the real lists and again on a
// made-up integration with one step left out at a time. Each gap says which
// file to open.

import type { Integration } from '../../shared/integrations.ts';

export interface Lists {
  integrations: Integration[];
  /** Sources with a factory, from the keys of FACTORIES. */
  factories: string[];
  /** Sources that always run and need no factory. */
  builtIn: string[];
  sourceOf: (integration: string) => string;
  /** Every widget type, from the keys of WIDGET_INFO. */
  widgets: string[];
  widgetSources: Record<string, string[]>;
  alsoRead: Record<string, string[]>;
  pageSources: Record<string, string[]>;
  /** Widgets that need no app: clocks, notes, what every server has. */
  needNoApp: string[];
  /** Sources that show somewhere a table can't say, and where. */
  elsewhere: Record<string, string>;
  kinds: [string, string[]][];
  /** Sources demo mode makes up data for. */
  demo: string[];
  /** Whether Settings has words for a variable's field. */
  labeled: (variable: string) => boolean;
}

/** The sources the catalog brings: its own, and those an entry reports under (Hardcover and Goodreads as books). */
export const sourcesOf = (l: Pick<Lists, 'integrations' | 'sourceOf'>): Set<string> =>
  new Set(l.integrations.filter((i) => i.source || l.sourceOf(i.id) !== i.id).map((i) => l.sourceOf(i.id)));

export function gaps(l: Lists): string[] {
  const out: string[] = [];
  const sources = sourcesOf(l);

  for (const s of sources) if (!l.factories.includes(s) && !l.builtIn.includes(s)) out.push(`${s} never polls: add it to FACTORIES in server/adapter-registry.ts`);
  for (const f of l.factories) if (!sources.has(f)) out.push(`${f} has a factory but nobody can find it: add it to INTEGRATIONS in shared/integrations.ts, with source: true`);

  const read = new Set([l.widgetSources, l.alsoRead, l.pageSources].flatMap((t) => Object.values(t).flat()));
  for (const s of sources) {
    if (!read.has(s) && !l.elsewhere[s]) out.push(`${s} shows nowhere: add it to its widget in WIDGET_SOURCES in shared/feeds.ts, or to ELSEWHERE in server/test/registration.test.ts with where it shows`);
    if (read.has(s) && l.elsewhere[s]) out.push(`${s} is in shared/feeds.ts now: take it out of ELSEWHERE in server/test/registration.test.ts`);
  }

  for (const i of l.integrations.filter((x) => x.ui !== false)) {
    const fields = [...i.env, ...(i.optional ?? [])];
    if (!fields.length) out.push(`${i.id} has nothing to fill in: name its variables in env in shared/integrations.ts, or mark it ui: false`);
    for (const v of fields) if (!l.labeled(v)) out.push(`${v} has no label in Settings: add one to LABELS in shared/setup.ts`);
  }

  for (const w of l.widgets) {
    const reads = w in l.widgetSources || w in l.alsoRead;
    if (!reads && !l.needNoApp.includes(w)) out.push(`nobody is told what the ${w} widget waits for: add it to WIDGET_SOURCES in shared/feeds.ts, or to NEED_NO_APP in server/test/registration.test.ts`);
    if (reads && l.needNoApp.includes(w)) out.push(`the ${w} widget is in shared/feeds.ts now: take it out of NEED_NO_APP in server/test/registration.test.ts`);
    const n = l.kinds.filter(([, list]) => list.includes(w)).length;
    if (n !== 1) out.push(`${w} is in ${n} gallery sections: put it in one of the KINDS in web/board/ready.ts`);
  }
  for (const [what, table] of [['widget', l.widgetSources], ['page', l.pageSources]] as const)
    for (const [name, list] of Object.entries(table)) if (!list.some((s) => l.demo.includes(s))) out.push(`the ${name} ${what} is empty in demo mode: add data for one of ${list.join(', ')} to demoAdapters() in server/demo.ts`);
  return out;
}
