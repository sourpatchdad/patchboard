// Builds patchboard.run into site/dist: one landing page made from the
// repository itself. The integration list and its count come from
// shared/integrations.ts, the pictures from docs/screenshots, the numbers
// from the changelog, the tests and the catalogs, so the site cannot say
// something the app does not do.
//
//   npm run site            build into site/dist
//   npm run site:check      build without the network into a temporary
//                           folder and check the page says what the
//                           repository says; CI runs this
//
// Icons come from the same two icon sets the app uses and are kept in
// site/dist/icons between builds. An icon neither set draws goes in
// site/icons as <integration id>.png or .svg and is used first. Run from the repository root.
import { mkdirSync, writeFileSync, copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { INTEGRATIONS, CATEGORIES } from '../shared/integrations.ts';
const CHECK = process.argv.includes('--check');
const OUT = CHECK ? mkdtempSync(join(tmpdir(), 'pb-site-')).replace(/\\/g, '/') : (process.argv[2] ?? 'site/dist');
for (const d of ['', '/img', '/icons', '/fonts']) mkdirSync(OUT + d, { recursive: true });
for (const s of ['home', 'theme-graphite-light', 'container', 'stacks-updates', 'needs-you', 'server', 'upcoming', 'downloads', 'phone-home', 'phone-server', 'phone-container', 'phone-stacks', 'phone-upcoming', 'phone-weather', 'wall-clock']) copyFileSync(`docs/screenshots/${s}.webp`, `${OUT}/img/${s}.webp`);
copyFileSync('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', `${OUT}/fonts/geist.woff2`);
copyFileSync('web/public/favicon.png', `${OUT}/favicon.png`);
copyFileSync('web/public/favicon-light.png', `${OUT}/favicon-light.png`);
copyFileSync('web/public/icon-512.png', `${OUT}/icon-512.png`);
copyFileSync('site/site.css', `${OUT}/site.css`);
copyFileSync('docs/screenshots/panel.png', `${OUT}/img/panel.png`);
copyFileSync('docs/brand/social-preview.png', `${OUT}/social-preview.png`);

// Icon names as the app resolves them (web/lib/connect.ts), then both icon sets in turn.
const SLUG = { overseerr: 'seerr', qbit: 'qbittorrent', dockerhosts: 'docker', homeassistant: 'home-assistant', synology: 'synology-dsm', unifi: 'unifi', paperless: 'paperless-ngx', pbs: 'proxmox', pihole: 'pi-hole', adguard: 'adguard-home', uptimekuma: 'uptime-kuma', npm: 'nginx-proxy-manager', speedtest: 'speedtest-tracker', tessie: 'tesla', prometheus: 'prometheus', nut: 'nut', hardcover: 'hardcover', healthchecks: 'healthchecks' };
// Things that are not a product: drawn here in the page's own ink, 24 grid, 1.75 stroke.
const G = (d) => `<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const GLYPH = {
  weather: G('<circle cx="8" cy="8" r="3"/><path d="M8 2v1M2 8h1M3.8 3.8l.7.7M12.2 3.8l-.7.7M9 19h8a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.5A3.3 3.3 0 0 0 9 19Z"/>'),
  wake: G('<path d="M12 3v9"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>'),
  webhook: G('<circle cx="6" cy="17" r="2.5"/><circle cx="18" cy="17" r="2.5"/><circle cx="12" cy="6" r="2.5"/><path d="M12 8.5 8 15M8.5 17h7M13.5 8 17 14.8"/>'),
  email: G('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>'),
  calendar: G('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  checks: G('<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>'),
  backups: G('<path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z"/><path d="M4 7v10c0 1.700 3.6 3 8 3s8-1.300 8-3V7M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>'),
  updates: G('<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14"/>'),
  runbook: G('<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3Z"/><path d="M9 9h6M9 13h6"/>'),
  system: G('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.500h.01M7 16.500h.01"/>'),
};
const by = new Map(INTEGRATIONS.map((i) => [i.id, i]));
const have = {}, light = {}, miss = [];
const MISS = `${OUT}/icons/_missing.json`;
const missing = new Set(existsSync(MISS) ? JSON.parse(readFileSync(MISS, 'utf8')) : []);
const grab = async (url, file) => {
  if (existsSync(file)) return true;
  if (CHECK) return false;
  if (missing.has(url)) return false;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) { if (r.status === 404) missing.add(url); return false; }
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    return true;
  } catch { return false; }
};
const DASH = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons', SELF = 'https://cdn.jsdelivr.net/gh/selfhst/icons';
// Our own copies come first.
for (const f of existsSync('site/icons') ? readdirSync('site/icons') : []) {
  copyFileSync(`site/icons/${f}`, `${OUT}/icons/${f}`);
  have[f.replace(/\.\w+$/, '')] = f;
}
// Eight at a time: a cold build asks for a few hundred small files.
const fetchIcon = async (i) => {
  if (GLYPH[i.id] || have[i.id]) return;
  const slug = SLUG[i.id] ?? i.id;
  for (const [url, ext] of [[`${DASH}/svg/${slug}.svg`, 'svg'], [`${SELF}/svg/${slug}.svg`, 'svg'], [`${DASH}/png/${slug}.png`, 'png'], [`${SELF}/png/${slug}.png`, 'png']]) {
    if (await grab(url, `${OUT}/icons/${i.id}.${ext}`)) { have[i.id] = `${i.id}.${ext}`; break; }
  }
  if (!have[i.id]) { miss.push(i.id); return; }
  // A version drawn for dark backgrounds, where a set has one.
  if (await grab(`${DASH}/svg/${slug}-light.svg`, `${OUT}/icons/${i.id}-light.svg`)) light[i.id] = `${i.id}-light.svg`;
};
const line = [...INTEGRATIONS];
await Promise.all(Array.from({ length: 8 }, async () => { for (let i = line.shift(); i; i = line.shift()) await fetchIcon(i); }));
if (!CHECK) writeFileSync(MISS, JSON.stringify([...missing]));
// Width and height of a WebP or PNG, so every picture reserves its space before it loads.
const size = (file) => { const b = readFileSync(file); if (b.toString('latin1', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)]; const k = b.toString('latin1', 12, 16); if (k === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]; if (k === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1]; } return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; };
const wh = (name) => { const [w, h] = size(`${OUT}/img/${name}`); return `width="${w}" height="${h}"`; };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const first = (s) => esc(s.replace(/^Required\.\s*/, '').split(/(?<=\.)\s/)[0]);
// Drawn in one ink with no version for the other background: turned over there.
const TURN = { portainer: 'turn-d', backrest: 'turn-d', sitewatcher: 'turn-d', healthchecks: 'turn-l' };
const pic = (i, attrs0 = '') => { const attrs = attrs0 + (TURN[i.id] ? ` class="${TURN[i.id]}"` : ''); return light[i.id] && TURN[i.id] !== 'turn-d' ? `<picture><source media="(prefers-color-scheme: dark)" srcset="icons/${light[i.id]}"><img src="icons/${have[i.id]}" alt="" ${attrs}></picture>` : `<img src="icons/${have[i.id]}" alt="" ${attrs}>`; };
const icon = (i) => GLYPH[i.id] ?? (have[i.id] ? pic(i, 'loading="lazy" width="28" height="28"') : `<span class="mono">${esc(i.name[0])}</span>`);
const MARK = `<svg class="mark" viewBox="0 0 300 334" aria-hidden="true"><path class="bowl" d="M0 12Q0 0 12 0H185A115 115 0 0 1 185 230H76L0 190V162H185A47 47 0 0 0 185 68H12Q0 68 0 56Z"/><path fill="#3b82f6" d="M0 190L76 230V290.98A5 5 0 0 1 73.33 295.41L7.33 330.14A5 5 0 0 1 0 325.72Z"/></svg>`;
const withIcon = INTEGRATIONS.filter((i) => have[i.id]);
// Scattered start places for the scroll moment: a ring-ish spread, set once so it never jumps.
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
// A grid above and below the sentence, each icon nudged inside its own cell, so none covers another.
const cells = []; for (const y of [-38, -28.5, -19, 19, 28.5, 38]) for (let c = 0; c < 11; c++) cells.push([-43 + c * 8.6, y]);
for (let k = cells.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [cells[k], cells[j]] = [cells[j], cells[k]]; }
const float = withIcon.slice(0, 44).map((i, n) => { const [cx, cy] = cells[n]; const x = cx + (rnd() - 0.5) * 2.4, y = cy + (rnd() - 0.5) * 2.4; return pic(i, `width="44" height="44" style="--x:${x.toFixed(1)}vw;--y:${y.toFixed(1)}vh;--s:${(0.75 + rnd() * 0.45).toFixed(2)};--d:${(rnd() * 0.25).toFixed(2)}"`); }).join('');
// Words people search by that an integration's own text does not use.
const ALSO = { truenas: 'zfs nas pool', unraid: 'nas array', synology: 'nas', qnap: 'nas', plex: 'movies films tv shows music', jellyfin: 'movies films tv shows music', emby: 'movies films tv shows music', tautulli: 'plex stats history', tracearr: 'streams stats', sonarr: 'tv shows series episodes', radarr: 'movies films', lidarr: 'music albums', readarr: 'books ebooks', navidrome: 'music', audiobookshelf: 'audiobooks podcasts', kavita: 'books comics manga', komga: 'comics manga', overseerr: 'requests overseerr jellyseerr', prowlarr: 'indexers', bazarr: 'subtitles', qbit: 'torrents', transmission: 'torrents', deluge: 'torrents', sabnzbd: 'usenet', nzbget: 'usenet', tailscale: 'vpn', pihole: 'dns ads', adguard: 'dns ads', unifi: 'wifi network ubiquiti', traefik: 'proxy', npm: 'proxy', authentik: 'sso login', immich: 'photos', frigate: 'cameras nvr', homeassistant: 'smart home lights', tessie: 'tesla car', nut: 'ups battery power', scrutiny: 'smart disks drives', proxmox: 'vm virtual machines lxc', pbs: 'backups proxmox', backrest: 'backups restic', paperless: 'documents', nextcloud: 'files cloud', miniflux: 'rss feeds news', fastmail: 'mail email', mailcow: 'mail email', uptimekuma: 'uptime monitoring', gatus: 'uptime monitoring', healthchecks: 'cron monitoring', grafana: 'graphs', prometheus: 'metrics', netdata: 'metrics', glances: 'metrics', beszel: 'metrics', speedtest: 'internet speed', bitaxe: 'bitcoin miner', gitea: 'git', portainer: 'docker containers', dozzle: 'logs', diun: 'image updates', syncthing: 'sync files', wake: 'wake on lan wol', weather: 'forecast' };
const cats = CATEGORIES.map(([name, ids]) => `<section class="cat"><h3>${name}</h3><ul>${ids.map((id) => by.get(id)).filter(Boolean).map((i) => `<li data-k="${esc(`${i.name} ${i.adds} ${ALSO[i.id] ?? ''} ${name}`).replace(/"/g, '&quot;')}"><details name="int"><summary>${icon(i)}<b>${esc(i.name)}</b></summary><p>${first(i.adds)} <a href="https://github.com/sourpatchdad/patchboard/blob/main/docs/INTEGRATIONS.md#${name.toLowerCase().replace(/ /g, '-')}">How to connect it</a></p></details></li>`).join('')}</ul></section>`).join('');
// A phone gets the phone's own screenshot of the same page: the wide one is unreadable at that size.
const feature = (img, small, title, body, alt, flip) => `<section class="feat${flip ? ' flip' : ''}"><div><h2>${title}</h2><p>${body}</p></div><figure class="crop"><picture><source media="(max-width: 760px)" srcset="img/${small}.webp" ${wh(small + '.webp')}><img src="img/${img}.webp" alt="${alt}" loading="lazy" ${wh(img + '.webp')}></picture></figure></section>`;
// The numbers the open source section shows, counted from the repository at build time.
const releases = (readFileSync('CHANGELOG.md', 'utf8').match(/^## \d/gm) ?? []).length;
const tests = readdirSync('server/test').filter((f) => f.endsWith('.test.ts')).reduce((n, f) => n + (readFileSync(`server/test/${f}`, 'utf8').match(/^\s*test\(/gm) ?? []).length, 0);
const languages = 1 + readdirSync('web/i18n').filter((f) => f.endsWith('.json')).length;
let stars = 0;
if (!CHECK) try { stars = (await (await fetch('https://api.github.com/repos/sourpatchdad/patchboard', { signal: AbortSignal.timeout(8000) })).json()).stargazers_count ?? 0; } catch {}
const GH = '<svg class="gh" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.170-.89-1.170-.73-.5.06-.49.06-.49.8.06 1.230.83 1.230.83.71 1.220 1.870.87 2.330.66.07-.52.28-.87.5-1.070-1.780-.2-3.640-.89-3.640-3.950 0-.87.31-1.590.82-2.150-.08-.2-.36-1.020.08-2.120 0 0 .67-.21 2.2.82a7.600 7.600 0 0 1 4 0c1.530-1.040 2.200-.82 2.200-.82.44 1.100.16 1.920.08 2.120.51.56.82 1.270.82 2.150 0 3.070-1.870 3.750-3.650 3.950.29.25.54.73.54 1.480v2.190c0 .21.15.46.55.38A8 8 0 0 0 8 0Z"/></svg>';
const starChip = stars ? `<span class="chip">\u2605 ${stars}</span>` : '';
// Sources flowing into the mark: one line per category, drawn once.
const flow = (() => { const names = CATEGORIES.map(([n]) => n), H = 34, h = names.length * H; return `<svg class="flow" viewBox="0 0 420 ${h}" role="img" aria-label="Seven kinds of source feed one page">${names.map((n, i) => { const y = i * H + H / 2; return `<text x="0" y="${y + 4}">${n}</text><path d="M168 ${y}C260 ${y} 250 ${h / 2} 340 ${h / 2}"/>`; }).join('')}<g transform="translate(352 ${h / 2 - 29}) scale(0.175)"><path class="bowl" d="M0 12Q0 0 12 0H185A115 115 0 0 1 185 230H76L0 190V162H185A47 47 0 0 0 185 68H12Q0 68 0 56Z"/><path fill="#3b82f6" d="M0 190L76 230V290.98A5 5 0 0 1 73.33 295.41L7.33 330.14A5 5 0 0 1 0 325.72Z"/></g></svg>`; })();
const N = INTEGRATIONS.length;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Patchboard: a self-hosted dashboard for your home server</title>
<meta name="description" content="Patchboard is a free, open source, self-hosted dashboard and start page for a home server. It reads Docker, finds your apps and puts what is broken at the top. ${N} integrations.">
<link rel="canonical" href="https://patchboard.run/"><meta property="og:title" content="Patchboard: a self-hosted dashboard for your home server"><meta property="og:description" content="Free and open source. It reads Docker, finds your apps and puts what is broken at the top."><meta property="og:image" content="https://patchboard.run/social-preview.png"><meta property="og:url" content="https://patchboard.run/"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="favicon.png" media="(prefers-color-scheme: dark)"><link rel="icon" href="favicon-light.png" media="(prefers-color-scheme: light)"><link rel="apple-touch-icon" href="icon-512.png"><link rel="preload" href="fonts/geist.woff2" as="font" type="font/woff2" crossorigin><style>${readFileSync('site/site.css', 'utf8')}</style><script>document.documentElement.className='js'</script></head><body>
<a class="skip" href="#main">Skip to the page</a><header class="top"><a class="brand" href="/">${MARK}<span>Patchboard</span></a><nav><a href="#integrations">Integrations</a><a href="https://github.com/sourpatchdad/patchboard#docs">Docs</a><a class="ghlink" href="https://github.com/sourpatchdad/patchboard">${GH}GitHub${starChip}</a><a class="navbtn" href="#install">Install</a></nav></header>
<main id="main">
<section class="hero"><h1>The dashboard that tells you what’s broken.</h1><p class="lede">Patchboard is a free, self-hosted start page for a home server. It reads Docker, finds your apps, and puts a stopped container, a full pool or a stuck download at the top, one click from the fix.</p><p class="cta"><a class="btn solid" href="#install">Install</a><a class="btn" href="https://demo.patchboard.run">Try the demo</a><a class="link" href="https://github.com/sourpatchdad/patchboard/blob/main/docs/TOUR.md">Take the tour</a></p><p class="note">Free and open source. No account, no telemetry.</p><figure class="shot"><picture><source media="(max-width: 760px)" srcset="img/phone-home.webp"><source media="(prefers-color-scheme: light)" srcset="img/theme-graphite-light.webp"><img src="img/home.webp" ${wh('home.webp')} fetchpriority="high" alt="Patchboard's Home page: what needs you, the server, apps, what is playing, this week's releases"></picture><img class="callout" src="img/needs-you.webp" ${wh('needs-you.webp')} alt="The card at the top of Home, enlarged: 8 things need you. unpackerr is not running, with Start beside it. The garage camera is offline. Storage is 87% full."></figure></section>
<section class="moment" aria-label="${N} integrations on one page"><div class="stage"><div class="float">${float}</div><div class="say"><p class="a">A home server means thirty open tabs.</p><div class="b"><p><b>${N}</b> integrations on one page.</p><figure class="rack"><picture><source media="(prefers-color-scheme: light)" srcset="img/theme-graphite-light.webp"><img src="img/home.webp" alt="Home, with every app in one grid" ${wh('home.webp')}></picture></figure></div></div></div></section>
${feature('container', 'phone-container', 'Each problem opens on its fix.', 'A stopped container has Start beside it on Home. Its own page shows when it stopped, its last log lines and the notes you keep on it, so you read what happened before you act.', 'The page for one container: its state, its last log lines and its notes')}
${feature('stacks-updates', 'phone-stacks', 'Update every container from one button.', 'Press and hold Update all and each waiting container updates in turn. Patchboard rolls back any container that comes back unhealthy and sends you one message when the run ends.', 'The Stacks page, showing the containers with an image update waiting', 1)}
${feature('server', 'phone-server', 'Disks, pools and temperatures on one page.', 'TrueNAS, Unraid, Synology, QNAP and Proxmox report to the Server page. When a drive runs hot or a pool fills up, Home says so in one line at the top.', 'The Server page: pools, disks and their temperatures')}
${feature('upcoming', 'phone-upcoming', 'Media, downloads and the week ahead.', 'You see what is playing on Plex, Jellyfin or Emby, what Sonarr and Radarr expect this week, and which downloads are stuck.', 'The Upcoming page: this week\'s episodes and films by day', 1)}
<section class="feat phone flip"><div><h2>An app on your home screen.</h2><p>Add Patchboard to an iPhone or Android home screen and it opens like an app. It has its own layout for a small screen and sends alerts through ntfy, Gotify, Pushover, Discord or email.</p></div><figure><picture><source media="(max-width: 760px)" srcset="img/phone-weather.webp" ${wh('phone-weather.webp')}><img src="img/phone-home.webp" alt="Patchboard on a phone" loading="lazy" ${wh('phone-home.webp')}></picture></figure></section>
<section class="feat"><div><h2>A wall tablet or an e-ink panel.</h2><p>Open Patchboard on an old tablet and it becomes a wall display: the clock, the weather and what needs you. An e-ink panel gets its own page in black and white.</p></div><figure class="pair"><img src="img/wall-clock.webp" alt="A wall display: a large clock, the weather and what needs you" loading="lazy" ${wh('wall-clock.webp')}><img class="ink" src="img/panel.png" alt="The e-ink page in black and white" loading="lazy" ${wh('panel.png')}></figure></section>
<section id="integrations" class="ints"><div class="ints-head"><div><h2>${N} integrations</h2><p class="lede">You turn each one on with an address and a key. There is no YAML to write.</p></div>${flow}</div><input class="find" type="search" placeholder="Find an integration" aria-label="Find an integration"><p class="count" role="status"></p><p class="none" role="status" hidden>Nothing matches that. Try the app’s name, or <a href="https://github.com/sourpatchdad/patchboard/issues/new/choose">ask for it on GitHub</a>.</p>${cats}</section>
<section class="open"><h2>The whole thing is open source.</h2><p class="lede">The license is AGPL-3.0 and the code is on GitHub. Patchboard asks for no account, sends no data home and has no paid version.</p>
<dl class="stats"><div><dt>${releases}</dt><dd>releases</dd></div><div><dt>${tests}</dt><dd>tests on every change</dd></div><div><dt>${languages}</dt><dd>languages</dd></div></dl>
<p class="cta"><a class="btn" href="https://github.com/sourpatchdad/patchboard">${GH}Patchboard on GitHub${starChip}</a><a class="link" href="https://github.com/sourpatchdad/patchboard/blob/main/.github/CONTRIBUTING.md">Contributing</a><a class="link" href="https://github.com/sourpatchdad/patchboard/blob/main/CHANGELOG.md">Changelog</a><a class="link" href="https://github.com/sponsors/sourpatchdad">Sponsor</a></p></section>
<section id="install" class="install"><h2>Install Patchboard</h2><p class="lede">Patchboard runs as one container.</p><div class="runs"><div class="run"><div class="runhead"><h3>Try it with sample data</h3><button class="copy" type="button" aria-label="Copy the demo command">Copy</button></div><p>Nothing is saved. Ctrl-C stops it. The same demo runs at <a href="https://demo.patchboard.run">demo.patchboard.run</a>.</p><div class="code"><pre><code>docker run --rm -p 3200:3200 -e DEMO=1 ghcr.io/sourpatchdad/patchboard:latest</code></pre></div></div><div class="run"><div class="runhead"><h3>Install it</h3><button class="copy" type="button" aria-label="Copy the install commands">Copy</button></div><p>Your settings stay in a <code>data</code> folder next to the compose file.</p><div class="code"><pre><code>mkdir patchboard &amp;&amp; cd patchboard
curl -fsSL https://raw.githubusercontent.com/sourpatchdad/patchboard/main/examples/docker-compose.yml -o docker-compose.yml
docker compose up -d</code></pre></div></div></div><p class="after">Then open <code>http://your-server:3200</code>. It needs Docker with Compose. Sign-in is off until you set a password in Settings. Patchboard uses the Docker socket to read your containers and to start, stop and update them. <a href="https://github.com/sourpatchdad/patchboard/blob/main/SECURITY.md">SECURITY.md</a> lists what it can touch and how to narrow it with a socket proxy.</p><p><a class="btn solid" href="https://github.com/sourpatchdad/patchboard#install">Install guide</a><a class="btn" href="https://github.com/sourpatchdad/patchboard">Source on GitHub</a></p></section>
<p class="said" role="status"></p></main>
<footer>${MARK}<p>Free and open source under AGPL-3.0. No account, no telemetry.</p><p class="foot-links"><a href="https://github.com/sourpatchdad/patchboard#docs">Docs</a><a href="https://github.com/sourpatchdad/patchboard/discussions">Discussions</a><a href="https://github.com/sourpatchdad/patchboard/releases">Releases</a><a href="https://github.com/sponsors/sourpatchdad">Sponsor</a><a href="https://github.com/sourpatchdad/patchboard">GitHub</a></p></footer>
<script>
const m=document.querySelector('.moment'),still=matchMedia('(prefers-reduced-motion: reduce)');
function tick(){const r=m.getBoundingClientRect(),p=still.matches?1:Math.min(1,Math.max(0,-r.top/(r.height-innerHeight)));m.style.setProperty('--p',p.toFixed(3));}
addEventListener('scroll',tick,{passive:true});addEventListener('resize',tick);tick();
for(const b of document.querySelectorAll('.copy'))b.onclick=async()=>{const c=b.closest('.run').querySelector('pre code');const s=document.querySelector('.said');try{await navigator.clipboard.writeText(c.textContent);b.textContent='Copied';s.textContent='Copied';}catch{getSelection().selectAllChildren(c);b.textContent='Press Ctrl-C or ⌘C';}setTimeout(()=>{b.textContent='Copy';s.textContent='';},1800);};
const find=document.querySelector('.find'),none=document.querySelector('.none'),count=document.querySelector('.count');
const plain=(x)=>x.toLowerCase().replace(/[^a-z0-9]/g,''),words=(x)=>x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);for(const li of document.querySelectorAll('.cat li')){li.w=words(li.dataset.k);li.n=plain(li.querySelector('b').textContent);}find.oninput=()=>{const q=plain(find.value),qs=words(find.value);let any=false,all=0;for(const c of document.querySelectorAll('.cat')){let n=0;for(const li of c.querySelectorAll('li')){const hit=!q||li.n.includes(q)||qs.every((a)=>li.w.some((b)=>b.startsWith(a)));li.hidden=!hit;if(hit)n++;}c.hidden=!n;all+=n;if(n)any=true;}none.hidden=any;count.textContent=q&&any?all+' of '+${N}:'';};
</script></body></html>`;
writeFileSync(`${OUT}/index.html`, html);
if (CHECK) {
  const wrong = [];
  if (!html.includes(`<h2>${N} integrations</h2>`)) wrong.push('the integrations heading does not carry the count');
  for (const i of INTEGRATIONS) if (!html.includes(`<b>${esc(i.name)}</b>`)) wrong.push(`${i.name} is not on the page`);
  for (const [label, n] of [['releases', releases], ['tests', tests], ['languages', languages]]) if (!(n > 0)) wrong.push(`no ${label} counted`);
  if (/href="#"/.test(html)) wrong.push('a link goes nowhere');
  // Each Copy button takes the commands in its own block, not a word from the sentence above them.
  for (const run of html.split('<div class="run">').slice(1)) if (!/<pre><code>(docker|mkdir) /.test(run)) wrong.push('a Copy button has no command block to copy');
  if (!html.includes("querySelector('pre code')")) wrong.push('Copy does not read the command block');
  if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
  console.log(`site: ${N} integrations, ${releases} releases, ${tests} tests, ${languages} languages; every integration is on the page.`);
} else console.log('icons', Object.keys(have).length, 'glyphs', Object.keys(GLYPH).length, 'light versions', Object.keys(light).length, 'of', N, '; missing:', miss.join(' '));
