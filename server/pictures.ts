// The person's own pictures, in the data folder. The browser sends them small
// and without what the camera wrote in them. The server takes nobody's word
// for that: it reads the file's own parts, keeps the ones a picture needs and
// puts a new file together from those, so where it was taken never arrives.
// It never decodes one.

import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { config } from './config.ts';
import { PICTURE_MAX, PICTURE_NAME, PICTURES_COUNT, PICTURES_TOTAL } from '../shared/pictures.ts';

export const pictureDir = join(config.dataDir, 'pictures');
export const PICTURE_MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** A few bytes can say they open to a picture that fills a browser's memory. */
const SIDE_MAX = 6000;
const PIXELS_MAX = 24_000_000;

export interface CleanPicture {
  data: Buffer;
  ext: 'jpg' | 'png' | 'webp';
  width: number;
  height: number;
}

const starts = (b: Buffer, at: number, s: string) => b.toString('latin1', at, at + s.length) === s;

/** The picture alone, or null when this isn't a whole JPEG, PNG or WebP of a size to show. */
export function cleanPicture(b: Buffer): CleanPicture | null {
  let made: CleanPicture | null = null;
  try {
    made = starts(b, 0, '\xff\xd8') ? jpeg(b) : starts(b, 0, '\x89PNG\r\n\x1a\n') ? png(b) : starts(b, 0, 'RIFF') && starts(b, 8, 'WEBP') ? webp(b) : null;
  } catch {
    // Read past its end: cut short, or never whole.
  }
  return made && made.width > 0 && made.height > 0 && made.width <= SIDE_MAX && made.height <= SIDE_MAX && made.width * made.height <= PIXELS_MAX ? made : null;
}

/** What a JPEG is drawn from. APP parts are named one by one below, and comments go. */
const JPEG_KEEPS = new Set([0xc4, 0xcc, 0xdb, 0xdc, 0xdd]);
const isFrame = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

function jpeg(b: Buffer): CleanPicture | null {
  const out = [b.subarray(0, 2)];
  let size: [number, number] | null = null;
  let scans = 0;
  let at = 2;
  for (;;) {
    if (b.readUInt8(at) !== 0xff) return null;
    while (b.readUInt8(at) === 0xff) at++;
    const m = b.readUInt8(at++);
    if (m === 0xd9) break;
    const end = at + b.readUInt16BE(at);
    if (end < at + 2 || end > b.length) return null;
    const part = b.subarray(at + 2, end);
    const keep = () => out.push(Buffer.from([0xff, m]), b.subarray(at, end));
    if (isFrame(m)) {
      if (size) return null;
      size = [part.readUInt16BE(3), part.readUInt16BE(1)];
      keep();
    } else if (m === 0xda) {
      if (!size) return null;
      keep();
      scans++;
      // The scan itself runs to the next marker that isn't a restart or a plain 0xff.
      let to = end;
      for (;;) {
        to = b.indexOf(0xff, to);
        if (to < 0) return null;
        const next = b.readUInt8(to + 1);
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) to += 2;
        else break;
      }
      out.push(b.subarray(end, to));
      at = to;
      continue;
    } else if (m === 0xe0) {
      // JFIF, without the small copy it may carry.
      if (starts(part, 0, 'JFIF\0') && part.length >= 14) out.push(Buffer.from([0xff, 0xe0, 0, 16]), part.subarray(0, 12), Buffer.from([0, 0]));
    } else if (m === 0xee) {
      if (starts(part, 0, 'Adobe') && part.length === 12) keep();
    } else if (m === 0xe2) {
      if (starts(part, 0, 'ICC_PROFILE\0')) keep();
    } else if (JPEG_KEEPS.has(m)) keep();
    else if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) return null;
    at = end;
  }
  if (!size || !scans) return null;
  out.push(Buffer.from([0xff, 0xd9]));
  return { data: Buffer.concat(out), ext: 'jpg', width: size[0], height: size[1] };
}

const PNG_KEEPS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD']);

function png(b: Buffer): CleanPicture | null {
  const out = [b.subarray(0, 8)];
  let at = 8;
  let size: [number, number] | null = null;
  let drawn = false;
  for (;;) {
    const length = b.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > b.length) return null;
    const kind = b.toString('latin1', at + 4, at + 8);
    if (!size !== (kind === 'IHDR')) return null;
    if (kind === 'IHDR') {
      if (length !== 13) return null;
      size = [b.readUInt32BE(at + 8), b.readUInt32BE(at + 12)];
    }
    if (PNG_KEEPS.has(kind)) {
      if (crc32(b.subarray(at + 4, end - 4)) !== b.readUInt32BE(end - 4)) return null;
      out.push(b.subarray(at, end));
    } else if (/^[A-Z]/.test(kind)) return null;
    if (kind === 'IDAT') drawn = true;
    if (kind === 'IEND') break;
    at = end;
  }
  return size && drawn ? { data: Buffer.concat(out), ext: 'png', width: size[0], height: size[1] } : null;
}

function webp(b: Buffer): CleanPicture | null {
  const stop = 8 + b.readUInt32LE(4);
  if (stop > b.length) return null;
  const parts = new Map<string, Buffer>();
  for (let at = 12; at < stop; ) {
    const kind = b.toString('latin1', at, at + 4);
    const length = b.readUInt32LE(at + 4);
    const end = at + 8 + length;
    if (end > stop) return null;
    // One that moves, or says a thing twice, isn't one the browser drew.
    if (kind === 'ANIM' || kind === 'ANMF' || parts.has(kind)) return null;
    parts.set(kind, b.subarray(at + 8, end));
    at = end + (length % 2);
  }
  const [lossy, lossless, wide] = [parts.get('VP8 '), parts.get('VP8L'), parts.get('VP8X')];
  if (!lossy === !lossless) return null;
  let size: [number, number];
  if (lossy) {
    if (!starts(lossy, 3, '\x9d\x01\x2a')) return null;
    size = [lossy.readUInt16LE(6) & 0x3fff, lossy.readUInt16LE(8) & 0x3fff];
  } else {
    if (lossless!.readUInt8(0) !== 0x2f) return null;
    const bits = lossless!.readUInt32LE(1);
    size = [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  const keep: [string, Buffer][] = [];
  if (wide) {
    if (wide.length !== 10) return null;
    if (1 + wide.readUIntLE(4, 3) !== size[0] || 1 + wide.readUIntLE(7, 3) !== size[1]) return null;
    const head = Buffer.from(wide);
    // What stays: a color profile and clear parts.
    head[0] = (wide[0] & 0x10) | (parts.has('ICCP') ? 0x20 : 0);
    head.fill(0, 1, 4);
    keep.push(['VP8X', head]);
    for (const k of ['ICCP', 'ALPH']) if (parts.has(k)) keep.push([k, parts.get(k)!]);
  }
  keep.push(lossy ? ['VP8 ', lossy] : ['VP8L', lossless!]);
  const body = keep.flatMap(([kind, data]) => {
    const head = Buffer.alloc(8);
    head.write(kind, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return [head, data, Buffer.alloc(data.length % 2)];
  });
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(4 + body.reduce((n, p) => n + p.length, 0), 4);
  return { data: Buffer.concat([head, ...body]), ext: 'webp', width: size[0], height: size[1] };
}

/** Its name: what is in it, and nothing about where it came from. */
export const pictureName = (p: CleanPicture): string => `${createHash('sha256').update(p.data).digest('hex').slice(0, 32)}.${p.ext}`;

/** The pictures kept, newest first. */
export function ownPictures(): { file: string; size: number; at: number }[] {
  if (!existsSync(pictureDir)) return [];
  return readdirSync(pictureDir)
    .filter((f) => PICTURE_NAME.test(f))
    .map((file) => {
      const s = statSync(join(pictureDir, file));
      return { file, size: s.size, at: Math.round(s.mtimeMs) };
    })
    .sort((a, b) => b.at - a.at || (a.file < b.file ? -1 : 1));
}

const MB = 1024 * 1024;

/** Keep one, or say why not. The same picture again is the one already here. */
export function keepPicture(b: Buffer): { file: string } | { error: string; status: 400 | 413 } {
  if (b.length > PICTURE_MAX) return { error: `A picture can be up to ${PICTURE_MAX / MB} MB.`, status: 413 };
  const p = cleanPicture(b);
  if (!p) return { error: "That file isn't a picture Patchboard can keep. Use a JPEG, PNG or WebP.", status: 400 };
  const file = pictureName(p);
  const path = join(pictureDir, file);
  if (existsSync(path)) return { file };
  const kept = ownPictures();
  if (kept.length >= PICTURES_COUNT) return { error: `Patchboard keeps up to ${PICTURES_COUNT} pictures. Delete some first.`, status: 413 };
  if (kept.reduce((n, k) => n + k.size, 0) + p.data.length > PICTURES_TOTAL) return { error: `Patchboard keeps up to ${PICTURES_TOTAL / MB} MB of pictures. Delete some first.`, status: 413 };
  mkdirSync(pictureDir, { recursive: true, mode: 0o700 });
  chmodSync(pictureDir, 0o700);
  const tmp = join(pictureDir, `.${file}.new`);
  writeFileSync(tmp, p.data, { mode: 0o600 });
  renameSync(tmp, path);
  return { file };
}

export function readPicture(file: string): { data: Buffer; type: string } | null {
  if (!PICTURE_NAME.test(file)) return null;
  try {
    return { data: readFileSync(join(pictureDir, file)), type: PICTURE_MIME[file.slice(file.lastIndexOf('.') + 1)] };
  } catch {
    return null;
  }
}

export function dropPicture(file: string): boolean {
  if (!PICTURE_NAME.test(file) || !existsSync(join(pictureDir, file))) return false;
  rmSync(join(pictureDir, file));
  return true;
}
