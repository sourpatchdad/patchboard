import './isolate.ts';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// The demo, the tests and the docs use one made-up household. A real address,
// name or path copied in by mistake is published with them, so anything that
// looks like one has to be in these lists. A line that needs another says
// `names-ok: <why>`.
const PEOPLE = ['Sam', 'Kit', 'Jo', 'Riley', 'Alex', 'Zed', 'Guest', 'Someone', 'You', 'Owner', 'Visitor'];
const TAILNETS = ['tail1234', 'tailnet', 'your-tailnet'];
const EMAILS = ['github@nbnstack.com', 'git@github.com'];
const EMAIL_DOMAINS = /(^|\.)(example\.(com|org|net)|home\.arpa)$|\.(invalid|test|example|jpg|png|webp|lan|local)$/i;
const NETS = ['192.168.0.', '192.168.1.', '10.0.0.', '172.16.', '172.17.', '172.18.', '172.19.', '172.20.', '172.30.', '100.64.0.'];
const MACS = ['aa:bb:cc:dd:ee:ff', '00:11:22:33:44:55', '11:22:33:44:55:66'];
const POOLS = ['tank', 'fast', 'user', 'cache', 'backup', 'data', 'media', 'disk1', 'remotes', 'pool', 'ssd', 'nas', 'real'];
const PLACES = [[33.95, -117.4], [42.25, -82.96], [41.5, -93]];

const FIXTURES = /^(server\/demo|server\/test\/|scripts\/|examples\/|docs\/|README|web\/board\/Gallery|server\/firstrun)/;
const SAMPLES = /^(server\/demo|server\/test\/)/;
const has = (list: string[], v: string) => list.some((x) => x.toLowerCase() === v.toLowerCase());

type Rule = [what: string, find: RegExp, fine: (m: RegExpMatchArray) => boolean, where?: RegExp];
const RULES: Rule[] = [
  ['email', /(?<![\w./:@-])[\w.+-]+@([\w-]+(?:\.[\w-]+)*\.[a-z]{2,})\b/gi, (m) => EMAIL_DOMAINS.test(m[1]) || has(EMAILS, m[0])],
  ['tailnet name', /\b([\w-]+)\.ts\.net\b/gi, (m) => has(TAILNETS, m[1])],
  ['private address', /(?<![\d.])(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}(?![\d.])/g, (m) => NETS.some((n) => m[0].startsWith(n)) || m[0].endsWith('.0')],
  ['hardware address', /\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, (m) => has(MACS, m[0]) || /aa:bb:cc$/i.test(m[0])],
  ['vehicle number', /\b(?:5YJ|7SA|LRW|XP7|SFZ)[A-HJ-NPR-Z0-9]{14}\b/g, () => false],
  ['person', /\b(?:user|userName|username|user_name|displayName|requestedBy|requester|friendly_name|person)['"]?\s*[:=]\s*['"]([A-Z][a-zé]+(?: [A-Z][a-zé]+)?)['"]/g, (m) => has(PEOPLE, m[1]), SAMPLES],
  ['pool or share', /\/mnt\/([A-Za-z][\w-]*)/g, (m) => has(POOLS, m[1]), FIXTURES],
  ['coordinates', /\blat(?:itude)?['"]?\s*[:=]\s*(-?\d{1,2}\.\d+)[^\n]{0,30}?\blon(?:gitude)?['"]?\s*[:=]\s*(-?\d{1,3}\.\d+)/g, (m) => PLACES.some(([a, b]) => a === +m[1] && b === +m[2]), FIXTURES],
];

function look(file: string, text: string): string[] {
  const bad: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (line.includes('names-ok:')) return;
    for (const [what, find, fine, where] of RULES) {
      if (where && !where.test(file)) continue;
      for (const m of line.matchAll(find)) if (!fine(m)) bad.push(`${file}:${i + 1} ${what}: ${m[0]}`);
    }
  });
  return bad;
}

const BINARY = /\.(png|webp|jpe?g|gif|ico|woff2?|ttf|bmp|gz)$/;
/** What the repository publishes: git's list, or every file but the installed and built ones where there is no git. */
function files(): string[] {
  const git = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1e8 });
  const list = git.status === 0 && git.stdout ? git.stdout.split('\0') : (readdirSync('.', { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/')).filter((f) => !/(^|\/)(node_modules|dist|\.git|data)\//.test(f) && /\.\w+$/.test(f));
  return list.filter((f) => f && !BINARY.test(f) && !/(^|\/)(package-lock\.json|LICENSE)$/.test(f));
}

test('nothing published looks like a real person, place or address', () => {
  const list = files();
  assert.ok(list.length > 400, `only ${list.length} files found`);
  const bad = list.flatMap((f) => {
    try {
      return look(f, readFileSync(join('.', f), 'utf8'));
    } catch {
      return []; // Deleted here and not yet committed, or a folder with a dot in its name.
    }
  });
  assert.deepEqual(bad, [], 'use the made-up household, or add names-ok: and why');
});

test('the check sees each kind, and leaves ordinary lines alone', () => {
  // Built from pieces, so this file doesn't hold what it looks for.
  const at = '@';
  const planted: [string, string][] = [
    ['server/demo.ts', `from: 'pat${at}realmail.com'`],
    ['docs/INSTALL.md', `https://box.tail9abc.${'ts.net'}`],
    ['server/test/a.test.ts', `http://192.168.${'44.7'}:80`],
    ['shared/a.ts', `mac 3c:22:${'fb:01:02:03'}`],
    ['server/demo.ts', `vin ${'5YJ'}3E1EA7KF317000`],
    ['server/demo.ts', `{ user: '${'Pat'}rick' }`],
    ['docs/BACKUP.md', `/mnt/${'big'}box/apps`],
    ['server/demo.ts', `lat: ${'12.34'}56, lon: -98.7654`],
  ];
  for (const [f, line] of planted) assert.equal(look(f, line).length, 1, line);
  for (const [f, line] of [['server/demo.ts', "{ user: 'Kit' }"], ['docs/INSTALL.md', 'http://192.168.1.20:3000'], ['docs/INSTALL.md', '/mnt/tank/apps'], ['web/a.ts', "{ user: 'Anything' }"], ['README.md', 'version 10.1.0'], ['server/demo.ts', `x names-ok: a test /mnt/${'big'}box`]]) assert.deepEqual(look(f, line), [], line);
});
