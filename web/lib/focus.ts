// Where the keyboard goes when what it was on leaves the page. Left alone it
// falls to the top of the document, and a screen reader starts over.

/** Once the page has drawn: `to`, if focus was lost. The first one there takes it. */
export function focusLost(...to: (() => Element | null | undefined)[]): void {
  setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    for (const find of to) {
      const el = find();
      if (!(el instanceof HTMLElement)) continue;
      if (el.tabIndex < 0) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      if (document.activeElement === el) return;
    }
  }, 30);
}

/** The page's own heading: the last resort. */
export const pageHeading = (): Element | null => document.querySelector('main h1');
