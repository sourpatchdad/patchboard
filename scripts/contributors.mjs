// The people named under Community contributions in CHANGELOG.md, for the
// README's Contributors section. `npm run docs` writes it.

const AUTOMATED = /\[bot\]$|^(dependabot|github-actions|renovate)$/i;

/** Each person once, in alphabetical order, without automated accounts. */
export function contributors(changelog) {
  const people = new Map();
  let community = false;
  for (const line of changelog.split(/\r?\n/)) {
    if (/^##+ /.test(line)) community = line.trim() === '### Community contributions';
    else if (community) for (const [, name] of line.matchAll(/\[@([\w-]+(?:\[bot\])?)\]\(https:\/\/github\.com\//g)) if (!AUTOMATED.test(name) && !people.has(name.toLowerCase())) people.set(name.toLowerCase(), name);
  }
  return [...people.keys()].sort().map((k) => people.get(k));
}
