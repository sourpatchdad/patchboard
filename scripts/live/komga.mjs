// Komga for scripts/check-live.mjs. komga.yml draws three small comics. The
// check adds them as a library, reads half of one and all of another, and
// reads the books in progress back through the adapter with an API key.
import assert from 'node:assert/strict';

export const targets = [{ name: 'Komga latest', url: 'http://127.0.0.1:38331' }];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38339';
// Throwaways: the first user to claim the server is the admin.
const EMAIL = 'check@example.com';
const PASSWORD = 'patchboard-live-check';
const BASIC = `Basic ${Buffer.from(`${EMAIL}:${PASSWORD}`).toString('base64')}`;

export async function ready(target) {
  const res = await fetch(`${target.url}/api/v1/claim`, { signal: AbortSignal.timeout(4000) });
  return res.ok;
}

export async function check(target, { until, withSettings }) {
  const { komgaAdapter, komgaCover } = await import('../../server/adapters/comics.ts');
  const api = async (path, body, method = body ? 'POST' : 'GET', headers = {}) => {
    const res = await fetch(`${target.url}${path}`, { method, headers: { Authorization: BASIC, 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    const text = await res.text();
    assert(res.ok, `${method} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
  };
  // A run leaves the server claimed when --keep holds it up.
  if (!(await (await fetch(`${target.url}/api/v1/claim`)).json()).isClaimed) {
    // No sign-in yet: the claim makes the user.
    const claimed = await fetch(`${target.url}/api/v1/claim`, { method: 'POST', headers: { 'X-Komga-Email': EMAIL, 'X-Komga-Password': PASSWORD } });
    assert(claimed.ok, `claiming the server answered ${claimed.status}`);
  }
  const { key } = await api('/api/v2/users/me/api-keys', { comment: `patchboard-${Date.now()}` });
  const settings = (values = {}) => ({ KOMGA_URL: `${target.url}/`, KOMGA_KEY: key, ...values });
  const read = (values) => withSettings(settings(values), () => komgaAdapter().fetch());

  if (!(await api('/api/v1/libraries')).length)
    await api('/api/v1/libraries', { name: 'Comics', root: '/books', importComicInfoBook: true, importComicInfoSeries: true, importComicInfoCollection: false, importComicInfoReadList: false, importComicInfoSeriesAppendVolume: false, importEpubBook: false, importEpubSeries: false, importMylarSeries: false, importLocalArtwork: false, importBarcodeIsbn: false, scanForceModifiedTime: false, scanInterval: 'DISABLED', scanOnStartup: false, scanCbx: true, scanPdf: true, scanEpub: true, scanDirectoryExclusions: [], repairExtensions: false, convertToCbz: false, emptyTrashAfterScan: false, seriesCover: 'FIRST', hashFiles: false, hashPages: false, hashKoreader: false, analyzeDimensions: false, oneshotsDirectory: '' });
  const books = async () => (await api('/api/v1/books?size=20')).content;
  await until(async () => (await books()).filter((b) => b.media.status === 'READY').length === 3, 'three books scanned and read', 120);
  const byName = Object.fromEntries((await books()).map((b) => [b.name, b]));
  await api(`/api/v1/books/${byName['Quiet Harbor 001'].id}/read-progress`, { completed: true }, 'PATCH');
  await api(`/api/v1/books/${byName['Quiet Harbor 002'].id}/read-progress`, { page: 2 }, 'PATCH');

  const id = byName['Quiet Harbor 002'].id;
  const data = await read();
  // The finished book and the unopened one stay out.
  assert.deepEqual(data, { books: [{ title: 'Quiet Harbor 002', author: 'Quiet Harbor', cover: `/api/img/komga?id=${id}`, progress: 0.5 }], source: 'Komga', webUrl: target.url });
  const cover = await withSettings(settings(), () => komgaCover(id));
  assert(/^image\//.test(cover.headers.get('content-type') ?? '') && (await cover.arrayBuffer()).byteLength > 100, 'the cover is a picture');

  // A wrong key and a wrong address each say what is wrong, without the address.
  const denied = await read({ KOMGA_KEY: 'wrong' }).then(() => null, (err) => err);
  assert(denied && /401|Unauthorized/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a wrong key answered: ${denied?.message}`);
  const dead = await read({ KOMGA_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  const { build } = await api('/actuator/info');
  return `1 book in progress read exactly, with its cover; the finished one left out (it reports ${build.version})`;
}
