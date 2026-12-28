// What each viewer may be sent. A household device sees the live picture
// without the inbox, which is yours and not the family's, and without how
// this server is guarded, which is for whoever runs it. The snapshot and the
// event stream both pass through here, so neither can say more than the other.

import type { Alert, ServerEvent, Snapshot } from '../shared/types.ts';

const HIDDEN_SOURCES = new Set<string>(['fastmail']);

/** The alerts anyone looking may see. */
export const openAlerts = (alerts: Alert[]): Alert[] => alerts.filter((a) => !a.admin);

const openSources = <T extends Record<string, unknown>>(sources: T): T => Object.fromEntries(Object.entries(sources).filter(([id]) => !HIDDEN_SOURCES.has(id))) as T;

/** A snapshot as a household device gets it. */
export const householdSnapshot = (snap: Snapshot): Snapshot => ({ ...snap, sources: openSources(snap.sources), alerts: openAlerts(snap.alerts) });

/** A live update as a household device gets it, or null when it gets none. */
export function householdEvent(e: ServerEvent, device: string): ServerEvent | null {
  if (e.type === 'household') return e.id === device ? e : null;
  if (e.type === 'source') return HIDDEN_SOURCES.has(e.state.id) ? null : e;
  if (e.type === 'sources') return { ...e, sources: openSources(e.sources) };
  if (e.type === 'alerts') return { ...e, alerts: openAlerts(e.alerts) };
  return e;
}
