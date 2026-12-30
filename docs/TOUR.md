# Tour

Every screen, from demo mode. `npm run screenshots` makes these images, so
they match the current code.

## Home

What needs you, then the server, then the time beside the weather, on one
line across the top. Only trouble gets a box. Server and the weather open
their pages.

- **Edit header**, in the menu beside Arrange, opens below the header so changes show
  live: four checkboxes, plus Sizes and forecast details. Per device.
- **Arrange board** edits the shared layout; saved boards stay put.
- **The version**, bottom left, reads "Update to v1.2.0" when a release is
  out, and "What's new in v1.2.0" once after you update. Either lists the
  changes, with Update if Patchboard can update itself. A compose file
  pinned to an exact version gets the tag to switch to instead.

Below, widgets fill the columns you choose.

- **Right now:** who watches Plex, Jellyfin or Emby, and each download
  client's state, with Pause per client.
- **Recently added:** every server, newest first. A file Plex and Jellyfin
  both added shows once as Plex + Jellyfin, even under different names.
- **Charts:** point or tap a line for the value and time, in a tag above
  it.
- **Playback details:** hover, focus or tap a Right now row for artwork
  (never a live frame) and time played and left, when reported. Navidrome
  reports no progress, so its row shows none. Open the app from it; Escape, Close or a tap
  outside closes it.

![Home with the compact header](screenshots/home.webp)

![Home with the basic header](screenshots/home-basic.webp)

![Playback details on hover, focus or tap](screenshots/playback-preview.webp)

**Status:** the header names problems, the tab title counts them ("(2)
Patchboard"), and the tab icon gets a dot.

**Needs attention** lists problems under the status line, worst first.

- Three show; the rest wait a click away, so the board never moves.
- For a card instead: Arrange board, More, Edit Needs attention, A card on
  the board. Hiding header status shows the card on this device only.
- Home always keeps it. Another board, say for media, can drop it; its
  status line then links to Home's list.

A warning stays until its app reports that it's fixed. While the app or that
one reading can't be reached, the warning says when it was last read, and
nothing is sent. Disconnect the app, or stop the container from Patchboard,
and the warning goes without a "Fixed" message. So does one about a drive or
a monitor that is no longer there.

**Ignore** sits beside a container you stopped on purpose, and on its page.
The container stays out of Needs attention until it runs again, so a later
crash shows. **Always** keeps it out every time it stops. Settings, Alerts
lists every container you ignored, with **Stop ignoring**. An offline UniFi device has Ignore too: it stays quiet until it
is online again. A line under the list names what you ignored, with
**Stop ignoring**.

## Pages

**Server:** pools, datasets, backups, disks, CPU by hour, and when the pool
fills at this rate.

- A short landscape screen gets three columns, no scrolling. A household
  link makes it look-only.
- Each other Docker host gets a tab: containers, stopped first, plus CPU,
  memory, disks, CPU by hour and busiest containers with Beszel.
- Unraid, Synology and QNAP volumes and disks show here too.

**Monitor:** the server on one full screen for a wall tablet. Jump to finds
it, or open `/monitor`.

- Live CPU, memory and network lines; CPU and memory as 100 squares each;
  the pool against its alert lines; a square per container; 14 nights of
  backups; the CPU week; disk temperatures.
- A feed of container events and every log's warnings and errors. Mute
  beside it quiets a noisy container, or one message from it, on every
  screen. Home and alerts still show what you mute.
- A terminal look in any theme: gray, muted blue or color.
- **From your desk:** in Settings, Devices, set the tablet as a household
  device that opens the Monitor. Change that, its color, night dimming
  hours, theme, density, units or language, and it follows within a
  second. A tap lifts dimming for two minutes.
- **Problems shown,** for each device: all of them, only apps the house uses, or
  none. For the house, "Photos aren't working" stands in for a container's
  name, and a good day says what works now. After a notification has gone out, it also
  says that whoever runs the server has been told. An app's own name in your app
  list wins: call Immich "Family photos" and that is what it says.
- **Names stay off:** a household device shows what is playing and asked for,
  not by whom. A switch under the list of devices shows names on all of them.
- **More pages:** add wall boards, Server or Weather. Swipe or use a TV
  remote's left and right; dots show your place. It can rotate every 30
  seconds to 10 minutes, pausing three minutes after a touch.
- **E-ink** Screen: black on white, no motion, problems marked by shape, a
  redraw once a minute. **Color e-ink** (Kaleido, Spectra) adds status,
  warnings and the accent in inks the panel can show.
- E-ink needs a current browser, as on Boox and other Android readers. A
  Kindle's built-in browser is too old.

**One number, for a small screen:** a widget's Show as setting.

| Show as | You get |
|---|---|
| Detailed | The whole widget |
| Compact | The top three, no small print |
| One number | One card-sized figure over a faint line of its day |

- Server picks CPU, memory, storage or uptime; Internet picks download,
  upload or ping; Markets shows its first price.
- A Pi with a 3.5 inch display: give its household device one widget as its
  page in Settings, Devices.

![Widgets as one number: needs attention, CPU, the weather, Bitcoin, the internet, ad blocking, a countdown and the UPS](screenshots/one-number.webp)

![Bitcoin alone on a 480 by 320 screen](screenshots/one-widget.webp)

**A panel with no browser:** a TRMNL, Pimoroni Inky or ESP32 e-paper screen
shows the server as a picture.

- Make it a household device; New panel address gives
  `/panel/<token>.png` or `.bmp`.
- Options: `?w=800&h=480`, `?units=c` or `f`, `?clock=24`, and `?invert=1`
  for white on black.
- One bit per pixel, in the Spleen font: status, what needs you, weather,
  CPU, memory and the pool.
- Or one number: pick under Panel shows, or add `?widget=<board>/<widget>`
  for Bitcoin, CPU or the car's charge, panel-sized, with its line below.

![Bitcoin's price alone on an 800 by 480 panel](screenshots/panel-widget.png)

![The server as an 800 by 480 picture for an e-paper panel](screenshots/panel.png)

![Monitor on a 960 by 600 wall tablet](screenshots/monitor.webp)

![A clock and weather wall board on a household tablet, with page dots](screenshots/wall-clock.webp)

![Markets as big numbers on a wall board](screenshots/wall-markets.webp)

![Server](screenshots/server.webp)

**A container:** what it is doing in one sentence, live logs, and start,
restart, update and roll back.

- When it stops, **What happened** gives the time, the exit code, its last
  log lines and when Patchboard noticed, with Start beside the sentence. Your
  runbook comes next. It lists facts and never guesses at a cause.
- **Last 30 days** marks each day: down, failing its health check, stopped on
  purpose, or not watched because Patchboard was off. Under it, each event and
  how long it lasted.
- **What's new** lists releases since the running version, from the
  image's GitHub source, flagging security fixes and breaking changes.
- An update not healthy within two minutes rolls back on its own.
- **Hold at this version** silences a pinned container until you release
  it.

![A container page](screenshots/container.webp)

**Stacks:** containers by compose project, sorted by problems, CPU or
memory.

- A container that is down has Start in its row.
- Hide folds a stack; Hide all and Show all do every one. Phones start with
  healthy stacks folded.
- Other Docker hosts show as their own stacks ("dns on pi"), named like
  pihole@pi, with logs, history, start, stop and restart.
- Hold Update on many rows: one runs at a time with its step and a clock;
  the rest queue and start on their own.

![Stacks](screenshots/stacks.webp)

**Upcoming:** Sonarr, Radarr and Trakt in one calendar from today, two
weeks in two rows, posters, no doubles. Phones get a daily list.

![Upcoming](screenshots/upcoming.webp)

**Weather:** 24 hours, the week, sunrise and sunset, US alerts.

- **Display** style makes an office display: now, large; 24 hours of
  temperature over rain chance; the week on one scale. "Wall: weather"
  starts a TV or tablet board.
- **Drawing** style matches the car's sheet: a station plot of wind, cloud
  and pressure, 24 hours on the grid, the week as dimension lines.

![Weather](screenshots/weather.webp)

**Reading:** Miniflux unread as a morning edition: a lead story, then the
newest per category, with pictures and a link to the rest.

- Search, filter by feed or time, sort, or mark a category read. Phones
  fold these under Filter and sort.
- An article keeps the list beside it. `j` and `k` move, `o` opens the
  original.

![Reading, the edition](screenshots/reading-edition.webp)

![Reading, one article](screenshots/reading.webp)

**The house:** Home Assistant lights, sensors and scenes, the car, Frigate
cameras and Wake buttons.

- Tap a light or scene. Locks and garage doors only show state.
- Cameras refresh every few seconds on screen, with who and what came by
  today if they detect. Tap one for live video; Escape, Close or a tab
  switch ends it.

**The car,** through Tessie:

- Charge and range with a week's line; what it's doing (charging, full in
  an hour, at 11 kW); inside and outside temperatures; four tires on a
  blueprint, soft ones marked.
- Built-in drawings, tires and charge port placed, match the model Tessie
  reports. Override with Drawing on the Tessie connection (`TESSIE_CAR`).
  Unknown cars get an outline. Clear-background line art suits light or
  dark.

**Dashboard style** turns the card into a live engineering drawing.

- Views on top; the side view in millimeters with live figures and the
  odometer; status, charging, range and tire panels below.
- Swipe or press an arrow key to turn the car.
- Tap a metric, panel or tire for its own sheet, with history on ruled axes
  you can drag.
- Tap a door, frunk, trunk, glass or charge port, then hold to
  lock or unlock, open, start or stop charging, set the limit,
  or switch climate or Sentry.
- Household devices see it all and send nothing.

**Alone on a screen** (Settings, Devices), the sheet fills it as a poster,
4:3 on squarer e-ink.

- A TV remote's up and down move between metrics, car and panels; center
  opens, Back closes. Left and right turn a marked car, otherwise change
  pages, as rewind and fast-forward do.
- Status names where it's parked, by your name for the place or the town.
  Range adds the last drive, the week's distance and energy per mile.
- Settings, Alerts sets when a tire counts as soft.
- Readings are recorded without waking the car, from setup day on.
- One number: battery, range or lowest tire.

![The car as a live engineering drawing, alone on a TV](screenshots/car-sheet.webp)

![The tire pressure detail: the car from above and a week of pressures](screenshots/car-detail.webp)

![Home Assistant, the car, Cameras and Wake on the board](screenshots/house.webp)

**The network:**

- **Uptime:** Uptime Kuma monitors, problems first, last 30 checks each. A
  down one joins Needs attention.
- **Internet:** latest speed test and a day's line.
- **Ad blocking:** Pi-hole or AdGuard Home blocks today; pause 5, 30 or 60
  minutes and it resumes itself.
- **Requests:** Seerr asks, with Approve and Decline, and ReadMeABook's
  audiobooks waiting or downloading.
- **Downloads:** unfinished downloads with Pause, Resume and Remove, and
  Sonarr or Radarr's stuck items with Try another release.
- **This week:** Search for an aired episode that never arrived.

![Requests, Downloads, Internet, Uptime and ad blocking on the board](screenshots/network.webp)

**The machines:** each flags trouble in Needs attention at your Settings,
Alerts thresholds.

| Widget | Shows |
|---|---|
| Hosts | CPU, memory, fullest disk, network, temperature per Glances machine |
| Storage | Unraid, Synology and QNAP volumes and disks |
| Power | Each UPS, via NUT |
| Drives | Disk health, via Scrutiny |
| Proxmox | Nodes and guests |
| Docker hosts | Portainer environments |
| Network | UniFi devices, Tailscale machines |
| Backups | The last run of each backup: your scripts' logs, Backrest plans and Healthchecks jobs, failed or late first |

**Home Assistant, for the family,** all usable from a fridge tablet:

- **List:** a to-do list, Shopping list or Chores; type to add, tap to tick.
- **Thermostat:** inside temperature, minus and plus.
- **Shades:** open, stop, close. Garage doors and gates only show state.
- **People:** who's home. **Rooms:** each sensor's day as a strip.
- **Chores,** no Home Assistant needed: name jobs and intervals (Water the
  plants=7); it counts days since each and resets at Done.

![Shopping list, thermostat, shades, people and chores on one board](screenshots/family.webp)

**Miners:** a block per AxeOS miner (BitAxe, NerdQAxe, Gamma, Supra):
hashrate with its day, ASIC temperature, power, joules per terahash, best
difficulty, shares. Hot or silent ones join Needs attention. One address or
several.

**The other apps:**

- **Media managers:** Lidarr, Readarr, Prowlarr and Bazarr, a line each:
  healthy, or what's wrong, with queue or missing subtitles.
- **Documents:** the Paperless inbox. **Nextcloud:** files, people on
  today, free space, app updates.
- **Git:** Gitea or Forgejo notifications. **Monitoring alerts:** what's
  firing in Netdata, Prometheus or Grafana.
- **Leaving soon:** what Maintainerr deletes next, soonest first, with
  its collection and the day, so you can save it in time.

![Hosts, Power, Storage, Proxmox, Drives, Docker hosts, Network and Photos on the board](screenshots/machines.webp)

**The household:** Calendar from any iCal address, Notes with shared
checklists, Hardcover or Goodreads reading, what everyone watched on Plex,
Jellyfin and Emby, and audiobooks in progress and albums played on
Audiobookshelf and Navidrome.

![Calendar, Notes, Books, Watched, Listening and This week on the board](screenshots/household.webp)

**No setup needed:**

- **Links** on the board. **Search** your engine, or a site or app with
  `!yt`, `!sonarr` and the like.
- **Clocks** for your people's time zones, or one big clock and date.
- **RSS feeds:** any RSS or Atom feed. **Releases:** new versions of GitHub
  projects you name.
- **Markets:** coins, stocks, funds, indexes and currencies with the day's
  line, no key: `BTC`, `AAPL`, `^GSPC`, `EUR/USD`. The top 100 coins on
  CoinGecko work by ticker. When a stock or fund has the same one, the ticker
  is the stock, and `-COIN` gets the coin: `CAKE` is Cheesecake Factory,
  `CAKE-COIN` is PancakeSwap. Two coins go by CoinGecko's name instead,
  `figure-heloc` and `bianrensheng`.
- **Sun and moon:** sunrise, sunset, day length trend, tonight's moon.
  **Countdown:** days to your dates.
- **Pictures:** your own or Immich's, one at a time: your favorites there, an
  album, this day in other years, or anything. Press one for the next, or pick
  how long each stays. Add your own in the widget or in Settings, Home. The
  browser makes them smaller first, and where they were taken is left out.
- **Web page:** any page in a frame, such as a Grafana panel or an app with
  no integration. The site has to allow being framed; one that doesn't says
  so in the widget, with a link to open it instead.

![Links, Search, Clocks, RSS feeds and Releases on the board](screenshots/everyday.webp)

**Downloads:** qBittorrent, Transmission, Deluge, SABnzbd and NZBGet on one
list, running or failed first, live every few seconds.

- Progress, speeds, time left, size, down and up totals, ratio, category,
  tracker. Filter by state or name.
- Tap to pause or resume; hold to remove, with or without files.
- Paste a magnet or URL, or add a .torrent or .nzb; it goes to the right
  client.
- Details: skip a sample, next episode first, cap speed, or change
  qBittorrent category.

![Downloads](screenshots/downloads.webp)

**Library:** Sonarr shows and Radarr films with poster, episodes on disk,
size and monitoring. Filter, toggle monitoring, search missing.

- **Missing:** monitored items without a file; search one or all.
- **Queue:** with Try another release and Remove.
- **Add:** by name, with quality and folder.
- **Seasons and episodes:** monitor or search one.
- **History:** grabbed, imported or given up, and why.

![Library](screenshots/library.webp)

- **Subtitles** (Bazarr): what lacks which languages, with Search.
- **Indexers** (Prowlarr): each indexer's record and failures, with Test
  and Turn off.

![Indexers](screenshots/indexers.webp)

**Requests:** Seerr (or Overseerr, Jellyseerr).

- **Waiting:** pending requests, who and when, to approve or decline.
- **On the way:** approved, not here yet.
- **New request:** search, see if it's here, asked for or coming, request.

![Requests](screenshots/requests.webp)

**Media:** Plex, Jellyfin and Emby together.

- **Watching:** each stream's viewer, device, direct play or transcode, and
  time left. Hold Stop to end one; the viewer sees a note.
- **On the servers:** each library's size, last scan, Scan. Open one for episodes or tracks,
  folders, and recent arrivals, one poster per show.
- Plex works alone with address and token, or via Tautulli.
- A stream's title opens Home's card, with Stop and, on a phone, Open in
  the Plex app.

![Media](screenshots/media.webp)

**Ad blocking:** Pi-hole or AdGuard Home.

- **Queries:** live lookups per device and what blocked them. Filter by
  domain or blocks, then Allow a false catch or Block a miss.
- **Your lists:** allowed and blocked domains; add by name.

![Ad blocking](screenshots/blocking.webp)

**Logs:** live from Docker, stamped in your time zone, whatever the
container's. **Problems only** keeps the warnings and errors, and a stopped
container has Start beside its name.

![Logs](screenshots/logs.webp)

**Jump to:** `Ctrl K` or `/` reaches any app, page, container, article,
message or board, wall boards too.

- Before you type, it lists what needs attention and what you opened last.
- One row per app: Enter opens, right arrow reaches details and logs.
  "sonarr logs" lands on the logs.

![Jump to](screenshots/jump-to.webp)

**Keyboard and help:** `?` lists shortcuts.

- Help's Suggest an idea, Ask for an app and Report a problem open GitHub
  forms with your version filled in (under More on a phone).
- Each Home app group is one Tab stop; arrows move inside it.
- Help and editors trap focus, close with Escape, and return focus.
  Closing unsaved keeps settings intact.

![Keyboard help with a visible Close button](screenshots/keyboard-shortcuts.webp)

## Making it yours

**Arrange the board.** Drag widgets, drag edges to resize, pick columns, or
start from a layout.

- **Arrange** is beside the board tabs. With a mouse you can also take a
  card by the handle at its top edge.
- The card follows your hand, an open slot shows where it lands, and the
  others move aside. Escape puts it back. Hover or focus a card for
  controls, or set its Column.
- Undo and Redo are in the bar, or Ctrl+Z and Ctrl+Shift+Z. Each says what
  it takes back.
- Changes you haven't saved stay on that device through a reload or a
  closed tab, and the board offers them back. Keys typed into an API numbers
  widget are left out, so type those again.
- **Saved versions,** in the menu beside Arrange, lists the last 20 times the board was
  saved and what changed. Pick one to see it on the board, then use it
  and save. Household devices can't open them.
- A phone keeps its own order. Hold a card there to pick it up: the order you
  save is the phone's, and wider screens keep theirs. Match the wide
  layout, under More, drops it. List arranges names instead of cards, and
  a very small phone starts there.
- So does a screen with room for fewer columns than the board has, such as an
  upright tablet: its order, sides and widths are its own.
- Cards keep full previews and fitted counts. The floating arrange bar
  holds Add widget, Cancel and Save; Columns, Fit, Look, layouts and
  Reset sit under More, grouped as layout, look and starting over.
- Escape leaves Arrange when nothing has changed.
- **Look,** under More, gives a board its own theme, mode, accent, headings,
  density, playback bars and header on every screen, so the kitchen board
  stays light. Its header can start with the day instead of the server.
  What you leave alone follows each screen's own setting. Phones, and any
  screen set to Large, keep their density. E-ink keeps its ink.
- **Fit the window** trims lists to end the board at the screen's bottom.
  Recently added keeps posters in one row; Right now drops its download
  rows first and folds to a line per service last. If that fails, lists stay full, the page scrolls, and
  Arrange board says by how much. Fit reruns on width or header changes.
  An upright tablet closes up empty space first, keeps three rows in each
  list and every playback bar, and scrolls by what's left.
- **New board**, the plus beside the tabs, starts empty or from a layout.
  With one board, and on a phone, it is in the menu beside Arrange.
- Six wall layouts: clock and weather, markets, house, cameras, media, and
  the car with tires, battery, range, charging and locks.
- **For a wall screen** boards show one status line, no header or tabs,
  and stay off Home's tabs. Edit them in Settings, Devices.

![Arrange board with clear card gutters](screenshots/customize.webp)

**Add widget,** above any board or in the arrange bar.

- Every widget, live, in Everyday, Media, Server, Files and work, and House
  and network.
- Unconnected ones show sample data marked Sample, and what they need.
- Pick one to see each size it comes in, and add the one you want. Or drag
  it out onto the board: a space opens where it will land.
- One that has to be told what to show opens its settings as it lands.

![Add widget: every widget as a live preview](screenshots/widget-gallery.webp)

**Widget settings** open beside the card, and the card follows every change
with your own data. On a phone they are a sheet under it.

- Point at a card, or Tab to it, and press **Edit**. Save keeps the change;
  Cancel drops it. While arranging, the settings button does the same and
  Undo takes each change back.
- What it shows comes first, then how much, its name and its width. Column
  is under More details.
- **Clocks** finds places by city, with no request to anyone. Name them,
  drag them into order or remove them. Edit as text takes one zone a line.

![Widget settings](screenshots/widget-settings.webp)

**Edit apps.** Drag apps between groups, rename groups, hide or add apps.

- A board's Apps widget shows only the groups you tick: everyday on Home,
  work on Work. Cameras picks cameras the same way.
- Icons come from dashboard icons and selfh.st, matched by image,
  container and service name. Tap an icon to upload your own.
- Apps Patchboard can connect, like Sonarr or Plex, show Connect until you
  do.

![Edit apps](screenshots/edit-apps.webp)

**A live number on any app.** Pick the app, press Test. Connected apps use
their connection; others ask for a key once.

![Live number](screenshots/live-number.webp)

**Customize any page.** Here, the Server page's sections.

![Customize a page](screenshots/page-customize.webp)

**Settings** holds themes, colors, type and density, per browser.

- The Home header lives under Home.
- New browsers and home-screen apps start from your last saved look.
- **Menu,** under Look: drag its pages into your order, or hide the ones you
  don't open. It changes on every device. Jump to still finds a hidden page.
- **Language and region**, under Look: German, Spanish, French, Italian,
  Dutch or Portuguese, with local dates, times, numbers, prices and
  temperatures: "jeudi 12 novembre, 14:30, 1 234,50 €" in France.

![Settings](screenshots/settings-look.webp)

![Settings, Home: the header switches and app appearance](screenshots/settings-home.webp)

**Devices** lists every wall tablet, e-ink panel and family phone with a
household link.

- Set each one's start page and swipe order.
- Edit board opens a board for arranging; Save returns here. Colors sets
  its theme, mode and accent.
- Below: screen, night dimming, Monitor colors, theme, density, units,
  language.
- A new link or panel address retires the old one.

![Settings, Devices: a kitchen tablet's pages, screen and look](screenshots/settings-devices.webp)

**Connections** holds sign-in, your app catalog and backups.

- **All connections:** every service, one line each, set up in place:
  address, key, test, Save.
- **Connect for me:** Sonarr, Radarr, Lidarr, Readarr and Prowlarr running
  here connect in one press.
- Keys are encrypted and never shown again. Environment values show locked.
- **Sign-in and keys** opens with Security: sign-in, whether changes are
  allowed, how Patchboard reaches Docker and what the environment sets.
- **Backup** makes a full backup: everything Patchboard keeps, keys
  included, in one file locked with a passphrase. Restoring one checks the
  whole file and says what it holds before anything changes, and what was
  there before stays, so you can go back.
- Under it, the **setup file** carries only boards, apps, page settings, notes
  and thresholds. Before Replace, a preview counts what is in the file and
  says what stays. [BACKUP.md](BACKUP.md) compares the two.

**Settings, Alerts:**

- **Where alerts go**, first: Discord, email, ntfy and the rest.
- Storage-full and drive-hot thresholds, each with warning and alarm
  levels, for every device. A number outside its range, or a warning at
  or above its alarm, is marked at the field, and Save stays in view
  while numbers are unsaved.
- **Weekly summary** arrives where alerts do, on your chosen day and hour.

![Settings, Alerts](screenshots/settings-alerts.webp)

![Integrations](screenshots/integrations.webp)

![Setting up an integration](screenshots/integration-setup.webp)

## Themes

| | |
|---|---|
| ![Graphite, light](screenshots/theme-graphite-light.webp) Graphite, light | ![Midnight](screenshots/theme-midnight-dark.webp) Midnight |
| ![Forest](screenshots/theme-forest-dark.webp) Forest | ![Dusk](screenshots/theme-dusk-dark.webp) Dusk |
| ![Paper](screenshots/theme-paper-light.webp) Paper | ![Blueprint](screenshots/theme-blueprint-dark.webp) Blueprint |

Every theme has dark and light. Blueprint draws white lines on drafting
blue over a faint grid, or a pale whiteprint in light. Custom starts from
three colors.

## On a phone

- Tabs: Home, Server, Stacks and Reading (Upcoming until Miniflux is set
  up). More holds every other page and Settings.
- Every target fits a fingertip.
- Installed, pull down to reload.
- Tap a linkless alert to read why.
- Pinch to zoom anywhere; Density in Settings, Look makes everything larger
  for good.

**One widget as its own app.** Open one widget (Settings, Devices, or
/w/home/<widget>) and Add to Home Screen. It installs under its own name
and opens straight to it, so the car or weather is one tap away. Sign-in
still guards it.

| | | | | |
|---|---|---|---|---|
| ![Home](screenshots/phone-home.webp) | ![A container](screenshots/phone-container.webp) | ![Upcoming](screenshots/phone-upcoming.webp) | ![Weather](screenshots/phone-weather.webp) | ![Server](screenshots/phone-server.webp) |

## First run

One prefilled sheet: name and icon, your town, this browser's language,
clock, units and region, and running containers that look like apps,
grouped by stack. Open Patchboard accepts it; Restore a backup or setup
file brings another server's, all of it or its boards and apps. A password typed on the sheet is set
either way. All of it lives in Settings later.

With sign-in off, the sheet recommends a password. Going on without one
takes a tick on Use it without a password, which says who can then see
the server and use its controls. Where sign-in comes from the
environment, a proxy or OIDC, the sheet doesn't ask.

A restore checks the whole file first and writes it in one go: when it
fails, the setup you had stays. A file from a newer Patchboard is refused
with a note to update first.

![First run](screenshots/first-run.webp)

**Coming from Homepage?** Settings, Connections, App catalog, Import from
Homepage takes `services.yaml`, and `bookmarks.yaml`, `settings.yaml` and
`widgets.yaml` if you have them.

- Apps, groups, icons, descriptions, containers and links come over, in the
  order of the layout in `settings.yaml`.
- Each tab becomes a board with its groups as tiles, and its columns as the
  most apps in a row. Home stays as it is.
- Before anything is saved, the sheet names what comes over, what comes a
  little differently, what is here already and what stays behind.
- Nothing you have is replaced. An app, link or board of the same name stays
  yours. Two apps with one name both come, the second with its group's name.
- Keys and passwords stay behind, and are never shown. Patchboard names the
  integrations to connect instead.

![Import from Homepage](screenshots/import-homepage.webp)

### Server details in the header

On by default: CPU with its recent line, memory, storage and uptime. Press
Server for its page. With NUT, the UPS joins: its charge, and "On battery,
23 min left" in an outage. Edit
header turns parts off per device. If a saved board still has a Server
card, Arrange board can remove it.

![Home's header: how things are, the server, the time and the weather](screenshots/home-header-server.webp)
