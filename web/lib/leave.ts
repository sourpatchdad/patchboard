// Ask before discarding unsaved work: leaving the page inside the app
// (a nav link, Back) or closing the tab. Arrange board and Edit apps use it.
// An installed iPhone app reloads without asking, so whatever reloads the
// page by itself checks here first.

import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { ask } from './ask.ts';
import { t } from './i18n.ts';

/** One entry for each place on screen that holds unsaved work. */
const held = new Set<object>();
const waiting = new Set<() => void>();

export const unsaved = (): boolean => held.size > 0;

/** Keep the page from reloading by itself while this is true. */
export function useUnsaved(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const mine = {};
    held.add(mine);
    return () => {
      held.delete(mine);
      if (held.size) return;
      const go = [...waiting];
      waiting.clear();
      for (const f of go) f();
    };
  }, [dirty]);
}

/** Now, or as soon as nothing is unsaved. The answer takes it back. */
export function whenSaved(f: () => void): () => void {
  if (!unsaved()) f();
  else waiting.add(f);
  return () => void waiting.delete(f);
}

/** `about` says what would be lost. `kept`: it is all there again after a reload, so closing the tab needs no question.
 *  `parts`: another part of the same page takes it away too. */
export function useLeaveGuard(dirty: boolean, about: string, kept = false, parts = false): void {
  useUnsaved(dirty);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (currentLocation.pathname !== nextLocation.pathname || (parts && currentLocation.search !== nextLocation.search)));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    // A save finished meanwhile: nothing to lose, so they go where they were going.
    if (!dirty) return blocker.proceed();
    const over = new AbortController();
    void ask({ title: t('Leave without saving?'), about, no: t('Keep editing'), yes: t('Leave without saving') }, over.signal).then((yes) => {
      if (over.signal.aborted) return;
      if (yes) blocker.proceed();
      else blocker.reset();
    });
    return () => over.abort();
  }, [blocker.state, dirty]);
  useEffect(() => {
    if (!dirty || kept) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, kept]);
}
