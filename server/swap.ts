// Puts a restored data folder in place of the one that was there. It runs at
// the start, before the database is opened (server/index.ts imports it first),
// because an open database can't be swapped under a running server.
//
// The restore wrote everything into a folder beside the live files and left a
// plan (restore/plan.json). Before anything moves, that folder has to be, byte
// for byte, what was checked: a damaged one is left out and the data that was
// here stays. Then the plan says `moving`, and each file or folder goes with one
// rename, the old one into before-restore-<id> and the new one into place. What
// is where says how far it got, so a start that was cut off carries on.
//
// The plan says `trying` until the server listens. A start that finds it
// still trying means the last one never got that far: everything goes back
// first, and Settings says so.

import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';

/**
 * What a restore replaces, in the order it moves. The two files that belong to
 * an open database go before it: from then on, any that show up are the new
 * one's.
 */
export const LIVE = ['patchboard.db-wal', 'patchboard.db-shm', 'patchboard.db', 'secret.key', 'icons', 'app-icon', 'pictures'] as const;

export interface Plan {
  id: string;
  step: 'ready' | 'moving' | 'trying' | 'undoing';
  /** The folder in the data folder that holds what comes in. */
  from: string;
  /** What that folder held when it was checked (fingerprint). */
  holds: string;
  /** What it brings. Anything else in LIVE is moved out and not replaced. */
  brings: string[];
  /** What was live before anything moved, so a file that never left is told from one that came in. */
  had?: string[];
  /** A backup, or what was here before one. */
  kind: 'backup' | 'before';
  /** When the backup was made. */
  made?: string;
  who: string;
  /** Nobody had to sign in to what this replaces. */
  signInOff?: true;
}

export interface LastRestore {
  ok: boolean;
  kind: Plan['kind'];
  at: number;
  made?: string;
  who: string;
  /** Never put in place because it was damaged by then, or put back because the files couldn't be moved or the server didn't start. */
  why?: 'damaged' | 'move' | 'start';
}

const root = () => config.dataDir;
export const WORK = 'restore';
const BEFORE = 'before-restore-';
const planFile = () => join(root(), WORK, 'plan.json');
const lastFile = () => join(root(), WORK, 'last.json');

/** Tidying up. It never takes the place of what went wrong before it, nor stops what went right: only the log hears of it. */
export function clean(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (e) {
    cleanFailed(e);
  }
}
export const cleanFailed = (e: unknown): void => console.error("restore: something a backup left behind couldn't be removed yet:", (e as NodeJS.ErrnoException).code ?? 'unknown error');

/** Written aside, on disk, then renamed: there is never half a plan. */
export function writeWhole(file: string, text: string): void {
  const tmp = `${file}.new`;
  try {
    const fd = openSync(tmp, 'w', 0o600);
    try {
      writeSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (e) {
    clean(tmp);
    throw e;
  }
  syncDir(join(file, '..'));
}

/** Every name in a folder and every byte under it, as one short text. Empty when it can't all be read. */
export function fingerprint(dir: string): string {
  const hash = createHash('sha256');
  const buf = Buffer.allocUnsafe(1024 * 1024);
  const walk = (at: string) => {
    for (const f of readdirSync(join(dir, at), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = `${at}${f.name}`;
      if (f.isDirectory()) {
        hash.update(`${path}/\n`);
        walk(`${path}/`);
        continue;
      }
      const file = createHash('sha256');
      const fd = openSync(join(dir, path), 'r');
      try {
        for (let n; (n = readSync(fd, buf)) > 0; ) file.update(buf.subarray(0, n));
      } finally {
        closeSync(fd);
      }
      hash.update(`${path} ${file.digest('hex')}\n`);
    }
  };
  try {
    walk('');
  } catch {
    return '';
  }
  return hash.digest('hex');
}

export function syncDir(dir: string): void {
  try {
    const fd = openSync(dir, 'r');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // Windows can't open a folder to sync it.
  }
}

const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
};

export const readPlan = (): Plan | null => readJson<Plan>(planFile());
export const lastRestore = (): LastRestore | null => readJson<LastRestore>(lastFile());

export function writePlan(plan: Plan): void {
  mkdirSync(join(root(), WORK), { recursive: true, mode: 0o700 });
  writeWhole(planFile(), JSON.stringify(plan));
}

/** The folders that hold what a restore replaced, newest first. */
export const beforeFolders = (): string[] => {
  try {
    return readdirSync(root()).filter((f) => new RegExp(`^${BEFORE}[a-z0-9]{1,40}$`).test(f)).sort().reverse();
  } catch {
    return [];
  }
};

/** In a kept folder: what it holds asked nobody to sign in. */
const OPEN = 'sign-in-was-off';
export const signInWasOff = (folder: string): boolean => existsSync(join(root(), folder, OPEN));

/** Live since before the restore: it was there, and never moved aside. */
const neverLeft = (plan: Plan, name: string): boolean => !!plan.had?.includes(name) && existsSync(join(root(), name)) && !existsSync(join(root(), BEFORE + plan.id, name));

/** Move the new files in. `step` runs before each rename; tests make it throw, as a power cut would. */
export function moveIn(plan: Plan, step: (what: string) => void = () => {}): void {
  const before = join(root(), BEFORE + plan.id);
  mkdirSync(before, { recursive: true, mode: 0o700 });
  if (plan.signInOff) writeFileSync(join(before, OPEN), '');
  for (const name of LIVE) {
    const [live, old, next] = [join(root(), name), join(before, name), join(root(), plan.from, name)];
    const brings = plan.brings.includes(name);
    // Brought, and no longer waiting: it's in place already. If the old one is there instead, or nothing is, it was lost while a start was cut off.
    if (brings && !existsSync(next)) {
      if (!existsSync(live) || neverLeft(plan, name)) throw Object.assign(new Error(`${name} is missing`), { code: 'ENOENT' });
      continue;
    }
    if (existsSync(live) && !existsSync(old)) {
      step(`out ${name}`);
      renameSync(live, old);
    }
    if (brings) {
      step(`in ${name}`);
      renameSync(next, live);
    }
  }
  syncDir(before);
  syncDir(root());
}

/** Put everything back as it was. Safe to run again after being cut off. */
export function moveBack(plan: Plan, step: (what: string) => void = () => {}): void {
  const before = join(root(), BEFORE + plan.id);
  const next = (name: string) => join(root(), plan.from, name);
  const beside: string[] = ['patchboard.db-wal', 'patchboard.db-shm'];
  // While the new database is in place, these two are its own (LIVE says why), and go with it.
  if (!existsSync(next('patchboard.db'))) {
    for (const name of beside) {
      if (!existsSync(join(root(), name)) || neverLeft(plan, name)) continue;
      step(`out ${name}`);
      if (plan.brings.includes(name)) renameSync(join(root(), name), next(name));
      else rmSync(join(root(), name), { force: true });
    }
  }
  for (const name of [...LIVE].reverse()) {
    const [live, old] = [join(root(), name), join(before, name)];
    if (plan.brings.includes(name) && !beside.includes(name) && !existsSync(next(name)) && existsSync(live) && !neverLeft(plan, name)) {
      step(`out ${name}`);
      renameSync(live, next(name));
    }
    if (existsSync(old)) {
      step(`back ${name}`);
      // Made by the start that failed.
      rmSync(live, { recursive: true, force: true });
      renameSync(old, live);
    }
  }
  syncDir(root());
  clean(before);
}

/** Empty the work folder of all but what a restore under way still needs. */
export function tidyWork(): void {
  const dir = join(root(), WORK);
  if (!existsSync(dir)) return;
  const plan = readPlan();
  for (const f of readdirSync(dir)) {
    if (f === 'last.json' || f.startsWith('plan.json') || plan?.from === `${WORK}/${f}`) continue;
    clean(join(dir, f));
  }
}

/** The end of a restore. Once the plan is gone nothing moves again, so the note for Settings and the tidying up can't stop that. */
const done = (plan: Plan, last: Pick<LastRestore, 'ok' | 'why'>): void => {
  try {
    writeWhole(lastFile(), JSON.stringify({ ...last, kind: plan.kind, at: Date.now(), ...(plan.made ? { made: plan.made } : {}), who: plan.who } satisfies LastRestore));
  } catch (e) {
    console.error(`restore: what became of it couldn't be noted for Settings (${codeOf(e)})`);
  }
  rmSync(planFile(), { force: true });
  // What was here before stays where it was. An opened backup doesn't.
  if (plan.kind === 'backup') clean(join(root(), plan.from));
};

const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? 'unknown error';

/** True when this start put a restored folder in place. */
let swapped = false;
export const justRestored = (): boolean => swapped;

/** At the start, before anything opens the database. */
export function finishRestore(): void {
  if (!existsSync(planFile())) return;
  let plan = readPlan();
  if (!plan) {
    console.error('restore: restore/plan.json in the data folder is damaged, so it was left out; nothing was moved');
    renameSync(planFile(), `${planFile()}.damaged`);
    return;
  }
  const undo = (plan: Plan, why: LastRestore['why']) => {
    // On a full disk this can't be written, and going back only takes renames. Cut off now, the next start still ends with all of one or all of the other.
    try {
      writePlan({ ...plan, step: 'undoing' });
    } catch (e) {
      console.error(`restore: the plan couldn't be written (${codeOf(e)}), going back all the same`);
    }
    moveBack(plan);
    done(plan, { ok: false, why });
  };
  if (plan.step === 'trying') {
    console.error('restore: Patchboard stopped before it was up on the restored data, so what was here before is back');
    return undo(plan, 'start');
  }
  if (plan.step === 'undoing') return undo(plan, 'start');
  if (plan.step === 'ready') {
    // Nothing has moved yet, so giving up here changes nothing.
    if (!plan.holds || fingerprint(join(root(), plan.from)) !== plan.holds) {
      console.error('restore: the files to restore are damaged or missing, so nothing was moved and what was here stays');
      return done(plan, { ok: false, why: 'damaged' });
    }
    try {
      plan = { ...plan, step: 'moving', had: LIVE.filter((name) => existsSync(join(root(), name))) };
      writePlan(plan);
    } catch (e) {
      console.error(`restore: the plan couldn't be written (${codeOf(e)}), so nothing was moved and what was here stays`);
      return done(plan, { ok: false, why: 'move' });
    }
  }
  try {
    moveIn(plan);
    writePlan({ ...plan, step: 'trying' });
  } catch (e) {
    console.error(`restore: the files couldn't be moved (${codeOf(e)}), so what was here before is back`);
    return undo(plan, 'move');
  }
  swapped = true;
  console.log(plan.kind === 'backup' ? `restore: the backup made ${plan.made} is in place; what was here before is in ${BEFORE}${plan.id}` : 'restore: what was here before the last restore is back in place');
}

/** The server listens on the restored data: it stays. Returns what was restored, once. */
export function confirmRestore(): Plan | null {
  if (!swapped) return null;
  const plan = readPlan();
  if (plan?.step !== 'trying') return null;
  done(plan, { ok: true });
  // Only what this restore replaced is kept: one older copy, with its key, is enough to look after.
  for (const f of beforeFolders()) if (f !== BEFORE + plan.id) clean(join(root(), f));
  return plan;
}

if (!config.demo) finishRestore();
