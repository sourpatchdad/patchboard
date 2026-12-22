// A GET for a Settings section that never throws: the answer, or why there
// isn't one. A section keeps what it last showed and says what went wrong,
// instead of reading an error as data or leaving a blank space.

export type Got<T> = { data: T } | { error: string | null };

/**
 * GET a JSON endpoint. `error` is the server's own message when it gave one
 * (a refusal it explains), or null when Patchboard couldn't be reached or
 * answered with something that isn't JSON: the caller says that in its own
 * words.
 */
export async function getJson<T>(url: string, get: typeof fetch = fetch): Promise<Got<T>> {
  let res: Response;
  try {
    res = await get(url);
  } catch {
    return { error: null };
  }
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok && body !== undefined && body !== null) return { data: body as T };
  const said = body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : null;
  // A server error's text is generic already; a proxy's page isn't JSON at all.
  return { error: res.status < 500 ? said : null };
}
