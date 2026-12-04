import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore: a plain script, no types
import { forDockerHub } from '../../scripts/dockerhub-readme.mjs';

const GH = 'https://github.com/sourpatchdad/patchboard';
const RAW = 'https://raw.githubusercontent.com/sourpatchdad/patchboard';

test('Docker Hub README: relative links and pictures become full addresses at the tag', () => {
  const out = forDockerHub(
    [
      '# <img src="web/public/icon-192.png" alt=""> Patchboard',
      '[![License](https://img.shields.io/x)](LICENSE)',
      '![Home](docs/screenshots/home.webp)',
      '[Setup](docs/SETUP.md#first-run) and [examples](examples/)',
      '<a href="docs/API.md">API</a> [top](#patchboard) [site](https://example.org) [mail](mailto:a@example.org)',
    ].join('\n'),
    'v1.2.0',
  );
  assert.equal(
    out,
    [
      `# <img src="${RAW}/v1.2.0/web/public/icon-192.png" alt=""> Patchboard`,
      `[![License](https://img.shields.io/x)](${GH}/blob/v1.2.0/LICENSE)`,
      `![Home](${RAW}/v1.2.0/docs/screenshots/home.webp)`,
      `[Setup](${GH}/blob/v1.2.0/docs/SETUP.md#first-run) and [examples](${GH}/tree/v1.2.0/examples/)`,
      `<a href="${GH}/blob/v1.2.0/docs/API.md">API</a> [top](#patchboard) [site](https://example.org) [mail](mailto:a@example.org)`,
    ].join('\n'),
  );
});

test('Docker Hub README: the real README leaves nothing relative and fits the limit', () => {
  const out = forDockerHub(readFileSync('README.md', 'utf8'), 'v1.2.0');
  const left = [...out.matchAll(/\]\(([^)\s]+)\)|\b(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? m[2]).filter((to) => !/^(https?:|mailto:|#)/.test(to));
  assert.deepEqual(left, []);
  // Docker Hub cuts an overview off at 25,000 characters.
  assert(out.length < 25_000, `${out.length} characters`);
});
