# How Patchboard is built

For contributors. It covers how the server starts and stops, where code
lives, how requests reach a route, who owns state in the browser, how an
integration runs, and what to touch to add an integration, a widget or a
setting. [CONTRIBUTING.md](../.github/CONTRIBUTING.md) has the checks a
change has to pass.

## The shape of it

One Node process serves the API and the built web app. A hub polls every
connected integration on its own timer, keeps the latest result, and pushes
changes to open browsers over server-sent events. The browser never talks to
an integration itself, so no key leaves the server.

```mermaid
flowchart LR
  apps[Apps on the network] -->|adapters poll| hub[Hub: cache and alerts]
  hub -->|/api/snapshot, /api/events| web[Browser]
  web -->|POST with X-Patchboard: action| routes[Routes]
  routes --> hub
  routes --> db[(SQLite in DATA_DIR)]
  hub --> db
```

| Folder | What is in it |
|---|---|
| `server/` | The server. TypeScript that Node runs directly (24 or newer; the image has 26), so only erasable syntax works and imports end in `.ts`. |
| `server/routes/` | The HTTP routes, one file per area of the app. |
| `server/adapters/` | One file per integration: fetch, map to a shared type, export the mapping for tests. |
| `shared/` | Types and data both sides use: the snapshot, integrations, widgets, settings, readings. |
| `web/` | The React app, built by Vite. `views/` are pages, `board/` the widgets, `components/` the shared pieces, `lib/` hooks and state. |
| `scripts/` | Generators and the browser checks. |
| `site/` | patchboard.run. |

## Startup and shutdown

`server/index.ts` is the starting point and does these things in this order.
The order matters, so keep it.

1. **Read saved settings** (`loadSavedSettings` in `server/setup.ts`), so
   `config` has the values saved in Settings wherever the environment leaves
   a variable unset. This only reads.
2. **Check sign-in.** Settings that can't be trusted stop the server here,
   before anything is written, rather than leave it open (an `AUTH` that no
   longer exists, or a saved password this secret key can't read).
   `REPLACE_LOST_SIGN_IN=1` with `PATCHBOARD_PASSWORD` is the only way to
   replace a lost sign-in.
3. **Seal again** what an older Patchboard saved in plain text, or what an
   earlier key sealed (`server/reseal.ts`). Each store is one row, written
   whole. In demo mode, seed invented history.
4. **Build the adapters** (`realAdapters()` in `server/adapter-registry.ts`,
   or `demoAdapters()`), create the hub, apply the saved app order, load the
   catalog and start polling.
5. **Add middleware** for every request, in this order: security headers;
   the Host and Origin check on `/api/*`; noting visitors; the household
   guard; sign-in; read-only; the request body limit (`server/limits.ts`).
6. **Register the routes:** each `register…(app, deps)` from
   `server/routes/`, with the `/api/v1` read-only API mounted right after
   the first-run routes.
7. **Serve the client:** cache headers, an uploaded app icon, the static
   files, and the page itself for any other address. `onError` answers
   uncaught errors with a plain message and logs the details, redacted.
8. **Listen.**

On SIGTERM or SIGINT it closes the push lines, stops taking connections,
gives requests under way 2 seconds, closes what is left and exits, at the
latest after 5 seconds. Every write is on disk by the time its request
answers.

In the image, `server/start.ts` is the first process. It runs `index.ts` as a
child and, for a public demo, restarts it on a schedule.

## Requests and routes

Hono answers with the first route that matches, so registration order is
part of behavior. These depend on it:
`/api/downloads/:id/altspeed` and `/api/downloads/:id/add` before
`/api/downloads/:id/:action`,
`/api/requests/find` before `/api/requests/:which`, and `/api/ha/todo/:entity`
before `/api/ha/:entity/:action`. `server/test/route-guards.test.ts` holds the
whole route table, middleware included, and fails on any change to it. When
you add, remove or move a route, update the table there in the same commit.

Each route file in `server/routes/` exports one or two register functions:

```ts
export function registerDns(app: Hono, { hub }: RouteDeps): void {
  app.post('/api/dns/:id/:action', async (c) => { ... });
}
```

`index.ts` calls them in the order their routes were always registered. A
file has two functions when its routes sit in two places in that order
(`updates.ts`, `layout.ts`, `assets.ts`). Helpers and caches only one group
uses live inside its function. What several groups share lives in small
modules that import no route file: `routes/util.ts` (`who`, `NAME`),
`routes/seen.ts`, `server/adapter-registry.ts` and `server/icon-store.ts`.
No route file imports another route file or `index.ts`.

| File | Covers |
|---|---|
| `first-run.ts`, `auth.ts`, `household.ts` | the first-run sheet, signing in and out, household devices |
| `widget-data.ts`, `live.ts`, `feeds.ts` | what widgets read through the server, the snapshot and event stream, Reading |
| `containers.ts`, `updates.ts` | one container's logs, details and actions; updates, holds and the Diun hook |
| `downloads.ts`, `library.ts`, `requests.ts`, `media.ts`, `dns.ts` | the Downloads, Library, Requests and Media pages, ad blocking |
| `home-control.ts`, `car.ts` | Proxmox, Home Assistant, chores, Wake-on-LAN, the car |
| `connections.ts`, `backup.ts` | setting up integrations from the UI and the Homepage import; full backups, the setup file and saved keys |
| `layout.ts`, `assets.ts`, `images.ts`, `pictures.ts`, `server-info.ts` | boards, app order, pages, menu and brand; icons; pictures from other apps; the Pictures widget; the Server page |
| `public.ts` | what answers without signing in: health, household links, the e-paper panel |

Rules every route follows:

- **A change is a POST, PUT or DELETE** that requires the
  `X-Patchboard: action` header. A change to settings, connections or
  containers also writes to the audit log (`recordAudit(who(c), …)`). The middleware handles sign-in, household and
  read-only; the route checks the header itself.
- **Validate the parameters** before using them, and check that a target is
  one the user chose (a container in the catalog, an entity on a board).
- **Errors never include a URL.** Some apps carry keys in the query string.
  `getJson` and `request` in `server/http.ts` already strip them.
- **A household device** reaches only what `householdGuard` in
  `server/household.ts` allows. The snapshot, live updates and
  panel pictures pass through `server/viewers.ts`, which leaves out the inbox,
  Tracearr's notes about people and every alert marked `admin`. Unless
  Settings, Devices shows them, it also leaves out names: a new adapter that
  says who someone is adds its field to `namelessData` there. A device set to the apps the
  house uses gets `server/house-alerts.ts`'s alerts in their place; the kinds
  it knows are in `shared/house.ts`.
- **An answer that stays open** (a stream, a camera) takes a line from
  `openLine` in `routes/util.ts` and ends when its signal fires: access can
  end while it is open, and behind a sign-in proxy it lasts an hour at most.

## Integrations

An adapter (`server/adapters/adapter.ts`) has an id, a label, a poll interval
and `fetch()`. It can also keep a live line open to the app (`live()`), with
polling carrying on underneath.

`FACTORIES` in `server/adapter-registry.ts` says how to build each
integration from `config`, and which controls it offers to routes (a download
client, an *arr app, an ad blocker). `realAdapters()` builds them all. When
a connection is saved, removed or signed in from Settings, the connections
routes call `hub.replaceAdapters(realAdapters())`. The control maps are
refilled in place, and routes look a control up per request, so every route
sees the new one at once.

```mermaid
flowchart TD
  cfg[config: environment, then saved settings] --> reg[FACTORIES in adapter-registry.ts]
  reg --> ad[Adapters] --> hub[Hub polls each on its timer]
  reg --> ctl[Controls for routes]
  hub --> snap[Snapshot and alerts] --> sse[Event stream to browsers]
  save[Save in Settings] --> cfg
  save -->|replaceAdapters| hub
```

After each poll the hub stores the result. A failed poll keeps the last good
data and records the error, so a page degrades instead of going blank. The
hub pushes a `source` event when the result changed, or once a minute
anyway. Then it recomputes alerts (`server/alerts.ts`), pushes them if they
changed, and hands them to `server/notify.ts`. The hub keeps the warnings
that are up, across restarts too, and each rule says what it saw of them:
`fine` clears one and sends "Fixed", `unread` keeps it with the time it was
last confirmed, and `retire` drops it with no message. A failed poll counts as
unread. An adapter that goes on without a reading names the alerts it decides
in `unreadAlerts`, and what a person closed in the app in `closedAlerts`
(`Partly` in `shared/types.ts`). In demo mode `server/demo.ts` supplies
adapters with the same shapes and invented data.

## Persistence and configuration

Everything lives in `DATA_DIR`: `patchboard.db` (SQLite through `node:sqlite`),
`secret.key`, and the icon folders. The database runs in WAL mode, so
`patchboard.db-wal` and `patchboard.db-shm` belong to it. Both can remain
after a clean stop, with committed data still only in the WAL: copy or move
the files together ([BACKUP.md](BACKUP.md#one-database-up-to-three-files)).
Only the values in the last row below are encrypted.

| Kind | Where |
|---|---|
| Settings, boards, layout, notes, holds, mutes | the `kv` table, through `kvGet` and `kvSet` in `server/db.ts` |
| History, events, audit log | their own tables in `server/db.ts` |
| The last 20 versions of each board | `board_versions`, written in the same transaction as the save (`server/versions.ts`) |
| A board being arranged, not saved yet | the browser's own storage, without typed keys (`web/lib/draft.ts`). Signing out clears it. A session that runs out does not, so the board is there after signing in again |
| Keys and passwords saved from the UI | sealed with `server/vault.ts` before they are stored |

A setting read through `config` takes the first of these that has it:

1. The environment, when the variable is set and not empty. Settings shows
   such a field as locked.
2. During a connection test only, the values being tested.
3. What was saved in Settings.
4. The default in `server/config.ts`.

Some come from the environment only, such as `PORT`, `DEMO`, `READ_ONLY`,
`TRUSTED_PROXIES` and `PATCHBOARD_SECRET_KEY`. A restore from a
setup file (`server/restore.ts`) replaces boards, app layout, pages and the
brand, and notes and the menu when the file has them; it merges alert thresholds. It
never touches connections or keys. [BACKUP.md](BACKUP.md) has the
details for users.

The person's own pictures are files in `pictures/`, named after their
content. `server/pictures.ts` reads each one's parts and writes a new file from
the ones a picture needs, both when it is added and when a backup brings it, so
nothing the camera wrote gets in. The browser never names an Immich picture
freely: `server/picture-lists.ts` hands out lists for the widgets on saved
boards, and only a picture on one of them is served.

A full backup is another path. `server/backup.ts` makes one from a copy of
the database sealed again with a key of its own, and `server/backup-file.ts`
is the format: a list of files that may have only the names in `KINDS`, so a
new kind of file is one line there. To restore, it unpacks and checks
everything in `restore/`, and copies the rows into a new database made from
`SCHEMA`. A database that arrives is only read. `server/swap.ts` moves the
result into place at the next start, before the database opens, which is why
`index.ts` imports it first. The move is one rename at a time from a plan on
disk, so a start that was cut off carries on, and one that never got as far as
listening is undone.

## The browser

| State | Owner | Shared with |
|---|---|---|
| The snapshot: sources, alerts, containers, updates, boards | `SnapshotProvider` in `web/lib/store.tsx`, from `/api/snapshot` and then `/api/events`, which `web/lib/live.ts` keeps open | every page, through `useStore()` and `useSource(id)` |
| Look and preferences | `web/lib/appearance.ts`, in localStorage | this browser; the last look saved is kept on the server for new browsers |
| What a page shows (tab, sort, filter) | the URL, through `useUrlChoice` in `web/lib/url.ts` | reloads, Back and shared links |
| Data only one section needs | that section, with `useJson` or its own fetch when it mounts | nobody |
| Text being typed | local state in the component | nobody; a tab switch drops it, except Alerts' threshold draft |

Keep to that. A section reads the store and fetches its own data. It does
not get props or context from its page, so moving or removing one doesn't
reach into the others.

### Settings

`web/views/Settings.tsx` holds only the list of sections, sign out and
which section each shows. Each section is a file in `web/views/settings/`:

| Tab | Sections |
|---|---|
| Look | `LookTab.tsx` (themes, the custom builder, carrying settings to another browser) |
| Home | `HomeTab.tsx` |
| Devices | `components/Devices.tsx` |
| Alerts | `Integrations.tsx` with `which="notify"`, `Digest.tsx`, `Thresholds.tsx` |
| Connections | `Integrations.tsx` and `SignedInAccounts.tsx`; sign-in, `SavedSecrets.tsx` and API keys; `CatalogCheck.tsx`; `SetupFile.tsx` |
| Activity | `Activity.tsx` |
| Every tab | `FinishSetup.tsx` above, `AppVersion.tsx` below |

Tabs and parts are in the URL (`?tab=`, `?part=`). A section mounts when its
tab shows and loads its data then. `action.ts` holds the action header the
sections send with a change; `appearanceSeg.tsx` draws the segmented choices
of Look and Home.

## Adding things

### An integration

[CONTRIBUTING.md](../.github/CONTRIBUTING.md#adding-an-integration) lists
the files. Most forgotten steps fail a check that names the file to open:
`npm run typecheck` for the factory and the widget's render case, and
`server/test/registration.test.ts` for the lists (the catalog, what reads
the source, the gallery section, demo data, field labels, and that the
variables listed are the ones that turn it on). Styles, search words and an
adapter's own test are not checked.

### A widget

[CONTRIBUTING.md](../.github/CONTRIBUTING.md#adding-a-widget) lists the
files.

### A setting

Decide first who it belongs to.

- **This browser only** (a look or a preference): add it to `Appearance` and
  `DEFAULTS` in `web/lib/appearance.ts`, apply it in `apply()`, and add the
  control in `settings/LookTab.tsx` or `settings/HomeTab.tsx`.
- **An alert threshold, shared by every device:** add an entry to
  `THRESHOLDS` in `shared/setup.ts` and read it in `server/config.ts` with
  the same default. Settings draws it from the list. Add it to `Limits` in
  `shared/types.ts` if the browser needs it.
- **Part of an integration:** add the variable to its entry in
  `shared/integrations.ts` (`env` or `optional`), with a hint or choices in
  `shared/setup.ts` if it needs one, and read it in `server/config.ts`.
  Settings shows it in that integration's form.

New words a person reads go through `t()` and into all six catalogs in
`web/i18n/`.

## Tests

| Check | Command | Needs |
|---|---|---|
| Types | `npm run typecheck` | |
| Unit and route tests | `npm test` | A test that reaches the config or the database imports `server/test/isolate.ts` first, so it runs on a temporary data folder. |
| Translations, docs, changelog, site | `npm run i18n:check`, `npm run docs:check`, `npm run changelog:check`, `npm run site:check` | |
| Files the build and the image serve | `npm run test:assets` | |
| Home, keyboard and layout in a browser | `npm run test:ui` | Chrome or Chromium |
| Settings, links into it and failed loads | `npm run test:settings` | Chrome or Chromium |
| A stopped container: its page, its 30 days, Start, sign-in | `node scripts/check-trouble.mjs` | a build and a browser |
| Every page on a slow line: nothing moves, one name in one place, one solid button | `node scripts/check-pages.mjs` | a build and a browser |
| Arranging by hand: drag, resize, undo, hold, names | `node scripts/check-arrange.mjs` | a build and a browser |
| Changing a board: drafts, saved versions, a widget's settings, Clocks, a board's look, Add widget | `node scripts/check-editor.mjs` | a build and a browser |
| Shortened lists, and Fit settling | `node scripts/check-lists.mjs` | a build and a browser |
| Accessibility, touch, contrast, zoom | `node scripts/check-accessibility.mjs`, `check-touch.mjs`, `check-contrast.mjs`, `check-zoom.mjs`, `check-text-zoom.mjs` | a build and a browser |
| Fit on every page and screen size | `node scripts/check-fit.mjs --full` | about 35 minutes; CI splits it |

Tests need no build, no Docker and no app of yours: a test that starts the
server gives it an empty folder and none of your variables
(`cleanVars` in `scripts/start-server.ts`), so it answers the same on every
machine. That file starts the server for the tests and the browser checks
alike: on a port the system picks, ready when the server says so, and with
the server's own words in the error when it doesn't start.

Five tests skip on Windows, which has no SIGTERM to send and can't run a
shell script as a program: a clean stop, a demo that resets itself (two), and
updates through a stand-in Docker (two). CI runs them on Linux.

Images come from the same place. `ci.yml` ends in one job, `checks`, that
passes only when every other did, and a push to `dev` or `main` builds its
image after it. A release asks for that job's answer on its own commit.
What publishes and what is removed is decided in `scripts/edge-image.ts`,
`ci-passed.ts`, `release-images.ts` and `prune-images.ts`, each tested
against a registry made up in `server/test/fake-registry.ts`.
[RELEASING.md](RELEASING.md) describes the whole of it.

What a change needs:

- **An adapter:** a test of its mapping against a fixture shaped like the
  app's real response, in `server/test/`. Where an empty answer would read
  as good news (no alerts, no failing drives), a missing list is an error:
  `expectList` in `server/http.ts`.
- **A route:** its line in the route table in `route-guards.test.ts`, and an
  entry in the exceptions there if it answers signed out, on a household
  device or in read-only mode.
- **A file the server reads or serves from its own folder:** nothing, when
  the page, a manifest, `sw.js` or `shared/car-art.ts` names it:
  `check-assets.mjs` follows those, and CI runs it against both images.
  Otherwise add it there.
- **A job in `ci.yml`:** its name in the `needs` of `checks`; a test fails
  without it.
- **Anything on screen:** run the browser checks above, and look at phone
  sizes 402 and 360 with touch, in the default look and in e-ink.
