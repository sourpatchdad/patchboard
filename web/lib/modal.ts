import { useLayoutEffect, useRef } from 'react';
import { focusLost, pageHeading } from './focus.ts';

// Every overlay that blocks the page, the one on top last. The page behind
// is worked out from the list each time it changes, so a sheet that swaps one
// step for another, or opens over a second one, never leaves the page live
// behind it or dead after it.
const stack: HTMLElement[] = [];
let quiet: HTMLElement[] = [];
let padding = '';

/** Links and controls behind the top overlay are out of reach of keyboard and assistive technology, and the page doesn't scroll. */
function settle() {
  for (const el of quiet) el.inert = false;
  quiet = [];
  const root = document.documentElement;
  const top = stack.at(-1);
  if (top && !root.classList.contains('is-locked')) {
    padding = root.style.paddingRight;
    const gutter = window.innerWidth - root.clientWidth;
    if (gutter > 0) root.style.paddingRight = `${parseFloat(getComputedStyle(root).paddingRight) + gutter}px`;
    root.classList.add('is-locked');
  } else if (!top && root.classList.contains('is-locked')) {
    root.classList.remove('is-locked');
    root.style.paddingRight = padding;
  }
  for (let branch = top; branch?.parentElement; branch = branch.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (sibling === branch || !(sibling instanceof HTMLElement) || sibling.inert) continue;
      sibling.inert = true;
      quiet.push(sibling);
    }
  }
}

const reachable = (dialog: HTMLElement) =>
  [...dialog.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0);

/** Hold the keyboard inside one dialog. Returns what lets go of it. */
function hold(dialog: HTMLElement, close: () => void): () => void {
  stack.push(dialog);
  settle();
  dialog.setAttribute('aria-modal', 'true');
  dialog.tabIndex = -1;
  if (!dialog.contains(document.activeElement)) (reachable(dialog)[0] ?? dialog).focus();
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      const items = reachable(dialog);
      const first = items[0] ?? dialog;
      const last = items.at(-1) ?? dialog;
      if (e.shiftKey ? document.activeElement === first || document.activeElement === dialog : document.activeElement === last || document.activeElement === dialog) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
  };
  dialog.addEventListener('keydown', key);
  return () => {
    dialog.removeEventListener('keydown', key);
    stack.splice(stack.indexOf(dialog), 1);
    settle();
  };
}

/** What opened each dialog, and what opened that, nearest first: a step's own opener is gone when the step is. */
const openers = new WeakMap<Element, Element[]>();
function openedBy(): Element[] {
  const el = document.activeElement;
  if (!el || el === document.body) return [];
  const over = el.closest('[aria-modal="true"]');
  return [el, ...((over && openers.get(over)) ?? [])];
}

/** Keyboard containment and focus return for an overlay that blocks the page. */
export function useModal<T extends HTMLElement>(onClose: () => void, open = true) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // What opened it, looked at before React's autoFocus moves focus into the new
  // overlay, and kept through every step it goes on to.
  const origin = useRef<Element[] | null>(null);
  if (!open) origin.current = null;
  else origin.current ??= openedBy();
  const held = useRef<{ node: T; end: () => void } | null>(null);
  // After every render: a sheet with steps draws a new dialog for each.
  useLayoutEffect(() => {
    const node = open ? ref.current : null;
    if (node === (held.current?.node ?? null)) return;
    held.current?.end();
    if (node) openers.set(node, origin.current ?? []);
    held.current = node && { node, end: hold(node, () => close.current()) };
  });
  useLayoutEffect(() => {
    if (!open) return;
    const from = origin.current ?? [];
    return () => {
      const node = held.current?.node;
      const inside = !document.activeElement || document.activeElement === document.body || !!node?.contains(document.activeElement);
      held.current?.end();
      held.current = null;
      if (!inside) return;
      const back = () => from.find((el) => el.isConnected);
      const now = back();
      if (now instanceof HTMLElement) now.focus({ preventScroll: true });
      // What opened it may be out of reach until the page has drawn without this.
      focusLost(back, () => stack.at(-1), pageHeading);
    };
  }, [open]);
  return ref;
}
