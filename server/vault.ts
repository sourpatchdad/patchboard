// Encryption at rest for keys and passwords saved from the UI. Values are
// sealed with AES-256-GCM before they reach SQLite. The key lives apart from
// the database: PATCHBOARD_SECRET_KEY if you set one, otherwise a random key
// Patchboard writes once to DATA_DIR/secret.key (owner-only). A copy of
// patchboard.db on its own, in a backup or a bug report, reveals nothing.
//
// This guards the database file. Anyone who can read both files, or the
// process memory, can read the keys: the same protection your .env file
// has.
//
// Setting PATCHBOARD_SECRET_KEY later never moves saved values on its own.
// While the variable opens none of them and secret.key does, Patchboard keeps
// using secret.key, so a mistyped variable changes nothing and correcting it
// is enough. CHANGE_SECRET_KEY=1 for one start moves them to the variable
// (server/reseal.ts).
//
// secret.key is written only when something is sealed. Opening a value never
// creates one, so a start that stops at the sign-in check leaves the data
// folder as it found it.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';

const PREFIX = 'enc1:';
let key: Buffer | null = null;
let fileKey: Buffer | null | undefined;
// PATCHBOARD_SECRET_KEY is set but opens nothing saved: secret.key stays in use.
let fileKept = false;

const digest = (s: string) => createHash('sha256').update(s).digest();

/** The generated key in DATA_DIR, if there is one. Never created here. */
function existingFileKey(): Buffer | null {
  if (fileKey === undefined) {
    const file = join(config.dataDir, 'secret.key');
    const text = existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
    if (text === '') console.warn('vault: secret.key is empty, so it protects nothing; put back the key file from a backup, or set PATCHBOARD_SECRET_KEY');
    fileKey = text === null ? null : digest(text);
  }
  return fileKey;
}

/** The key in use, if there is one yet: PATCHBOARD_SECRET_KEY, else secret.key. */
function currentKey(): Buffer | null {
  if (key) return key;
  const fromEnv = fileKept ? undefined : process.env.PATCHBOARD_SECRET_KEY?.trim();
  if (fromEnv) {
    key = digest(fromEnv);
    return key;
  }
  key = existingFileKey();
  if (key) {
    try {
      chmodSync(join(config.dataDir, 'secret.key'), 0o600);
    } catch {
      // Windows and some mounts ignore modes; the file is still apart from the database.
    }
  }
  return key;
}

/**
 * Write a new secret.key so it is on disk before anything sealed with it is:
 * the database commits durably, so a key still in a write cache when the
 * power goes would leave values no key opens. Never replaces a key file.
 */
function writeKeyFile(file: string): void {
  const tmp = `${file}.new`;
  // Never reuse what a stopped start left there: a new file, owner-only.
  rmSync(tmp, { force: true });
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try {
      fchmodSync(fd, 0o600);
    } catch {
      // Windows and some mounts ignore modes.
    }
    writeSync(fd, randomBytes(32).toString('base64'));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (existsSync(file)) {
    unlinkSync(tmp);
    return;
  }
  renameSync(tmp, file);
  try {
    const dir = openSync(config.dataDir, 'r');
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  } catch {
    // Windows can't open a folder to sync it; the rename is still in place.
  }
}

/** The key to seal with, writing secret.key first if there is none. */
function vaultKey(): Buffer {
  const k = currentKey();
  if (k) return k;
  const file = join(config.dataDir, 'secret.key');
  if (!existsSync(file)) {
    mkdirSync(config.dataDir, { recursive: true });
    writeKeyFile(file);
  }
  fileKey = undefined;
  key = existingFileKey()!;
  return key;
}

function open(stored: string, k: Buffer): string {
  const [iv, tag, body] = stored.slice(PREFIX.length).split('.').map((s) => Buffer.from(s, 'base64'));
  const d = createDecipheriv('aes-256-gcm', k, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

export const seal = (plain: string): string => sealWith(plain, vaultKey());

/** For a backup, whose values are sealed with a key of its own (server/backup.ts). */
export const keyOf = (text: string): Buffer => digest(text.trim());

/** PATCHBOARD_SECRET_KEY as a key, when it is the one in use here. */
export const variableKey = (): Buffer | null => {
  const text = fileKept ? undefined : process.env.PATCHBOARD_SECRET_KEY?.trim();
  return text ? digest(text) : null;
};

/** Opens a sealed value with this key, or says null. */
export function openWith(stored: string, k: Buffer): string | null {
  try {
    return open(stored, k);
  } catch {
    return null;
  }
}

export function sealWith(plain: string, k: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return PREFIX + [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}

/**
 * Open a stored value. Plain values from before encryption pass through.
 * `stale` means it opened only with the old secret.key and wants sealing
 * again; null means no key opens it.
 */
export function unsealOr(stored: string): { value: string; stale: boolean } | null {
  if (!stored.startsWith(PREFIX)) return { value: stored, stale: true };
  const k = currentKey();
  // No key at all: secret.key is missing and none is set. Nothing sealed opens.
  if (!k) return null;
  try {
    return { value: open(stored, k), stale: false };
  } catch {
    const old = existingFileKey();
    if (old && !old.equals(k)) {
      try {
        return { value: open(stored, old), stale: true };
      } catch {
        // falls through
      }
    }
    return null;
  }
}

export function unseal(stored: string): string {
  const r = unsealOr(stored);
  if (!r) throw new Error('No key opens this value');
  return r.value;
}

/** Whether a stored value is sealed, as opposed to plain from before encryption. */
export const isSealed = (stored: string): boolean => stored.startsWith(PREFIX);

/** Which key opens a stored value: none needed, the key in use, only the older secret.key, or none. */
export function openedBy(stored: string): 'plain' | 'current' | 'old' | null {
  if (!isSealed(stored)) return 'plain';
  const k = currentKey();
  if (!k) return null;
  try {
    open(stored, k);
    return 'current';
  } catch {
    // try the older key
  }
  const old = existingFileKey();
  if (old && !old.equals(k)) {
    try {
      open(stored, old);
      return 'old';
    } catch {
      // falls through
    }
  }
  return null;
}

/** Keep sealing and opening with secret.key, though PATCHBOARD_SECRET_KEY is set (server/reseal.ts). */
export function keepKeyFile(): void {
  fileKept = true;
  key = null;
}

export const keyFileKept = (): boolean => fileKept;

let held = false;

/**
 * Some saved value is sealed with a key Patchboard doesn't have
 * (server/reseal.ts). Until it opens, nothing is sealed again on its own:
 * sealed now, a value would need a new secret.key, and the original key, put
 * back later, couldn't open it. A value someone saves on purpose is still
 * sealed.
 */
export function holdSealing(): void {
  held = true;
}

export const sealingHeld = (): boolean => held;

/** For tests: forget the cached keys. */
export function resetVaultForTests(): void {
  key = null;
  fileKey = undefined;
  held = false;
  fileKept = false;
}
