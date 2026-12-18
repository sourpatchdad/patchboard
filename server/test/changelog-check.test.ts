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
