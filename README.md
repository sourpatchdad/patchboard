# <img src="web/public/icon-192.png" alt="" width="40" align="top"> Patchboard

[![CI](https://img.shields.io/github/actions/workflow/status/sourpatchdad/patchboard/ci.yml?branch=main&label=CI)](https://github.com/sourpatchdad/patchboard/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/sourpatchdad/patchboard)](https://github.com/sourpatchdad/patchboard/releases)
[![License: AGPL-3.0](https://img.shields.io/github/license/sourpatchdad/patchboard)](LICENSE)

A self-hosted homelab dashboard and start page that tells you what's broken.
It reads the Docker socket, finds your apps, and puts a stopped container, a full pool or a stuck
download at the top, one click from the fix.

The site is [patchboard.run](https://patchboard.run). A demo with fake data
runs at [demo.patchboard.run](https://demo.patchboard.run).

![Patchboard's Home on one 1920 by 1080 screen: what needs you, the server, a rack of apps, Right now, the week's releases, reading and what changed](docs/screenshots/home.webp)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/walkthrough/preview-still.webp">
  <img src="docs/walkthrough/preview.webp" alt="Immich has stopped. Its page shows exit code 1 and the last log line, and Start brings it back. Back on Home, it is off the list of things that need you.">
</picture>

The whole walkthrough is on [patchboard.run](https://patchboard.run/#new). It takes under a minute.

## What it does

- **Problems first.** Home opens on what needs you: a crashed container, a
  pool filling up, a stalled download, an app that stopped answering. When
  nothing does, it says so in two words.
- **The fix is one click away.** A container problem links to its container:
  live logs, your runbook's section for it, restart, and an update that shows
  the release notes first, marks security fixes and breaking changes, and
  rolls back on its own if the new image doesn't come back healthy.
- **It sets itself up.** It finds your apps in Docker, fills in their
  addresses, and connects Sonarr, Radarr, Prowlarr, Lidarr and Readarr with
  one press. It reads each key from the app's own settings, and the key
  never reaches a browser.
- **It alerts your phone.** Problems that last two minutes
  reach your phone through ntfy, Gotify, Pushover, Discord, email or a
  webhook, and again when they clear. A weekly summary says what updated,
  what broke and came back, and where storage is heading.
- **You arrange it by hand.** Take a card and put it where you want it.
  The others make room, and Undo takes back each step. A widget's settings
  open beside its card, and each board keeps its last 20 saves. A phone
  works the same way and keeps its own order.
- **You set it up in the app.** There is no YAML to write, and a
  live gallery shows every widget at the size it will be. `services.yaml`,
  Docker labels and environment variables keep working, and Homepage's
  config imports in one step.
- **One file backs up everything.** Boards, apps, keys, icons and history,
  locked with a passphrase. Restore it in Settings, here or on a new server.
- **Careful with the Docker socket.** Keys are encrypted at
  rest, every change is in an audit log, there's a read-only mode and a
  socket-proxy profile, and [SECURITY.md](SECURITY.md) lists what it
  can touch.
- **Seven languages.** English, German, Spanish, French, Italian, Dutch
  and Brazilian Portuguese. CI checks keyboard use,
  accessible names and contrast.

## Try the demo

Open [demo.patchboard.run](https://demo.patchboard.run), or run it
yourself. Fake data, nothing saved:

```sh
docker run --rm -p 3200:3200 -e DEMO=1 ghcr.io/sourpatchdad/patchboard:latest
```

Open `http://your-server:3200` (or <http://localhost:3200> on the same
machine). Ctrl-C stops it. Its only outside requests load posters from
TVmaze, pictures from Wikimedia and app icons from jsDelivr.

To put a demo on the internet for others to try,
[examples/public-demo.yml](examples/public-demo.yml) runs it with no Docker
socket, a read-only filesystem, and a fresh start every 30 minutes.

## Install

**Standard**, for a home server only you can reach. Start, stop and restart
work at once, and sign-in is off until you set a password.

```sh
mkdir patchboard && cd patchboard
base=https://raw.githubusercontent.com/sourpatchdad/patchboard/main
curl -fsSL $base/examples/docker-compose.yml -o docker-compose.yml
docker compose up -d
```

Two features need a folder from your server. Each has a line in the file to
uncomment, now or later:

- **Update buttons:** the folder that holds your Compose files.
- **Disk space:** a folder on the disk or pool to show. With TrueNAS, Unraid,
  Synology or QNAP, connect it in Settings instead.

**Hardened**, for a server other people can reach. It needs a reverse proxy
with sign-in, such as Authelia or Authentik, already running. It only looks:
Docker through a proxy that allows reads, no changes from the UI, and sign-in
by your reverse proxy. Fetch the file:

```sh
mkdir patchboard && cd patchboard
base=https://raw.githubusercontent.com/sourpatchdad/patchboard/main
curl -fsSL $base/examples/hardened.yml -o docker-compose.yml
```

Before you start it, open `docker-compose.yml`. Set `ALLOWED_HOSTS` to your
domain, and put a `#` in front of `- READ_ONLY=1` while you set up your boards
and apps. Then:

```sh
docker compose up -d
```

Open it at your domain, through the proxy. When you're done setting up, take
the `#` out and run `docker compose up -d` again.

[INSTALL.md](docs/INSTALL.md) compares the two line by line, says what
access to the Docker socket gives, and covers the time zone, pinning a
version and moving from one to the other.

For the standard setup, open `http://your-server:3200`, with your server's own address, such as
`192.168.1.10`. The apps it finds get links with the address you used, and
`localhost` ones [work on that computer only](docs/INSTALL.md#localhost).
One sheet asks for a name, your town and a password, with the apps it found already ticked. Set the password, or
tick **Use it without a password** if only you can reach the server, then
press **Open Patchboard**.

![First run: one sheet with the name, icon, town, language and units, and the apps Patchboard found](docs/screenshots/first-run.webp)

Then connect what you run. Settings, Connections opens on the apps it found
running, addresses filled in: Sonarr, Radarr, Prowlarr, Lidarr and Readarr
connect with one press, most others with one pasted key.
[85 integrations](docs/INTEGRATIONS.md).

- **TrueNAS:** it's in the [app catalog](https://apps.truenas.com/catalog/patchboard_community/). Apps, Discover Apps, search for
  Patchboard, Install. Paste a TrueNAS API key into the form (a user with the
  Read-Only Administrator role) and it connects TrueNAS for you. It opens on the port
  the form shows, 30675 unless you change it, and TrueNAS updates it from
  Apps. For a tag the catalog doesn't offer, such as `edge`: Install via
  YAML, then paste [examples/truenas.yml](examples/truenas.yml) with your
  pool's name in place of `tank`.
- **Unraid:** fetch the template, then Docker, Add Container, Patchboard,
  Apply:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/sourpatchdad/patchboard/main/examples/unraid/patchboard.xml \
    -o /boot/config/plugins/dockerMan/templates-user/my-Patchboard.xml
  ```
- **Coming from Patchboard 1.x:** [UPGRADING.md](docs/UPGRADING.md) has the
  steps, what looks different, and the way back.
- **Coming from Homepage:** Settings imports its files: apps, links, and a
  board for each tab. It says what came and what didn't before it saves.
- **Backups:** Settings makes one file of everything, keys included, locked with
  a passphrase, and restores it here or on a new server.

Good to know:

- **Sign-in is off** on a new standard install, and the first-run sheet
  asks for a password. If others can reach the port before you open it,
  set `PATCHBOARD_PASSWORD` first.
  [Before anyone else can reach it](docs/INSTALL.md#sign-in-before-anyone-else-can-reach-it)
- **Update it** from the folder with the Compose file. [Back up](docs/BACKUP.md)
  first:
  ```sh
  docker compose pull && docker compose up -d
  ```
- **Forgot the password?** Under `environment` in the Compose file, add
  `- PATCHBOARD_PASSWORD=` with a new one, then `docker compose up -d`.
  [Back in after a forgotten password](docs/INSTALL.md#a-forgotten-password)
- **Remove it:** `docker compose down` takes Patchboard away and leaves your apps
  alone. [Removing Patchboard](docs/INSTALL.md#removing-patchboard) covers its
  data.
- **No config files needed.** Environment variables and `services.yaml`
  still work if you keep config in git. [CONFIGURATION.md](docs/CONFIGURATION.md)
- **Tags:** `latest` for releases (about weekly), `2.0.0` to stay on one
  release, `2` to stay on 2.x, `1` to stay on 1.x, `edge`
  for the beta, `dev` for work in progress. `latest-slim` is about 90 MB
  smaller and can't update containers. A fresh install uses about 50 MB of
  memory, and more as you connect apps. Releases are on Docker Hub too, as
  `sourpatchdad/patchboard`; `edge` and `dev` are on GHCR only. [RELEASING.md](docs/RELEASING.md)
- **An API and an MCP endpoint** for scripts, Home Assistant and AI
  assistants. [API.md](docs/API.md)

## What you get

| | |
|---|---|
| ![A stopped container's page: what happened with its last log lines, Start, its last 30 days, and the runbook section with the fix](docs/screenshots/container.webp) | ![Add widget: every widget as a live preview](docs/screenshots/widget-gallery.webp) |
| **Every container, one click from the fix:** logs, your runbook, restart, and updates that show release notes and roll back on their own. | **Add widget shows the widget:** every one live, at the size it will be, with sample data until its app is connected. |
| ![A clock and weather wall board on a household tablet](docs/screenshots/wall-clock.webp) | ![Shopping list, thermostat, shades, people and chores on one board](docs/screenshots/family.webp) |
| **Wall tablets and e-ink:** set up from your desk; the device follows in a second and dims at night. | **The house:** Home Assistant lists, thermostat, shades, who's home, chores and the car. |
| ![Edit apps: drag between groups, rename them, hide or edit any app](docs/screenshots/edit-apps.webp) | ![Hosts, storage, power, drives, Proxmox, Docker hosts and the network](docs/screenshots/machines.webp) |
| **Apps without config files:** drag, rename, hide; a tile can show a live number. | **Your machines:** hosts, pools, drives, UPS, Proxmox and the network. |
| ![Arranging Home: the Reading card is picked and its settings are open beside the board](docs/screenshots/widget-settings.webp) | ![Update all part way: the second of four containers is updating](docs/screenshots/stacks-running.webp) |
| **Arrange a board:** a widget's settings open beside its card, and the card changes as you do. | **Update all:** one container after another, with a way back for any that comes back unhealthy. |

- **Alerts that reach you:** ntfy, Gotify, Pushover, Discord, email or a
  webhook when a problem lasts two minutes, again when it clears, when an
  Update all run ends, and a weekly summary.
- **Your language:** English plus German, Spanish, French, Italian, Dutch
  and Brazilian Portuguese, with 28 regions' dates and numbers.
- **Safe with the Docker socket:** keys encrypted on the server, a
  read-only mode, a socket-proxy profile, and a log of who did what.
  [SECURITY.md](SECURITY.md)

## Pages

| | |
|---|---|
| **Home** | The board: 62 widgets, from Right now and Downloads to cameras, the car and any JSON API. |
| **Server** | Pools, disks, temperatures, backups, CPU by hour, and when the pool fills at this rate. |
| **Stacks** | Every container by compose project, problems first. |
| **Reading** | A Miniflux reader with search, filters and keyboard navigation. |
| **Upcoming** | Sonarr, Radarr and Trakt in one calendar, without doubles. |
| **Media** | Plex, Jellyfin and Emby: who's watching, stop a stream, scan a library. |
| **Downloads** | Every torrent and NZB in every client: pause, resume, remove, add. |
| **Library** | Sonarr and Radarr: monitor, search, the queue and history; Bazarr and Prowlarr too. |
| **Ad blocking** | Pi-hole or AdGuard Home: the query log, allow or block, pause. |
| **Requests** | Seerr (or Overseerr, Jellyseerr): approve, decline, request something new. |
| **Weather** | The next 24 hours, the week, sunrise and sunset, US weather alerts. |
| **Logs** | Live container logs, with a hand-off to Dozzle. |

Press `Ctrl K` or `/` to jump to any app, page, container or article.

| Server | Upcoming | Phone |
|---|---|---|
| ![Server page](docs/screenshots/server.webp) | ![Upcoming calendar](docs/screenshots/upcoming.webp) | ![Home on a phone](docs/screenshots/phone-home.webp) |

**[Take the tour](docs/TOUR.md):** every page, editor, theme and phone view.

## Docs

- [TOUR.md](docs/TOUR.md): each screen, with screenshots.
- [INTEGRATIONS.md](docs/INTEGRATIONS.md): getting apps and numbers onto Patchboard.
- [CONFIGURATION.md](docs/CONFIGURATION.md): settings, the catalog file, mounts, themes.
- [INSTALL.md](docs/INSTALL.md): the standard and hardened installs, versions, and changing one.
- [BACKUP.md](docs/BACKUP.md): backing up, restoring, and what the setup file leaves out.
- [UPGRADING.md](docs/UPGRADING.md): from 1.x to 2.0, and going back.
- [SECURITY.md](SECURITY.md): what it can do and how to narrow it.
- [examples/](examples/): the plain compose file and a hardened one.
- [RELEASING.md](docs/RELEASING.md): branches, tags, images and how a release ships.
- [ROADMAP.md](docs/ROADMAP.md) and [CHANGELOG.md](CHANGELOG.md)
- [CONTRIBUTING.md](.github/CONTRIBUTING.md): running it locally, and what a new integration or widget needs.
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): how the server and the app are built, for contributors.

## Development

```sh
npm run dev:demo      # invented data, hot reload
npm test              # node:test
npm run typecheck
npm run docs          # regenerate the tables in docs/INTEGRATIONS.md
npm run screenshots   # regenerate docs/screenshots from demo mode
```

The server is TypeScript that Node 24 or newer runs directly (the image
ships Node 26), with Hono and SQLite. The client is React 19, built with
Vite. [DESIGN.md](docs/DESIGN.md) records why.

Demo and screenshot posters come from [TVmaze](https://www.tvmaze.com) and
Wikipedia and belong to their studios. Demo article photos come from
Wikimedia Commons under the licenses credited in `server/demo.ts`.

## Star history

<a href="https://www.star-history.com/?repos=sourpatchdad%2Fpatchboard&type=date&logscale=&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=sourpatchdad/patchboard&type=timeline&theme=dark&logscale&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=sourpatchdad/patchboard&type=timeline&logscale&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=sourpatchdad/patchboard&type=timeline&logscale&legend=bottom-right" />
 </picture>
</a>

## Contributors

Thank you to everyone who helps make Patchboard better.

<!-- generated:contributors -->
**Code contributions**

[@dhyabi2](https://github.com/dhyabi2)

**Ideas, feedback and bug reports**

[@fir3drag0n](https://github.com/fir3drag0n) · [@leberblock](https://github.com/leberblock) · [@NikKurkov](https://github.com/NikKurkov) · [@smoofus](https://github.com/smoofus)
<!-- /generated -->

[View all code contributors →](https://github.com/sourpatchdad/patchboard/graphs/contributors)

## License

AGPL-3.0, copyright 2026 Nathan Nicholas. You may run, change and share it.
If you hand out a changed version, or run one for other people over a
network, share its source under the same license. See [LICENSE](LICENSE).
