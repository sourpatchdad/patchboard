# Integrations

How your apps get onto Patchboard, and how their numbers do. The first way
in each list needs no files at all.

## Four ways to add apps

Mix them freely. Changes you make in the UI sit on top of the others and
never rewrite your files.

1. **One click.** On a fresh install, Home offers to add every running
   container, grouped by compose stack. A container page for a container
   that isn't an app yet has **Add as an app**.
2. **Edit apps** on the Apps page. Add an app with a name, link, container
   and group. Drag apps between groups, rename groups, hide anything, change
   any icon or upload one.
3. **Docker labels** in the app's own compose file, so the entry travels with
   the app:

   ```yaml
   labels:
     patchboard.name: Sonarr
     patchboard.group: Media
     patchboard.href: http://192.168.1.10:8989
     patchboard.icon: sonarr.png
   ```

   | Label | |
   |---|---|
   | `patchboard.name` | Required. |
   | `patchboard.group` | Joins the group of that name or starts one. Default `Discovered`. |
   | `patchboard.href`, `patchboard.icon`, `patchboard.description` | Link, icon and tooltip. |
   | `patchboard.expect-stopped` | `true` for jobs that run and exit. |
   | `patchboard.check` | `false` skips the reachability check; a URL checks that address instead. |
   | `patchboard.order` | A number; lower sorts first. |

   Homepage's `homepage.name`, `.group`, `.href`, `.icon` and `.description`
   labels work as they are. Patchboard ignores `homepage.widget.*`, which
   carry credentials.
4. **A catalog file**, `config/services.yaml`, for the whole list in one
   place. Settings, Connections, App catalog downloads your current apps as one.
   If you come from Homepage, Settings, Connections, Import from Homepage takes
   its `services.yaml` and `bookmarks.yaml` and saves the apps in Patchboard,
   leaving the credentials out.

Patchboard finds icons by name in [dashboard icons](https://dashboardicons.com),
which covers about 2,000 self-hosted apps: `sonarr.png`, `jellyfin.svg` or
`jellyfin`. Any image URL works too, as does an icon you upload.

## Three ways to add numbers

1. **Built-in integrations** feed whole parts of Patchboard: Needs attention,
   the calendar, Right now, the Server page. Settings, Connections, All
   connections lists every one; an app's own sheet in Apps connects it too, and
   a widget that needs one has Connect on its card. Services with nothing to
   open, like Weather or a calendar, are connected from there or from their
   widget, never added as an app.
2. **A live number on an app's tile.** On Apps, press the pencil on the
   app's tile, and pick a preset or Any JSON API under Live number. An app
   already connected uses that address and key, so
   there's nothing to type; any other asks for its key once. Press Test. The
   key stays on the server.
3. **An API numbers widget** on Home shows up to four values from any JSON
   API, with warning and alarm thresholds. Paste a key into a header or the
   URL as it is: saving the board moves it to Settings, Saved secrets and leaves a
   `${secret:NAME}` reference in the widget, so boards and setup files
   never carry it. `${env:WIDGET_NAME}` reads one from the environment.

## Built-in integrations

Sonarr, Radarr, Lidarr, Readarr and Prowlarr running here connect with one
press: **Connect for me** reads the key from the app's own settings through
Docker, tests it and saves it, and the key stays on the server (see
SECURITY.md). For anything else:

Set one up in **Settings, Connections, All connections**, or in **Apps**:
open the app (or **Add an app** and pick it). Press **Connect**, fill in the
address and key, **Test connection**, then **Save**. Notifications (Discord,
email, ntfy and the rest) are under **Settings, Alerts, Where alerts go**. Patchboard connects at
once, with no restart. Patchboard encrypts the keys you type there and never
shows them again.

Each variable in the table below also works in the compose file's
`environment:`. It wins over Settings and shows there as locked; recreate the
container with `docker compose up -d` after changing one. To move variables
into Patchboard later, see [Moving off files](CONFIGURATION.md#moving-off-files).

<!-- generated:integrations -->
[Media](#media) (14) · [Downloads](#downloads) (12) · [Storage and servers](#storage-and-servers) (15) · [Monitoring](#monitoring) (16) · [Network](#network) (8) · [Home and life](#home-and-life) (14) · [Notifications](#notifications) (6)

### Media

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="audiobookshelf"></a>**Audiobookshelf** | Who is listening, to what, and how far through, in Right now as it happens, and every book in progress in Listening. | `AUDIOBOOKSHELF_URL`, `AUDIOBOOKSHELF_TOKEN` | Signed in as an admin: Settings, Users, your user, API token (or Settings, API Keys on newer versions). |
| <a id="emby"></a>**Emby** | Who is watching, recently added, Next up, what you watched lately and how big the library is, with posters that open the item in Emby. | `EMBY_URL`, `EMBY_KEY`; optional `EMBY_USER` | Emby: Settings, Advanced, API Keys, New API Key. Whose library (EMBY_USER) works as it does for Jellyfin. |
| <a id="immich"></a>**Immich** | A Photos widget: how many photos and videos, how much space they take, and what Immich is working on, such as thumbnails or face detection. | `IMMICH_URL`, `IMMICH_KEY` | Immich, signed in as an admin: Account Settings, API Keys, New API Key. Give it All permissions, or at least server.statistics and job.read, and for Pictures also asset.read, asset.view, album.read and memory.read. |
| <a id="jellyfin"></a>**Jellyfin** | Who is watching, the moment it changes, recently added, Next up, what you watched lately and how big the library is, with posters that open the item in Jellyfin. | `JELLYFIN_URL`, `JELLYFIN_KEY`; optional `JELLYFIN_USER` | Jellyfin: Dashboard, API Keys, +. Whose library (JELLYFIN_USER) picks whose Next up to show; blank uses the first admin. |
| <a id="kavita"></a>**Kavita** | Your On Deck shelf in the Books widget: each series you are part-way through, with its cover and how far along. | `KAVITA_URL`, `KAVITA_KEY` | In Kavita: your user settings, under API Key (Auth Keys on newer versions). The shelf is that user's. |
| <a id="komga"></a>**Komga** | The books you are part-way through in the Books widget, latest first, with covers and how far along. | `KOMGA_URL`, `KOMGA_KEY` | In Komga: Account settings, API Keys, and generate one. The books are that user's. |
| <a id="maintainerr"></a>**Maintainerr** | What Maintainerr deletes next, so you can save it in time: its app tile counts what leaves this week, its page lists each collection and the first titles to go, and a Leaving soon widget lists the next ones on a board. | `MAINTAINERR_URL`; optional `MAINTAINERR_KEY` | The address of Maintainerr itself. Its API asks for no key today. MAINTAINERR_KEY, the API key under Settings, General Settings, is sent along for when it does. |
| <a id="navidrome"></a>**Navidrome** | Who is listening and to which track, in Right now, and albums played lately in Listening. | `NAVIDROME_URL`, `NAVIDROME_USERNAME`, `NAVIDROME_PASSWORD` | Any Navidrome user; an admin sees everyone who is listening. |
| <a id="plex"></a>**Plex** | Right now, Recently added and Watched straight from Plex, with no Tautulli needed. | `PLEX_URL`, `PLEX_TOKEN` | Plex Web: open any title, the three dots, Get Info, View XML; the address ends in X-Plex-Token=. Copy what follows it. |
| <a id="readmeabook"></a>**ReadMeABook** | Audiobook requests in the Requests widget beside Seerr's, and on its app tile and its page: what waits for approval, what is downloading, what failed and what arrived. | `READMEABOOK_URL`, `READMEABOOK_KEY`; optional `READMEABOOK_APPROVE_KEY` | ReadMeABook: Profile, API Tokens, Create Token. The token starts with rmab_. An admin's token also brings its health check. To approve audiobooks in the Requests widget, turn on approvals for API tokens in ReadMeABook's settings, make a second token, and paste it as the approval token. It expires within 90 days. |
| <a id="overseerr"></a>**Seerr** | A Requests widget: what people asked for, with posters, and Approve or Decline on each. | `OVERSEERR_URL`, `OVERSEERR_KEY` | Settings, General, API Key, in Seerr. Overseerr and Jellyseerr work the same way. |
| <a id="tautulli"></a>**Tautulli (Plex)** | Who is watching Plex right now, recently added posters, what was watched lately and by whom, and how big the library is. | `TAUTULLI_URL`, `TAUTULLI_KEY` | Tautulli: Settings, Web Interface, API Key. |
| <a id="tracearr"></a>**Tracearr** | Needs attention hears from Tracearr: a Plex, Jellyfin or Emby server it sees as down, and each violation nobody has handled yet, such as a shared account or impossible travel, linked to its page in Tracearr. | `TRACEARR_URL`, `TRACEARR_KEY` | Tracearr: Settings, API, Generate key. The key starts with trr_pub_. |
| <a id="trakt"></a>**Trakt** | Your Trakt calendar for shows and films Sonarr and Radarr don’t track, merged without doubles. | `TRAKT_CLIENT_ID` | Create an app at app.trakt.tv/settings/apps and copy its Client ID. Then sign in under Settings, Connections, Signed-in accounts, with the code it shows. |

### Downloads

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="autobrr"></a>**Autobrr** | Its app tile says when an IRC network is down, or else how many releases it grabbed today. | `AUTOBRR_URL`, `AUTOBRR_KEY` | Autobrr: Settings, API keys, Add new. Under Permissions, read access to IRC, Feeds, Filters and Releases is all it needs. |
| <a id="bazarr"></a>**Bazarr** | Subtitles on the Library page: what still lacks subtitles and in which languages, with Search. | `BAZARR_URL`, `BAZARR_KEY` | Settings, General, Security, API Key. |
| <a id="deluge"></a>**Deluge** | Downloads in progress, seeding, errors, and a Pause button for the whole session. | `DELUGE_URL`, `DELUGE_PASSWORD` | The Web UI address, port 8112, and its password. Patchboard connects the Web UI to its daemon when it isn’t. |
| <a id="lidarr"></a>**Lidarr** | The queue on the Lidarr tile and the Media managers widget, and downloads it cannot import or health errors in Needs attention. | `LIDARR_URL`, `LIDARR_KEY` | Settings, General, API Key. |
| <a id="nzbget"></a>**NZBGet** | The queue with time left, failed downloads from the last day, and Pause. | `NZBGET_URL`; optional `NZBGET_USERNAME`, `NZBGET_PASSWORD` | NZBGet: Settings, Security. The control username and password, or a restricted user that can pause. |
| <a id="prowlarr"></a>**Prowlarr** | Indexers on the Library page, with how each has done, which are failing, Test and Turn off. | `PROWLARR_URL`, `PROWLARR_KEY` | Settings, General, API Key. |
| <a id="qbit"></a>**qBittorrent** | Downloads in progress with time left, seeding and stalled torrents. | `QBIT_URL`, `QBIT_USERNAME`, `QBIT_PASSWORD` | Your Web UI login. Patchboard signs in once and backs off on failure, so a wrong password never gets you banned. |
| <a id="radarr"></a>**Radarr** | Films on the calendar (cinema, digital, physical), the queue, stuck imports and health warnings. | `RADARR_URL`, `RADARR_KEY` | Radarr: Settings, General, API Key. |
| <a id="readarr"></a>**Readarr** | The queue on the Readarr tile and the Media managers widget, and downloads it cannot import or health errors in Needs attention. | `READARR_URL`, `READARR_KEY` | Settings, General, API Key. |
| <a id="sabnzbd"></a>**SABnzbd** | The queue with time left, failed downloads from the last day, and Pause. | `SABNZBD_URL`, `SABNZBD_KEY` | SABnzbd: Config, General, Security, API Key. |
| <a id="sonarr"></a>**Sonarr** | Episodes on the calendar, the queue, stuck imports and health warnings. | `SONARR_URL`, `SONARR_KEY` | Sonarr: Settings, General, API Key. |
| <a id="transmission"></a>**Transmission** | Downloads in progress, seeding, errors, and a Pause button for every torrent. | `TRANSMISSION_URL`; optional `TRANSMISSION_USERNAME`, `TRANSMISSION_PASSWORD` | The Web UI address, port 9091. The login only if you set one in settings.json (rpc-authentication-required). |

### Storage and servers

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="beszel"></a>**Beszel** | Every system Beszel watches joins the Hosts widget: CPU, memory, disk, network and temperature. | `BESZEL_URL`, `BESZEL_USERNAME`, `BESZEL_PASSWORD` | A Beszel user that can see your systems; make one with the read-only role in Beszel’s user settings. The address is the hub, port 8090. |
| <a id="docker"></a>**Docker** | Required. | nothing to set; optional `DOCKER_SOCKET`, `DOCKER_HOST` | Mount /var/run/docker.sock (read-only is fine), or point DOCKER_HOST at a socket proxy. |
| <a id="glances"></a>**Glances** | A Hosts widget for any machine that runs Glances, from a mini PC or a Pi to a rack server: CPU, memory, the fullest disk, network and the hottest sensor. | `GLANCES_URL` | Run Glances 3, 4 or 5 in web server mode (glances -w, or the nicolargo/glances image with GLANCES_OPT=-w). Glances 5 outside Docker answers only its own machine until you add -B 0.0.0.0. The address is port 61208. Several machines: separate the addresses with commas. A Glances with a password set is not supported. |
| <a id="nut"></a>**NUT (UPS)** | A Power widget for every UPS your NUT server knows: on mains or on battery, charge, runtime left and load. | `NUT_HOST` | The machine your UPS plugs into over USB runs the NUT server, port 3493: TrueNAS (Services, UPS), Unraid (UPS settings, NUT plugin), Synology (Hardware & Power, UPS, Enable network UPS server, and allow Patchboard's address), Proxmox or any Linux box with nut-server. Reading needs no login. |
| <a id="dockerhosts"></a>**Other Docker hosts** | Containers on your other machines join Stacks, alerts, history and logs, named like pihole@pi, with start, stop and restart. | `DOCKER_HOSTS` | On each machine, run a Docker socket proxy such as tecnativa/docker-socket-proxy (CONTAINERS=1, and POST=1 for start, stop and restart), then name it here: pi=tcp://192.168.1.20:2375. |
| <a id="portainer"></a>**Portainer** | A Docker hosts widget for every environment Portainer manages: up or down, with running, stopped and unhealthy containers and stacks. | `PORTAINER_URL`, `PORTAINER_KEY` | In Portainer: your account (top right), Access tokens, Add access token. |
| <a id="pbs"></a>**Proxmox Backup Server** | Each datastore joins the Uptime widget, with one line for its jobs. | `PBS_URL`, `PBS_TOKEN_ID`, `PBS_SECRET`; optional `PBS_VERIFY_TLS` | Configuration, Access Control, API Token: add a token, then under Permissions give it the Audit role on /. The ID looks like patchboard@pbs!dash. |
| <a id="proxmox"></a>**Proxmox VE** | A Proxmox widget: each node with its CPU and memory, and every VM and LXC container, running or stopped. | `PROXMOX_URL`, `PROXMOX_TOKEN_ID`, `PROXMOX_SECRET`; optional `PROXMOX_VERIFY_TLS` | Datacenter, Permissions, API Tokens: add a token and give it the PVEAuditor role on / to read. To start, shut down and reboot guests from Patchboard, give it PVEVMUser too. The ID looks like patchboard@pve!dash. |
| <a id="qnap"></a>**QNAP QTS** | Every volume and drive in the Storage widget, with how full each volume is and each drive's health and temperature. | `QNAP_URL`, `QNAP_USERNAME`, `QNAP_PASSWORD`; optional `QNAP_VERIFY_TLS` | In Control Panel, Users, create a user for Patchboard without two-step verification. QuTS hero works the same way. |
| <a id="scrutiny"></a>**Scrutiny** | A Drives widget: every drive's SMART verdict, temperature and age. | `SCRUTINY_URL` | Scrutiny's web address. It has no API key, so keep it on a private address. |
| <a id="syncthing"></a>**Syncthing** | A Sync widget: each folder up to date or how far along, and when each device last checked in. | `SYNCTHING_URL`, `SYNCTHING_KEY`; optional `SYNCTHING_VERIFY_TLS` | Syncthing: Actions, Settings, General, API Key. The address is the web GUI, port 8384. |
| <a id="synology"></a>**Synology DSM** | Every volume and drive in the Storage widget, with how full each volume is and each drive's health and temperature. | `SYNOLOGY_URL`, `SYNOLOGY_USERNAME`, `SYNOLOGY_PASSWORD`; optional `SYNOLOGY_VERIFY_TLS` | DSM shares storage details only with administrators: in Control Panel, User & Group, create an account in the administrators group for Patchboard, without two-factor sign-in. Port 5001 for HTTPS, 5000 for HTTP. |
| <a id="system"></a>**This host** | CPU, memory and uptime with 24 hours of history. | nothing to set; optional `POOL_PATH` | Mount a disk or pool at /pool to show its usage when TrueNAS isn’t connected. |
| <a id="truenas"></a>**TrueNAS** | Pools, datasets, disks and temperatures, scrubs, snapshots, TrueNAS alerts, cloud sync, a forecast of when the pool fills. | `TRUENAS_API_KEY`; optional `TRUENAS_URL`, `TRUENAS_VERIFY_TLS` | In TrueNAS, create a user with the Read-Only Administrator role and an API key for it. Use wss://: TrueNAS revokes a key sent over ws://. |
| <a id="unraid"></a>**Unraid** | A Storage widget: the array and each cache pool with how full they are, and every parity, data and cache disk with its state and temperature. | `UNRAID_URL`, `UNRAID_KEY` | Unraid 7.2 or newer (or the Unraid Connect plugin on older versions): Settings, Management Access, API Keys, create a key with read access. |

### Monitoring

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="backrest"></a>**Backrest** | Each backup plan joins the Uptime and Backups widgets, with its recent backups. | `BACKREST_URL`; optional `BACKREST_USERNAME`, `BACKREST_PASSWORD` | The address of Backrest itself. The name and password only if sign-in is turned on there. |
| <a id="backups"></a>**Backup logs** | A Backups widget, nightly backups as a grid of nights per job, and a one-line overnight summary on Home. | nothing to set; optional `LOGS_PATH` | Mount the folder your backup scripts log to at /logs, read-only (docs/CONFIGURATION.md has the format). |
| <a id="diun"></a>**Diun** | Marks containers with a newer image; the mark clears once the container runs it. | nothing to set; optional `HOOK_TOKEN`, `UPDATE_CHECK_HOURS`, `REGISTRY_LOGINS` | Point Diun’s webhook notifier at http://<patchboard>/api/hooks/diun. With a password on, Settings, Connections, Sign-in and keys shows the address with its token, and Home warns you when Diun calls without it. Patchboard’s own registry check needs nothing for public images; for a private one, add its registry’s sign-in as host=user:token. |
| <a id="dozzle"></a>**Dozzle** | An “Open in Dozzle” hand-off from logs, for searching across containers. | `DOZZLE_URL` | Dozzle’s address. |
| <a id="gatus"></a>**Gatus** | Its endpoints join the Uptime widget, each with its recent results. | `GATUS_URL` | The address of Gatus itself. No key needed. |
| <a id="grafana"></a>**Grafana** | Alerts firing in Grafana join Needs attention: severity critical, page or error as alarms, the rest as warnings. | `GRAFANA_URL`, `GRAFANA_TOKEN` | In Grafana: Administration, Users and access, Service accounts. Add one with the Viewer role, then Add service account token. Grafana 9 or newer, with its own alerting. |
| <a id="healthchecks"></a>**Healthchecks.io** | Your cron jobs and backups join the Uptime widget, and the backups a Backups widget too. | `HEALTHCHECKS_KEY`; optional `HEALTHCHECKS_URL` | Healthchecks: a project, Settings, API Access, Create API key (the read-only one is enough). Leave the address empty for healthchecks.io. |
| <a id="mailcow"></a>**Mailcow** | Every Mailcow container and the mail queue join the Uptime widget. | `MAILCOW_URL`, `MAILCOW_KEY`; optional `MAILCOW_QUEUE_MAX` | Mailcow: System, Configuration, Access, API, the read-only key, with the address Patchboard comes from as allowed IP. |
| <a id="netdata"></a>**Netdata** | Netdata's raised alarms join Needs attention, warnings and criticals alike, with a link back to Netdata. | `NETDATA_URL` | The Netdata agent's address, port 19999. One agent per address; a parent node covers its children. |
| <a id="prometheus"></a>**Prometheus or Alertmanager** | Firing alerts join Needs attention: severity critical, page or error as alarms, the rest as warnings. | `PROMETHEUS_URL`; optional `PROMETHEUS_TOKEN` | The Prometheus address (port 9090) or the Alertmanager address (port 9093). A bearer token only if a proxy in front asks for one. |
| <a id="runbook"></a>**Runbook** | The matching section of your RUNBOOK.md on each container page, moved to the top when it’s in trouble. | nothing to set; optional `DOCS_PATH` | Mount the folder holding RUNBOOK.md at /docs, read-only. |
| <a id="checks"></a>**Service checks** | Asks every app with a link once a minute; flags one that stops answering though its container runs. | nothing to set; optional `CHECK_DOMAINS` | Runs for links on private and Tailscale addresses. CHECK_DOMAINS adds your own domains. |
| <a id="sitewatcher"></a>**SiteWatcher** | Each site on a SiteWatcher status page joins the Uptime widget, with its uptime over the last day. | `SITEWATCHER_URL` | The address of the status page, public or private link, as you open it in a browser. No key needed. |
| <a id="speedtest"></a>**Speedtest Tracker** | An Internet widget: the latest download, upload and ping, with the last day as a line. | `SPEEDTEST_URL`, `SPEEDTEST_TOKEN` | Speedtest Tracker 1.1 or newer: your profile, API tokens, create one with Read results. |
| <a id="updates"></a>**Updates from the UI** | Pull and recreate one compose service from its page, watch each step, and roll back to the previous image if it fails or misbehaves. | nothing to set; optional `COMPOSE_ROOT`, `COMPOSE_BINARY` | Mount your compose folders read-only at the same path as on the host. To run the host’s own Compose, mount its docker compose binary read-only and set COMPOSE_BINARY to that path. |
| <a id="uptimekuma"></a>**Uptime Kuma** | An Uptime widget: each monitor with its last 30 checks and 24-hour uptime. | `UPTIME_KUMA_URL`; optional `UPTIME_KUMA_SLUG` | Uptime Kuma: Status Pages, New Status Page, then add the monitors you want. UPTIME_KUMA_SLUG is the end of its address. No key needed. |

### Network

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="adguard"></a>**AdGuard Home** | The Ad blocking widget and page for AdGuard Home: queries and blocks, Pause for 5, 30 or 60 minutes, the query log, and Allow or Block on any domain. | `ADGUARD_URL`; optional `ADGUARD_USERNAME`, `ADGUARD_PASSWORD` | The username and password you sign in to AdGuard Home with. |
| <a id="authentik"></a>**authentik** | Each outpost joins the Uptime widget, with one line for the workers. | `AUTHENTIK_URL`, `AUTHENTIK_TOKEN` | In the admin interface: Directory, Tokens and App passwords. Create a token with the intent API for an administrator, and copy its key. |
| <a id="npm"></a>**Nginx Proxy Manager** | Every host that is switched on joins the Uptime widget, with the certificates they use. | `NPM_URL`, `NPM_USERNAME`, `NPM_PASSWORD` | The address of its admin page, and the email and password of a user there. Add a user for Patchboard under Users, with Item Visibility on All Items and everything else on View Only. |
| <a id="pihole"></a>**Pi-hole** | An Ad blocking widget and page: queries and blocks today, Pause for 5, 30 or 60 minutes, the query log, and Allow or Block on any domain. | `PIHOLE_URL`; optional `PIHOLE_PASSWORD` | Pi-hole 6 or newer: Settings, Web interface / API, Configure app password. Leave the password blank if the web interface has none. |
| <a id="tailscale"></a>**Tailscale** | Your tailnet in the Network widget: which machines are online, and keys about to expire. | `TAILSCALE_KEY`; optional `TAILSCALE_TAILNET` | The Tailscale admin console: Settings, Keys, Generate access token. Access tokens last 90 days at most; Patchboard reminds you before this one runs out. |
| <a id="traefik"></a>**Traefik** | Every route you defined joins the Uptime widget. | `TRAEFIK_URL`; optional `TRAEFIK_USERNAME`, `TRAEFIK_PASSWORD` | The address Traefik's dashboard answers on, without /dashboard. The name and password only if you put a login in front of it. A server counts as down when the service has a health check that fails. |
| <a id="unifi"></a>**UniFi Network** | A Network widget: how many clients are connected and every UniFi device, online or offline, across your sites. | `UNIFI_URL`, `UNIFI_KEY`; optional `UNIFI_VERIFY_TLS` | A UniFi OS console with UniFi Network 9.0 or newer: Control Plane (or Settings), Integrations, Create API Key. The address is the console, e.g. https://192.168.1.1. |
| <a id="wake"></a>**Wake-on-LAN** | A Wake widget with a button per machine. | `WOL_DEVICES`; optional `WOL_BROADCAST` | WOL_DEVICES=NAS=aa:bb:cc:dd:ee:ff,Desktop=00:11:22:33:44:55. Needs host networking: see CONFIGURATION.md, Host networking. |

### Home and life

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="bitaxe"></a>**BitAxe** | A Miners widget for BitAxe and other AxeOS miners (NerdQAxe, Gamma, Supra): hashrate with its last day, the ASIC temperature, power and efficiency, the best difficulty and shares. | `BITAXE_URL` | The miner's address on your network, as AxeOS shows it, such as http://192.168.1.50. No key: AxeOS serves its stats to the network. Several miners: separate the addresses with commas. |
| <a id="calendar"></a>**Calendars (iCal)** | A Calendar widget: the days ahead from every calendar you add, recurring events included. | `CALENDAR_URLS` | Google: calendar Settings, Integrate calendar, Secret address in iCal format. iCloud: share the calendar as Public and copy the link. Outlook: Settings, Shared calendars, Publish, ICS. Nextcloud: the calendar's menu, Copy subscription link. Several calendars: separate the addresses with commas. Patchboard stores them encrypted, since they work like passwords. |
| <a id="fastmail"></a>**Fastmail** | Unread count and the newest messages (read-only). | `FASTMAIL_TOKEN`; optional `FASTMAIL_WEB_URL` | Fastmail: Settings, Privacy & Security, API tokens; give it read-only Mail access. |
| <a id="frigate"></a>**Frigate** | Cameras: each one's newest frame on the board, refreshed while you look; tap one to watch it live. | `FRIGATE_URL`; optional `FRIGATE_WEB_URL` | Frigate’s address; its API needs no key on the local network. When Patchboard reaches Frigate at an address your browser can’t, such as http://frigate:5000 on a Docker network, set the web address to the one you open Frigate at, such as its sign-in port 8971. |
| <a id="gitea"></a>**Gitea or Forgejo** | Unread notifications (review requests, mentions, issues you follow) on the tile, or how many repositories there are when you are caught up. | `GITEA_URL`, `GITEA_TOKEN` | Settings, Applications, Generate New Token, with read access to notifications and repositories. |
| <a id="goodreads"></a>**Goodreads** | A Books widget from your currently-reading shelf. | `GOODREADS_USER` | The number in your profile address, goodreads.com/user/show/12345678. |
| <a id="hardcover"></a>**Hardcover** | A Books widget with what you are reading now, covers included. | `HARDCOVER_TOKEN` | hardcover.app: Settings, Hardcover API, copy the token. |
| <a id="homeassistant"></a>**Home Assistant** | A widget of the lights, switches, sensors and scenes you pick: tap a light to toggle it or a scene to run it. | `HA_URL`, `HA_TOKEN` | Home Assistant: your profile, Security, Long-lived access tokens, Create token. A token for a non-admin user limits what Patchboard can reach. |
| <a id="linkding"></a>**Linkding** | Your bookmarks in Jump to, found by title, address, description or tag, and a Bookmarks widget with the latest or one tag. | `LINKDING_URL`, `LINKDING_KEY` | Linkding: Settings, Integrations, REST API, Create API token. |
| <a id="miniflux"></a>**Miniflux** | A feed reader with keyboard navigation; read state syncs back to Miniflux. | `MINIFLUX_URL`, `MINIFLUX_TOKEN` | Miniflux: Settings, API Keys, Create a new API key. |
| <a id="nextcloud"></a>**Nextcloud** | Files, users and app updates waiting, on the Nextcloud tile and the Nextcloud widget. | `NEXTCLOUD_URL`, `NEXTCLOUD_USERNAME`, `NEXTCLOUD_PASSWORD` | An admin account: Personal settings, Security, Devices & sessions, Create new app password, and give Patchboard that one. |
| <a id="paperless"></a>**Paperless-ngx** | Documents waiting in your inbox, on the Paperless tile and the Documents widget. | `PAPERLESS_URL`, `PAPERLESS_TOKEN` | Your profile (top right), API Auth Token, Generate. |
| <a id="tessie"></a>**Tessie (Tesla)** | A Car widget: battery and range with the last 7 days of charge, charging and time to full, inside and outside temperatures with the last day, the four tire pressures with a soft one marked, locks and the odometer, where it’s parked (your saved name for the place, or the town), and the week’s drives. | `TESSIE_TOKEN`; optional `TESSIE_VIN`, `TESSIE_CAR` | Tessie: Settings, API, Generate access token. TESSIE_VIN picks one car when the account has several. Drawing picks the car the Car widget draws. Match the model Tessie reports suits most cars; pick yours if the match is wrong, or A plain outline for none. |
| <a id="weather"></a>**Weather** | Now, the next 24 hours, the week, sunrise and sunset; US weather alerts. | `WEATHER_LAT`, `WEATHER_LON`; optional `WEATHER_LABEL` | Find your town, or type its latitude and longitude. Open-Meteo provides the forecast and the National Weather Service the alerts. |

### Notifications

| | What it adds | Turn on with | Where to find it |
|---|---|---|---|
| <a id="discord"></a>**Discord** | The same notifications in a Discord channel, each linking back here. | `DISCORD_WEBHOOK`; optional `NOTIFY_LEVEL`, `PATCHBOARD_URL` | In Discord: the channel’s settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Treat it like a password. |
| <a id="email"></a>**Email** | The same notifications by email, subject first: [Down], [Warning] or [Fixed]. | `SMTP_HOST`, `SMTP_FROM`, `SMTP_TO`; optional `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_VERIFY_TLS`, `NOTIFY_LEVEL`, `PATCHBOARD_URL` | Any mail server: port 465 for TLS, or 587 with STARTTLS. Gmail, iCloud and Fastmail need an app password. A relay on your network may need no sign-in. |
| <a id="gotify"></a>**Gotify** | The same push notifications through Gotify. | `GOTIFY_URL`, `GOTIFY_TOKEN`; optional `NOTIFY_LEVEL`, `PATCHBOARD_URL` | Gotify: Apps, Create application, then copy its token. |
| <a id="ntfy"></a>**ntfy** | Push notifications: a problem in Needs attention that lasts two minutes reaches your phone, and so does its fix. | `NTFY_URL`; optional `NTFY_TOKEN`, `NOTIFY_LEVEL`, `PATCHBOARD_URL` | A topic on your own ntfy server or ntfy.sh. On ntfy.sh, pick a long topic name nobody can guess. NTFY_TOKEN for a server that needs sign-in. |
| <a id="pushover"></a>**Pushover** | The same notifications through Pushover: outages at high priority, fixes quietly. | `PUSHOVER_TOKEN`, `PUSHOVER_USER_KEY`; optional `NOTIFY_LEVEL`, `PATCHBOARD_URL` | pushover.net: your User Key is on the front page; Create an Application for the token. |
| <a id="webhook"></a>**Webhook** | The same notifications as a JSON POST, for Home Assistant, n8n, Apprise or your own script: level, title, body, a link and the time. | `WEBHOOK_URL`; optional `WEBHOOK_TOKEN`, `NOTIFY_LEVEL`, `PATCHBOARD_URL` | Any address that takes a POST. A token goes out as Authorization: Bearer. Home Assistant: an automation with a Webhook trigger gives you the address. |
<!-- /generated -->

## Live number presets

Patchboard suggests the preset that matches the app's name.

<!-- generated:presets -->
| App | Numbers you can show | Key |
|---|---|---|
| **Jellyfin** | movies, series, episodes, songs | Dashboard, API Keys, + |
| **Immich** | photos, videos, stored | An admin account: Account Settings, API Keys, New API Key |
| **Paperless-ngx** | documents, in the inbox | Your profile (top right), Auth token, Create |
| **Seerr** | pending, processing, requests | Settings, General, API Key |
| **Tautulli** | streams, Mbps out | Settings, Web Interface, API Key |
| **Sonarr or Radarr** | queued, with errors | Settings, General, API Key |
| **Lidarr, Readarr or Prowlarr** | health warnings | Settings, General, API Key |
| **Bazarr** | episodes missing subtitles, movies missing subtitles | Settings, General, Security, API Key |
| **Audiobookshelf** | listened | Settings, Users, your user, API token |
| **Linkding** | bookmarks | Settings, Integrations, REST API token |
| **Nextcloud** | files, active today | Set one with occ config:app:set serverinfo token --value <token> |
| **Home Assistant** | entities | Your profile, Security, Long-lived access tokens, Create token |
| **AdGuard Home** | blocked, queries | your login, typed as username:password |
| **Pi-hole 6** | blocked today, blocked, queries today, active clients | Settings, Web interface / API, Configure app password (or your admin password) |
| **Pi-hole 5** | blocked today, blocked, queries today | Settings, API, Show API token |
| **Glances** | CPU, memory | none needed |
<!-- /generated -->

Any JSON API covers the rest. Give its address, put `{key}` where the key
goes (in the address or a header), and name the field, such as `data.count`
or `items[0].total`.

## Adding a built-in integration

[CONTRIBUTING.md](../.github/CONTRIBUTING.md#adding-an-integration) lists
every file a new integration touches.

A live number preset is one entry in [shared/presets.ts](../shared/presets.ts),
then `npm run docs`.
