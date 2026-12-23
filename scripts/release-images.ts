// The tags of a release, in the order that keeps `latest` honest. The full
// and slim images are built and started first, without a name. Then this
// names them: both version tags, and only when both are in place the tags
// people follow, `latest` last. A tag people follow never goes back to an
// older version, and a version tag never moves at all, so running a release
// again finishes it and changes nothing that was done.
//
//   node scripts/release-images.ts plan v1.2.0                       what is there already
//   node scripts/release-images.ts publish v1.2.0 <full> <slim>      digests of both images
//
// IMAGE and GITHUB_SHA say which image and commit.

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mustBe, Registry } from './registry.ts';

const TARGETS = [['slim', '-slim'], ['full', '']] as const;
export type Digests = Record<'full' | 'slim', string>;

/** 1.2.0 as numbers, or null for a pre-release and anything else. */
export function stable(version: string): number[] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return m && m.slice(1).map(Number);
}

export function older(a: number[], b: number[]): boolean {
  const i = a.findIndex((n, j) => n !== b[j]);
  return i >= 0 && a[i] < b[i];
}

/** The version tags already there: a run that stopped halfway goes on with those images instead of new ones. */
export async function plan(registry: Registry, version: string, sha: string): Promise<Digests> {
  const out = { full: '', slim: '' };
  for (const [target, suffix] of TARGETS) {
    const tag = version + suffix;
    const image = await registry.describe(tag);
    if (image) out[target] = mustBe(image, tag, { version: tag, revision: sha }).digest;
  }
  return out;
}

export async function publish(registry: Registry, version: string, sha: string, digests: Digests, say: (line: string) => void = console.log): Promise<{ latest: boolean }> {
  // Everything that can say no does so before the first tag.
  const there = await plan(registry, version, sha);
  for (const [target, suffix] of TARGETS) {
    mustBe(await registry.describe(digests[target]), `The ${target} image`, { version: version + suffix, revision: sha });
    if (there[target] && there[target] !== digests[target]) throw new Error(`${version + suffix} is published already, as another image. A version tag never moves.`);
  }
  const mine = stable(version);
  const moves: { tag: string; digest: string }[] = [];
  let latest = false;
  for (const alias of mine ? [`${mine[0]}.${mine[1]}`, `${mine[0]}`, 'latest'] : []) {
    for (const [target, suffix] of TARGETS) {
      const tag = alias + suffix;
      const now = await registry.describe(tag);
      const label = now?.platforms['linux/amd64']?.['org.opencontainers.image.version']?.replace(/-slim$/, '') ?? '';
      const at = stable(label);
      if (now && !at) throw new Error(`${tag} doesn't say which version it is. Nothing was moved.`);
      if (at && older(mine!, at)) say(`${tag} stays at ${label}, which is newer.`);
      else {
        moves.push({ tag, digest: digests[target] });
        latest ||= tag === 'latest';
      }
    }
  }
  for (const [target, suffix] of TARGETS) {
    if (!there[target]) await registry.tag(digests[target], version + suffix);
    say(`${version + suffix} is ${digests[target]}`);
  }
  for (const { tag, digest } of moves) {
    await registry.tag(digest, tag);
    say(`${tag} is ${version}`);
  }
  return { latest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, tag = '', full = '', slim = ''] = process.argv.slice(2);
  const { IMAGE = '', GITHUB_SHA = '', GITHUB_OUTPUT } = process.env;
  const out = (o: object) => GITHUB_OUTPUT && appendFileSync(GITHUB_OUTPUT, Object.entries(o).map(([k, v]) => `${k}=${v}\n`).join(''));
  try {
    if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag) || !IMAGE || !/^[0-9a-f]{40}$/.test(GITHUB_SHA)) throw new Error('Name a version tag such as v1.2.0, with IMAGE and GITHUB_SHA set.');
    const registry = new Registry(IMAGE);
    if (what === 'plan') {
      const there = await plan(registry, tag.slice(1), GITHUB_SHA);
      for (const [target, digest] of Object.entries(there)) console.log(`${target}: ${digest ? `published already, ${digest}` : 'to build'}`);
      out(there);
    } else if (what === 'publish' && full.startsWith('sha256:') && slim.startsWith('sha256:')) {
      out(await publish(registry, tag.slice(1), GITHUB_SHA, { full, slim }));
    } else throw new Error('Say plan or publish, the tag, and for publish the digests of the full and slim images.');
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
