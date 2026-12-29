// What each viewer may be sent. A household device sees the live picture
// without the inbox, which is yours and not the family's, without how this
// server is guarded, and without Tracearr's notes on who shared an account:
// those are for whoever runs it. The snapshot and the
// event stream both pass through here, so neither can say more than the other.

import type { Alert, Container, ServerEvent, Snapshot, SourceState, TracearrData } from '../shared/types.ts';

const HIDDEN_SOURCES = new Set<string>(['fastmail']);

/** The alerts anyone looking may see. */
export const openAlerts = (alerts: Alert[]): Alert[] => alerts.filter((a) => !a.admin);

/**
 * Is this container Patchboard, this one or another? By its own name, and by
 * its image for when it can't tell which container it is. One that is gone is
 * taken for Patchboard: nothing says it isn't.
 */
export const isPatchboard = (c: Pick<Container, 'name' | 'image'> | undefined, self?: string | null): boolean => !c || c.name === self || /(?:^|\/)patchboard(?:[:@]|$)/.test(c.image);

/** One source's state, or null for one a household device never gets. */
function openSource(s: SourceState): SourceState | null {
  if (HIDDEN_SOURCES.has(s.id)) return null;
  if (s.id === 'tracearr' && s.data) return { ...s, data: { ...(s.data as TracearrData), violations: [] } };
  return s;
}

const openSources = (sources: Snapshot['sources']): Snapshot['sources'] => Object.fromEntries(Object.entries(sources).flatMap(([id, s]) => ((s = openSource(s)!) ? [[id, s]] : [])));

/** A snapshot as a household device gets it. */
export const householdSnapshot = (snap: Snapshot): Snapshot => ({ ...snap, sources: openSources(snap.sources), alerts: openAlerts(snap.alerts) });

/** A live update as a household device gets it, or null when it gets none. */
export function householdEvent(e: ServerEvent, device: string): ServerEvent | null {
  if (e.type === 'household') return e.id === device ? e : null;
  if (e.type === 'source') {
    const state = openSource(e.state);
    return state && { ...e, state };
  }
  if (e.type === 'sources') return { ...e, sources: openSources(e.sources) };
  if (e.type === 'alerts') return { ...e, alerts: openAlerts(e.alerts) };
  return e;
}
