// A phone's choice control slides: the raised pill under the chosen option
// moves to the next one instead of jumping. The stylesheet draws the pill
// from four figures set here, the chosen button's place in its track. A
// control with no single choice (none, or several) keeps its plain look.

import { PHONE } from './phone.ts';

const CHOSEN = ':scope > button:is([aria-pressed="true"], [aria-selected="true"])';

export function startPills(): void {
  const phone = matchMedia(PHONE);
  const sync = (seg: HTMLElement) => {
    const on = phone.matches ? seg.querySelectorAll<HTMLElement>(CHOSEN) : [];
    if (on.length !== 1 || !on[0].offsetWidth) {
      if (seg.hasAttribute('data-pill')) seg.removeAttribute('data-pill');
      return;
    }
    const b = on[0];
    // The offsets are the button's place in the track only while the track
    // is its offset parent, which the stylesheet makes it on a phone.
    if (b.offsetParent !== seg) {
      if (seg.hasAttribute('data-pill')) seg.removeAttribute('data-pill');
      return;
    }
    const x = b.offsetLeft;
    const y = b.offsetTop;
    const next = `${x}px ${y}px ${b.offsetWidth}px ${b.offsetHeight}px`;
    if (seg.dataset.pillAt !== next) {
      seg.dataset.pillAt = next;
      seg.style.setProperty('--pill-x', `${x}px`);
      seg.style.setProperty('--pill-y', `${y}px`);
      seg.style.setProperty('--pill-w', `${b.offsetWidth}px`);
      seg.style.setProperty('--pill-h', `${b.offsetHeight}px`);
    }
    if (!seg.hasAttribute('data-pill')) {
      // Placed first, moving after: the pill never slides in from the corner.
      seg.setAttribute('data-pill', '');
      requestAnimationFrame(() => requestAnimationFrame(() => seg.hasAttribute('data-pill') && seg.setAttribute('data-pill', 'live')));
    }
  };
  let queued = false;
  // A track that changes size (a count arriving, a font loading, the page
  // settling) is measured again, so the pill never sits where the option was.
  const sized = new ResizeObserver(() => queue());
  const all = () => {
    queued = false;
    document.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      sized.observe(seg);
      sync(seg);
    });
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(all);
  };
  new MutationObserver(queue).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected'] });
  addEventListener('resize', queue);
  phone.addEventListener('change', queue);
  void document.fonts?.ready.then(queue);
  queue();
}
