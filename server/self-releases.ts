// Patchboard's own release notes, from its GitHub Releases, so Home can say
// what an update brings before you take it. At most one call an hour (GitHub
// allows 60 anonymous calls an hour per address); if GitHub can't be reached,
// the last answer stands.

import type { SelfRelease } from '../shared/types.ts';
import { compareVersions, isPrerelease, listedFor } from '../shared/version.ts';

const REPO = 'sourpatchdad/patchboard';
const HOUR = 60 * 60_000;

let cache: { at: number; list: SelfRelease[] } | null = null;

/**
 * Published releases, newest first, without drafts. Someone running a
 * pre-release sees its line of pre-releases too (listedFor).
 */
export async function selfReleases(running: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<SelfRelease[]> {
  const mine = (list: SelfRelease[]) => list.filter((r) => listedFor(r.version, running));
  if (cache && now - cache.at < HOUR) return mine(cache.list);
  try {
    const res = await fetcher(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Patchboard (release notes)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = (await res.json()) as { tag_name?: string; body?: string; published_at?: string; html_url?: string; draft?: boolean; prerelease?: boolean }[];
    const list = raw
      .filter((r) => r.tag_name && !r.draft && /^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(r.tag_name) && (!r.prerelease || isPrerelease(r.tag_name)))
      .map((r) => ({ version: r.tag_name!.replace(/^v/, ''), at: Date.parse(r.published_at ?? '') || 0, notes: (r.body ?? '').slice(0, 20_000), url: r.html_url ?? `https://github.com/${REPO}/releases` }))
      .sort((a, b) => compareVersions(b.version, a.version));
    cache = { at: now, list };
    return mine(list);
  } catch {
    // Try again in ten minutes rather than an hour.
    cache = { at: now - HOUR + 10 * 60_000, list: cache?.list ?? [] };
    return mine(cache.list);
  }
}

/** Demo mode makes no outside calls: the running release and a few before it. */
export function demoSelfReleases(version: string): SelfRelease[] {
  const url = `https://github.com/${REPO}/releases`;
  const [major, minor] = version.split('.').map(Number);
  // Before 2.0 came 1.36, the last of 1.x.
  const earlier = (back: number, patch = 0) => (minor < back && major === 2 ? `1.${37 + minor - back}.${patch}` : `${major}.${Math.max(0, minor - back)}.${patch}`);
  const day = 24 * HOUR;
  const list: SelfRelease[] = [
    {
      version,
      at: Date.now() - 2 * day,
      url,
      notes: 'Home now answers the questions you open it with.\n\n### New\n\n- **Home answers before you ask.** What needs you, the server, your apps and what is playing, fitted to one screen.\n- **Set up in the browser.** Connect integrations from Settings, with keys encrypted on the server.\n\n### Better\n\n- **Live without weight.** Playback shows as it happens, and cameras open live with a tap.\n\n### Fixed\n\n- **Cameras stay put on a wall tablet.** A camera card no longer jumps when its picture loads.',
    },
    {
      version: earlier(1, 1),
      at: Date.now() - 4 * day,
      url,
      notes: '- **Storage history stays with one pool.** The history remembers which pool it follows and stays with it while that pool exists.\n- **The demo says which version it runs.** Its label in the header names the version.',
    },
    {
      version: earlier(1),
      at: Date.now() - 4 * day - 3 * HOUR,
      url,
      notes: '- **A household device sees only what is pinned.** It lists the apps pinned to Home and nothing else.\n- **Arrange in six more languages.** The arrange bar, More and each card\'s tools are translated.',
    },
    {
      version: earlier(2),
      at: Date.now() - 5 * day,
      url,
      notes: '- **Arranging is easier to take back.** Removing a card while arranging leaves an Undo.\n- **Escape leaves Arrange** when nothing has changed.',
    },
    {
      version: earlier(3),
      at: Date.now() - 6 * day,
      url,
      notes: '- **Empty lists say so the same way.** Each one names what would show there.\n- **One bar everywhere.** Storage, memory, playback and download bars are drawn alike.',
    },
  ];
  // A version so early it has no releases before it keeps just its own.
  return list.filter((r, i) => i === 0 || compareVersions(r.version, version) < 0);
}
