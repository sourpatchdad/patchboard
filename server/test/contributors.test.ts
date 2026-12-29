import { strict as assert } from 'node:assert';
import { test } from 'node:test';
// @ts-expect-error a plain .mjs script with no types
import { contributors } from '../../scripts/contributors.mjs';

const link = (name: string) => `[@${name}](https://github.com/${name})`;

test('contributors: each person once, in alphabetical order, without automated accounts', () => {
  const changelog = [
    '## 3.0.0', '', '### Fixed', '', `- **A fix.** An idea from ${link('only-an-idea')}.`, '',
    '### Community contributions', '', `- ${link('zoe')} and ${link('Ben-2')} sent a fix.`, `- ${link('dependabot')} and [@renovate[bot]](https://github.com/apps/renovate) sent updates.`, '',
    '## 2.0.0', '', '### Community contributions', '', `- ${link('ben-2')} made`, `  their first contribution, with ${link('adam')}.`, '',
    '### New', '', `- **A thing.** Asked for by ${link('someone')}.`,
  ].join('\n');
  assert.deepEqual(contributors(changelog), ['adam', 'Ben-2', 'zoe']);
  assert.deepEqual(contributors('## 1.0.0\n\n### New\n\n- **A thing.** It works.\n'), []);
});
