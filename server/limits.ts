// How large a request body each API route takes, and what answers an error
// nothing else caught.
//
// Most routes take a little JSON. The few that take files get room for the
// largest file they accept, plus what sending it as JSON or base64 adds; the
// route still checks the file itself. A body past its limit is refused with
// 413 before the route reads it. A body sent in chunks, without a length, is
// counted as it arrives and refused once it passes the limit.

import type { Context, ErrorHandler, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { HttpError } from './http.ts';
import { redact } from './redact.ts';

const MB = 1024 * 1024;

/** Anything not listed below. */
export const DEFAULT_BODY_MAX = 2 * MB;

/** Routes that take files, by method and path. */
const LARGER: { method: string; path: RegExp; max: number }[] = [
  // An uploaded icon, sent as is: up to ICON_MAX, 10 MB.
  { method: 'POST', path: /^\/api\/icons$/, max: 11 * MB },
  // One picture for the Pictures widget, sent as is: up to PICTURE_MAX, 5 MB.
  { method: 'POST', path: /^\/api\/pictures$/, max: 6 * MB },
  // The app icon, drawn by the browser at every size and sent as JSON.
  { method: 'PUT', path: /^\/api\/app-icon$/, max: 4 * MB },
  // A .torrent or .nzb file of up to 10 MB, as base64 in JSON.
  { method: 'POST', path: /^\/api\/downloads\/[^/]+\/add$/, max: 14 * MB },
  // A setup file, up to SETUP_MAX, 5 MB.
  { method: 'PUT', path: /^\/api\/setup$/, max: 6 * MB },
  { method: 'POST', path: /^\/api\/setup\/preview$/, max: 6 * MB },
];

/** A backup is written to the disk as it arrives and counted there (server/backup.ts): held here, it would fill the memory. */
const COUNTED = '/api/backup/upload';

/** The most this request's body may be. */
export function bodyMax(method: string, path: string): number {
  return LARGER.find((r) => r.method === method && r.path.test(path))?.max ?? DEFAULT_BODY_MAX;
}

/** Refuse a body past its route's limit, with a JSON answer the app can show. */
export function limitBodies(): MiddlewareHandler {
  const byMax = new Map<number, MiddlewareHandler>();
  return (c, next) => {
    if (c.req.method === 'POST' && c.req.path === COUNTED) return next();
    const max = bodyMax(c.req.method, c.req.path);
    let limit = byMax.get(max);
    if (!limit) {
      limit = bodyLimit({
        maxSize: max,
        onError: (c) => c.json({ error: `That's more than Patchboard takes here, ${Math.round(max / MB)} MB at most.` }, 413),
      });
      byMax.set(max, limit);
    }
    return limit(c, next);
  };
}

/**
 * The answer to an error no route caught. The browser gets a plain message,
 * never the error's own text, which can name files, addresses or a
 * library's internals. The server log keeps the details, with secrets
 * taken out, under the route's pattern rather than its address, since an
 * address can carry a link token.
 */
export const onUncaught: ErrorHandler = (err, c: Context) => {
  if (err instanceof HTTPException) return err.getResponse();
  let pattern = '?';
  try {
    pattern = routePath(c) || '?';
  } catch {
    // No route matched yet.
  }
  const route = `${c.req.method} ${pattern}`;
  console.error(`patchboard: ${route} failed: ${redact(err instanceof Error ? (err.stack ?? err.message) : String(err))}`);
  // An app's own answer, already reduced to its status: safe and useful.
  if (err instanceof HttpError) return c.json({ error: err.message }, 500);
  return c.json({ error: 'Something went wrong in Patchboard. The server log has the details.' }, 500);
};
