# Contributing

Bug reports, integration requests and pull requests are welcome. Below:
running Patchboard locally, the checks a change has to pass, and what a new
integration or widget needs. [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md)
explains how the server and the app fit together.

## Run it

You need Node 24 or newer. No database server or API keys required.

```sh
npm install
npm run dev:demo      # invented data on http://localhost:5173, hot reload
```

Demo mode fills every page with made-up containers, media, feeds and
alerts, so UI work never needs a real server. To point at your own Docker
and apps, run `npm run dev` and connect them in Settings, as on a real
install.

## Before you open a pull request

```sh
npm run typecheck
npm test
npm run i18n:check
npm run docs:check
npm run changelog:check
npm run site:check
npm run test:ui
```

The UI check builds the app and starts an isolated demo database. It needs
Chrome, Chromium (`CHROMIUM_PATH` can select it), or a browser installed with
`npx playwright-core install chromium`. It checks Fit, saved boards, poster
rows, responsive layout and keyboard paths.

CI runs these checks on Node 24 and 26, starts both images and asks each for
every file it serves, scans history for committed keys,
and fails when code changes without a CHANGELOG.md entry. It also checks
that every page fits at each screen size (`scripts/check-fit.mjs`, about 35
minutes on one machine, split across jobs in CI), so you don't need to run
that one locally. The pull request template has the rest of the checklist.

A CHANGELOG.md entry goes under Unreleased, in one of the groups New,
Better, Fixed or Behind the scenes. It starts with a bold headline of at most
12 words, and the whole line stays within 40 words. `changelog:check` reads what
is there; only CI notices that an entry is missing.

Every word a person reads goes through `t()`. `i18n:check` fails until a
new string is in all six catalogs in `web/i18n/`: add it at the end of each
file, indented one space like the lines above it. Write only the languages you
speak. For the others, put the English in as the value too and name them in
the pull request; the maintainer translates them before a release.

### Checking against the real app

A fixture proves the mapping. It can't tell you the app still answers the
request, and that is what breaks when an app retires an API version.
`scripts/check-live.mjs` starts the real app in throwaway containers on your
machine, fills it with known data, runs the adapter and compares.

```sh
node scripts/check-live.mjs paperless          # start, check, remove
node scripts/check-live.mjs paperless --keep   # leave it running to look at
node scripts/check-live.mjs --pinned --jobs=3  # every app, older releases only
node scripts/check-live.mjs --latest --jobs=3  # every app, newest releases only
```

It needs Docker and is not part of CI. Run it when you change an adapter it
covers; `scripts/live/` lists them, most on an older release and the latest.

The two levels mean different things. A pinned release stays put, or takes
fixes only (Traefik's `v2.11`), so a failure there is nearly always
Patchboard's. When only the latest fails, the app changed:
read its release notes, fix the adapter so both pass, and add a fixture of
the new answer to its test. A service counts as the latest when its compose
file gives it `pull_policy: always`.

With no name it runs every app, which takes about ten minutes one at a time
once the images are pulled. `--jobs` runs up to six side by side; three suit
a machine with 16 GB of memory. It exits with 0 when every app passed, 1 when
one failed or was cut short, and 3 when there was nothing to check.

To cover another app, add two files to `scripts/live/`: `<name>.yml`, a
compose file whose ports bind to `127.0.0.1`, and `<name>.mjs`, which exports
the addresses to test, a readiness probe and the check itself.
`scripts/live/paperless.mjs` is the example to copy.

House rules:

- **The server runs TypeScript directly** on Node 24. Only erasable syntax
  works: no enums, namespaces or constructor parameter properties. Imports
  end in `.ts`.
- **Docs ship with the code,** in the same pull request: README, the
  matching file in `docs/`, CHANGELOG.md and the example compose files.
  Run `npm run screenshots` when the change shows on screen.
- **Check every screen size.** Look at a change at 1440 by 900, 1920 by 1080
  and on phones 402 and 360 pixels wide, with touch. Pages should fit a
  desktop screen with little or no scrolling, and nothing on a phone should
  scroll sideways.
- **Color means trouble.** Healthy things stay neutral. Styles use the theme
  tokens in `web/lib/themes.ts`, never raw colors.
  [docs/DESIGN.md](../docs/DESIGN.md) has the reasons.
- **Anything that changes state** (a container action, a sign-in, a saved
  setting) is a POST that requires the `X-Patchboard: action` header and
  writes to the audit log.
- **Adapter errors reach the browser.** Never put a URL in one; some apps
  carry keys in the query string.
- **Prose is plain:** active voice, specific, short. No em dashes.

## Adding an integration

An integration reads one app's API on a timer and hands the browser typed
data. Maintainerr is the one to copy: a small adapter
(`server/adapters/maintainerr.ts`) with a plain list widget of its own
(`web/board/LeavingWidget.tsx`). Search the repository for
`maintainerr` and for its widget's type, `leaving`, and you see every step
below. Uptime Kuma (`server/adapters/uptimekuma.ts`)
shows one that feeds a widget that already exists. A new one touches these
files:

1. **`shared/types.ts`:** add the id to `SourceId` and an interface for the
   data the browser gets. Keep it to what a screen shows.
2. **`server/adapters/<name>.ts`:** an `Adapter` with an id, a label, a poll
   interval and `fetch()`. Use `getJson` or `request` from `server/http.ts`,
   which set timeouts and keep URLs out of error messages. Export the pure
   mapping function so a test can feed it a recorded response.
3. **`server/config.ts`:** read the variables. Settings saved from the UI
   arrive through the same lookup, so there is nothing else to wire.
4. **`server/adapter-registry.ts`:** one line in `FACTORIES`. The same
   factory builds the live adapter and the Test connection check.
   `npm run typecheck` fails until it is there.
5. **`shared/integrations.ts`:** name, what it adds, its variables and where
   to find a key, and the id in one of the `CATEGORIES`. `npm run docs`
   turns this into docs/INTEGRATIONS.md. The sentence on what it adds goes
   into the six catalogs, like any other text.
6. **`shared/setup.ts`:** only when a variable needs its own words: a label,
   an example, or a menu of choices. Settings offers the integration by
   itself, encrypts its secrets at rest and never sends them back to a
   browser.
7. **`server/demo.ts`:** invented data in the same shape. Every widget and
   page needs it from at least one of the apps it reads.
8. **`server/test/<name>.test.ts`:** the mapping, against a fixture shaped
   like the app's real response. If the app runs in a container, a live
   check in `scripts/live/` (above) is welcome too.
9. **`site/icons/<id>.svg`** (or `.png`): its icon for patchboard.run. The
   site check stops without one.
10. **A place on screen:** a widget (below), a line in Needs attention
    (`server/alerts.ts`), or both. An alert rule also says when its subject
    is `fine`, or the warning never sends "Fixed", and an adapter that goes on
    without a reading names the alerts it decides in `unreadAlerts`. Add yours to
    the table in `server/test/alert-recovery.test.ts`.

If its data is personal (mail, documents), add its id to `HOUSEHOLD_HIDDEN`
in `server/routes/live.ts`, so household devices never get it.

Read-only comes first. An integration that can act (Pause, Toggle, Wake)
needs a POST route with the action header, a check that the target is one
the user chose, and an audit entry. Routes live in `server/routes/`, one
file per area. A new route also goes in the route table in
`server/test/route-guards.test.ts`.

## Adding a widget

1. **`shared/board.ts`:** add the type to `WidgetType` and an entry in
   `WIDGET_INFO`. That entry sets the name, description, default width and
   whether a board can hold more than one.
2. **`web/board/`:** the component. It reads its data with
   `useSource(id)`, renders inside `Section` and handles an empty state.
3. **`web/board/Board.tsx`:** one case in the render switch. `npm run
   typecheck` fails until it is there.
4. **`shared/feeds.ts`:** if the widget depends on an integration, its
   sources in `WIDGET_SOURCES`. The board then names the apps that would
   fill it until one is connected, and the gallery's sample preview works.
5. **`web/board/ready.ts`:** the type in one of the `KINDS`, the gallery's
   sections.
6. **`web/styles.css`:** its rules, with theme tokens only.
7. **Two lists no check covers,** both optional: `PHONE_SHORT` in
   `web/board/Board.tsx`, when a phone should show only the first five rows,
   and `ALSO` in `web/board/Gallery.tsx`, for other words people search by.

To see it, run `npm run dev:demo` and add it to a board. Nothing checks for
missing styles, words outside `t()` or an adapter without a test, so look
for those yourself.

## The site

[patchboard.run](https://patchboard.run) is four static pages, the home
page, `/docker`, `/integrations/truenas` and `/wall-display`, built from this repository by
`site/build.mjs`, with their styles in `site/site.css`. They share one head,
header, footer and install block in that file, and every asset is addressed
from the site root so a page in a folder finds it. The integration list comes from `shared/integrations.ts`,
the pictures from `docs/screenshots`, the social images from `docs/brand` and
the numbers from the changelog and the tests. A change to any of those
changes the site.

Each integration's icon is a file in `site/icons` named after its id, such as
`truenas.svg` or `qbit.png`, drawn to read on the dark page. The build stops
when an integration has no icon or has two.

`npm run site` builds it into `site/dist`, which Git ignores. `npm run
site:check` builds it without the network and checks the page against the
repository; CI runs that. Cloudflare builds and deploys the site from `main`
on each push, using `wrangler.jsonc`, so the site shows a change once `main`
has it and not while it is only on `dev`. The latest release, and a release
candidate when one is out, are read from GitHub at each build.

## Reporting a security problem

Please don't open a public issue. SECURITY.md explains how to report one
privately.

## License

By contributing, you agree that your contributions are licensed under the
GNU Affero General Public License v3.0 in LICENSE.
