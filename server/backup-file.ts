// The full backup as a file: one list of files, compressed, then sealed with
// a key made from the person's passphrase. No archive format, because an
// archive can name a path, a link or an owner, and this can't: a name has to
// match one of the few below, and only those say where a file goes.
//
//   PATCHBOARD BACKUP\n
//   {"format":1,"app":"1.43.0","made":"...","salt":"...","check":"..."}\n
//   pieces of 64 KiB, each sealed with AES-256-GCM
//
// A piece's nonce is its number and whether it is the last, and the lines
// above go in as extra data, so a piece that was changed, moved, left out or
// added is refused, and so is a file that was cut short. Inside, one line
// lists every file with its size, and their bytes follow in that order.

import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { closeSync, createReadStream, openSync, readSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { createGunzip, createGzip } from 'node:zlib';

export const BACKUP_FORMAT = 1;
const MAGIC = 'PATCHBOARD BACKUP\n';
const PIECE = 64 * 1024;
const TAG = 16;
const MB = 1024 * 1024;
/** About a third of a second and 64 MB for each try. Fixed: a file can't ask for more. */
const SCRYPT = { N: 65_536, r: 8, p: 2, maxmem: 96 * MB };

/** The largest backup Patchboard takes, as sent and once unpacked. */
export const BACKUP_MAX = 1024 * MB;
export const UNPACKED_MAX = 2048 * MB;
const FILES_MAX = 20_000;
const LIST_MAX = 4 * MB;

/** Something wrong with the file, in words for the person who chose it. */
export class BackupError extends Error {
  status: 400 | 403 | 409 | 413 | 507;
  constructor(message: string, status: 400 | 403 | 409 | 413 | 507 = 400) {
    super(message);
    this.status = status;
  }
}

export const NOT_A_BACKUP = "That isn't a Patchboard backup.";
export const DAMAGED = "This backup is damaged or isn't whole, so nothing has changed. Try another copy of it.";

/** Every file a backup may hold: its exact name, and the most it may be. */
export const KINDS: { name: RegExp; max: number }[] = [
  { name: /^patchboard\.db$/, max: UNPACKED_MAX },
  { name: /^secret\.key$/, max: 1024 },
  { name: /^icons\/[a-f0-9]{16}\.(?:png|jpg|webp|svg|gif|ico)$/, max: 10 * MB },
  { name: /^app-icon\/(?:color|mono)-(?:64|180|192|512)\.png$/, max: 8 * MB },
  { name: /^pictures\/[a-f0-9]{32}\.(?:jpg|png|webp)$/, max: 5 * MB },
];

export interface BackupHeader {
  format: number;
  /** The version that made it. */
  app: string;
  made: string;
}

interface Opened extends BackupHeader {
  salt: Buffer;
  check: Buffer;
  /** The lines in the clear, as they are in the file. */
  raw: Buffer;
}

export interface BackupEntry {
  name: string;
  size: number;
}

/** A file to put in: from the disk, or already in memory. */
export type BackupSource = BackupEntry & ({ path: string } | { data: Buffer });

/** Two keys from one passphrase: one seals, one only says whether the passphrase is right. */
function keysFrom(passphrase: string, salt: Buffer): Promise<{ seal: Buffer; check: Buffer }> {
  return new Promise((resolve, reject) =>
    // The same letters typed on two keyboards can be written two ways.
    scrypt(passphrase.normalize('NFKC'), salt, 64, SCRYPT, (err, out) => (err ? reject(err) : resolve({ seal: out.subarray(0, 32), check: createHmac('sha256', out.subarray(32)).update('patchboard backup').digest() }))),
  );
}

const nonce = (n: number, last: boolean): Buffer => {
  const iv = Buffer.alloc(12);
  iv.writeUIntBE(n, 2, 6);
  iv[11] = last ? 1 : 0;
  return iv;
};

/** Seals what goes through it, a piece at a time. One piece is held back, since only the last says it's the last. */
class Sealer extends Transform {
  private left: Buffer = Buffer.alloc(0);
  private n = 0;
  private key: Buffer;
  private aad: Buffer;
  constructor(key: Buffer, aad: Buffer) {
    super();
    this.key = key;
    this.aad = aad;
  }
  private piece(plain: Buffer, last: boolean): void {
    const c = createCipheriv('aes-256-gcm', this.key, nonce(this.n++, last));
    c.setAAD(this.aad);
    this.push(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]));
  }
  override _transform(chunk: Buffer, _enc: BufferEncoding, done: TransformCallback): void {
    this.left = this.left.length ? Buffer.concat([this.left, chunk]) : chunk;
    while (this.left.length > PIECE) {
      this.piece(this.left.subarray(0, PIECE), false);
      this.left = this.left.subarray(PIECE);
    }
    done();
  }
  override _flush(done: TransformCallback): void {
    this.piece(this.left, true);
    done();
  }
}

async function* inside(files: BackupSource[], about: object): AsyncGenerator<Buffer> {
  yield Buffer.from(`${JSON.stringify({ ...about, files: files.map(({ name, size }) => ({ name, size })) })}\n`);
  for (const f of files) {
    let sent = 0;
    for await (const part of 'data' in f ? [f.data] : createReadStream(f.path, { highWaterMark: PIECE })) {
      sent += (part as Buffer).length;
      yield part as Buffer;
    }
    if (sent !== f.size) throw new Error(`${f.name} changed while it was read`);
  }
}

/**
 * The file, as a stream. `app` and the time are also in the clear, so a newer
 * one is refused before a passphrase is typed. `outside` names integrations
 * set in the environment: they aren't in it, so a new server is told what to
 * set there.
 */
export async function writeBackup(files: BackupSource[], passphrase: string, app: string, { made = new Date().toISOString(), outside = [] }: { made?: string; outside?: string[] } = {}): Promise<Readable> {
  const salt = randomBytes(16);
  const keys = await keysFrom(passphrase, salt);
  const about = { format: BACKUP_FORMAT, app, made };
  const raw = Buffer.from(`${MAGIC}${JSON.stringify({ ...about, salt: salt.toString('base64'), check: keys.check.toString('base64') })}\n`);
  const source = Readable.from(inside(files, { ...about, outside }), { objectMode: false });
  const zip = createGzip({ level: 6 });
  const sealer = new Sealer(keys.seal, raw);
  // The lines in the clear go ahead of the first piece.
  sealer.push(raw);
  // One failing ends all three, so a stream never waits on a file that couldn't be read.
  source.on('error', (e) => zip.destroy(e));
  zip.on('error', (e) => sealer.destroy(e));
  sealer.on('close', () => (zip.destroy(), source.destroy()));
  return source.pipe(zip).pipe(sealer);
}

/** The lines in the clear. Checked before anything is worked out from them. */
export function readHeader(path: string): Opened {
  const buf = Buffer.alloc(4096);
  const fd = openSync(path, 'r');
  let got: Buffer;
  try {
    got = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0));
  } finally {
    closeSync(fd);
  }
  if (!got.subarray(0, MAGIC.length).equals(Buffer.from(MAGIC))) throw new BackupError(NOT_A_BACKUP);
  const end = got.indexOf(10, MAGIC.length);
  if (end < 0) throw new BackupError(DAMAGED);
  let h: Record<string, unknown>;
  try {
    h = JSON.parse(got.toString('utf8', MAGIC.length, end)) as Record<string, unknown>;
  } catch {
    throw new BackupError(DAMAGED);
  }
  if (!h || typeof h !== 'object' || typeof h.format !== 'number' || typeof h.app !== 'string') throw new BackupError(DAMAGED);
  // Said before the rest is looked at: a newer format may keep it differently.
  if (h.format > BACKUP_FORMAT) throw new BackupError(newer(h.app));
  const salt = Buffer.from(typeof h.salt === 'string' ? h.salt : '', 'base64');
  const check = Buffer.from(typeof h.check === 'string' ? h.check : '', 'base64');
  if (h.format !== BACKUP_FORMAT || !/^[\w.+-]{1,60}$/.test(h.app) || typeof h.made !== 'string' || h.made.length > 40 || Number.isNaN(Date.parse(h.made)) || salt.length !== 16 || check.length !== 32) throw new BackupError(DAMAGED);
  return { format: h.format, app: h.app, made: h.made, salt, check, raw: Buffer.from(got.subarray(0, end + 1)) };
}

export const newer = (app: string): string => `This backup is from a newer Patchboard${/^\d[\w.+-]{0,40}$/.test(app) ? `, ${app.split('+')[0]}` : ''}. Update this one, then restore it.`;

async function* pieces(path: string, from: number, key: Buffer, aad: Buffer): AsyncGenerator<Buffer> {
  const size = statSync(path).size;
  const file = await open(path, 'r');
  try {
    let at = from;
    for (let n = 0; ; n++) {
      const want = Math.min(PIECE + TAG, size - at);
      if (want < TAG) throw new BackupError(DAMAGED);
      const buf = Buffer.alloc(want);
      let got = 0;
      while (got < want) {
        const { bytesRead } = await file.read(buf, got, want - got, at + got);
        if (!bytesRead) throw new BackupError(DAMAGED);
        got += bytesRead;
      }
      at += want;
      const last = at === size;
      const d = createDecipheriv('aes-256-gcm', key, nonce(n, last));
      d.setAAD(aad);
      d.setAuthTag(buf.subarray(want - TAG));
      let plain: Buffer;
      try {
        plain = Buffer.concat([d.update(buf.subarray(0, want - TAG)), d.final()]);
      } catch {
        throw new BackupError(DAMAGED);
      }
      yield plain;
      if (last) return;
    }
  } finally {
    await file.close();
  }
}

/** Takes a stream of chunks by the byte. */
class Taker {
  private it: AsyncIterator<Buffer>;
  private left: Buffer = Buffer.alloc(0);
  constructor(from: AsyncIterable<Buffer>) {
    this.it = from[Symbol.asyncIterator]();
  }
  /** Up to `max` bytes, or null at the end. */
  async some(max: number): Promise<Buffer | null> {
    while (!this.left.length) {
      const r = await this.it.next();
      if (r.done) return null;
      this.left = r.value;
    }
    const out = this.left.subarray(0, max);
    this.left = this.left.subarray(out.length);
    return out;
  }
  async line(max: number): Promise<string> {
    const parts: Buffer[] = [];
    for (let n = 0; ; ) {
      const part = await this.some(PIECE);
      if (!part) throw new BackupError(DAMAGED);
      const end = part.indexOf(10);
      parts.push(end < 0 ? part : part.subarray(0, end));
      n += parts.at(-1)!.length;
      if (n > max) throw new BackupError(DAMAGED);
      if (end < 0) continue;
      this.left = Buffer.concat([part.subarray(end + 1), this.left]);
      return Buffer.concat(parts).toString('utf8');
    }
  }
}

/** The list inside, or the reason it can't be used. Nothing has been written when it is refused. */
function checkList(line: string, h: BackupHeader): { files: BackupEntry[]; outside: string[] } {
  let raw: { format?: unknown; app?: unknown; made?: unknown; files?: unknown; outside?: unknown };
  try {
    raw = JSON.parse(line) as typeof raw;
  } catch {
    throw new BackupError(DAMAGED);
  }
  if (!raw || raw.format !== h.format || raw.app !== h.app || raw.made !== h.made || !Array.isArray(raw.files) || raw.files.length > FILES_MAX) throw new BackupError(DAMAGED);
  const seen = new Set<string>();
  let total = 0;
  const files = (raw.files as Partial<BackupEntry>[]).map((f) => {
    const kind = typeof f?.name === 'string' ? KINDS.find((k) => k.name.test(f.name!)) : undefined;
    if (!kind) throw new BackupError("This backup holds something Patchboard doesn't know, so nothing has changed. It may be from a newer one.");
    if (!Number.isSafeInteger(f.size) || f.size! < 0 || f.size! > kind.max || seen.has(f.name!)) throw new BackupError(DAMAGED);
    seen.add(f.name!);
    total += f.size!;
    return { name: f.name!, size: f.size! };
  });
  if (total > UNPACKED_MAX || !seen.has('patchboard.db') || !seen.has('secret.key')) throw new BackupError(DAMAGED);
  return { files, outside: Array.isArray(raw.outside) ? raw.outside.filter((x): x is string => typeof x === 'string' && x.length <= 40).slice(0, 200) : [] };
}

/**
 * Open a backup. `ready` sees the whole list before a byte of any file, and may
 * refuse it. `write` gets each file's bytes in order, never more than the list
 * said. Resolves only when every byte was there and nothing followed.
 */
export async function readBackup(
  path: string,
  passphrase: string,
  { ready, write }: { ready: (files: BackupEntry[]) => void; write: (file: BackupEntry, bytes: AsyncIterable<Buffer>) => Promise<void> },
): Promise<BackupHeader & { outside: string[] }> {
  const h = readHeader(path);
  const keys = await keysFrom(passphrase, h.salt);
  if (!timingSafeEqual(keys.check, h.check)) throw new BackupError("That passphrase doesn't open this backup.", 403);
  const source = Readable.from(pieces(path, h.raw.length, keys.seal, h.raw), { objectMode: false });
  const unzip = createGunzip();
  source.on('error', (e) => unzip.destroy(e));
  try {
    const from = new Taker(source.pipe(unzip) as AsyncIterable<Buffer>);
    const { files, outside } = checkList(await from.line(LIST_MAX), h);
    ready(files);
    for (const f of files) {
      let left = f.size;
      const bytes = async function* () {
        while (left > 0) {
          const part = await from.some(Math.min(left, PIECE));
          if (!part) throw new BackupError(DAMAGED);
          left -= part.length;
          yield part;
        }
      };
      await write(f, bytes());
      if (left) throw new Error(`${f.name} wasn't read to its end`);
    }
    if (await from.some(1)) throw new BackupError(DAMAGED);
    return { format: h.format, app: h.app, made: h.made, outside };
  } catch (e) {
    // The unpacker's own words for a damaged file.
    if ((e as NodeJS.ErrnoException).code?.startsWith('Z_') || (e as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE') throw new BackupError(DAMAGED);
    throw e;
  } finally {
    source.destroy();
    unzip.destroy();
  }
}
