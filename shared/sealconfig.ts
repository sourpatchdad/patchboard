// What in an API numbers widget's settings is a key: the headers and the parts
// of an address that carry one. The server moves them to the key store when a
// board is saved (server/sealwidgets.ts), and a browser leaves them out of
// what it keeps for itself (web/lib/draft.ts).

import { type JsonWidgetConfig, SECRET_REF } from './jsonwidget.ts';

/** Headers whose value is a credential. */
const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|api-?key|x-api-?key|x-auth-token|x-.*-token|.*-?token|.*secret.*|.*-key)$/i;
/** Query parameters whose value is a credential, as in redact.ts. */
const SECRET_PARAM = /^(api[_-]?key|apikey|key|access[_-]?token|auth[_-]?token|token|passkey|password|passwd|pwd|secret|client[_-]?secret|x-plex-token|x-api-key)$/i;
const SCHEME = /^(bearer|basic|token|apikey)\s+/i;
// A reference is already safe: a key saved in the UI, a WIDGET_* variable, or an integration's own value.
const REF_ONLY = new RegExp(`^(?:${SECRET_REF.source}|\\$\\{env:[A-Z0-9_]+\\}|\\$\\{setup:[A-Z0-9_]{1,40}\\})$`);

function keyName(board: string, widget: string, part: string): string {
  return `W_${board}_${widget}_${part}`
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .slice(0, 40);
}

/** One widget's config with typed-in keys moved out. Returns null when there was nothing to move. */
export function sealConfig(cfg: JsonWidgetConfig, board: string, widget: string, save: (name: string, value: string) => void): JsonWidgetConfig | null {
  let changed = false;
  const stash = (part: string, value: string) => {
    const name = keyName(board, widget, part);
    save(name, value);
    changed = true;
    return `\${secret:${name}}`;
  };

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(cfg.headers)) {
    const scheme = v.match(SCHEME)?.[0] ?? '';
    const rest = v.slice(scheme.length).trim();
    headers[k] = SECRET_HEADER.test(k) && rest && !REF_ONLY.test(rest) ? scheme + stash(k, rest) : v;
  }

  let url = cfg.url;
  const m = url.match(/^(https?:\/\/)([^/?#@]*@)?([^?#]*)(\?[^#]*)?(#.*)?$/i);
  if (m) {
    let [, proto, userinfo = '', rest, query = '', hash = ''] = m;
    // user:password@host
    const colon = userinfo.indexOf(':');
    if (colon >= 0) {
      const pass = userinfo.slice(colon + 1, -1);
      if (pass && !REF_ONLY.test(pass)) userinfo = `${userinfo.slice(0, colon + 1)}${stash('PASSWORD', pass)}@`;
    }
    if (query) {
      query =
        '?' +
        query
          .slice(1)
          .split('&')
          .map((pair) => {
            const eq = pair.indexOf('=');
            if (eq < 0) return pair;
            const name = pair.slice(0, eq);
            const value = pair.slice(eq + 1);
            return SECRET_PARAM.test(decodeURIComponent(name)) && value && !REF_ONLY.test(value) ? `${name}=${stash(name, value)}` : pair;
          })
          .join('&');
    }
    url = proto + userinfo + rest + query + hash;
  }
  return changed ? { ...cfg, url, headers } : null;
}
