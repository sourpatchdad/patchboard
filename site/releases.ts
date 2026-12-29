// Which versions patchboard.run names, chosen from GitHub's list of releases.
import { compareVersions } from '../shared/version.ts';

export interface Released { stable: string | null; candidate: string | null }

/**
 * The newest release, and the newest release candidate when it is newer than
 * that. By version and not by date, so a fix for an older version, published
 * later, isn't the newest. Anything that isn't a list names nothing.
 */
export function newestReleases(list: unknown): Released {
  const tags = (Array.isArray(list) ? list : []).filter((r) => r && r.draft === false && typeof r.tag_name === 'string');
  const newest = (prerelease: boolean, form: RegExp): string | null =>
    tags.filter((r) => r.prerelease === prerelease && form.test(r.tag_name)).map((r) => r.tag_name.slice(1) as string).sort((a, b) => compareVersions(b, a))[0] ?? null;
  const stable = newest(false, /^v\d+\.\d+\.\d+$/);
  const rc = newest(true, /^v\d+\.\d+\.\d+-rc\.\d+$/);
  return { stable, candidate: stable && rc && compareVersions(rc, stable) > 0 ? rc : null };
}

export const releasePage = (version: string): string => `https://github.com/sourpatchdad/patchboard/releases/tag/v${version}`;

/**
 * Whether this checkout may become patchboard.run, and why. The site shows the
 * latest stable release, so main may not publish while it is ahead of it.
 */
export function mayPublish({ version, changelog, releases }: { version: string; changelog: string; releases: unknown }): { yes: boolean; why: string } {
  const { stable } = newestReleases(releases);
  if (!stable) return { yes: false, why: "GitHub didn't say which release is the latest." };
  if (version !== stable) return { yes: false, why: `This is ${version}, and the latest stable release is ${stable}.` };
  // Everything between the Unreleased heading and the next version's.
  const unreleased = changelog.replace(/\r\n/g, '\n').split(/^## /m).find((s) => /^Unreleased\b/.test(s))?.replace(/^.*\n?/, '') ?? '';
  if (unreleased.trim()) return { yes: false, why: `CHANGELOG.md has changes under Unreleased, which ${stable} doesn't have.` };
  return { yes: true, why: `This is ${stable}, the latest stable release.` };
}

/**
 * Which build this is. Workers Builds sets WORKERS_CI and the branch. One that
 * doesn't name its branch is held to production's rule, never waved through.
 */
export function cloudflareBuild(vars: Record<string, string | undefined>): 'production' | 'preview' | 'local' {
  if (vars.WORKERS_CI !== '1') return 'local';
  return (vars.WORKERS_CI_BRANCH || 'main') === 'main' ? 'production' : 'preview';
}
