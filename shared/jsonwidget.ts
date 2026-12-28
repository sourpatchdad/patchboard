// The JSON widget's configuration, shared by server and browser. A widget
// calls one HTTP endpoint that returns JSON and shows up to four values from
// it, each with an optional threshold that turns it amber or red.
//
// No secrets live here: header values and the URL may reference environment
// variables as ${env:WIDGET_NAME} (only WIDGET_ names, so a board edit can't
// reach Patchboard's own keys) or keys saved in the UI as ${secret:NAME}
// (${secret64:NAME} sends it base64-encoded, for Basic auth). All resolve only
// on the server.

import { unknownFields } from './keep.ts';

export type FieldFormat = 'number' | 'percent' | 'bytes' | 'duration' | 'relative' | 'text';

export interface JsonField {
  label: string;
  /** Dot path into the response: "data.users.active", "items.0.name", "items[0].name". */
  path: string;
  format: FieldFormat;
  /** Thresholds. If crit > warn, higher is worse; if crit < warn, lower is worse. */
  warn?: number;
  crit?: number;
  /** Multiply before display, e.g. 100 to show a 0..1 ratio as percent. */
  scale?: number;
  suffix?: string;
}

export interface JsonWidgetConfig {
  title: string;
  url: string;
  headers: Record<string, string>;
  /** Seconds between fetches. */
  interval: number;
  fields: JsonField[];
  /** Where clicking the title goes. */
  href?: string;
  /** Sign in first and send a session id (Pi-hole 6), with the password saved under this key name. */
  login?: { kind: 'pihole6'; secret: string };
}

export const FORMATS: FieldFormat[] = ['number', 'percent', 'bytes', 'duration', 'relative', 'text'];
export const ENV_REF = /\$\{env:([A-Z0-9_]+)\}/g;
export const SECRET_REF = /\$\{secret(64)?:([A-Z0-9_]{1,40})\}/g;
/**
 * A value saved for an integration in Settings, Connections: ${setup:SONARR_URL}
 * may start the address, ${setup:SONARR_KEY} fills a key. The server fills in
 * a key only for a request to that integration's own address.
 */
export const SETUP_REF = /\$\{setup:([A-Z0-9_]{1,40})\}/g;
/** An address that starts with an integration's saved one. */
export const SETUP_BASE = /^\$\{setup:([A-Z0-9_]{1,40}_URL)\}/;
const ANY_REF = /\$\{([a-z0-9]+):/g;
const badRef = (s: string) => [...s.matchAll(ANY_REF)].map((m) => m[1]).find((k) => !['env', 'secret', 'secret64', 'setup'].includes(k));

const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** A clean config from untrusted input, or an error. */
const CONFIG_KEYS = new Set(['title', 'url', 'headers', 'interval', 'fields', 'href', 'login']);
const FIELD_KEYS = new Set(['label', 'path', 'format', 'warn', 'crit', 'scale', 'suffix']);

/** Checked settings, or why not. Fields from a newer version stay (shared/keep.ts) unless `keep` is false. */
export function validateJsonConfig(input: unknown, keep = true): { config: JsonWidgetConfig } | { error: string } {
  const c = input as Partial<JsonWidgetConfig> | null;
  if (!c || typeof c !== 'object') return { error: 'Expected an object' };
  const url = str(c.url, 500);
  if (!url || !/^https?:\/\/[^\s]+$/i.test(url.replace(SETUP_BASE, 'http://saved'))) return { error: 'URL must start with http:// or https://' };
  // An integration's saved address may only start the URL.
  for (const m of url.replace(SETUP_BASE, '').matchAll(SETUP_REF)) if (m[1].endsWith('_URL')) return { error: `\${setup:${m[1]}} can only start the address` };
  for (const m of url.matchAll(ENV_REF)) if (!m[1].startsWith('WIDGET_')) return { error: `Only WIDGET_* variables can be used, not ${m[1]}` };
  if (badRef(url)) return { error: `Unknown reference \${${badRef(url)}:...}` };
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((c.headers as Record<string, unknown>) ?? {}).slice(0, 10)) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(k) || typeof v !== 'string' || v.length > 1000) return { error: `Bad header ${k}` };
    for (const m of v.matchAll(ENV_REF)) if (!m[1].startsWith('WIDGET_')) return { error: `Only WIDGET_* variables can be used, not ${m[1]}` };
    if (badRef(v)) return { error: `Unknown reference \${${badRef(v)}:...}` };
    headers[k] = v;
  }
  const fields: JsonField[] = [];
  for (const f of (Array.isArray(c.fields) ? c.fields : []).slice(0, 4) as Partial<JsonField>[]) {
    const label = str(f?.label, 40);
    const path = str(f?.path, 200);
    if (!label || !path) return { error: 'Each value needs a label and a path' };
    const format = FORMATS.includes(f.format as FieldFormat) ? (f.format as FieldFormat) : 'number';
    fields.push({ ...(keep ? unknownFields(f, FIELD_KEYS) : {}), label, path, format, warn: num(f.warn), crit: num(f.crit), scale: num(f.scale), suffix: str(f.suffix, 12) });
  }
  if (!fields.length) return { error: 'Add at least one value to show' };
  const interval = Math.min(Math.max(num(c.interval) ?? 60, 15), 86_400);
  const title = str(c.title, 60)?.trim() || 'API';
  const href = str(c.href, 500);
  const lg = (c as { login?: { kind?: unknown; secret?: unknown } }).login;
  let login: JsonWidgetConfig['login'];
  if (lg != null) {
    if (lg.kind !== 'pihole6' || typeof lg.secret !== 'string' || !/^[A-Z0-9_]{1,40}$/.test(lg.secret)) return { error: 'Bad sign-in settings' };
    login = { kind: 'pihole6', secret: lg.secret };
  }
  return { config: { ...(keep ? unknownFields(c, CONFIG_KEYS) : {}), title, url, headers, interval, fields, href: href && /^https?:\/\//.test(href) ? href : undefined, ...(login ? { login } : {}) } };
}

/** Read a dot path such as "data.items[0].count" out of parsed JSON. */
export function readPath(data: unknown, path: string): unknown {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur: unknown = data;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

export type Tone = 'ok' | 'warn' | 'crit';

export function toneFor(f: JsonField, value: unknown): Tone {
  const n = typeof value === 'number' ? value * (f.scale ?? 1) : NaN;
  if (Number.isNaN(n) || (f.warn == null && f.crit == null)) return 'ok';
  const higherWorse = f.crit != null && f.warn != null ? f.crit >= f.warn : true;
  const past = (t?: number) => t != null && (higherWorse ? n >= t : n <= t);
  return past(f.crit) ? 'crit' : past(f.warn) ? 'warn' : 'ok';
}
