import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error a plain .mjs script with no types
import { contributors } from '../../scripts/contributors.mjs';

const who = (name: string) => `[@${name}](https://github.com/${name})`;
const pull = (n: number) => `[#${n}](https://github.com/sourpatchdad/patchboard/pull/${n})`;
const issue = (n: number) => `[#${n}](https://github.com/sourpatchdad/patchboard/issues/${n})`;

test('contributors: code and ideas apart, each person once in a list, in alphabetical order, without automated accounts', () => {
  const changelog = [
    '## 3.0.0', '', '### Fixed', '',
    `- **A fix.** Thanks to ${who('Yan')} for the report in`, `  ${issue(5)}, and to ${who('zoe')} for ${pull(6)}.`,
    `- **Another.** ${who('mentioned')} is only named here, and ${who('elsewhere')} in [#1](https://github.com/other/thing/issues/1).`, '',
    '### Community contributions', '',
    `- ${who('zoe')} and ${who('Ben-2')} sent ${pull(7)}.`,
    `- ${who('dependabot')} and [@renovate[bot]](https://github.com/apps/renovate) sent ${pull(8)}.`, '',
    '## 2.0.0', '', `The first two came from ${who('forker')}'s`, '[fork](https://github.com/forker/patchboard).', '', '### New', '',
    `- **A thing.** Asked for by ${who('ben-2')} in ${issue(2)} and ${who('yan')} in ${issue(3)}.`,
  ].join('\n');
  assert.deepEqual(contributors(changelog), { code: ['Ben-2', 'zoe'], ideas: ['ben-2', 'forker', 'Yan'] });
  assert.deepEqual(contributors('## 1.0.0\n\n### New\n\n- **A thing.** It works.\n'), { code: [], ideas: [] });
});

test('contributors: a credit in this changelog names a pull request or an issue', () => {
  const { code, ideas } = contributors(readFileSync('CHANGELOG.md', 'utf8'));
  assert.ok(code.includes('dhyabi2'));
  for (const name of ['fir3drag0n', 'leberblock', 'NikKurkov', 'smoofus']) assert.ok(ideas.includes(name), name);
});
