/** The release a version belongs to: 1.13.0 from 1.13.0+edge.4f2c1a9. */
export const baseVersion = (v: string): string => v.replace(/^v/, '').split('+')[0];

/** A version as people read it: 1.13.0, or 1.13.0, edge 4f2c1a9 for a build between releases. */
export function showVersion(v: string): string {
  const [base, build] = v.replace(/^v/, '').split('+');
  return build ? `${base}, ${build.replace('.', ' ')}` : base;
}

const SEMVER = /^v?(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?(?:\.(0|[1-9]\d*))?(?:-([0-9a-z-]+(?:\.[0-9a-z-]+)*))?(?:\+[0-9a-z.-]+)?$/i;

/** x.y.z as three numbers and what follows the hyphen (rc, 1), or null for anything that isn't a version. */
function parse(v: string): { core: number[]; pre: string[] } | null {
  const m = SEMVER.exec(v);
  const pre = m?.[4]?.split('.') ?? [];
  return m && !pre.some((p) => /^0\d+$/.test(p)) ? { core: [m[1], m[2], m[3]].map((n) => Number(n ?? 0)), pre } : null;
}

/**
 * -1, 0 or 1 for two versions, in semantic version order: 1.36.0-rc.2 comes
 * before 1.36.0-rc.10, and both before 1.36.0. What follows a + doesn't count,
 * and neither does a leading v. 0 when either isn't a version: nothing can be
 * said, so nobody is told to update.
 */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] > y.core[i] ? 1 : -1;
  if (!x.pre.length || !y.pre.length) return Math.sign(y.pre.length - x.pre.length);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === q) continue;
    // Everything before was the same, so the longer one is newer.
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    const [n, m] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (n !== m) return n ? -1 : 1;
    if (n && p.length !== q.length) return p.length > q.length ? 1 : -1;
    return p > q ? 1 : -1;
  }
  return 0;
}

/** 1.36.0-rc.1, and a build of it. */
export const isPrerelease = (v: string): boolean => !!parse(v)?.pre.length;

/**
 * Whether a release belongs in the list a running version is shown. Releases
 * always do. A pre-release only does for someone running one of the same
 * x.y.z, and an edge or dev build hears of none newer than itself: its own
 * tag brings those.
 */
export function listedFor(release: string, running: string): boolean {
  if (!isPrerelease(release)) return true;
  if (!isPrerelease(running) || String(parse(release)!.core) !== String(parse(running)!.core)) return false;
  return !running.includes('+') || compareVersions(release, running) <= 0;
}

/** An image tag that names one version, such as 1.36.0-slim or 1.36.0-rc.1, and never moves. */
export const isVersionTag = (tag: string): boolean => /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag);
