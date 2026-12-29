// Keys pasted in the UI (an app's API key for its live number, a token for an
// API numbers widget). Write-only from the browser's side: the API lists
// names and when each was set, never values. Values are resolved only when
// the server makes a request, and never appear in a response or an error.
//
// Sealed with AES-256-GCM before they reach SQLite (server/vault.ts), with the
// key kept apart from the database. Keys saved before encryption existed, or
// sealed with an earlier key, are sealed again at the next start
// (server/reseal.ts) and whenever the store is written.

import { kvGet, kvSet } from './db.ts';
import { seal, sealingHeld, unsealOr } from './vault.ts';

const KEY = 'secrets';
export const SECRET_NAME = /^[A-Z0-9_]{1,40}$/;

type Store = Record<string, { value: string; at: number }>;

const read = (): Store => kvGet<Store>(KEY) ?? {};

export function getSecret(name: string): string | undefined {
  const v = read()[name]?.value;
  // A key no secret opens counts as unset: the request goes out without it.
  return v === undefined ? undefined : unsealOr(v)?.value;
}

export function listSecrets(): { name: string; at: number }[] {
  return Object.entries(read())
    .map(([name, s]) => ({ name, at: s.at }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function setSecret(name: string, value: string): void {
  const s = read();
  s[name] = { value: seal(value), at: Date.now() };
  // A new value may be for another server: it binds again on first use.
  forgetOrigin(`secret:${name}`);
  // Everything else is sealed again with the current key; one no key opens stays as it was.
  // While sealing is held (server/vault.ts) the others stay exactly as they are.
  if (!sealingHeld()) for (const k of Object.keys(s)) {
    if (k === name) continue;
    const r = unsealOr(s[k].value);
    if (r) s[k].value = seal(r.value);
  }
  kvSet(KEY, s);
}

/** Saved keys as stored, sealed or not, for deciding which key they need. */
export const storedSecretValues = (): string[] =>
  Object.values(read())
    .map((v) => v?.value)
    .filter((v): v is string => typeof v === 'string');

/** Names of saved keys no key opens. Reads only. */
export function unreadableSecrets(): string[] {
  return Object.entries(read())
    .filter(([, v]) => typeof v?.value !== 'string' || !unsealOr(v.value))
    .map(([k]) => k)
    .sort();
}

/**
 * Seal again the keys that want it, in one write of the whole store. Keys no
 * key opens are kept as they are; their names are returned, never values.
 */
export function resealSecrets(): { sealed: number; unreadable: string[] } {
  const s = read();
  let sealed = 0;
  const unreadable: string[] = [];
  for (const [k, v] of Object.entries(s)) {
    const r = typeof v?.value === 'string' ? unsealOr(v.value) : null;
    if (!r) unreadable.push(k);
    else if (r.stale) {
      s[k] = { ...v, value: seal(r.value) };
      sealed++;
    }
  }
  if (sealed) kvSet(KEY, s);
  return { sealed, unreadable: unreadable.sort() };
}

export function deleteSecret(name: string): boolean {
  const s = read();
  if (!(name in s)) return false;
  delete s[name];
  kvSet(KEY, s);
  forgetOrigin(`secret:${name}`);
  return true;
}

// Each key, and each WIDGET_ environment value a widget names, goes only to
// the server it was first sent to. Without this, anyone who could edit a
// board could point a widget at a server of their own with ${secret:NAME}
// in the address and read the key off the request.
const ORIGINS = 'key-origins';

/** Where a key may go: its server, bound on first use. Throws for anywhere else. */
export function checkOrigin(ref: string, origin: string): void {
  const all = kvGet<Record<string, string>>(ORIGINS) ?? {};
  if (!all[ref]) {
    all[ref] = origin;
    kvSet(ORIGINS, all);
    return;
  }
  if (all[ref] !== origin) throw new Error(`${ref.replace(/^\w+:/, '')} is only sent to ${all[ref]}. Save the key again to use it with another server.`);
}

function forgetOrigin(ref: string): void {
  const all = kvGet<Record<string, string>>(ORIGINS) ?? {};
  if (!(ref in all)) return;
  delete all[ref];
  kvSet(ORIGINS, all);
}
