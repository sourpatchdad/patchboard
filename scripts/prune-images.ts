// Prune the container package: every commit to dev and main that passes CI
// publishes an image tagged dev-<sha> or edge-<sha>. This keeps the newest
// KEEP of each and removes the rest, along with the per-platform images and
// attestations inside them and any untagged leftovers no tag points at.
//
// Never touched: releases (1.2.0, 1.2, 1, latest and their -slim twins),
// edge, dev, any tag it doesn't know, and everything a kept tag uses.
//
//   GITHUB_TOKEN=... node scripts/prune-images.ts          lists what stays and what would go
//   GITHUB_TOKEN=... node scripts/prune-images.ts remove   removes what ONLY names
//
// ONLY is the list of ids an inventory printed (its "ids" output). Removing
// looks at everything afresh and takes only what both agree on, so nothing
// goes that wasn't listed first. When anything can't be read, nothing goes.

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { patiently, Registry } from './registry.ts';

export interface Version { id: number; name: string; created_at: string; metadata?: { container?: { tags?: string[] } } }
export interface Going { version: Version; why: string }
export interface Inventory { releases: Version[]; following: Version[]; perCommit: Version[]; other: Version[]; pieces: Version[]; young: Version[]; going: Going[] }

export const KEEP = 10;
const PER_COMMIT = /^(edge|dev)-[0-9a-f]{7,40}$/;
const RELEASE = /^\d+(\.\d+){0,2}(-[0-9A-Za-z.-]+)?$/;
const FOLLOWING = /^(latest|latest-slim|edge|dev)$/;
/** An untagged image younger than this may belong to a release still under way. */
const SETTLE_MS = 24 * 3600_000;
/** One run's most, and two requests each: the API allows a workflow's token 1,000 an hour. */
const MOST = 400;

export const tagsOf = (v: Version): string[] => v.metadata?.container?.tags ?? [];

/** Everything in the package, each under the reason it stays or goes. `partsOf` has what every image in it holds. */
export function inventory(versions: Version[], partsOf: Map<string, string[]>, now: number, keep = KEEP): Inventory {
  const out: Inventory = { releases: [], following: [], perCommit: [], other: [], pieces: [], young: [], going: [] };
  const tagged = versions.filter((v) => tagsOf(v).length);
  if (!tagged.some((v) => tagsOf(v).includes('latest'))) throw new Error('The package lists no latest, so this is not the whole of it. Nothing was removed.');
  const newest = [...tagged].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const seen: Record<string, number> = { dev: 0, edge: 0 };
  const inUse = new Map<string, string>();
  const doomed = new Map<string, string>();
  for (const v of newest) {
    const tags = tagsOf(v);
    const parts = partsOf.get(v.name);
    if (!parts) throw new Error(`What ${tags.join(', ')} holds is not known. Nothing was removed.`);
    const channel = tags.every((t) => PER_COMMIT.test(t)) ? tags[0].split('-')[0] : '';
    if (channel && seen[channel]++ >= keep) {
      out.going.push({ version: v, why: `older than the newest ${keep} ${channel} builds` });
      for (const d of parts) doomed.set(d, tags[0]);
      continue;
    }
    for (const d of [v.name, ...parts]) inUse.set(d, tags[0]);
    if (channel) out.perCommit.push(v);
    else if (tags.some((t) => RELEASE.test(t))) out.releases.push(v);
    else if (tags.some((t) => FOLLOWING.test(t))) out.following.push(v);
    else out.other.push(v);
  }
  const young = (v: Version) => now - Date.parse(v.created_at) <= SETTLE_MS;
  // A new image can hold a platform an older build made first: nothing changed there.
  for (const v of versions) if (!tagsOf(v).length && young(v)) for (const d of partsOf.get(v.name) ?? []) inUse.set(d, 'an image less than a day old');
  for (const v of versions) {
    if (tagsOf(v).length) continue;
    if (inUse.has(v.name)) out.pieces.push(v);
    else if (young(v)) out.young.push(v);
    else out.going.push({ version: v, why: doomed.has(v.name) ? `part of ${doomed.get(v.name)}` : 'no tag points at it' });
  }
  return out;
}

export function describe(i: Inventory): string {
  const line = (v: Version) => `  ${v.created_at.slice(0, 10)}  ${v.name.slice(7, 19)}  ${tagsOf(v).join(', ')}`;
  const part = (title: string, list: Version[], each = true) => (list.length ? [`${title}: ${list.length}`, ...(each ? list.map(line) : []), ''] : []);
  const kept = i.releases.length + i.following.length + i.perCommit.length + i.other.length + i.pieces.length + i.young.length;
  return [
    `STAYS: ${kept}`,
    '',
    ...part('Releases, and the tags that follow them', i.releases),
    ...part('edge and dev as they are now', i.following),
    ...part(`The newest ${KEEP} builds of each branch besides those`, i.perCommit),
    ...part("Tags this doesn't know", i.other),
    ...part('Platform images and attestations inside the above', i.pieces, false),
    ...part('Untagged, less than a day old', i.young),
    `GOES: ${i.going.length}`,
    '',
    ...i.going.map(({ version: v, why }) => `  ${v.created_at.slice(0, 10)}  ${v.name.slice(7, 19)}  ${tagsOf(v).join(', ') || '(no tag)'}: ${why}`),
  ].join('\n');
}

interface Api { versions(): Promise<Version[]>; one(id: number): Promise<Version | null>; remove(id: number): Promise<void> }

/**
 * Whole images first, then the pieces: a run cut short leaves loose pieces for
 * the next one, never a tag that can't be pulled. An image that stays, for
 * whatever reason, keeps every piece it holds.
 */
export async function removeAll(going: Going[], partsOf: Map<string, string[]>, only: Set<number>, api: Api, most = MOST, say: (line: string) => void = console.log): Promise<number> {
  const holds = (g: Going) => partsOf.get(g.version.name) ?? [];
  const stays = new Set<string>();
  let done = 0;
  for (const g of [...going.filter((x) => holds(x).length), ...going.filter((x) => !holds(x).length)]) {
    const { version } = g;
    if (stays.has(version.name)) continue;
    if (!only.has(version.id) || done >= most) {
      for (const d of holds(g)) stays.add(d);
      continue;
    }
    const now = await api.one(version.id);
    if (!now) continue;
    // Tagged since the inventory, by a release or by hand: in use after all.
    if (tagsOf(now).join() !== tagsOf(version).join()) {
      say(`${version.name.slice(7, 19)} is ${tagsOf(now).join(', ') || 'without its tag'} now: it stays, with what it holds.`);
      for (const d of holds(g)) stays.add(d);
      continue;
    }
    await api.remove(version.id);
    done++;
  }
  if (done >= most) say(`Stopped at ${most}. The next run goes on.`);
  return done;
}

export function github(owner: string, name: string, token: string, base = 'https://api.github.com'): Api {
  const at = `${base}/users/${owner}/packages/container/${name}/versions`;
  const ask = async (url: string, method = 'GET') => {
    const send = () => fetch(url, { method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(30_000) });
    // A removal is sent once: a second try of one that worked would read as refused.
    const res = await (method === 'GET' ? patiently(send) : send());
    if (!res.ok && res.status !== 404) throw new Error(`${method} a package version: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  return {
    async versions() {
      const all = new Map<number, Version>();
      for (let page = 1; ; page++) {
        const res = await ask(`${at}?per_page=100&page=${page}`);
        if (!res.ok) throw new Error('The package was not found.');
        const batch = (await res.json()) as Version[];
        for (const v of batch) all.set(v.id, v);
        if (!batch.length || (batch.length < 100 && !/rel="?next/.test(res.headers.get('link') ?? ''))) return [...all.values()];
      }
    },
    async one(id) {
      const res = await ask(`${at}/${id}`);
      return res.ok ? ((await res.json()) as Version) : null;
    },
    async remove(id) {
      // It was there a moment ago: "not found" is how GitHub says a token may not.
      if (!(await ask(`${at}/${id}`, 'DELETE')).ok) throw new Error('DELETE a package version: HTTP 404. The token may not delete here.');
    },
  };
}

/** What every image holds. A tagged one that can't be read, or a tag the list leaves out, stops the run. */
export async function readParts(versions: Version[], registry: Registry): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const listed = new Set(versions.flatMap(tagsOf));
  const missing = (await registry.tags()).filter((t) => !listed.has(t));
  if (missing.length) throw new Error(`The registry has ${missing.join(', ')} and the package's list doesn't. Nothing was removed.`);
  const read = async (todo: Version[]) => {
    const one = async () => {
      for (let v = todo.pop(); v; v = todo.pop()) {
        const m = await registry.manifest(v.name);
        if (!m && !tagsOf(v).length) continue;
        if (!m) throw new Error(`${tagsOf(v).join(', ')} is listed, and the registry doesn't have it. Nothing was removed.`);
        out.set(v.name, m.parts.map((p) => p.digest));
      }
    };
    await Promise.all(Array.from({ length: 8 }, one));
  };
  await read(versions.filter((v) => tagsOf(v).length));
  // Then the untagged ones that are no piece of those: they may hold pieces themselves.
  const pieces = new Set([...out.values()].flat());
  await read(versions.filter((v) => !tagsOf(v).length && !pieces.has(v.name)));
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { OWNER = 'sourpatchdad', PACKAGE = 'patchboard', GITHUB_TOKEN = '', ONLY = '', GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  try {
    const what = process.argv[2];
    if (!GITHUB_TOKEN || (what && what !== 'remove')) throw new Error('Set GITHUB_TOKEN. Say nothing for an inventory, or remove.');
    const api = github(OWNER, PACKAGE, GITHUB_TOKEN);
    const versions = await api.versions();
    const parts = await readParts(versions, new Registry(`ghcr.io/${OWNER}/${PACKAGE}`));
    const all = inventory(versions, parts, Date.now());
    if (what === 'remove') {
      const only = new Set(ONLY.split(/[\s,]+/).filter(Boolean).map(Number));
      console.log(`Removed ${await removeAll(all.going, parts, only, api)}.`);
    } else {
      const text = describe(all);
      console.log(text);
      if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `\`\`\`\n${text}\n\`\`\`\n`);
      if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `ids=${all.going.map((g) => g.version.id).join(',')}\n`);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
