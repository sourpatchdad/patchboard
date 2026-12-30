// What answers without signing in: the health check, opening a household
// link, and the picture for an e-paper panel, which carries its own token.

import type { Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { RouteDeps } from './deps.ts';
import type { Hub } from '../hub.ts';
import { type Widget, NUMBERS, widgetInfo, widgetTitle } from '../../shared/board.ts';
import { type Reading, historyFor, readingOf } from '../../shared/reading.ts';
import { config } from '../config.ts';
import { demoQuotes, quotes } from '../markets.ts';
import { series } from '../db.ts';
import { PANEL_FORMAT, png, bmp, drawNumberPanel, drawPanel } from '../panel.ts';
import { hasSession, logout } from '../security.ts';
import { householdSnapshot, type Told } from '../viewers.ts';
import { sentIds } from '../notify.ts';
import { householdNames, isJoinToken, joinHousehold, deviceByPanelToken } from '../household.ts';
import { getBoard } from '../boards.ts';

/**
 * A widget's number for a panel: shared/reading.ts with English words, or the first price for Markets.
 * As a household device may see it, unless `told` is null: then it is for whoever runs the server.
 */
export async function panelReading(hub: Hub, w: Widget, unit: 'f' | 'c', told: Told | null = {}): Promise<Reading | null | undefined> {
  if (w.type === 'markets') {
    const line = (w.config?.symbols ?? '').split('\n').filter(Boolean)[0];
    if (!line) return null;
    const q = (config.demo ? demoQuotes([line], 'USD') : await quotes([line], 'USD'))[0];
    if (!q || q.failed || q.price === undefined) return { value: '-', sub: `${q?.label ?? q?.symbol ?? line}: ${q?.failed ?? 'no price'}`, tone: 'warn' };
    const name = q.label ?? q.name ?? q.symbol;
    const price = q.currency ? new Intl.NumberFormat('en-US', { style: 'currency', currency: q.currency, maximumFractionDigits: q.price >= 1000 ? 0 : 2 }).format(q.price) : String(q.price);
    return { value: price, sub: q.change === undefined ? name : `${name} ${q.change >= 0 ? '▲' : '▼'} ${q.change.toFixed(2)}%`, line: q.line && q.line.length > 1 ? { data: q.line.map((v, i) => [i, v] as [number, number]), label: name } : undefined };
  }
  const snap = told ? householdSnapshot(hub.snapshot(), told) : hub.snapshot();
  const need = historyFor(w, snap.sources);
  const history = Object.fromEntries(need.keys.map((k) => [k, series(k, need.hours * 3_600_000, 96)]));
  return readingOf(w, { sources: snap.sources, alerts: snap.alerts, limits: snap.limits, unit, now: Date.now(), history, f: PANEL_FORMAT, trouble: told?.trouble });
}

export function registerPublic(app: Hono, { hub }: RouteDeps): void {
  app.get('/healthz', (c) => c.text('ok'));

  // Opening a household link: keep it in this browser, then show Home.
  // A signed-in browser that opens a household link asks first: otherwise
  // anyone holding a link could send it to you and turn your browser into a
  // household device, signed out. The answer comes back as a POST from this
  // page only.
  const joinPage = (body: string, head = '') =>
    `<!doctype html><meta charset="utf-8">${head}<meta name="viewport" content="width=device-width"><title>Patchboard</title><body style="font:16px system-ui;margin:2rem;max-width:32rem">${body}</body>`;
  // A browser holds the sign-in back when the link was followed from another
  // site, so a signed-in one would look like a fresh tablet and join unasked.
  // Unless the browser says the link was typed, scanned or followed here, a
  // small page asks for it again from Patchboard itself, and that request
  // carries the sign-in. The mark it leaves is Strict too, so another site
  // can't pass its own link off as the second read.
  const ASKED = 'pb_join';
  const fromHere = (c: Context) => ['none', 'same-origin'].includes(c.req.header('sec-fetch-site') ?? '') || !!getCookie(c, ASKED);
  app.get('/join/:token', (c) => {
    c.header('Cache-Control', 'no-store');
    if (isJoinToken(c.req.param('token')) && !hasSession(c) && !fromHere(c)) {
      const link = `/join/${c.req.param('token').replace(/[^\w-]/g, '')}`;
      // Asked again and still no mark: this browser keeps no cookies, and a household device needs one.
      if (c.req.query('again')) return c.html(joinPage(`<h1 style="font-size:1.4rem">This link needs cookies</h1><p>Patchboard remembers a household device with a cookie, and this browser didn't keep one. Allow cookies for this address, then <a href="${link}">open the link again</a>.</p>`));
      setCookie(c, ASKED, '1', { httpOnly: true, sameSite: 'Strict', secure: c.req.url.startsWith('https:') || c.req.header('x-forwarded-proto') === 'https', path: '/join', maxAge: 60 });
      return c.html(joinPage(`<p><a href="${link}?again=1">Open Patchboard</a></p>`, `<meta http-equiv="refresh" content="0;url=${link}?again=1">`));
    }
    if (hasSession(c)) {
      // Under no-referrer a browser sends this page's own form with "Origin:
      // null", which the check below refuses as it should. Another site still
      // learns nothing from same-origin.
      c.header('Referrer-Policy', 'same-origin');
      const token = c.req.param('token').replace(/[^\w-]/g, '');
      return c.html(
        joinPage(
          `<h1 style="font-size:1.4rem">Make this browser a household device?</h1><p>This browser is signed in to Patchboard. As a household device it sees the boards and can't change anything, and it signs out here. Open the link on the tablet or phone it was made for instead.</p><form method="post" action="/join/${token}"><button type="submit" style="font:inherit;padding:.5rem 1rem">Make it a household device</button></form><p><a href="/">Keep this browser as it is</a></p>`,
        ),
      );
    }
    if (!joinHousehold(c, c.req.param('token'))) {
      return c.html('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Patchboard</title><body style="font:16px system-ui;margin:2rem;max-width:32rem"><h1 style="font-size:1.4rem">This link no longer works</h1><p>Whoever runs Patchboard removed it or made a new one. Ask them for a fresh link.</p></body>', 404);
    }
    // A household device keeps no password session: removing it later can't
    // leave the browser signed in with full access.
    logout(c);
    return c.redirect('/', 302);
  });

  app.post('/join/:token', (c) => {
    c.header('Cache-Control', 'no-store');
    // Only the question page above may answer it.
    let from = '';
    try {
      from = new URL(c.req.header('origin') ?? '').host;
    } catch {
      // No Origin, or one that isn't an address: refused below.
    }
    if (!from || from !== c.req.header('host')) return c.text('Open the link again to join', 403);
    if (!joinHousehold(c, c.req.param('token'))) return c.text('This link no longer works', 404);
    logout(c);
    return c.redirect('/', 302);
  });

  // The server as a picture for an e-paper panel (TRMNL, Inky, an ESP32): a
  // household device's link token opens it, since such a screen keeps no
  // cookie. /panel/<token>.png or .bmp; ?w= and ?h= for the panel's size,
  // ?units=c or f, ?clock=24, ?invert=1.
  app.get('/panel/:file', async (c) => {
    c.header('Cache-Control', 'no-store');
    const m = /^([\w-]{20,100})\.(png|bmp)$/.exec(c.req.param('file'));
    const device = m ? deviceByPanelToken(m[1]) : null;
    if (!m || !device) return c.text('No such panel', 404);
    const num = (v: string | undefined, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || d)));
    const w = num(c.req.query('w'), 200, 2560, 800);
    const h = num(c.req.query('h'), 120, 2560, 480);
    const american = (process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? '').startsWith('America/');
    const o = {
      w,
      h,
      f: (c.req.query('units') ?? (american ? 'f' : 'c')) === 'f',
      clock24: (c.req.query('clock') ?? (american ? '12' : '24')) === '24',
      invert: c.req.query('invert') === '1',
    };
    // ?widget=<board>/<widget>: that widget as one number, in place of the server summary.
    const pick = /^([\w-]+)\/([\w-]+)$/.exec(c.req.query('widget') ?? '');
    const widget = pick ? getBoard(pick[1])?.board.widgets.find((x) => x.id === pick[2] && (NUMBERS[x.type] || x.type === 'markets')) : undefined;
    if (pick && !widget) return c.text('No such widget with a number on that board', 404);
    const told: Told = { names: householdNames(), trouble: device.trouble, sent: sentIds };
    const pic = widget ? drawNumberPanel(await panelReading(hub, widget, o.f ? 'f' : 'c', told), widgetTitle(widget) || widgetInfo(widget.type).name, o) : drawPanel(householdSnapshot(hub.snapshot(), told), { ...o, trouble: device.trouble });
    const body = m[2] === 'png' ? png(pic) : bmp(pic);
    return c.body(new Uint8Array(body), 200, { 'Content-Type': m[2] === 'png' ? 'image/png' : 'image/bmp' });
  });
}
