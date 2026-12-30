# Configuration

You configure almost everything in the UI:

| Where | What | Applies to |
|---|---|---|
| Apps, each app's sheet | Connections: addresses and keys, encrypted on the server | Every device |
| Apps, Edit apps, Arrange board, and Customize on other pages | Apps, groups, icons, live numbers, the boards on Home, what each page shows | Every device |
| Settings, Alerts | When storage, drives and links count as trouble | Every device |
| Settings, Connections, Sign-in and keys | A password and other names you open Patchboard by | Every device |
| Settings, Devices | Each wall tablet, e-ink panel and family phone: its link, its pages, and its look (theme, density, units, language), set from any browser | That device |
| Settings, Look, Name | The name in the header and tab | Every device |
| Settings, Look | Theme, colors, type, density, language and region (dates, numbers, prices, time format, temperature units), keyboard shortcuts | This browser only |
| Settings, Home | The Home header and the default app style | This browser only |
| The compose file | Time zone, port, mounts | The server |

- **Files still work.** A variable below, in `environment:` or an
  `env_file`, wins over the UI and shows there as locked. Recreate the
  container (`docker compose up -d`) after changing one.
- **Apps from files** (`config/services.yaml`, Docker labels) sit under your
  UI changes. [INTEGRATIONS.md](INTEGRATIONS.md)
- **Setup file:** Settings, Connections, Backup saves boards, apps, page
  settings, notes and alert thresholds as one JSON or YAML file, and
  restores either on another server. Connections, saved secrets and
  uploaded icons stay behind, so for a full backup copy the data folder.
  [BACKUP.md](BACKUP.md)

## Moving off files

If you started with a `.env` of keys and a `services.yaml`, Patchboard
takes both over, so the UI is the one place you change things.

1. **Settings, Connections, All connections: Save them in Patchboard.** Patchboard
   copies each key into the encrypted store and marks it "Saved here too".
   The `.env` still wins for now.
2. **Settings, Connections, App catalog: Copy into Patchboard.** Every app,
   with its group, order, icon and flags; links join the Links row. Patchboard
   never edits the file.
3. **Remove what was copied:** the `.env` lines Settings lists as saved here
   too, `services.yaml`, the `./config` mount, and the folder variables for
   /pool, /docs and /logs.
4. **Keep every other line,** such as `TZ`, `AUTH`, `PATCHBOARD_PASSWORD`,
   `PATCHBOARD_SECRET_KEY`, `ALLOWED_HOSTS` and `READ_ONLY`. Patchboard doesn't
   copy those: without its line, sign-in or read-only mode is off after the
   next step, and saved keys can't be read without their secret key.
5. **Recreate Patchboard** (`docker compose up -d`). Everything is still
   there.

App catalog still has **Download services.yaml** for a copy in git.

## Server

| Variable | Default | |
|---|---|---|
| `TZ` | `UTC` | Time zone for clocks, calendars and the weekly summary, so Monday at 8 is your Monday at 8. |
| `ALLOWED_HOSTS` | empty | Other names you open it by, such as `dash.example.com` (or set them in Sign-in and keys). IPs, `localhost` and home names (`nas`, `.local`, `.lan`, `.home.arpa`, `.internal`) always work; any other name is refused, which blocks DNS rebinding. |
| `PORT` | `3200` | Port inside the container. |
| `LISTEN_HOST` | every address | The address to answer on. Set it with `network_mode: host` (Wake-on-LAN), where `ports:` doesn't apply. |
| `DATA_DIR` | `/data` | All of Patchboard's state, a few megabytes: `patchboard.db` with, when they are there, `patchboard.db-wal` and `patchboard.db-shm` (one database: boards, apps, history, settings, keys), `secret.key` (encrypts the keys, not the rest), `icons/` (the ones you uploaded), `pictures/` (yours, for the Pictures widget), `icon-cache/` and `app-icon/`. Mount it, keep it owner-only, and make a [full backup](BACKUP.md#a-full-backup-from-settings) in Settings or [copy the whole folder](BACKUP.md#one-database-up-to-three-files), not single files. |
| `PATCHBOARD_SECRET_KEY` | a random `secret.key` | Any long string, used instead of the generated file, so the database and its key can live on different disks. On a server with saved keys already, setting it does nothing on its own: Patchboard keeps using `secret.key` and Settings says so. Add `CHANGE_SECRET_KEY` for one start to move them ([BACKUP.md](BACKUP.md#changing-the-key)). |
| `CATALOG_PATH` | `/config/services.yaml` | The optional catalog file. |
| `AUTO_ROLLBACK` | `1` | Not healthy within two minutes of an update: the previous image goes back, and Changes says so. `0` leaves it for you. |
| `DEMO` | `0` | `1` runs on demo data. Outside requests: posters (TVmaze), pictures (Wikimedia), icons (jsDelivr). |
| `DEMO_EMPTY` | `0` | With `DEMO=1`, starts like a fresh install so you can see the first run. |
| `DEMO_RESET_MINUTES` | `0` | With `DEMO=1`, starts over this often, so visitors never see each other's changes. The container keeps running: Patchboard stops its demo server, empties `DATA_DIR` and starts a fresh one, and open pages reload. It empties only a folder it found empty when it first started. [public-demo.yml](../examples/public-demo.yml) uses 30. |

## Sign-in and safety

[SECURITY.md](../SECURITY.md) explains when to use each.

| Variable | Default | |
|---|---|---|
| `AUTH` | `none` | `none`, `forward` (a reverse proxy's user header), `oidc` or `password`. Anything else stops it starting. Sign-in and keys turns on a password without it. |
| `TRUSTED_USER_HEADER` | `Remote-User` | The header your forward-auth proxy sets. |
| `FORWARD_RECHECK_MINUTES` | `60` | With `AUTH=forward`, how long an open page keeps its connection before it passes the proxy again. 60 is the most. |
| `TRUSTED_PROXIES` | empty | The reverse proxies or tunnels in front of Patchboard, comma-separated: addresses such as `172.18.0.2`, or ranges. Patchboard reads the visitor's address from `X-Forwarded-For` only when a listed proxy sent it, so failed sign-ins count per visitor and Activity shows each visitor's address. Addresses only, not names. The proxy has to add the address it heard from to that header: Caddy and Traefik do; nginx needs `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. Empty: it counts by the address that connected. |
| `PATCHBOARD_PASSWORD` | empty | The password, set here instead of in Settings; turns sign-in on by itself. Also how you get back in after forgetting one. |
| `REPLACE_LOST_SIGN_IN` | `0` | `1`, with `PATCHBOARD_PASSWORD`, when the secret key that sealed the sign-in saved in Settings is gone for good: that sign-in becomes this password, saved in Settings. Take both out after one start ([BACKUP.md](BACKUP.md#without-the-key)). |
| `CHANGE_SECRET_KEY` | `0` | `1`, with `PATCHBOARD_SECRET_KEY`, for one start: moves saved keys from `secret.key` to the variable. Without it, a variable that opens none of them is taken as a typo and changes nothing ([BACKUP.md](BACKUP.md#changing-the-key)). |
| `OIDC_ISSUER` | empty | Your provider's issuer URL, for `AUTH=oidc`. |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | empty | The client you created at the provider. Leave the secret empty for a public client. |
| `OIDC_REDIRECT_URL` | from the request | `https://dash.example.com/api/oidc/callback`. Set it behind a reverse proxy, and register the same URL at the provider. |
| `OIDC_ALLOWED` | empty | Who may sign in, comma-separated: `email:`, `group:`, `user:` or `sub:`. A bare address is an email, a bare name a group or id. Empty: anyone the provider signs in. Changing it signs every browser out at the next start. |
| `OIDC_ALLOW_ANYONE` | empty | `1` when your provider already decides who gets in, to quiet the warning about an empty `OIDC_ALLOWED`. |
| `OIDC_NAME` | `your identity provider` | The name on the sign-in button. |
| `OIDC_SCOPES` | `openid email profile` | Add `groups` if your provider needs it to send groups. |
| `HOOK_TOKEN` | generated | What webhooks send when sign-in is on. Settings, Connections, Sign-in and keys shows Diun's address with it. |
| `READ_ONLY` | `0` | `1` refuses every change and hides its controls, except marking articles read and, when sign-in is on, removing a household device. For one family tablet, use a household device instead ([SECURITY.md](../SECURITY.md)). |
| `DOCKER_HOST` | empty | `tcp://host:port` of a Docker socket proxy, used instead of the socket. |
| `DOCKER_HOSTS` | empty | Other Docker machines, each a socket proxy: `pi=tcp://192.168.1.20:2375, nuc=tcp://...`. Their containers read `pihole@pi`. Also under All connections, Other Docker hosts. |

## Alerts

Set in Settings, Alerts. The same names work as variables, which win and
show there as locked.

| Setting | Default | |
|---|---|---|
| `POOL_WARN_PCT` | `85` | Storage use that raises a warning, for every pool, volume or array. |
| `POOL_CRIT_PCT` | `95` | Storage use that raises an alarm. |
| `DISK_WARN_C` | `50` | Hard drive temperature, in Celsius, that raises a warning. Also covers a drive whose kind the server doesn't report. |
| `DISK_CRIT_C` | `58` | Hard drive temperature that raises an alarm. |
| `SSD_WARN_C` | `65` | SSD and NVMe drive temperature that raises a warning. TrueNAS, Unraid (API 4.8 and later) and Synology say which drives are SSDs; on QNAP, "SSD" or "NVMe" in the model name decides. |
| `SSD_CRIT_C` | `75` | SSD and NVMe drive temperature that raises an alarm. |
| `SYNC_QUIET_DAYS` | `1` | Days a Syncthing device can go without syncing before it warns. `0` turns it off. |
| `SYNC_DEVICE_DAYS` | empty | Exceptions for single devices: name and days, comma-separated, such as `Laptop=7, Cold backup=30`. A device matches by its name or its device ID. `0` turns its warning off. |
| `TIRE_LOW_PSI` | `38` | A tire under this pressure warns. `0` turns it off. |
| `TIRE_SPREAD_PSI` | `3` | A tire this far under the fullest one warns. `0` turns it off. |
| `CHECK_DOMAINS` | empty | Your own domains, comma-separated. Patchboard checks app links on them, as well as private and Tailscale addresses. A `localhost` link isn't checked from a container ([why](INSTALL.md#localhost)). |
| `UPCOMING_DAYS` | `14` | How far ahead the calendar looks. |

## Mounts

Mount each one read-only at its place to turn it on. Change the paths on
the left to yours:

```yaml
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - ./data:/data
      - /mnt/tank:/pool:ro
      - /mnt/tank/notes:/docs:ro
      - /mnt/tank/logs:/logs:ro
      - /mnt/tank/compose:/mnt/tank/compose:ro
```

| Mount at | What | Adds |
|---|---|---|
| `/pool` | a filesystem | Its usage, when TrueNAS isn't connected. |
| `/docs` | a folder with `RUNBOOK.md` | Runbook sections on container pages. |
| `/logs` | a folder with backup logs | The Backups grid and the overnight line on Home. |
| the same path as on the host | your compose projects | Update and roll back from container pages. |

`POOL_PATH`, `DOCS_PATH` and `LOGS_PATH` point somewhere else instead, and
`COMPOSE_ROOT` limits updates to one folder.

An update recreates one container and nothing else. Patchboard refuses it,
says why, and leaves the container as it is when that would break something:

- **Another container uses its network,** through `network_mode: service:...`
  or `container:...`, as apps behind a VPN container do. Recreated alone, it
  would leave them running with no network. The message gives the commands
  to run on the host instead. The last one recreates the containers that
  share the network, because `docker compose up -d` alone can leave them cut
  off. One from another stack needs recreating there.

- **A folder or volume would come out somewhere else.** Patchboard reads the
  Compose file from inside its own container, where `~`, `${HOME}` and
  variables you exported in a shell can differ from the host. When the file
  read that way puts a folder or named volume in another place than the
  running container has it, an update could start the app without its data.
  Write out the full path, or set the variable in the project's own
  environment file. The same goes for a folder you added or changed in the
  file: run `docker compose up -d` on the host once, then update from here.

- **A value would be lost.** An app keeps what the project's own environment
  file sets, and what a file given with `--env-file` sets. Patchboard can't
  see a variable you typed in a shell. When an app's environment or image
  depends on one, put it in the project's environment file. Patchboard also
  asks when you changed a default in the Compose file, because it can't tell
  the two apart: run `docker compose up -d` on the host once.

  It can't notice every case. Other settings, such as a port, aren't
  compared. Neither is a shell value that replaced one your files also set,
  or a name with no value inside an env file. Keep those in the files too.

  Docker on the host can also add proxy settings to every container it
  creates. Patchboard asks you to put those under `environment` in the
  Compose file, because its own Docker client doesn't have them.

- **An env file is out of reach.** This covers the app's own `env_file` and
  one given with `--env-file`. Mount its folder into Patchboard at the same
  path, read-only.

**Update all** counts these as refused, apart from the ones that failed, and
gives each reason.

With Patchboard running as root, as its image does, `~` is `/root`, the same
as for a stack started with `sudo`.

Updates run the Compose bundled in the image. If the host runs a different
version, the two can disagree about whether a service changed, and each
recreates containers the other started. To run the host's own Compose,
mount its binary read-only and set `COMPOSE_BINARY` to where you mounted it:

```yaml
    volumes:
      - /usr/libexec/docker/cli-plugins/docker-compose:/usr/local/bin/host-compose:ro
    environment:
      - COMPOSE_BINARY=/usr/local/bin/host-compose
```

On the host,
`docker info --format '{{range .ClientInfo.Plugins}}{{if eq .Name "compose"}}{{.Path}}{{end}}{{end}}'`
prints where its Compose lives. Docker's own packages put it in
`/usr/libexec/docker/cli-plugins` or `/usr/lib/docker/cli-plugins`.

Patchboard's image is Alpine, so the binary has to be a static build.
Docker's own releases are. A build linked against glibc, which some
distributions ship, is there but can't start inside the image. To check
on the host, `file <that path>` should say "statically linked". Patchboard
tries the binary once before it allows an update, and when it can't start,
the update button says so and nothing runs. Remove `COMPOSE_BINARY` and the
mount to go back to the Compose in Patchboard's image.

## Host networking

Wake-on-LAN sends its packet on your LAN, which a container reaches only on
the host's network. Replace `ports:` with `network_mode: host`, tell
Patchboard which address to answer on, and point the health check there:

```yaml
services:
  patchboard:
    image: ghcr.io/sourpatchdad/patchboard:latest
    container_name: patchboard
    restart: unless-stopped
    network_mode: host
    environment:
      - TZ=America/New_York
      - LISTEN_HOST=192.168.1.10
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - ./data:/data
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://192.168.1.10:3200/healthz"]
```

Then add your machines in Settings, Connections, All connections,
Wake-on-LAN, or with Add one on the Wake widget.

## HTTPS for the phone app

A phone installs Patchboard as an app only over HTTPS. On a private network,
a reverse proxy with a DNS challenge gets a real certificate without opening
a port. With Caddy (a build with your DNS provider, such as
`ghcr.io/caddybuilds/caddy-cloudflare`) and `dash.example.com` pointed at
your server's private or Tailscale address:

```
dash.example.com {
	bind 100.64.0.10
	tls {
		dns cloudflare {env.CLOUDFLARE_API_TOKEN}
	}
	reverse_proxy 127.0.0.1:3200 {
		flush_interval -1
	}
}
```

`flush_interval -1` stops Caddy from buffering live updates. Add
`dash.example.com` in Settings, Connections, Sign-in and keys, or set
`ALLOWED_HOSTS`, so Patchboard answers to the name.

## The catalog file

Optional, for keeping the app list in git: `config/services.yaml` lists apps
in groups, plus bookmarks. **Download services.yaml** (Settings, Connections,
App catalog) gives you today's apps as a starting file.

| Field | |
|---|---|
| `name` | Shown on the tile, in Apps and in Jump to. |
| `label` | A short name for under the icon, when the Apps widget shows names. |
| `href` | Where the tile goes. |
| `icon` | A [dashboard icons](https://dashboardicons.com) name (`plex.png`), a URL, or a site path. Fetched once and served from Patchboard, so a plain-HTTP icon still shows over HTTPS. |
| `container` | The Docker container. Gives the tile its status and a container page. |
| `expectStopped` | `true` for one-shot jobs, so their exit raises no alert. |
| `check` | `false` skips the reachability check; a URL checks that address instead of `href`. On a private or Tailscale address the check trusts a self-signed certificate the first time it sees it, then accepts that certificate and no other; a different one raises "certificate changed" until you trust it on the app's page. |

Saving the file reloads it. App catalog lists entries whose container is
missing, and running apps the file leaves out.

## Runbook format

A Markdown file with level-two headings. A section shows on a container page
when its heading names the app or its compose project: `## Immich Unresponsive`
matches `immich-server`. Patchboard ignores the suffixes `server`, `db`,
`api`, `web` and `worker` when it matches.

## Backup log format

`LOGS_PATH/ops/db-backup.log` and `LOGS_PATH/ops/file-backup.log`, one run
after another:

```text
[11-04-2026 01:00 AM CST] Starting database backups...
Immich backup complete
Joplin backup failed
Backup complete. Total backups stored: 372
Total backup size: 16G
[11-04-2026 01:01 AM CST] Database backup finished
```

Each `<name> backup complete` or `<name> backup failed` line becomes that
night's square for that job. Audit reports in `LOGS_PATH/audit/` with a
`ZFS DATASET USAGE` table seed storage history.

## Themes

Settings has six themes and a Custom one built from three colors. To add a
theme to the code, add one entry to `web/lib/themes.ts`: dark and light color
tokens and a type pairing. Keep `ok`, `warn` and `crit` distinct from the
accent, and quiet text (`ink3`) at 4.5:1 or better on `bg`.
