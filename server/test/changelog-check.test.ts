import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error a plain .mjs script with no types
import { checkChangelog } from '../../scripts/changelog-check.mjs';

const tail = '\n## 1.33.0 (2026-12-15)\n\n- A long line from before the rule, left alone because it predates it and runs on and on.\n';

test('changelog: the repository notes read short', () => {
  assert.deepEqual(checkChangelog(readFileSync('CHANGELOG.md', 'utf8')), []);
});

test('changelog: grouped bold lines pass; ungrouped, unbolded, long or misgrouped ones fail', () => {
  const ok = '# Changelog\n\n## Unreleased\n\nA short opening.\n\n### New\n\n- **A thing.** It does one useful job, [docs](https://example.org/a/very/long/link).\n' + tail;
  assert.deepEqual(checkChangelog(ok), []);
  const long = `## Unreleased\n\n### Better\n\n- **Long.** ${'word '.repeat(45)}\n${tail}`;
  assert.match(checkChangelog(long).join(), /runs 46 words/);
  assert.match(checkChangelog(`## Unreleased\n\n- **Loose.** No group.\n${tail}`).join(), /outside a group/);
  assert.match(checkChangelog(`## Unreleased\n\n### New\n\n- Plain start.\n${tail}`).join(), /without a bold headline/);
  assert.match(checkChangelog(`## Unreleased\n\n### Changes\n\n- **A.** B.\n${tail}`).join(), /isn't a group/);
});

test('changelog: a contributor is named with a link to their profile and their pull request, last', () => {
  const person = '[@someone](https://github.com/someone)';
  const pull = '[#7](https://github.com/sourpatchdad/patchboard/pull/7)';
  const notes = (line: string, after = '') => `## Unreleased\n\n### Community contributions\n\nWelcome to our newest contributor.\n\n- ${line}\n\nThanks.\n${after}${tail}`;
  assert.deepEqual(checkChangelog(notes(`${person} made their first contribution in ${pull}, fixing a price.`)), []);
  assert.match(checkChangelog(notes(`@someone made their first contribution in ${pull}.`)).join(), /needs a link/);
  assert.match(checkChangelog(notes(`${person} made their first contribution in #7.`)).join(), /needs a link/);
  assert.match(checkChangelog(notes(`[@someone](https://github.com/someone-else) sent ${pull}.`)).join(), /needs a link/);
  assert.deepEqual(checkChangelog(notes(`${person} reported the bug in ${pull.replace('/pull/', '/issues/')}.`)), []);
  const fixed = (line: string) => checkChangelog(`## Unreleased\n\n### Fixed\n\n- **A.** ${line}\n${tail}`);
  assert.deepEqual(fixed(`Thanks to ${person} for the report (${pull.replace('/pull/', '/issues/')}).`), []);
  assert.deepEqual(fixed('Set `@media` or write to someone@example.org.'), []);
  assert.match(fixed('Thanks to @someone (#7).').join(), /needs a link/);
  assert.match(fixed(`Thanks to ${person} for the idea.`).join(), /needs a link/);
  assert.match(checkChangelog(notes(`${person} sent ${pull}.`, '\n### Fixed\n\n- **A.** B.\n')).join(), /goes last/);
});
