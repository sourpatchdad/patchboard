// What the Library and Requests pages were last sent. An action names an
// item by id and is taken only on one a page was shown, so the API can't be
// used to act on anything else.

import type { Context } from 'hono';

export const libSeen = new Map<string, { at: number; ids: Map<number, string> }>();

export const libFail = (c: Context, err: unknown) => c.json({ error: (err as Error).message }, 502);

/** The name of something the page was sent in the last 10 minutes, or undefined. */
export const libName = (app: string, part: string, id: number) => {
  const seen = libSeen.get(`${app}:${part}`);
  return seen && Date.now() - seen.at < 600_000 ? seen.ids.get(id) : undefined;
};
