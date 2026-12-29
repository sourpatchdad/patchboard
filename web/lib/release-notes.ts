// Release notes as HTML, cleaned. Code marks in them hold two kinds of thing:
// what you type exactly (a command, a setting, a path) and what you read (a
// version, an image tag, a ticker). Only the first is shown in monospace. Both
// stay <code>, so what a screen reader or a copy gets doesn't change.
// Only pages loaded when opened import this: it carries the Markdown renderer.

import { Marked } from 'marked';
import { purify } from './purify.ts';

const VERSION = /^v?\d+(\.\d+){0,3}([-+][\w.+-]+)?$/;
const TAG = /^(latest|stable|edge|dev|develop|main|master|nightly|beta|slim)(-[\w.]*)?$/;
/** One word, in one case: `noticed`, `BTC`. A setting's name mostly has an underscore; these don't. */
const WORD = /^([a-z]+|[A-Z]+)$/;
const SETTINGS = new Set(['ARCHIVE', 'AUTH', 'DEMO', 'PORT', 'TZ']);

/** `own`: Patchboard's notes, where a lone word is an app, a ticker or a word, never code. */
export function isRead(code: string, own: boolean): boolean {
  const c = code.trim();
  return VERSION.test(c) || TAG.test(c) || (own && WORD.test(c) && !SETTINGS.has(c));
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const reader = (own: boolean) =>
  new Marked({ gfm: true, async: false, renderer: { codespan: ({ text }) => `<code${isRead(text, own) ? ' class="as-text"' : ''}>${escape(text)}</code>` } });
const OWN = reader(true);
const OTHER = reader(false);

/** Patchboard's own notes. A release's title is the h3 above them, so every heading sits a level lower. */
export const ownNotes = (md: string) => purify.sanitize(OWN.parse(md.replace(/^(#{1,5}) /gm, '#$1 ')) as string);

// Text and links only: someone else writes these, so no pictures that call
// home or reach into the LAN, no styling that could cover the page, no forms.
export const appNotes = (md: string) =>
  purify.sanitize(OTHER.parse(md) as string, {
    FORBID_TAGS: ['img', 'picture', 'source', 'video', 'audio', 'iframe', 'style', 'form', 'input', 'button', 'svg', 'math'],
    FORBID_ATTR: ['style', 'srcset'],
  });
