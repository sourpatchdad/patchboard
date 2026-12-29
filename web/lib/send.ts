// Every change this browser asks the server for goes through here, so one
// that fails always ends in words and never in a throw: a cut line, a proxy's
// error page, a sign-in that ran out, or a server that never answers.

import { t } from './i18n.ts';

export type Sent<T> =
  | { ok: true; data: T; status: number }
  /** `late`: no answer in time, so the change may have been made. `body`: what came with a refusal, such as the newer version. */
  | { ok: false; error: string; status: number; late?: true; body?: Record<string, unknown> };

interface Options {
  method?: 'POST' | 'PUT' | 'DELETE';
  /** Sent as JSON, or as it is when it's text or a file. */
  body?: unknown;
  /** What a text or file body is. */
  type?: string;
  /** How long to wait for the answer. */
  ms?: number;
  /** It does something rather than saving it, for the words when no answer came. */
  act?: boolean;
  /** A good answer is a file, handed over as one with the name it came with. */
  file?: boolean;
  get?: typeof fetch;
}

/** How long a change may take. Container actions, updates and backups say their own. */
export const SEND_MS = 10_000;

export async function send<T = Record<string, unknown>>(url: string, { method = 'POST', body, type, ms = SEND_MS, act, file, get = fetch }: Options = {}): Promise<Sent<T>> {
  const raw = typeof body === 'string' || body instanceof Blob;
  const headers: Record<string, string> = { 'X-Patchboard': 'action' };
  if (body !== undefined) headers['Content-Type'] = type ?? (raw ? 'text/plain' : 'application/json');
  const stop = new AbortController();
  // The answer's text counts too: a line can stall after its first bytes.
  const timer = setTimeout(() => stop.abort(), ms);
  let status = 0;
  let text: string;
  let answered = false;
  try {
    const res = await get(url, { method, headers, body: body === undefined ? undefined : raw ? (body as string | Blob) : JSON.stringify(body), signal: stop.signal });
    status = res.status;
    // A proxy that sends a change to its sign-in page: it never reached Patchboard.
    answered = !res.redirected;
    const name = file && res.ok && answered ? /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] : undefined;
    if (name) return { ok: true, data: new File([await res.blob()], name, { type: 'application/octet-stream' }) as T, status };
    text = await res.text();
  } catch {
    if (stop.signal.aborted) return { ok: false, error: act ? t('No answer. It may have worked, so check before you try again.') : t('No answer. It may have been saved, so reload to check.'), status, late: true };
    return { ok: false, error: t("Can't reach Patchboard. Try again."), status };
  } finally {
    clearTimeout(timer);
  }
  let data: unknown;
  let json = true;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    json = false;
  }
  const good = status >= 200 && status < 300;
  if (good && json && answered) return { ok: true, data: data as T, status };
  const said = json && data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined;
  if (!good && typeof said?.error === 'string' && said.error) return { ok: false, error: said.error, status, body: said };
  if (status === 401 || !answered) return { ok: false, error: t('Your sign-in ran out. Reload the page and sign in, then try again.'), status };
  return { ok: false, error: t("Patchboard didn't answer as it should ({status}). Try again.", { status }), status, ...(said ? { body: said } : {}) };
}

/** How long an action on a container, an update or a restore may take. */
export const SLOW_MS = 90_000;

/** The same, for a save whose answer doesn't matter: why it failed, or null. */
export const sendOr = async (url: string, options?: Options): Promise<string | null> => {
  const r = await send(url, options);
  return r.ok ? null : r.error;
};

/** The same, thrown as an error for code that catches one. */
export async function sendOrThrow<T = Record<string, unknown>>(url: string, options?: Options): Promise<T> {
  const r = await send<T>(url, options);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
