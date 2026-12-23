// Every file a running Patchboard serves from its own package: the page and
// what it loads, the fonts, icons and install manifests, the offline list,
// the car drawings, the e-paper picture and the version. Each has to come
// back as what it is. A missing icon doesn't answer 404: any unknown address
// gets the page itself, status 200, so the content type is what tells.
//
// The lists come from the product (the page, its scripts and stylesheets,
// web/public, the manifests, sw.js, shared/car-art.ts), so a renamed file needs no change here.
//
//   node scripts/check-assets.mjs                         a demo from this build (npm run build first)
//   node scripts/check-assets.mjs http://localhost:3200   a demo already running, such as a container
//
// It adds a household device, so it runs against a demo and nothing else.
import { readdirSync, readFileSync } from 'node:fs';
import { CAR_ART } from '../shared/car-art.ts';
import { startServer } from './start-server.ts';

const given = process.argv[2]?.replace(/\/+$/, '');
if (process.argv.length > 3 || (given && !/^https?:\/\//.test(given))) throw new Error('This check takes one address, like http://localhost:3200, or nothing.');
const server = given ? null : await startServer({ vars: { DEMO: '1' } });
const base = given ?? server.base;

const TYPES = { js: 'text/javascript', css: 'text/css', png: 'image/png', ico: 'image/', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', woff: 'font/woff', webmanifest: 'application/manifest+json', html: 'text/html' };
const problems = [];
const seen = new Map();
/** The file at `path`, checked once: found, of the type its name says, and not empty. */
async function file(path, type) {
  if (seen.has(path)) return seen.get(path);
  const want = type ?? TYPES[/\.(\w+)$/.exec(path)?.[1]] ?? 'text/html';
  const res = await fetch(base + path, { signal: AbortSignal.timeout(15_000) });
  const got = res.headers.get('content-type') ?? 'no type';
  const body = Buffer.from(await res.arrayBuffer());
  if (res.status !== 200) problems.push(`${path}: status ${res.status}`);
  else if (!got.startsWith(want)) problems.push(`${path}: ${got} instead of ${want}${got.startsWith('text/html') ? ' (the file is not there, so the page answered)' : ''}`);
  else if (!body.length) problems.push(`${path}: empty`);
  seen.set(path, { res, body });
  return seen.get(path);
}
const json = async (path, init) => {
  const res = await fetch(base + path, { signal: AbortSignal.timeout(15_000), ...init });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json();
};
/** A list that came back empty means this check no longer reads its source, not that all is well. */
const some = (what, list) => {
  if (!list.length) problems.push(`${what}: nothing found to check`);
  return [...new Set(list)];
};

try {
  if (!(await json('/api/snapshot')).demo) throw new Error(`${base} is not a demo. This check adds a household device, so it only runs against one.`);

  // The version comes from package.json, which the image has to carry.
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const says = (await json('/api/self/releases')).version;
  if (says.split('+')[0] !== version) problems.push(`the version reads ${says}, and package.json says ${version}`);

  // The page, everything it links to, and everything those load in turn.
  const { res, body } = await file('/');
  const page = body.toString();
  if (!/'sha256-/.test(res.headers.get('content-security-policy') ?? '')) problems.push("/: its security policy doesn't carry the page's own scripts");
  const linked = some('links in the page', [...page.matchAll(/(?:src|href)="(\/[^"/][^"]*)"/g)].map((m) => m[1]));
  for (const path of linked) await file(path);
  const bundled = (text) => [...text.matchAll(/assets\/[\w.-]+\.(?:js|css|woff2?|png|webp|svg)\b/g)].map((m) => `/${m[0]}`);
  // A script loads others, and those load more: read each until none is new.
  const loads = [];
  for (const read = new Set(); ; ) {
    const next = [...seen.keys()].find((p) => /\.(js|css)$/.test(p) && !read.has(p));
    if (!next) break;
    read.add(next);
    for (const path of bundled(seen.get(next).body.toString())) {
      loads.push(path);
      await file(path);
    }
  }
  some('chunks in the scripts', loads.filter((p) => p.endsWith('.js')));
  some('fonts in the stylesheets', loads.filter((p) => p.includes('.woff')));

  // The icons a theme swaps in are named only in code: every file in web/public.
  for (const name of some('files in web/public', readdirSync(new URL('../web/public', import.meta.url), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').split('/web/public/')[1]))) await file(`/${name}`);

  // The offline list, and the four install manifests with their icons.
  const worker = (await file('/sw.js')).body.toString();
  const offline = /addAll\(\[([^\]]*)\]/.exec(worker)?.[1] ?? '';
  for (const path of some('the offline list in sw.js', [...offline.matchAll(/'([^']+)'/g)].map((m) => m[1]))) await file(path);
  for (const name of ['manifest', 'manifest-light', 'manifest-mono', 'manifest-mono-dark']) {
    const text = (await file(`/${name}.webmanifest`)).body.toString();
    let icons = [];
    try {
      icons = JSON.parse(text).icons ?? [];
    } catch {}
    for (const { src } of some(`icons in ${name}.webmanifest`, icons)) await file(src);
  }

  for (const art of CAR_ART) for (const { view } of art.views) await file(`/api/car-art/${art.id}/${view}.webp`);

  // One widget as an app of its own takes its icons from the packaged manifest.
  const { boards } = await json('/api/boards');
  const [board, widget] = await (async () => {
    for (const b of boards) {
      const w = (await json(`/api/boards/${b.id}`)).board.widgets[0];
      if (w) return [b.id, w.id];
    }
    return [];
  })();
  if (!widget) problems.push('no board with a widget to check');
  else if (!(await json(`/api/manifest/w/${board}/${widget}`)).icons?.length) problems.push(`/api/manifest/w/${board}/${widget}: no icons`);

  // The e-paper picture draws its words with the packaged font.
  const headers = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
  await json('/api/household', { method: 'POST', headers, body: JSON.stringify({ name: 'Asset check' }) });
  const device = (await json('/api/household')).find((d) => d.name === 'Asset check').id;
  const { panel } = await json(`/api/household/${device}/panel`, { method: 'POST', headers });
  await file(panel);
  await fetch(`${base}/api/household/${device}`, { method: 'DELETE', headers });
} catch (e) {
  problems.push(e.message);
} finally {
  await server?.stop();
}
if (problems.length) {
  console.error(`Packaged files:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`${seen.size} packaged files answer as what they are.`);
