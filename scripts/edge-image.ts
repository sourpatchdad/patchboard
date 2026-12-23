// Whether a commit's image may become :dev or :edge, and moving that tag.
// The commit has passed CI by then (ci.yml calls edge.yml). What is left to
// decide is order: two commits can finish out of turn, and an old run can be
// started again, so the image already published says which commit it is, and
// only a newer one takes its place.
//
//   node scripts/edge-image.ts check dev            prints publish=true or publish=false
//   node scripts/edge-image.ts move dev sha256:...  points :dev at the image, if it still may
//
// IMAGE and GITHUB_SHA say which image and commit. It needs the full history.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mustBe, Registry } from './registry.ts';

export interface History {
  has(sha: string): boolean;
  /** Whether `a` came before `b` on one line of history. */
  before(a: string, b: string): boolean;
  /** The files that differ between two commits. */
  changed(a: string, b: string): string[];
  /** The commit the branch is at now. */
  head(): string;
}

/** Point the branch's tag at an image, once the image is whole and says it is this commit. */
export async function move(registry: Registry, digest: string, tag: string, sha: string): Promise<void> {
  mustBe(await registry.describe(digest), digest, { revision: sha });
  await registry.tag(digest, tag);
}

/** Nothing under these reaches an image. */
const OUTSIDE = /\.md$|^(docs|examples|site)\//;

export function decide(published: string | null, sha: string, git: History): { publish: boolean; why: string } {
  const yes = (why: string) => ({ publish: true, why });
  const no = (why: string) => ({ publish: false, why });
  if (!published) return yes('No image is published yet.');
  const was = published.slice(0, 7);
  if (published === sha) return no('This commit is the one published.');
  if (git.has(published)) {
    if (git.before(sha, published)) return no(`${was} is published, and it is newer.`);
    if (git.before(published, sha)) {
      return git.changed(published, sha).every((f) => OUTSIDE.test(f)) ? no(`Nothing an image holds changed since ${was}.`) : yes(`It is newer than ${was}.`);
    }
  }
  // The branch was rewritten: only where it stands now counts.
  return git.head() === sha ? yes(`${was} is not in this history, and the branch is at this commit.`) : no(`${was} is not in this history, and the branch has moved on.`);
}

export function historyOf(branch: string, cwd = process.cwd()): History {
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return {
    has: (sha) => {
      try {
        return git('cat-file', '-t', sha) === 'commit';
      } catch {
        return false;
      }
    },
    before: (a, b) => {
      try {
        git('merge-base', '--is-ancestor', a, b);
        return true;
      } catch (e) {
        // 1 is git's "no". Anything else is not an answer.
        if ((e as { status?: number }).status === 1) return false;
        throw e;
      }
    },
    changed: (a, b) => git('diff', '--name-only', '--no-renames', a, b).split('\n').filter(Boolean),
    head: () => git('rev-parse', `refs/remotes/origin/${branch}`),
  };
}

export async function publishedCommit(registry: Registry, tag: string): Promise<string | null> {
  const image = await registry.describe(tag);
  if (!image) return null;
  const commits = new Set(Object.values(image.platforms).map((l) => l['org.opencontainers.image.revision'] ?? ''));
  const [sha] = commits;
  if (commits.size !== 1 || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`The image at ${tag} doesn't say which commit it is.`);
  return sha;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, tag, digest] = process.argv.slice(2);
  const { IMAGE = '', GITHUB_SHA = '', GITHUB_OUTPUT } = process.env;
  try {
    if (!['check', 'move'].includes(what) || !['dev', 'edge'].includes(tag)) throw new Error('Say check or move, then dev or edge.');
    if (!IMAGE || !/^[0-9a-f]{40}$/.test(GITHUB_SHA)) throw new Error('Set IMAGE and GITHUB_SHA.');
    const registry = new Registry(IMAGE);
    const { publish, why } = decide(await publishedCommit(registry, tag), GITHUB_SHA, historyOf(tag === 'edge' ? 'main' : 'dev'));
    console.log(`:${tag} ${publish ? 'moves' : 'stays'}. ${why}`);
    if (what === 'check' && GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `publish=${publish}\n`);
    if (what === 'move' && publish) {
      await move(registry, digest, tag, GITHUB_SHA);
      console.log(`:${tag} is ${digest}`);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
