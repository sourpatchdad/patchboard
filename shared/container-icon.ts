// Which icon a container shows on Stacks, in this order:
// 1. The icon of its app on the board.
// 2. For a database or cache, its engine, read from the image it runs, so a
//    stack's Postgres shows as Postgres whatever the container is called.
// 3. An icon the icon sets draw for its app's name, its own name or its
//    image's name, matched whole (never by its first word alone).
// 4. For a container built for one app, such as its API or worker, the icon
//    of a container named for the same app: immich-machine-learning takes
//    immich-server's, patchboard-demo takes patchboard's. Its own stack is
//    searched first. A stack alone is not enough: one compose project can
//    hold several apps.
// 5. Otherwise the lettered mark, given as ''.

import type { Container, Service } from './types.ts';

/** Database and cache images, by an image's own name, to the icon of their engine. */
const ENGINES: [RegExp, string][] = [
  [/^(postgres|postgresql|postgis|timescaledb|timescaledb-ha|pgvecto-rs|pgvector)$/, 'postgres'],
  [/^(redis|redis-stack|redis-stack-server)$/, 'redis'],
  [/^valkey$/, 'valkey'],
  [/^mariadb$/, 'mariadb'],
  [/^(mysql|mysql-server)$/, 'mysql'],
  [/^(mongo|mongodb)$/, 'mongodb'],
];

/** The name an icon is asked for by: "Photo Frame" and "photo_frame" are "photo-frame". */
export const iconSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** An image's own name: "ghcr.io/immich-app/postgres:15@sha256:…" is "postgres". */
export function imageName(image: string): string {
  const path = image.split('@')[0];
  return path.slice(path.lastIndexOf('/') + 1).split(':')[0].toLowerCase();
}

/** The engine icon for a database or cache image, if it is one. */
export function engineIcon(image: string): string | undefined {
  const name = imageName(image);
  return ENGINES.find(([re]) => re.test(name))?.[1];
}

/** The app a container is named for: the first word of its name, when that word is more than a couple of letters. */
function family(name: string): string | undefined {
  const word = name.toLowerCase().split(/[-_.@]/)[0];
  return word.length > 2 ? word : undefined;
}

/** The names worth asking the icon sets about for this container. */
export function iconAsks(c: Container, svc?: Service): string[] {
  if (svc?.icon || engineIcon(c.image)) return [];
  return [...new Set([svc?.name, c.name, imageName(c.image)].filter((n): n is string => !!n).map(iconSlug))].filter((n) => n.length > 1);
}

/**
 * The icon for a container, as <Icon icon> takes it: a board app's own icon,
 * an icon set's name, or '' for the lettered mark. `known` says whether the
 * icon sets draw a name; until the answer comes, an unknown counts as no.
 */
export function containerIcon(c: Container, all: Container[], svcOf: (name: string) => Service | undefined, known: (slug: string) => boolean | undefined): string {
  const own = (x: Container): string | undefined => {
    const svc = svcOf(x.name);
    if (svc?.icon) return svc.icon;
    const engine = engineIcon(x.image);
    if (engine) return engine;
    const named = iconAsks(x, svc).find((n) => known(n));
    // Some icons exist only as PNG, so names are asked for in that form.
    return named && `${named}.png`;
  };
  const mine = own(c);
  if (mine) return mine;
  const app = family(c.name);
  if (!app) return '';
  const near = (x: Container) => (x.project === c.project && x.host === c.host ? 0 : 1);
  const kin = all.filter((x) => x !== c && !engineIcon(x.image) && family(x.name) === app).sort((a, b) => near(a) - near(b));
  // An app on the board first, then any of them the icon sets know.
  const board = kin.find((x) => svcOf(x.name)?.icon);
  if (board) return svcOf(board.name)!.icon!;
  for (const x of kin) {
    const got = iconAsks(x, svcOf(x.name)).find((n) => known(n));
    if (got) return `${got}.png`;
  }
  return '';
}
