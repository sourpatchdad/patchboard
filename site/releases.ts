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
