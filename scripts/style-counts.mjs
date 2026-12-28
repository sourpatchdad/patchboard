// Counts what the stylesheet and the pages still write by hand instead of
// taking from the shared scales and parts. Each count may only fall:
// scripts/style-counts.json holds the most there may be.
//
//   node scripts/style-counts.mjs           prints the counts
//   node scripts/style-counts.mjs --check   fails when one went up
//   node scripts/style-counts.mjs --write   saves lower counts, never higher ones

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const LIMITS = new URL('./style-counts.json', import.meta.url);
const SPACE = /^(padding|margin)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^(row-|column-)?gap$/;

/** Every declaration outside comments. Custom properties are where values belong, so they aren't counted. */
export function declarations(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...plain.matchAll(/(?<=[{;]\s*)(-{0,2}[a-z][\w-]*)\s*:\s*((?:url\([^)]*\)|"[^"]*"|'[^']*'|[^;{}"'])+)(?=[;}])/gi)]
    .map((m) => ({ prop: m[1], value: m[2].trim() }))
    .filter((d) => !d.prop.startsWith('--'));
}

export function counts(css, tsx) {
  const list = declarations(css);
  const of = (prop, value) => list.filter((d) => prop.test(d.prop)).reduce((n, d) => n + (d.value.match(value) ?? []).length, 0);
  const inPages = (re) => (tsx.match(re) ?? []).length;
  return {
    'type sizes': of(/^font(-size)?$/, /(?<![\w.-])\d*\.?\d+px/g),
    spaces: of(SPACE, /(?<![\w.])-?\d*\.?\d+px/g),
    corners: of(/radius$/, /(?<![\w.-])\d*\.?\d+px/g),
    durations: of(/^(transition|animation)(-duration|-delay)?$/, /(?<![\w.-])\d*\.?\d+m?s\b/g),
    colors: of(/./, /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi),
    '!important': of(/./, /!important/g),
    'raw buttons': inPages(/<button\b/g),
    'hand-built dialogs': inPages(/role="dialog"/g),
    'browser dialogs': inPages(/window\.(confirm|alert)\(/g),
  };
}

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

if (import.meta.main) {
  const now = counts(readFileSync('web/styles.css', 'utf8'), files('web').map((f) => readFileSync(f, 'utf8')).join('\n'));
  let most = {};
  try {
    most = JSON.parse(readFileSync(LIMITS, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT' || process.argv.includes('--check')) throw err;
  }
  const missing = Object.keys(now).filter((k) => most[k] === undefined);
  const up = Object.keys(now).filter((k) => now[k] > most[k]);
  for (const [k, n] of Object.entries(now)) console.log(`${k}: ${n}${most[k] === undefined ? '' : `, at most ${most[k]}`}`);
  if (process.argv.includes('--write')) writeFileSync(LIMITS, `${JSON.stringify(Object.fromEntries(Object.entries(now).map(([k, n]) => [k, Math.min(n, most[k] ?? n)])), null, 2)}\n`);
  else if (process.argv.includes('--check') && (up.length || missing.length)) {
    console.error(`More than before: ${[...up, ...missing].join(', ')}. Use a value from the scales in :root, or a shared part.`);
    process.exitCode = 1;
  }
}
