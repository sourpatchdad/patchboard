// Kavita for scripts/check-live.mjs. kavita.yml draws three small comics.
// The check adds them as a library, reads two pages of one, and reads the
// On Deck shelf back through the adapter with the user's API key.
import assert from 'node:assert/strict';

export const targets = [{ name: 'Kavita latest', url: 'http://127.0.0.1:38341' }];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38349';
// Throwaways: the first user to register is the admin.
const USER = { username: 'check', password: 'Patchboard-live-check1', email: 'check@example.com' };

export async function ready(target) {
  const res = await fetch(`${target.url}/api/health`, { signal: AbortSignal.timeout(4000) });
  return res.ok;
}

export async function check(target, { until, withSettings }) {
  const { kavitaAdapter, kavitaCover } = await import('../../server/adapters/comics.ts');
  const post = (path, body, headers = {}) => fetch(`${target.url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  // A run leaves its user behind when --keep holds the server up: sign in where registering is refused.
  let res = await post('/api/Account/register', USER);
  if (!res.ok) res = await post('/api/Account/login', USER);
  assert(res.ok, `the throwaway admin could not sign in: ${res.status}`);
  const me = await res.json();
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(`${target.url}${path}`, { method, headers: { Authorization: `Bearer ${me.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    const text = await r.text();
    assert(r.ok, `${method} ${path} answered ${r.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
  };
  const settings = (values = {}) => ({ KAVITA_URL: `${target.url}/`, KAVITA_KEY: me.apiKey, ...values });
  const read = (values) => withSettings(settings(values), () => kavitaAdapter().fetch());

  if (!(await api('/api/Library/libraries')).length)
    await api('/api/Library/create', { name: 'Comics', type: 1, folders: ['/books'], folderWatching: false, includeInDashboard: true, includeInRecommended: true, includeInSearch: true, manageCollections: false, manageReadingLists: false, allowScrobbling: false, allowMetadataMatching: false, enableMetadata: false, removePrefixForSortName: false, inheritWebLinksFromFirstChapter: false, defaultLanguage: '', fileGroupTypes: [1, 2, 3, 4], excludePatterns: [], metadataProvider: 2 });
  const all = () => api('/api/Series/all-v2', { statements: [], combination: 1, limitTo: 0, sortOptions: { isAscending: true, sortField: 1 } });
  await until(async () => (await all()).length === 2, 'both series scanned', 120);
  const series = (await all()).find((s) => s.name === 'Quiet Harbor');
  const [volume] = await api(`/api/Series/volumes?seriesId=${series.id}`);
  await api('/api/Reader/progress', { volumeId: volume.id, chapterId: volume.chapters[0].id, pageNum: 2, seriesId: series.id, libraryId: series.libraryId });

  const data = await read();
  assert.deepEqual(data, { books: [{ title: 'Quiet Harbor', author: 'Comics', cover: `/api/img/kavita?id=${series.id}`, progress: 0.25 }], source: 'Kavita', webUrl: target.url });
  const cover = await withSettings(settings(), () => kavitaCover(String(series.id)));
  assert(/^image\//.test(cover.headers.get('content-type') ?? '') && (await cover.arrayBuffer()).byteLength > 100, 'the cover is a picture');

  // A wrong key and a wrong address each say what is wrong, without the address or the key.
  const denied = await read({ KAVITA_KEY: 'wrong-key' }).then(() => null, (err) => err);
  assert(denied && /401|Unauthorized/i.test(denied.message) && !denied.message.includes('127.0.0.1') && !denied.message.includes('wrong-key'), `a wrong key answered: ${denied?.message}`);
  const dead = await read({ KAVITA_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  return `the On Deck shelf read exactly, with its cover: one series, a quarter read (it reports ${me.kavitaVersion})`;
}
