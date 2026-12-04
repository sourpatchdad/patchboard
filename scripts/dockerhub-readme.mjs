// The README as Docker Hub can show it. Docker Hub renders the text but has
// no repository behind it, so a path like docs/screenshots/home.webp leads
// nowhere there: every relative link and picture becomes a full address on
// GitHub, at the tag given. `node scripts/dockerhub-readme.mjs v1.2.0` prints
// it; the Docker Hub workflow sends that as the repository's overview.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REPO = 'sourpatchdad/patchboard';

/** `ref` is a tag or branch: pictures come from that version's files. */
export function forDockerHub(readme, ref) {
  const page = `https://github.com/${REPO}/blob/${ref}/`;
  const folder = `https://github.com/${REPO}/tree/${ref}/`;
  const raw = `https://raw.githubusercontent.com/${REPO}/${ref}/`;
  const relative = (to) => !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(to);
  const isPicture = (to) => /\.(webp|png|jpe?g|gif|svg)$/i.test(to);
  const full = (to, picture) => (!relative(to) ? to : picture || isPicture(to) ? raw + to : to.endsWith('/') ? folder + to : page + to);
  return readme
    // Pictures first: ![alt](path). Then whatever "](path)" is left is a link,
    // which also covers a badge, a picture wrapped in a link.
    .replace(/(!\[(?:[^\]\\]|\\.)*\]\()([^)\s]+)(\))/g, (_, a, to, b) => a + full(to, true) + b)
    .replace(/(\]\()([^)\s]+)(\))/g, (_, a, to, b) => a + full(to, false) + b)
    // <img src="path"> and <a href="path">.
    .replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/g, (_, a, to, b) => a + full(to, true) + b)
    .replace(/(<a\b[^>]*?\bhref=")([^"]+)(")/g, (_, a, to, b) => a + full(to, false) + b);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ref = process.argv[2];
  if (!ref) {
    console.error('Which version? node scripts/dockerhub-readme.mjs v1.2.0');
    process.exit(1);
  }
  process.stdout.write(forDockerHub(readFileSync('README.md', 'utf8'), ref));
}
