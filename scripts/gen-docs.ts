// Writes the generated parts of the docs from the code they describe, so
// they can't drift: the integrations and presets tables in
// docs/INTEGRATIONS.md, and the README's count of integrations and its list of
// contributors, who are the people CHANGELOG.md credits.
// `npm run docs` writes; `npm run docs:check` (CI)
// fails if anything is out of date.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CATEGORIES, INTEGRATIONS } from '../shared/integrations.ts';
import { PRESETS } from '../shared/presets.ts';
// @ts-expect-error a plain .mjs script with no types
import { contributors } from './contributors.mjs';

const check = process.argv.includes('--check');
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const code = (vars: string[]) => vars.map((v) => `\`${v}\``).join(', ');

// A description's opening, as the app shows it before More (web/components/ui.tsx):
// one sentence, or two when the first is a word or two. The rest is in the app.
const opening = (text: string) => {
  const parts = text.split(/(?<=[.!?])\s+/);
  return parts.slice(0, parts[0].length < 24 && parts.length > 2 ? 2 : 1).join(' ');
};
const byId = new Map(INTEGRATIONS.map((i) => [i.id, i]));
const listed = CATEGORIES.flatMap(([, ids]) => ids);
const unlisted = INTEGRATIONS.filter((i) => !listed.includes(i.id)).map((i) => i.id);
const unknown = listed.filter((id) => !byId.has(id));
if (unlisted.length) throw new Error(`Put these in one of the CATEGORIES in shared/integrations.ts: ${unlisted.join(', ')}`);
if (unknown.length) throw new Error(`CATEGORIES in shared/integrations.ts lists ids that INTEGRATIONS there doesn't have: ${unknown.join(', ')}`);
const anchor = (name: string) => name.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/ /g, '-');

const integrations = [
  CATEGORIES.map(([cat, ids]) => `[${cat}](#${anchor(cat)}) (${ids.length})`).join(' · '),
  ...CATEGORIES.map(([cat, ids]) =>
    [
      `### ${cat}`,
      '',
      '| | What it adds | Turn on with | Where to find it |',
      '|---|---|---|---|',
      ...ids
        .map((id) => byId.get(id)!)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((i) => {
          const vars = [i.env.length ? code(i.env) : 'nothing to set', i.optional?.length ? `optional ${code(i.optional)}` : ''].filter(Boolean).join('; ');
          return `| <a id="${i.id}"></a>**${cell(i.name)}** | ${cell(opening(i.adds))} | ${vars} | ${cell(i.where ?? '')} |`;
        }),
    ].join('\n'),
  ),
].join('\n\n');

const presets = [
  '| App | Numbers you can show | Key |',
  '|---|---|---|',
  ...PRESETS.map((p) => {
    const key = !p.auth ? 'none needed' : p.auth.kind === 'basic' ? 'your login, typed as username:password' : (p.keyHelp ?? 'its API key');
    return `| **${cell(p.name)}** | ${cell(p.values.map((v) => v.label).join(', '))} | ${cell(key)} |`;
  }),
].join('\n');

const sections: Record<string, string> = { integrations, presets };
const path = 'docs/INTEGRATIONS.md';
const before = readFileSync(path, 'utf8');
let after = before;
for (const [name, body] of Object.entries(sections)) {
  const re = new RegExp(`(<!-- generated:${name} -->)[\\s\\S]*?(<!-- /generated -->)`);
  if (!re.test(after)) throw new Error(`${path}: no <!-- generated:${name} --> block`);
  after = after.replace(re, `$1\n${body}\n$2`);
}

// House style (stop-slop): no em dashes in anything a reader sees.
const prose = [
  'README.md',
  'CHANGELOG.md',
  'SECURITY.md',
  ...readdirSync('docs').filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
  ...readdirSync('web', { recursive: true }).filter((f) => /\.tsx$/.test(String(f))).map((f) => `web/${String(f).replaceAll('\\', '/')}`),
  'shared/integrations.ts',
  'shared/presets.ts',
];
const dashes = prose.filter((f) => readFileSync(f, 'utf8').includes('—'));
if (dashes.length) {
  console.error(`Em dashes in reader-facing text (house style: rewrite the sentence): ${dashes.join(', ')}`);
  process.exit(1);
}

// The README says how many integrations there are, once.
const readme = readFileSync('README.md', 'utf8');
const counted = /\[\d+ integrations\]\(docs\/INTEGRATIONS\.md\)/;
if (!counted.test(readme)) throw new Error('README.md: no "[N integrations](docs/INTEGRATIONS.md)" link to keep in step');
const people = /(<!-- generated:contributors -->)[\s\S]*?(<!-- \/generated -->)/;
if (!people.test(readme)) throw new Error('README.md: no <!-- generated:contributors --> block');
const { code: coders, ideas } = contributors(readFileSync('CHANGELOG.md', 'utf8')) as { code: string[]; ideas: string[] };
const named = [['Code contributions', coders], ['Ideas, feedback and bug reports', ideas]] as const;
const thanks = named.flatMap(([what, names]) => (names.length ? [`**${what}**\n\n${names.map((name) => `[@${name}](https://github.com/${name})`).join(' · ')}\n`] : [])).join('\n');
const readmeAfter = readme.replace(counted, `[${INTEGRATIONS.length} integrations](docs/INTEGRATIONS.md)`).replace(people, `$1\n${thanks}$2`);

if (check) {
  if (after !== before || readmeAfter !== readme) {
    console.error(`${after !== before ? path : 'README.md'} is out of date with ${after !== before ? 'shared/integrations.ts or shared/presets.ts' : 'shared/integrations.ts or the contributors in CHANGELOG.md'}. Run: npm run docs`);
    process.exit(1);
  }
  console.log('docs up to date');
} else {
  writeFileSync(path, after);
  if (readmeAfter !== readme) writeFileSync('README.md', readmeAfter);
  console.log(after === before && readmeAfter === readme ? 'docs already up to date' : `wrote ${[after !== before && path, readmeAfter !== readme && 'README.md'].filter(Boolean).join(' and ')}`);
}
