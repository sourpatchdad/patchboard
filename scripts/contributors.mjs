// The people CHANGELOG.md credits, for the README's Contributors section.
// `npm run docs` writes it. A credit is a link to someone's GitHub profile and,
// after it in the same line, a link to their pull request, their issue, or the
// fork an idea came from.

const AUTOMATED = /\[bot\]$|^(dependabot|github-actions|renovate)$/i;
const LINK = /\[@([\w-]+(?:\[bot\])?)\]\(https:\/\/github\.com\/[^)]+\)|\[#(\d+)\]\(https:\/\/github\.com\/sourpatchdad\/patchboard\/(pull|issues)\/\2\)|\[(fork)\]\(https:\/\/github\.com\/[\w-]+\/patchboard\)/g;

/** Who a line credits, and for what: the first pull request, issue or fork after each name. */
export function credits(line) {
  const links = [...line.matchAll(LINK)];
  return links.flatMap(([, name], i) => (name ? [{ name, for: links.slice(i).map((l) => l[3] ?? l[4]).find(Boolean) }] : []));
}

/** `code` sent pull requests, `ideas` opened issues, or had the idea in a fork. Each person once in a list, in alphabetical order, without automated accounts. */
export function contributors(changelog) {
  const code = new Map();
  const ideas = new Map();
  // A line is a list item or a paragraph, however it is wrapped.
  for (const line of changelog.replace(/\r\n/g, '\n').replace(/\n(?=[^\n#-])/g, ' ').split('\n'))
    for (const c of credits(line)) {
      const list = c.for === 'pull' ? code : c.for ? ideas : null;
      const key = c.name.toLowerCase();
      if (list && !AUTOMATED.test(c.name) && !list.has(key)) list.set(key, c.name);
    }
  const sorted = (list) => [...list.keys()].sort().map((k) => list.get(k));
  return { code: sorted(code), ideas: sorted(ideas) };
}
