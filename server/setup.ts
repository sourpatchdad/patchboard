// Integration settings saved from the UI. Every value is sealed with
// AES-256-GCM before it reaches SQLite (server/vault.ts). The browser can
// write a secret but never read one back. Environment variables win over
// anything saved here.

import { INTEGRATIONS, type Integration } from '../shared/integrations.ts';
import { fieldHint, fieldKind, fieldLabel, fieldsOf, type SetupIntegration, UI_SETUP, CHOICES, THRESHOLDS, type ThresholdState } from '../shared/setup.ts';
import { authLocked, envHas, envValue, setSavedSettings } from './config.ts';
import { kvGet, kvSet } from './db.ts';
import { seal, sealingHeld, unsealOr } from './vault.ts';

const KV = 'integration-settings';
type Stored = Record<string, { value: string; at: number }>;

/**
 * Saved values no key could open on the last read, still sealed. They stay
 * in the store as they are, so putting the right key back brings them
 * back; only setting one again, clearing it, or replaceLostSignIn changes
 * them. Nothing drops them on its way to saving something else.
 */
let lost: Stored = {};

/**
 * Saved values, unsealed. Reading never writes: one no key can open is left
 * out with a warning, and one that wants sealing again (plain, or opened
 * only with the old secret.key) waits for resealSettings.
 */
function read(): Stored {
  return readAll().out;
}

/** Readable values as they are stored, for a save while sealing is held. */
let asStored: Stored = {};

function readAll(quiet = false): { out: Stored; stale: boolean } {
  const out: Stored = {};
  let stale = false;
  const now: Stored = {};
  const stored: Stored = {};
  for (const [k, v] of Object.entries(kvGet<Stored>(KV) ?? {})) {
    const r = unsealOr(v.value);
    if (!r) {
      if (!quiet) console.warn(`settings: ${k} can't be read with this secret key; set it again in Settings`);
      now[k] = v;
      continue;
    }
    if (r.stale) stale = true;
    out[k] = { ...v, value: r.value };
    stored[k] = v;
  }
  lost = now;
  asStored = stored;
  return { out, stale };
}

/** Saved settings as stored, sealed or not, for deciding which key they need. */
export const storedSettingValues = (): string[] =>
  Object.values(kvGet<Stored>(KV) ?? {})
    .map((v) => v?.value)
    .filter((v): v is string => typeof v === 'string');

/** Names of saved settings no key opens. Reads only, and says nothing. */
export function unreadableSettings(): string[] {
  readAll(true);
  return Object.keys(lost).sort();
}

/**
 * Seal again what wants it, once sign-in is known to be sound (index.ts).
 * One write of the whole store, so a stop part way leaves the old store or
 * the new one, never a mix; values no key opens are kept as they are.
 * Returns whether anything was written.
 */
export function resealSettings(): boolean {
  const { out, stale } = readAll();
  if (!stale) return false;
  write(out);
  return true;
}

/**
 * Sign-in turned on in Settings that this secret key can't read: the
 * database came back without the secret.key it was sealed with. Read as
 * missing, it would start with no sign-in at all, so the server refuses to
 * start instead (index.ts), unless the environment decides sign-in.
 */
export const signInLost = (): boolean => 'AUTH' in lost || 'PATCHBOARD_PASSWORD_HASH' in lost;

export function signInUnreadable(locked = authLocked()): string | null {
  if (locked || !signInLost()) return null;
  return "sign-in was turned on in Settings, but this secret key can't read it, so Patchboard won't start without sign-in. Put back the secret.key that was in the data folder with this patchboard.db, or set PATCHBOARD_SECRET_KEY to the key it was saved with. To sign in without it, set PATCHBOARD_PASSWORD; docs/BACKUP.md says how to replace the lost sign-in for good.";
}

/**
 * The deliberate way past a key that is gone for good: the unreadable
 * sign-in becomes this password sign-in, sealed with the key in use, in one
 * write. Every other unreadable value stays as it is.
 */
export function replaceLostSignIn(passwordHash: string, hookToken: string): void {
  saveValues({ AUTH: 'password', PATCHBOARD_PASSWORD_HASH: passwordHash, ...('HOOK_TOKEN' in lost ? { HOOK_TOKEN: hookToken } : {}) });
}

/** Save these values, sealed. Unreadable ones not set here are kept, unless named in `drop`. */
function write(s: Stored, drop: string[] = []): void {
  const kept = Object.entries(lost).filter(([k]) => !(k in s) && !drop.includes(k));
  // While sealing is held (server/vault.ts), a value this save leaves alone stays exactly as it was stored.
  const sealed = (k: string, value: string): string => {
    const was = asStored[k]?.value;
    return sealingHeld() && was !== undefined && unsealOr(was)?.value === value ? was : seal(value);
  };
  kvSet(KV, Object.fromEntries([...kept, ...Object.entries(s).map(([k, v]) => [k, { ...v, value: sealed(k, v.value) }] as const)]));
}

/** Apply what's saved to the live configuration. Call at startup and after each change. It only reads. */
export function loadSavedSettings(): void {
  setSavedSettings(Object.fromEntries(Object.entries(read()).map(([k, v]) => [k, v.value])));
}

export function setupIntegration(id: string): Integration | undefined {
  return UI_SETUP.has(id) ? INTEGRATIONS.find((i) => i.id === id) : undefined;
}

/** Every integration you can set up here, with each field's state. */
export function describeSetup(): SetupIntegration[] {
  const stored = read();
  return INTEGRATIONS.filter((i) => UI_SETUP.has(i.id)).map((i) => ({
    id: i.id,
    fromUi: fieldsOf(i).some((n) => n in stored && !envHas(n)),
    fields: fieldsOf(i).map((name) => {
      const kind = fieldKind(name);
      const locked = envHas(name);
      const value = stored[name]?.value;
      return {
        name,
        label: fieldLabel(name),
        kind,
        required: i.env.includes(name),
        locked,
        // Locked, and Patchboard has the same value: the .env line can go.
        ...(locked && value !== undefined && value === envValue(name) ? { savedToo: true } : {}),
        set: locked || value !== undefined,
        ...(kind !== 'secret' && !locked && value !== undefined ? { value } : {}),
        ...(fieldHint(name) ? { hint: fieldHint(name) } : {}),
      };
    }),
  }));
}

/**
 * Check what the browser sent. A string sets a field, null clears it, and an
 * empty string on a secret keeps the saved one (the form never shows it).
 */
export function checkValues(i: Integration, input: unknown): { values: Record<string, string | null> } | { error: string } {
  if (!input || typeof input !== 'object') return { error: 'Expected { values: {...} }' };
  const allowed = new Set(fieldsOf(i));
  const out: Record<string, string | null> = {};
  for (const [name, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!allowed.has(name)) return { error: `${name} isn't a setting of ${i.name}` };
    if (envHas(name)) return { error: `${name} is set in the environment, which wins. Change it there.` };
    if (raw === null) {
      out[name] = null;
      continue;
    }
    if (typeof raw !== 'string') return { error: `${fieldLabel(name)} must be text` };
    const v = raw.trim();
    if (v.length > 2048 || /[\u0000-\u001f]/.test(v)) return { error: `${fieldLabel(name)} is too long or has control characters` };
    if (!v && fieldKind(name) === 'secret') continue;
    if (v && fieldKind(name) === 'url' && !/^(https?|wss?):\/\/[^\s/]+/i.test(v)) return { error: `${fieldLabel(name)} must start with http:// or https://` };
    if (v && fieldKind(name) === 'urls') {
      const bad = v.split(',').map((u) => u.trim()).filter(Boolean).find((u) => !/^https?:\/\/[^\s/]+/i.test(u));
      if (bad) return { error: `${bad.slice(0, 60)} must start with http:// or https://` };
    }
    if (v && name === 'DISCORD_WEBHOOK' && !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(v)) {
      return { error: "That isn't a Discord webhook address. In the channel's settings: Integrations, Webhooks, Copy Webhook URL." };
    }
    if (v && fieldKind(name) === 'flag' && v !== '1' && v !== '0') return { error: `${fieldLabel(name)} is on (1) or off (0)` };
    if (v && fieldKind(name) === 'choice' && !CHOICES[name]!.some(([c]) => c === v)) return { error: `${fieldLabel(name)} is one of: ${CHOICES[name].map(([c]) => c).join(', ')}` };
    out[name] = v || null;
  }
  // A saved key goes only to the address it was saved with. Point the
  // integration somewhere new and its keys must come along again, or anyone
  // who reached Settings could send them to a server of their own.
  const saved = read();
  const place = (n: string) => fieldKind(n) === 'url' || fieldKind(n) === 'urls' || /_(HOST|URL|URLS)$/.test(n);
  const moved = Object.keys(out).some((n) => place(n) && (out[n] ?? '') !== (saved[n]?.value ?? ''));
  if (moved) {
    for (const s of fieldsOf(i).filter((n) => fieldKind(n) === 'secret')) {
      if (envHas(s)) return { error: `${fieldLabel(s)} comes from the environment, so change the address there too.` };
      if (!(s in out) && saved[s]) return { error: `Enter the ${fieldLabel(s).toLowerCase()} again: a saved key only goes to the address it was saved with.` };
    }
  }
  return { values: out };
}

/** Saved values merged with candidates, as config sees them. Secrets left blank keep their saved value. */
export function candidate(values: Record<string, string | null>): Record<string, string> {
  const merged: Record<string, string> = Object.fromEntries(Object.entries(read()).map(([k, v]) => [k, v.value]));
  for (const [k, v] of Object.entries(values)) {
    if (v === null) delete merged[k];
    else merged[k] = v;
  }
  return merged;
}

/** Fields still missing once these values are in. */
export function missing(i: Integration, values: Record<string, string | null>): string[] {
  const merged = candidate(values);
  return i.env.filter((n) => !envHas(n) && !merged[n]);
}

export function saveValues(values: Record<string, string | null>): void {
  const s = read();
  const at = Date.now();
  for (const [k, v] of Object.entries(values)) {
    if (v === null) delete s[k];
    else s[k] = { value: v, at };
  }
  write(s, Object.keys(values).filter((k) => values[k] === null));
  loadSavedSettings();
}

/**
 * Copy every integration value set in the environment into the encrypted
 * store, so the .env lines can go. Values move server side only; nothing
 * reaches a browser. Returns the variable names copied.
 */
export function adoptEnvironment(): string[] {
  const s = read();
  const at = Date.now();
  const copied: string[] = [];
  for (const i of INTEGRATIONS.filter((x) => UI_SETUP.has(x.id))) {
    for (const n of fieldsOf(i)) {
      const v = envValue(n);
      if (v === undefined || s[n]?.value === v) continue;
      s[n] = { value: v, at };
      copied.push(n);
    }
  }
  if (copied.length) write(s);
  loadSavedSettings();
  return copied;
}

/** Each threshold with the value in effect. */
export function describeThresholds(): ThresholdState[] {
  const stored = read();
  return THRESHOLDS.map((t) => {
    const locked = envHas(t.name);
    const saved = stored[t.name]?.value;
    return { name: t.name, value: (locked ? envValue(t.name) : saved) ?? t.default, locked, saved: !locked && saved !== undefined };
  });
}

/** Check and save thresholds. An empty value goes back to the default. */
export function saveThresholds(input: unknown): { error: string } | { ok: true } {
  const v = checkThresholds(input);
  if ('error' in v) return v;
  saveValues(v.values);
  return { ok: true };
}

/** Thresholds as a setup file carries them: only the ones changed from their default. */
export function savedThresholds(): Record<string, string> {
  return Object.fromEntries(describeThresholds().filter((t) => t.saved).map((t) => [t.name, t.value]));
}

/** Check thresholds without saving: the values to save, or what's wrong. */
export function checkThresholds(input: unknown): { error: string } | { values: Record<string, string | null> } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Expected a map of settings' };
  const values: Record<string, string | null> = {};
  for (const [name, raw] of Object.entries(input as Record<string, unknown>)) {
    const t = THRESHOLDS.find((x) => x.name === name);
    if (!t) return { error: `${name} isn't an alert setting` };
    if (envHas(name)) return { error: `${t.label} is set in the environment, which wins. Change it there.` };
    const v = typeof raw === 'string' ? raw.trim() : raw == null ? '' : String(raw);
    if (!v || v === t.default) {
      values[name] = null;
      continue;
    }
    if (t.kind === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n) || (t.min != null && n < t.min) || (t.max != null && n > t.max)) return { error: `${t.label} must be between ${t.min} and ${t.max}` };
      values[name] = String(n);
    } else if (t.kind === 'pairs') {
      const parts = v.split(',').map((p) => p.trim()).filter(Boolean);
      const ok = parts.length <= 100 && parts.every((p) => /^[^=]{1,100}?\s*=\s*\d{1,3}$/.test(p) && Number(p.split('=').pop()) <= 365);
      if (!ok) return { error: `${t.label}: write each one as name=days, comma-separated, e.g. Laptop=7. Days run 0 to 365.` };
      values[name] = parts.map((p) => p.split('=').map((x) => x.trim()).join('=')).join(', ');
    } else {
      const list = v.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
      if (list.length > 50 || !list.every((d) => /^[a-z0-9.-]{1,253}$/.test(d))) return { error: 'Domains are names like example.com, comma-separated' };
      values[name] = list.join(',');
    }
  }
  const merged = { ...Object.fromEntries(describeThresholds().map((t) => [t.name, t.value])), ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v ?? THRESHOLDS.find((t) => t.name === k)!.default])) };
  if (Number(merged.POOL_CRIT_PCT) <= Number(merged.POOL_WARN_PCT)) return { error: 'The storage alarm must be higher than the warning' };
  if (Number(merged.DISK_CRIT_C) <= Number(merged.DISK_WARN_C)) return { error: 'The hard drive alarm must be higher than the warning' };
  if (Number(merged.SSD_CRIT_C) <= Number(merged.SSD_WARN_C)) return { error: 'The SSD alarm must be higher than the warning' };
  return { values };
}

/** Forget everything saved for one integration. */
export function clearIntegration(i: Integration): void {
  const s = read();
  for (const n of fieldsOf(i)) delete s[n];
  write(s, fieldsOf(i));
  loadSavedSettings();
}
