import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { cleanVars, startServer } from '../../scripts/start-server.ts';
import { pictureAt, PICTURES_COUNT, PICTURES_TOTAL } from '../../shared/pictures.ts';
import { toPictures } from '../adapters/immich.ts';
import { cleanPicture, dropPicture, keepPicture, ownPictures, pictureDir } from '../pictures.ts';

// Pictures of a few made-up bytes. Nothing here decodes one: what matters is
// which parts of a file are kept.
const WHERE = 'GPS 41.8781 -87.6298 SyntheticCam';
const be = (n: number, size: number) => (size === 2 ? Buffer.from([n >> 8, n & 255]) : Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]));
const seg = (m: number, data: Buffer | string) => Buffer.concat([Buffer.from([0xff, m]), be(Buffer.byteLength(data) + 2, 2), Buffer.from(data as string, 'latin1')]);
const part = (m: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, m]), be(data.length + 2, 2), data]);
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const jpegOf = (w: number, h: number, { extra = [] as Buffer[], between = [] as Buffer[], seed = 1 } = {}) =>
  Buffer.concat([
    SOI,
    seg(0xe0, `JFIF\0\x01\x02\0\0\x01\0\x01\0\0`),
    ...extra,
    part(0xdb, Buffer.alloc(65, seed)),
    part(0xc2, Buffer.concat([Buffer.from([8]), be(h, 2), be(w, 2), Buffer.from([1, 1, 0x11, 0])])),
    part(0xc4, Buffer.alloc(20, 2)),
    part(0xda, Buffer.from([1, 1, 0, 0, 0, 0])),
    Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]),
    ...between,
    part(0xda, Buffer.from([1, 1, 0, 1, 5, 0])),
    Buffer.from([9, 8, 7]),
    EOI,
  ]);
const chunk = (kind: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(kind, 'latin1'), data]);
  return Buffer.concat([be(data.length, 4), body, be(crc32(body), 4)]);
};
const pngOf = (w: number, h: number, extra: Buffer[] = []) => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', Buffer.concat([be(w, 4), be(h, 4), Buffer.from([8, 2, 0, 0, 0])])), ...extra, chunk('IDAT', Buffer.from([1, 2, 3])), chunk('IEND', Buffer.alloc(0))]);
const riff = (parts: [string, Buffer][]) => {
  const body = Buffer.concat(parts.flatMap(([k, d]) => {
    const head = Buffer.alloc(8);
    head.write(k, 'latin1');
    head.writeUInt32LE(d.length, 4);
    return [head, d, Buffer.alloc(d.length % 2)];
  }));
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
};
const vp8 = (w: number, h: number) => Buffer.concat([Buffer.from([0, 0, 0, 0x9d, 1, 0x2a, w & 255, w >> 8, h & 255, h >> 8]), Buffer.from([5, 6, 7])]);
const vp8x = (flags: number, w: number, h: number) => {
  const b = Buffer.alloc(10);
  b[0] = flags;
  b.writeUIntLE(w - 1, 4, 3);
  b.writeUIntLE(h - 1, 7, 3);
  return b;
};

test('where a picture was taken never gets in, and what draws it stays', () => {
  const clean = jpegOf(640, 480);
  const thumb = seg(0xe0, `JFIF\0\x01\x02\0\0\x01\0\x01\x02\x02${'t'.repeat(12)}`);
  const said = [seg(0xe1, `Exif\0\0${WHERE}`), seg(0xe1, `http://ns.adobe.com/xap/1.0/\0${WHERE}`), seg(0xed, `Photoshop 3.0\0${WHERE}`), seg(0xe2, `MPF\0${WHERE}`), seg(0xfe, WHERE), seg(0xef, WHERE)];
  const dirty = Buffer.concat([jpegOf(640, 480, { extra: said, between: [seg(0xe1, `Exif\0\0${WHERE}`), seg(0xfe, WHERE)] }), jpegOf(100, 80, { extra: said })]);
  assert(dirty.includes('41.8781'));
  const made = cleanPicture(dirty)!;
  assert.deepEqual({ ...made, data: 0 }, { data: 0, ext: 'jpg', width: 640, height: 480 });
  assert.deepEqual(made.data, clean, 'exactly the picture: nothing between its parts, and nothing after its end');
  assert.deepEqual(cleanPicture(made.data)!.data, made.data, 'and again, the same');
  const small = cleanPicture(Buffer.concat([SOI, thumb, clean.subarray(2)]))!;
  assert(!small.data.includes('tttt'), 'the small copy inside goes');
  const icc = seg(0xe2, `ICC_PROFILE\0\x01\x01made up`);
  assert(cleanPicture(jpegOf(640, 480, { extra: [icc] }))!.data.includes('made up'), 'its colors stay');

  const png = cleanPicture(Buffer.concat([pngOf(300, 200, [chunk('gAMA', be(45455, 4)), chunk('eXIf', Buffer.from(WHERE)), chunk('tEXt', Buffer.from(`Comment\0${WHERE}`)), chunk('iTXt', Buffer.from(WHERE))]), Buffer.from(WHERE)]))!;
  assert.deepEqual(png, { data: pngOf(300, 200, [chunk('gAMA', be(45455, 4))]), ext: 'png', width: 300, height: 200 });

  const webp = cleanPicture(Buffer.concat([riff([['VP8X', vp8x(0x2c, 320, 240)], ['ICCP', Buffer.from('made up')], ['VP8 ', vp8(320, 240)], ['EXIF', Buffer.from(WHERE)], ['XMP ', Buffer.from(WHERE)], ['made', Buffer.from(WHERE)]]), Buffer.from(WHERE)]))!;
  assert.deepEqual(webp, { data: riff([['VP8X', vp8x(0x20, 320, 240)], ['ICCP', Buffer.from('made up')], ['VP8 ', vp8(320, 240)]]), ext: 'webp', width: 320, height: 240 });
  assert.equal(cleanPicture(riff([['VP8 ', vp8(320, 240)]]))?.width, 320);
});

test('only a whole picture of a size to show is one', () => {
  const j = jpegOf(640, 480);
  const p = pngOf(300, 200);
  const w = riff([['VP8 ', vp8(320, 240)]]);
  for (const whole of [j, p, w]) for (let cut = 0; cut < whole.length; cut++) assert.equal(cleanPicture(whole.subarray(0, cut)), null, `cut at ${cut} of ${whole.length}`);
  const broken = Buffer.from(p);
  broken[broken.length - 20] ^= 1;
  const no: [string, Buffer][] = [
    ['a page', Buffer.from('<!doctype html><script>alert(1)</script>')],
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['a GIF', Buffer.from('GIF89a\x01\0\x01\0\0\0\0;', 'latin1')],
    ['a page that starts like a JPEG', Buffer.concat([SOI, Buffer.from('<script>alert(1)</script>'), EOI])],
    ['no scan', Buffer.concat([SOI, seg(0xfe, 'x'), EOI])],
    ['a damaged PNG', broken],
    ['one that moves', riff([['VP8X', vp8x(2, 320, 240)], ['ANIM', Buffer.alloc(6)], ['VP8 ', vp8(320, 240)]])],
    ['two sizes in one', riff([['VP8X', vp8x(0, 10, 10)], ['VP8 ', vp8(320, 240)]])],
    ['60000 a side', jpegOf(60_000, 60_000)],
    ['too many pixels', pngOf(5900, 5900)],
    ['no size', pngOf(0, 0)],
  ];
  for (const [what, b] of no) assert.equal(cleanPicture(b), null, what);
});

test('there is a limit to how many, and to how much', () => {
  for (let i = 0; i < PICTURES_COUNT; i++) assert('file' in keepPicture(jpegOf(100 + i, 100)));
  const full = keepPicture(jpegOf(1000, 100));
  assert('error' in full && full.status === 413);
  assert('file' in keepPicture(jpegOf(100, 100)), 'one already here is no more');
  for (const p of ownPictures().slice(1)) assert(dropPicture(p.file));
  assert('file' in keepPicture(jpegOf(1000, 100)));
  const big = `${'c'.repeat(32)}.jpg`;
  writeFileSync(join(pictureDir, big), '');
  truncateSync(join(pictureDir, big), PICTURES_TOTAL - 200);
  const heavy = keepPicture(jpegOf(1001, 100));
  assert('error' in heavy && heavy.status === 413);
  dropPicture(big);
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const asset = (n: number, more: object = {}) => ({ id: uuid(n), type: 'IMAGE', visibility: 'timeline', isFavorite: true, originalFileName: 'secret-name.jpg', originalPath: '/family/secret-name.jpg', exifInfo: { latitude: 41.8, city: 'Synthetic' }, people: [{ name: 'Somebody' }], localDateTime: '2019-06-01T10:00:00.000Z', ...more });

test("Immich: what is locked, archived, hidden or deleted is left out, whatever it answers, and nothing else goes on", () => {
  const rows = [asset(1), asset(2, { isArchived: true }), asset(3, { isTrashed: true }), asset(4, { visibility: 'locked' }), asset(5, { visibility: 'hidden' }), asset(6, { visibility: 'archive' }), asset(7, { type: 'VIDEO' }), asset(8, { isOffline: true }), asset(1), { ...asset(9), id: '../../api/users' }, asset(10, { isFavorite: false }), asset(11, { visibility: undefined })];
  assert.deepEqual(toPictures(rows, { from: 'favorites' }), [{ id: uuid(1) }, { id: uuid(11) }]);
  assert.deepEqual(toPictures([asset(1)], { from: 'thisday' }), [{ id: uuid(1), year: 2019 }]);
  assert.equal(toPictures(Array.from({ length: 200 }, (_, i) => asset(i)), { from: 'library' }).length, 60);
});

test('every screen shows the same picture, and pressing moves on from it', () => {
  const now = 1_800_000_000_000;
  assert.equal(pictureAt(now, undefined, 0, 7), pictureAt(now + 60_000, undefined, 0, 7));
  assert.equal(pictureAt(now + 5 * 60_000, undefined, 0, 7), (pictureAt(now, undefined, 0, 7) + 1) % 7);
  assert.equal(pictureAt(now, undefined, 1, 7), (pictureAt(now, undefined, 0, 7) + 1) % 7);
  assert.equal(pictureAt(now + 86_400_000, 'press', 0, 7), 0);
  assert.equal(pictureAt(now, undefined, 3, 0), 0);
});

test('a server keeps, shows and deletes pictures, and hands out only what a board shows', async (t) => {
  // An Immich that says too much and would open anything asked of it.
  const asked: string[] = [];
  const bodyOf = async (req: IncomingMessage) => {
    let b = '';
    for await (const c of req) b += c;
    return b ? JSON.parse(b) : {};
  };
  const immich = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    asked.push(`${req.method} ${url.pathname}`);
    const json = (v: unknown) => (res.setHeader('content-type', 'application/json'), res.end(JSON.stringify(v)));
    if (req.headers['x-api-key'] !== 'synthetic-immich-key') return (res.statusCode = 401), res.end();
    if (url.pathname === '/api/search/random') {
      const b = await bodyOf(req);
      assert.equal(b.visibility, 'timeline');
      return json(b.albumIds ? [asset(20)] : b.isFavorite ? [asset(1), asset(2), asset(4, { visibility: 'locked' })] : [asset(30)]);
    }
    if (url.pathname === '/api/albums') return json([{ id: uuid(500), albumName: 'Holidays', assetCount: 3, owner: { email: 'someone@example.com' } }]);
    const id = /^\/api\/assets\/([^/]+)\/thumbnail$/.exec(url.pathname)?.[1];
    if (id === uuid(2)) return res.setHeader('content-type', 'text/html'), res.end('<script>alert(1)</script>');
    if (id) return res.setHeader('content-type', 'image/jpeg'), res.end(jpegOf(1440, 960, { extra: [seg(0xe1, `Exif\0\0${WHERE}`)] }));
    json({});
  });
  await new Promise<void>((r) => immich.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'pb-pictures-'));
  const s = await startServer({ dir, only: cleanVars(), vars: { IMMICH_URL: `http://127.0.0.1:${(immich.address() as AddressInfo).port}`, IMMICH_KEY: 'synthetic-immich-key' } });
  t.after(async () => {
    await s.stop('SIGKILL');
    immich.closeAllConnections();
    immich.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const act = { 'X-Patchboard': 'action' };
  const get = (path: string, cookie = '') => fetch(s.base + path, { headers: { cookie } });
  const add = async (b: Buffer, headers: Record<string, string> = act) => {
    const r = await fetch(`${s.base}/api/pictures`, { method: 'POST', headers: { ...headers, 'Content-Type': 'image/jpeg' }, body: new Uint8Array(b) });
    return { status: r.status, body: (await r.json()) as { file: string; error: string } };
  };
  const save = async (widgets: object[]) => {
    const r = await fetch(`${s.base}/api/boards/home`, { method: 'PUT', headers: { ...act, 'Content-Type': 'application/json' }, body: JSON.stringify({ version: 1, columns: 3, widgets }) });
    assert.equal(r.status, 200, await r.text());
  };
  const shown = async (id: string, cookie = '') => {
    const r = await get(`/api/pictures/of/home/${id}`, cookie);
    return { status: r.status, body: (await r.json()) as { pictures: { src: string }[]; needs?: string; error?: string } };
  };

  const one = await add(jpegOf(640, 480, { extra: [seg(0xe1, `Exif\0\0${WHERE}`)] }));
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.match(one.body.file, /^[a-f0-9]{32}\.jpg$/);
  assert.equal((await add(jpegOf(640, 480))).body.file, one.body.file, 'the same picture is kept once');
  const two = (await add(jpegOf(640, 480, { seed: 9 }))).body.file;
  assert.equal((await add(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).status, 400);
  assert.equal((await add(jpegOf(60, 40), {})).status, 403, 'a change needs its header');
  assert.equal((await add(Buffer.alloc(5 * 1024 * 1024 + 1, 1))).status, 413);
  assert.deepEqual(readdirSync(join(dir, 'pictures')).sort(), [one.body.file, two].sort());

  await save([
    { id: 'mine', type: 'pictures', size: 'm', config: { pictures: one.body.file } },
    { id: 'stars', type: 'pictures', size: 'm', config: { from: 'favorites' } },
    { id: 'album', type: 'pictures', size: 'm', config: { from: 'album' } },
  ]);
  const list = (await (await get('/api/pictures')).json()) as { pictures: { file: string; boards: string[] }[] };
  assert.deepEqual(Object.fromEntries(list.pictures.map((p) => [p.file, p.boards])), { [one.body.file]: ['Home'], [two]: [] });
  assert.deepEqual((await shown('mine')).body, { pictures: [{ src: `/api/img/own/${one.body.file}` }] });
  assert.deepEqual((await shown('album')).body, { pictures: [], needs: 'album' });
  assert.equal((await shown('nothing')).status, 404);

  const file = await get(`/api/img/own/${one.body.file}`);
  assert.equal(file.headers.get('content-type'), 'image/jpeg');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.match(file.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  assert.match(file.headers.get('cache-control') ?? '', /^private, max-age=86400$/);
  assert(!Buffer.from(await file.arrayBuffer()).includes('41.8781'));
  assert.equal((await get('/api/img/own/..%2Fsecret.key')).status, 404);
  assert.equal((await get('/api/img/own/demo-1.svg')).status, 200, 'the drawn one, for the gallery of a server with none');
  assert.equal((await get('/api/img/own/demo-0.svg')).status, 404);

  // Before any list: Immich isn't asked for a picture nobody was shown.
  asked.length = 0;
  assert.equal((await get(`/api/img/immich/${uuid(1)}`)).status, 404);
  assert.deepEqual(asked, []);
  const stars = (await shown('stars')).body;
  assert.deepEqual(stars, { pictures: [{ src: `/api/img/immich/${uuid(1)}` }, { src: `/api/img/immich/${uuid(2)}` }] }, 'ids alone, and no locked one');
  const thumb = await get(`/api/img/immich/${uuid(1)}`);
  assert.equal(thumb.status, 200);
  assert(!Buffer.from(await thumb.arrayBuffer()).includes('41.8781'), "and Immich's own copy without where it was taken");
  assert.equal((await get(`/api/img/immich/${uuid(2)}`)).status, 404, 'a page in place of a picture');
  asked.length = 0;
  assert.equal((await get(`/api/img/immich/${uuid(4)}`)).status, 404, 'a locked one');
  assert.equal((await get(`/api/img/immich/${uuid(99)}`)).status, 404, 'any other');
  assert.equal((await get('/api/img/immich/..%2F..%2Fusers%2Fme')).status, 404);
  assert.deepEqual(asked, [], "Immich isn't asked for one that isn't on a list");
  assert.deepEqual(await (await get('/api/pictures/albums')).json(), { albums: [{ id: uuid(500), name: 'Holidays', count: 3 }] });

  // A household device: what the boards show, and nothing by asking.
  const made = (await (await fetch(`${s.base}/api/household`, { method: 'POST', headers: { ...act, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Kitchen tablet' }) })).json()) as { path: string };
  const joined = await fetch(s.base + made.path, { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'none' } });
  const tablet = (joined.headers.get('set-cookie') ?? '').split(';')[0];
  assert.match(tablet, /^pb_household=/);
  assert.equal((await shown('mine', tablet)).status, 200);
  assert.equal((await get(`/api/img/own/${one.body.file}`, tablet)).status, 200);
  assert.equal((await get(`/api/img/own/${two}`, tablet)).status, 404, 'one on no board');
  assert.equal((await get(`/api/img/immich/${uuid(1)}`, tablet)).status, 200);
  assert.equal((await get('/api/pictures/try?from=library')).status, 200, 'someone arranging looks at the whole library');
  assert.equal((await get(`/api/img/immich/${uuid(30)}`)).status, 200);
  assert.equal((await get(`/api/img/immich/${uuid(30)}`, tablet)).status, 404, "which doesn't open it to the tablet");
  for (const path of ['/api/pictures', '/api/pictures/try?from=library', '/api/pictures/albums']) assert.equal((await get(path, tablet)).status, 403, path);
  for (const [method, path] of [['POST', '/api/pictures'], ['DELETE', `/api/pictures/${two}`]]) assert.equal((await fetch(s.base + path, { method, headers: { ...act, cookie: tablet } })).status, 403, method);

  // Off the board, and off the tablet at once.
  await save([{ id: 'mine', type: 'pictures', size: 'm', config: { pictures: two } }]);
  assert.equal((await get(`/api/img/own/${one.body.file}`, tablet)).status, 404);
  assert.equal((await get(`/api/img/immich/${uuid(1)}`, tablet)).status, 404);
  assert.equal((await get(`/api/img/own/${two}`, tablet)).status, 200);

  const drop = (path: string) => fetch(s.base + path, { method: 'DELETE', headers: act });
  assert.equal((await drop('/api/pictures/..%2Fpatchboard.db')).status, 404);
  assert.equal((await drop(`/api/pictures/${two}`)).status, 200);
  assert.equal((await drop(`/api/pictures/${two}`)).status, 404);
  assert.deepEqual((await shown('mine')).body, { pictures: [] }, 'the widget goes on without it');
  assert.deepEqual(readdirSync(join(dir, 'pictures')), [one.body.file]);
});
