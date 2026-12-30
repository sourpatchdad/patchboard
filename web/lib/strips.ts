// A row of tabs too long for a phone scrolls sideways. Two things keep it
// honest: the chosen tab is brought into view, so the highlight is never off
// screen, and the row fades at its edge while more waits past it.

import { useEffect } from 'react';

/** `key`: changes with the page and its view, so each gets a fresh look. */
export function useTabStrips(key: string): void {
  useEffect(() => {
    const done = new AbortController();
    const seen = new WeakSet<HTMLElement>();
    const mark = (r: HTMLElement) => {
      if (r.scrollWidth - r.clientWidth - r.scrollLeft > 4) r.dataset.more = '';
      else delete r.dataset.more;
      if (r.scrollLeft > 4) r.dataset.before = '';
      else delete r.dataset.before;
    };
    const pass = () => {
      for (const r of document.querySelectorAll<HTMLElement>('#main-content .seg')) {
        if (!/auto|scroll/.test(getComputedStyle(r).overflowX) || r.scrollWidth <= r.clientWidth + 4) {
          delete r.dataset.more;
          delete r.dataset.before;
          continue;
        }
        if (!seen.has(r)) {
          seen.add(r);
          r.addEventListener('scroll', () => mark(r), { passive: true, signal: done.signal });
          const on = r.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
          if (on) {
            const a = on.getBoundingClientRect();
            const b = r.getBoundingClientRect();
            if (a.right > b.right - 28 || a.left < b.left) r.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
          }
        }
        mark(r);
      }
    };
    // Pages fill in after the route changes: look now, and again once they have.
    const timers = [0, 300, 1200].map((ms) => window.setTimeout(pass, ms));
    window.addEventListener('resize', pass, { signal: done.signal });
    // On a slow line a tab's count, or a whole tab, comes later than that.
    let soon = 0;
    const changed = new MutationObserver(() => {
      soon ||= window.setTimeout(() => ((soon = 0), pass()), 250);
    });
    const main = document.getElementById('main-content');
    if (main) changed.observe(main, { childList: true, subtree: true });
    return () => {
      done.abort();
      timers.forEach((t) => window.clearTimeout(t));
      changed.disconnect();
      window.clearTimeout(soon);
    };
  }, [key]);
}
