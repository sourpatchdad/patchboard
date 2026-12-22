// Checks every page of patchboard.run, found by walking the build, so a new
// page is checked the moment it exists without being listed here.
//
//   node site/check.mjs site/dist            the build: tags, links, assets,
//                                            sitemap, structured data
//   node site/check.mjs https://patchboard.run   the live site as well: status
//                                            codes, redirects, social images,
//                                            browser errors, other hosts
//
// `npm run site:check` runs the first on a fresh build, and CI runs it on
// every push. The Site workflow runs the second after Cloudflare deploys.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const ORIGIN = 'https://patchboard.run';

/** Every HTML file in the build, as [route, html]. 404.html is the not-found page, not a route. */
export function pagesIn(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = e.name;
      const p = join(d, f);
      if (e.isDirectory()) walk(p);
      else if (f.endsWith('.html')) {
        const rel = relative(dir, p).replace(/\\/g, '/');
        if (rel === '404.html') continue;
        out.push([rel === 'index.html' ? '/' : `/${rel.replace(/\.html$/, '')}`, readFileSync(p, 'utf8')]);
      }
    }
  };
  walk(dir);
  return out.sort(([a], [b]) => a.localeCompare(b));
}

const meta = (html, attr, name) => [...html.matchAll(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`, 'g'))].map((m) => m[1]);
const links = (html, rel) => [...html.matchAll(new RegExp(`<link rel="${rel}" href="([^"]*)"`, 'g'))].map((m) => m[1]);
const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const decode = (s) => s.replace(/&amp;/g, '&');
/** A file's text, or '' when it is missing (read once, not checked first). */
const readOr = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };

/** Problems in the build at `dir`, one line each. */
export function checkBuild(dir) {
  const wrong = [];
  const pages = pagesIn(dir);
  const byRoute = new Map(pages);
  const routeOf = (path) => (path === '' ? '/' : path.replace(/\/$/, '') || '/');
  const fileFor = (path) => (path === '/' ? 'index.html' : `${path.slice(1)}.html`);
  const indexable = [];
  const linkedFrom = new Map(pages.map(([r]) => [r, new Set()]));

  for (const [route, html] of pages) {
    const at = route;
    const canon = links(html, 'canonical');
    if (canon.length !== 1) { wrong.push(`${at}: ${canon.length} canonical links, not one`); continue; }
    if (canon[0] !== `${ORIGIN}${route === '/' ? '/' : route}`) wrong.push(`${at}: canonical is ${canon[0]}`);
    const robots = meta(html, 'name', 'robots');
    if (robots.length !== 1) wrong.push(`${at}: ${robots.length} robots tags, not one`);
    const index = robots[0] ? !/noindex/.test(robots[0]) : true;
    if (index) indexable.push(route);
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
    if (title.length < 30 || title.length > 70) wrong.push(`${at}: the title is ${title.length} characters, not 30 to 70`);
    if ((html.match(/<title>/g) ?? []).length !== 1) wrong.push(`${at}: not exactly one title`);
    const desc = meta(html, 'name', 'description');
    if (desc.length !== 1) wrong.push(`${at}: ${desc.length} descriptions, not one`);
    else if (desc[0].length < 70 || desc[0].length > 220) wrong.push(`${at}: the description is ${desc[0].length} characters, not 70 to 220`);
    if ((html.match(/<h1[ >]/g) ?? []).length !== 1) wrong.push(`${at}: not exactly one h1`);
    if (!/<html lang="[a-z]{2}/.test(html)) wrong.push(`${at}: no page language`);

    // Social cards: absolute addresses, the page's own URL, an image that exists.
    if (meta(html, 'property', 'og:url')[0] !== canon[0]) wrong.push(`${at}: og:url is not the canonical address`);
    for (const k of ['og:title', 'og:description', 'og:image', 'og:image:alt']) if (meta(html, 'property', k).length !== 1) wrong.push(`${at}: ${k} is missing or repeated`);
    for (const k of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) if (meta(html, 'name', k).length !== 1) wrong.push(`${at}: ${k} is missing or repeated`);
    for (const img of [...meta(html, 'property', 'og:image'), ...meta(html, 'name', 'twitter:image')]) {
      if (!img.startsWith(`${ORIGIN}/`)) wrong.push(`${at}: social image ${img} is not an absolute patchboard.run address`);
      else if (!existsSync(join(dir, img.slice(ORIGIN.length)))) wrong.push(`${at}: social image ${img} is not in the build`);
    }

    // Structured data parses, and every patchboard.run address in it is a page here.
    const lds = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)];
    if (!lds.length) wrong.push(`${at}: no structured data`);
    for (const m of lds) {
      let ld;
      try { ld = JSON.parse(m[1]); } catch { wrong.push(`${at}: the structured data does not parse`); continue; }
      const walk = (v) => {
        const u = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
        if (u && u.origin === ORIGIN) {
          const r = routeOf(u.pathname);
          if (/\.\w+$/.test(u.pathname)) { if (!existsSync(join(dir, u.pathname))) wrong.push(`${at}: structured data names ${v}, not in the build`); }
          else if (!byRoute.has(r)) wrong.push(`${at}: structured data names ${v}, not a page`);
        } else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
      };
      walk(ld);
      if (!JSON.stringify(ld).includes('"@context":"https://schema.org"')) wrong.push(`${at}: structured data has no schema.org context`);
    }

    // Links within the site land on a page, and on an id when they name one.
    const own = ids(html);
    for (const m of html.matchAll(/<a [^>]*href="([^"]*)"/g)) {
      const href = decode(m[1]);
      if (href === '' || href === '#') { wrong.push(`${at}: a link goes nowhere`); continue; }
      let u;
      try { u = new URL(href, `${ORIGIN}${route}`); } catch { wrong.push(`${at}: ${href} is not an address`); continue; }
      if (u.origin !== ORIGIN) continue;
      const r = routeOf(u.pathname);
      const target = byRoute.get(r);
      if (!target) { if (!existsSync(join(dir, u.pathname))) wrong.push(`${at}: ${href} is not a page`); continue; }
      if (r !== route) linkedFrom.get(r).add(route);
      const anchor = decode(u.hash.slice(1));
      if (anchor && !(r === route ? own : ids(target)).has(anchor)) wrong.push(`${at}: ${href} points at no id`);
      if (u.search) wrong.push(`${at}: ${href} carries a query`);
      if (/^(https?:)?\/\//.test(href)) wrong.push(`${at}: ${href} names the site in full; use a path`);
    }

    // Every file the page loads is in the build, addressed from the root.
    for (const m of html.matchAll(/(?:src|href)="([^"#]+)"|srcset="([^"]+)"/g)) {
      const refs = m[2] ? m[2].split(',').map((s) => s.trim().split(/\s+/)[0]) : [m[1]];
      for (const ref of refs) {
        if (/^(https?:|mailto:|data:)/.test(ref) || /^<a /.test(ref)) continue;
        const tag = html.slice(html.lastIndexOf('<', m.index), m.index);
        if (/^<a\b/.test(tag)) continue;
        if (!ref.startsWith('/')) { wrong.push(`${at}: ${ref} is addressed relative to the page`); continue; }
        if (!existsSync(join(dir, ref.split('?')[0]))) wrong.push(`${at}: ${ref} is not in the build`);
      }
    }
    for (const m of html.matchAll(/url\(([^)]+)\)/g)) {
      const ref = m[1].replace(/['"]/g, '');
      if (ref.startsWith('data:')) continue;
      if (!ref.startsWith('/') || !existsSync(join(dir, ref))) wrong.push(`${at}: the style loads ${ref}, not in the build from the root`);
    }
    // Scripts, styles, frames and pictures come from this site only.
    for (const m of html.matchAll(/<(script|link|img|source|iframe)\b[^>]*(?:src|href|srcset)="(https?:[^"]+)"/g)) {
      if (m[1] === 'link' && /rel="(canonical|alternate)"/.test(m[0])) continue;
      wrong.push(`${at}: loads ${m[2]} from another site`);
    }
  }

  // The sitemap lists every page a search engine may index, and only those.
  const sitemap = readOr(join(dir, 'sitemap.xml'));
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const want = indexable.map((r) => `${ORIGIN}${r}`);
  for (const u of want) if (!listed.includes(u)) wrong.push(`sitemap.xml leaves out ${u}`);
  for (const u of listed) if (!want.includes(u)) wrong.push(`sitemap.xml lists ${u}, which is not an indexable page`);
  const robotsTxt = readOr(join(dir, 'robots.txt'));
  if (!robotsTxt.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) wrong.push('robots.txt does not name the sitemap');
  if (/Disallow:\s*\/\s*$/m.test(robotsTxt)) wrong.push('robots.txt shuts the whole site');

  // Every indexable page can be reached from Home by ordinary links.
  const reach = new Set(['/']);
  const queue = ['/'];
  while (queue.length) {
    const r = queue.shift();
    for (const [to, from] of linkedFrom) if (from.has(r) && !reach.has(to)) { reach.add(to); queue.push(to); }
  }
  for (const r of indexable) if (!reach.has(r)) wrong.push(`${r}: no link reaches it from Home`);

  const notFound = readOr(join(dir, '404.html'));
  if (!notFound) wrong.push('there is no 404.html');
  else if (!/<meta name="robots" content="noindex"/.test(notFound)) wrong.push('404.html is not noindex');
  return { wrong, pages: pages.length, indexable };
}

/** Problems on the live site, after the build check. */
export async function checkLive(origin, indexable) {
  const wrong = [];
  const get = (u, opts = {}) => fetch(u, { redirect: 'manual', ...opts });
  for (const r of indexable) {
    const res = await get(`${origin}${r}`);
    if (res.status !== 200) { wrong.push(`${r}: answers ${res.status}`); continue; }
    const html = await res.text();
    if (/noindex/i.test(res.headers.get('x-robots-tag') ?? '')) wrong.push(`${r}: sent with X-Robots-Tag noindex`);
    for (const img of meta(html, 'property', 'og:image')) {
      const i = await get(img);
      if (i.status !== 200 || !/^image\//.test(i.headers.get('content-type') ?? '')) wrong.push(`${r}: social image ${img} answers ${i.status} ${i.headers.get('content-type')}`);
    }
  }
  for (const miss of ['/no-such-page', '/integrations/no-such-app', '/docker/extra', '/img/missing.webp']) {
    const res = await get(`${origin}${miss}`);
    if (res.status !== 404) wrong.push(`${miss}: answers ${res.status}, not 404`);
  }
  for (const f of ['/robots.txt', '/sitemap.xml', '/llms.txt']) if ((await get(`${origin}${f}`)).status !== 200) wrong.push(`${f} does not answer 200`);
  // One hop from every other name and scheme, path and query kept.
  if (origin === ORIGIN) {
    const path = '/docker?from=check&x=1';
    for (const from of ['http://patchboard.run', 'http://www.patchboard.run', 'https://www.patchboard.run', 'http://usepatchboard.com', 'https://usepatchboard.com', 'http://www.usepatchboard.com', 'https://www.usepatchboard.com']) {
      const res = await get(from + path);
      const to = res.headers.get('location');
      if (res.status !== 301 || to !== ORIGIN + path) wrong.push(`${from}${path}: ${res.status} to ${to}, not 301 to ${ORIGIN}${path}`);
    }
    const demo = await get('https://demo.patchboard.run/');
    if (!/noindex/i.test(demo.headers.get('x-robots-tag') ?? '')) wrong.push('demo.patchboard.run is not sent noindex');
  }
  // In a browser: no errors, nothing that fails to load, nothing from other
  // sites but Cloudflare's own analytics beacon.
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[1280, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      for (const r of indexable) {
        const errors = [];
        const hosts = new Set();
        page.removeAllListeners();
        page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        page.on('requestfailed', (q) => errors.push(`${q.url()} failed: ${q.failure()?.errorText}`));
        page.on('response', (q) => q.status() >= 400 && errors.push(`${q.url()} answered ${q.status()}`));
        page.on('request', (q) => { const u = new URL(q.url()); if (u.origin !== origin && u.protocol.startsWith('http')) hosts.add(u.host); });
        await page.goto(`${origin}${r}`, { waitUntil: 'networkidle' });
        await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((d) => setTimeout(d, 60)); } });
        await page.waitForTimeout(500);
        for (const e of errors) if (!/cloudflareinsights|cdn-cgi\/rum/.test(e)) wrong.push(`${r} at ${w}px: ${e}`);
        for (const host of hosts) if (host !== 'static.cloudflareinsights.com') wrong.push(`${r} at ${w}px: loads from ${host}`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  return wrong;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const target = process.argv[2] ?? 'site/dist';
  const live = /^https?:/.test(target);
  const dir = live ? (process.argv[3] ?? 'site/dist') : target;
  const { wrong, pages, indexable } = checkBuild(dir);
  if (live) wrong.push(...(await checkLive(target.replace(/\/$/, ''), indexable)));
  if (wrong.length) {
    console.error(wrong.join('\n'));
    process.exit(1);
  }
  console.log(`site: ${pages} pages, ${indexable.length} indexable, all in the sitemap and reachable from Home${live ? `; ${target} answers as built` : ''}.`);
}
