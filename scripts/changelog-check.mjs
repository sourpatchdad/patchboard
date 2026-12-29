// Release notes are read in the What's new sheet, so they stay short.
// Checks CHANGELOG.md from the top down to 1.33.0, the last release
// written the long way: an opening of a few sentences, lines grouped under
// New, Better, Fixed or Behind the scenes, and each line a bold headline
// with a sentence or two after it. Community contributions comes last, and
// each line there credits someone. A credit anywhere links a person's GitHub
// profile, then their pull request or issue. Run from the repository root.
import { readFileSync } from 'node:fs';
import { credits } from './contributors.mjs';

const COMMUNITY = 'Community contributions';
const GROUPS = ['New', 'Better', 'Fixed', 'Behind the scenes', COMMUNITY];
/** A name with an @, linked to that person or not. */
const NAMED = /(?<![\w/`])@[A-Za-z\d](?:-?[A-Za-z\d])*(?![\w/])/g;
const PROFILE = /\[@([\w-]+)\]\(https:\/\/github\.com\/\1\)/g;
const LAST_LONG = '1.33.0';
const MAX_HEADLINE = 12;
const MAX_LINE = 40;
const MAX_OPENING = 60;

/** Words a reader reads: a link counts by its text, not its address. */
const words = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`_]/g, '').split(/\s+/).filter(Boolean).length;

export function checkChangelog(text) {
  const problems = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let section = null;
  let opening = '';
  let item = null;
  const done = () => {
    if (item) {
      const head = /^\*\*(.+?)\*\*/.exec(item.text);
      const thanked = credits(item.text);
      const linked = item.text.match(PROFILE)?.length ?? 0;
      if ((item.group === COMMUNITY && !thanked.length) || linked !== (item.text.match(NAMED)?.length ?? 0) || thanked.some((c) => !c.for)) problems.push(`${section}: "${item.text.slice(0, 50)}" needs a link to each person's GitHub profile, then one to their pull request or issue`);
      if (item.group !== COMMUNITY && !head) problems.push(`${section}: a line starts without a bold headline: "${item.text.slice(0, 50)}"`);
      else if (head && words(head[1]) > MAX_HEADLINE) problems.push(`${section}: headline over ${MAX_HEADLINE} words: "${head[1]}"`);
      if (words(item.text) > MAX_LINE) problems.push(`${section}: "${(head?.[1] ?? item.text).slice(0, 50)}" runs ${words(item.text)} words; keep a line to ${MAX_LINE} and link to the docs for the rest`);
      if (!item.group) problems.push(`${section}: "${(head?.[1] ?? item.text).slice(0, 50)}" sits outside a group (${GROUPS.join(', ')})`);
    }
    item = null;
  };
  let group = null;
  let community = false;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      done();
      if (section && words(opening) > MAX_OPENING) problems.push(`${section}: the opening runs ${words(opening)} words; keep it to ${MAX_OPENING}`);
      section = line.slice(3).trim().split(/\s+/)[0];
      if (section === LAST_LONG) return problems;
      opening = '';
      group = null;
      community = false;
      continue;
    }
    if (!section) continue;
    if (line.startsWith('### ')) {
      done();
      group = line.slice(4).trim();
      if (!GROUPS.includes(group)) problems.push(`${section}: "### ${group}" isn't a group; use ${GROUPS.join(', ')}`);
      else if (community) problems.push(`${section}: ${COMMUNITY} goes last, after ${group}`);
      community ||= group === COMMUNITY;
      continue;
    }
    if (line.startsWith('- ')) {
      done();
      item = { text: line.slice(2).trim(), group };
    } else if (item && /^\s+\S/.test(line)) item.text += ` ${line.trim()}`;
    else {
      done();
      if (!group && line.trim()) opening += ` ${line}`;
    }
  }
  done();
  return problems;
}

if (process.argv[1]?.endsWith('changelog-check.mjs')) {
  const problems = checkChangelog(readFileSync('CHANGELOG.md', 'utf8'));
  if (problems.length) {
    console.error(`CHANGELOG.md needs to be shorter (docs/RELEASING.md, Writing the notes):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('changelog reads short');
}
