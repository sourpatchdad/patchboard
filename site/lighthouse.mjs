// Runs Lighthouse against the live site, as a phone and as a desktop, and
// fails when any score is under 90.
//
//   npm run site:lighthouse                 checks https://patchboard.run
//   npm run site:lighthouse -- <address>    checks another address
//
// Needs Chrome on the machine. Lighthouse itself is fetched by npx, so it is
// not one of the app's dependencies.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = process.argv[2] ?? 'https://patchboard.run';
const dir = mkdtempSync(join(tmpdir(), 'pb-lh-'));
let low = false;
for (const form of ['mobile', 'desktop']) {
  const out = join(dir, `${form}.json`);
  const args = ['-y', 'lighthouse', url, '--quiet', '--chrome-flags=--headless=new --no-sandbox', '--only-categories=performance,accessibility,best-practices,seo', '--output=json', `--output-path=${out}`];
  if (form === 'desktop') args.push('--preset=desktop');
  // A shared runner's speed swings from one run to the next, so a low run gets two more tries and the best one counts.
  let report, scores;
  for (let run = 0; run < 3; run++) {
    execFileSync('npx', args, { stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
    const next = JSON.parse(readFileSync(out, 'utf8'));
    const got = Object.values(next.categories).map((c) => [c.title, Math.round(c.score * 100)]);
    const sum = (list) => list.reduce((a, [, n]) => a + n, 0);
    if (!scores || sum(got) > sum(scores)) [report, scores] = [next, got];
    if (scores.every(([, n]) => n >= 90)) break;
  }
  console.log(`${form}: ${scores.map(([t, n]) => `${t} ${n}`).join(', ')}`);
  for (const a of Object.values(report.audits)) if (a.score !== null && a.score < 0.9 && ['binary', 'numeric', 'metricSavings'].includes(a.scoreDisplayMode)) console.log(`  ${a.title}${a.displayValue ? ` (${a.displayValue})` : ''}`);
  if (scores.some(([, n]) => n < 90)) low = true;
}
if (low) { console.error('A Lighthouse score is under 90.'); process.exit(1); }
