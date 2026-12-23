// Whether CI passed on a commit, asked before a release publishes anything.
// It reads the "checks" job of the newest CI run that a push to the branch
// made for that commit: that job passes only when every other check did. A
// run still going is waited for. One that failed, was cancelled or never
// came is a no.
//
//   node scripts/ci-passed.ts <commit> main [dev]     any one of the branches will do
//
// GITHUB_TOKEN needs to read Actions. GITHUB_REPOSITORY names the repository.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Run { id: number; run_number: number; head_sha: string; head_branch: string; event: string; path: string; status: string; html_url: string }
export interface Job { name: string; status: string; conclusion: string | null }
export interface Verdict { state: 'passed' | 'failed' | 'waiting'; why: string }

/** The job in ci.yml that stands for all of them. */
export const CHECKS = 'checks';

/** The newest run on a branch. Runs of pull requests, other files and other commits don't count. */
export function newest(runs: Run[], sha: string, branch: string): Run | undefined {
  return runs
    .filter((r) => r.head_sha === sha && r.head_branch === branch && r.event === 'push' && r.path.split('@')[0] === '.github/workflows/ci.yml')
    .sort((a, b) => b.run_number - a.run_number)[0];
}

export function verdict(run: Run | undefined, jobs: Job[]): Verdict {
  if (!run) return { state: 'waiting', why: 'no CI run yet' };
  const job = jobs.find((j) => j.name === CHECKS);
  if (job?.status === 'completed') return job.conclusion === 'success' ? { state: 'passed', why: run.html_url } : { state: 'failed', why: `CI ${job.conclusion}: ${run.html_url}` };
  if (run.status === 'completed') return { state: 'failed', why: `CI ended without its result: ${run.html_url}` };
  return { state: 'waiting', why: `CI is running: ${run.html_url}` };
}

interface Asking { repo: string; sha: string; branches: string[]; token?: string; api?: string; wait?: number; every?: number }

export async function ciPassed({ repo, sha, branches, token, api = 'https://api.github.com', wait = 45 * 60_000, every = 30_000 }: Asking): Promise<Verdict> {
  const get = async <T>(path: string): Promise<T> => {
    const res = await fetch(`${api}/repos/${repo}/actions/${path}`, { headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status} about ${path.split('?')[0]}`);
    return (await res.json()) as T;
  };
  const end = Date.now() + wait;
  for (let misses = 0; ; ) {
    let all: Verdict[] = [];
    try {
      const { workflow_runs: runs } = await get<{ workflow_runs: Run[] }>(`workflows/ci.yml/runs?head_sha=${sha}&event=push&per_page=100`);
      all = await Promise.all(
        branches.map(async (b) => {
          const run = newest(runs, sha, b);
          return verdict(run, run ? (await get<{ jobs: Job[] }>(`runs/${run.id}/jobs?filter=latest&per_page=100`)).jobs : []);
        }),
      );
      misses = 0;
    } catch (e) {
      // One lost answer in all this asking is not a verdict; five in a row are.
      if (++misses >= 5 || Date.now() + every > end) throw e;
    }
    const settled = all.find((v) => v.state === 'passed') ?? all.find((v) => v.state === 'failed');
    if (settled) return settled;
    const why = all.map((v) => v.why).join('; ') || 'no answer from GitHub';
    if (Date.now() + every > end) return { state: 'failed', why: `Waited ${Math.round(wait / 60_000)} minutes: ${why}` };
    console.log(why);
    await new Promise((r) => setTimeout(r, every));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [sha = '', ...branches] = process.argv.slice(2);
  const { GITHUB_REPOSITORY: repo = '', GITHUB_TOKEN: token, GITHUB_API_URL: api } = process.env;
  try {
    if (!/^[0-9a-f]{40}$/.test(sha) || !branches.length || !repo) throw new Error('Name a full commit and a branch, with GITHUB_REPOSITORY set.');
    const v = await ciPassed({ repo, sha, branches, token, api });
    console.log(v.state === 'passed' ? `CI passed on ${sha}: ${v.why}` : `Not released. ${v.why}`);
    if (v.state !== 'passed') process.exitCode = 1;
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
