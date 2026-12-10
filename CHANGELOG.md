# Changelog

## Unreleased

- **Phone: the chosen option slides.** In a phone's choice control the
  raised pill moves to the option you pick instead of jumping there. Paper
  and reduced motion keep it still.
- **Phone: the chosen option has an even edge.** Its pill carried a
  highlight along the top only, which read as a thicker top; the hairline
  now runs all the way round.
- **A row in hand lifts.** Dragging a page in Settings, Look, Phone tabs
  raises the row with a shadow under it instead of fading it inside an
  outline, and it settles back when let go. On paper it takes a bold frame.
- **Done notes draw a check.** "Search started" and the other confirmations
  open with a small check that draws itself once.
- **Sign-in: a wrong password shakes the field** once, briefly. Not on
  paper, and not with reduced motion.
- **Server: no "Collecting history" while it is only loading.** The
  storage forecast line stays empty until the history arrives, instead of
  claiming for a few seconds that there is none.
- **Requests: one count.** The tab's number now follows the list under it
  (Seerr's own tally can be one off), and the line repeating that number
  above the list only appears when the list is cut short.
- **Downloads on a wide screen: closer rows.** A download's two lines sit
  together, so more of the list fits.
- **Media, On the servers: cards stop at a readable width** on a wide
  screen, so Scan stays beside the library it scans.
- **Home, Right now: no rule under the last block** of the card.
- **Phone: holding to arrange no longer selects text.** In an installed
  app a held finger could highlight the word under it instead of opening
  Arrange; cards, section heads, app tiles and the Phone tabs rows now
  leave selection alone on touch. Fields keep theirs.
- **Settings, Connections on a phone: one line each.** A connection is its
  name, On or Set up, and a mark that it opens; what it feeds and its
  fields are inside, and the whole row is the way in. Each group lists what
  is on and folds the rest behind one line ("4 more to add: Emby, Kavita").
  Searching or choosing Not set up still shows everything.
- **Settings, Alerts on a phone:** Where alerts go takes the same one-line
  rows.
- **Settings, Activity on a phone: one line each.** What happened, then
  when. Who did it shows under it only when it is a name; with sign-in off
  every entry used to carry "local".
- **Library and Downloads keep a readable width on a wide screen.** Rows
  and the controls above them stop at 960px, as Media and Requests do, so
  a row's buttons sit beside its title.
- **Downloads: Pause and Resume are plain text**, like Details and Remove
  beside them.
- **Loading shows it is loading.** Downloads, Library, Media, Requests and
  Ad blocking draw a small outline with one stroke running round it while
  they wait, after a moment's delay, instead of an empty gap.
- **Media: "On the servers".** Media's second view was "Libraries", one
  word away from the Library page; it is now named for what it lists, the
  libraries Plex, Jellyfin and Emby hold.
- **Phone Home: no clock.** A phone shows the time itself, so its header
  card never does. With the weather off the card is the date on one line;
  Settings on a phone says "Show date" and leaves out Clock size.
- **Phone, Downloads: the row is the switch.** A faint mark at the end of
  a torrent's name says the row opens; tapping the name again closes it,
  so "Hide details" is gone. In the file list a priority is a quiet word
  that opens the choices instead of a boxed control on every row, and "Set
  every file to" has room.
- **Library: tighter show and film rows.** Whether a show is airing or
  ended sits beside its name and year. On a phone, Monitored and Search
  are quiet words at the end of the row's last line, beside "Seasons",
  instead of a line of boxed buttons under the poster.
- **A page that breaks says so calmly.** The error page has a smaller
  title, Reload and a way Home; the raw message is folded under "What
  broke" in a box of its own.
- **Phone: a page's views are equal widths.** Two or three views share the
  track evenly, so the chosen one is a true half or third.
- **Home, This week: the day leads its row.** A day no longer takes a
  line of its own: "Today", "Wed", "Thu" stand at the left of each day's
  first release, so a day with one release is one row instead of a heading
  over a tall one. A release is its title over its episode with the time
  at the far end; the Sonarr, Radarr or Trakt label is gone, and
  "Downloaded" still shows.
- **Phone, Stacks: a stack is one row.** A stack's name is the size of
  the text around it instead of a title, its count sits at the far end,
  and the whole 44-pixel row opens it; a small mark stands where Show and
  Hide were.
- **Media, Libraries: one card per server.** A library is one row, its
  name over what it holds and when it was scanned. The row opens the
  library, and Scan is quiet text at its end instead of a boxed button.
- **Phone, Downloads: two lines a download.** Under its name, one line
  says how it's doing at one end and its size, category and age at the
  other, with the bar between them while it runs. A torrent's whole row
  opens it, where the full figures and its controls are; "Details" is no
  longer a line of its own.
- **Settings, Look: Phone tabs is one list.** The pages in the bar are a
  list you drag by its grip, each with Remove; the rest sit under it as
  "Under More", each with Add. The checkboxes are gone, and on a touch
  screen so are the arrows (a keyboard and a mouse keep them). The note
  now says what the list does off a phone: a new phone starts from it.
  Settings opened straight to Look on a slow connection no longer breaks
  before the server's first answer.
- **Weather: the day as one line.** The next 24 hours are a single
  temperature curve that fits the page, with a figure every few hours and
  nothing to scroll; rain stands under it as bars only on a day that has
  some. "Feels like" sits beside the temperature, wind, humidity and UV
  share one row, and sunrise and sunset are one line. A day's range, here
  and in Home's weather card, is plain ink instead of blue fading to
  orange, which read as a warning on every mild day. On a phone each day
  of the week shows its sky as a drawing and a three-letter name.
- **Phone Home: quieter Server and time cards.** The Server card's four
  readings sit centered over the same thin bar, in plain ink, so the only
  color on the card is a reading past its limit. The time and weather
  card drops its clock, since a phone shows the time already: the date is
  a small line over the sky, the temperature and today's range, and the
  Current view sets the next hours under them, a figure every three. With
  the weather off the clock shows as before.
- **Settings, Look: App icon and Type.** App icon is one row of the icons
  themselves with the chosen one named under it. The paragraph under it is
  gone; one line about adding the app to the home screen again shows after
  you change the icon. Type is five tiles, each set in the face it picks.
- **Phone: one control for a choice.** On a phone, every set of choices
  (sorts, filters, a page's views, Settings tabs, the options in a card's
  sheet) is the control Server's part picker already was: one track with
  the chosen one raised out of it. Stacks' four sorts fit one row instead
  of two, and a page's views fill the row while they fit. On e-ink the
  track is an outline with the chosen one inked, on Server too, where the
  outline never drew, and Connections' chosen part keeps its underline
  instead of turning into a black block. Tablets and desktops keep their
  buttons. While arranging Home on a narrow phone, a card's bar stays one
  row instead of dropping Remove onto the card.
- **Wall boards fit smaller screens.** On a board too tall for its screen,
  Weather folds its days onto one line once the lists have given all
  they can, so Weather over Cameras fits a 720p screen. A wall board's top margin is
  32 pixels, the same as its sides, instead of 46. Four cards (Clocks,
  Weather, Sun and moon, Countdown) now fit an 800 by 480 panel. A wall
  board that sat a few pixels past the bottom of the screen no longer
  reads as fitting, and posters on a tight board may shrink to 96 pixels.
- **Tablet Home: one row per app group.** With icons only on a
  tablet-wide screen, each group is a row with its name on the left and
  its icons on the right, instead of two columns that left a blank patch
  under the shorter group. A troubled app's name sits in the gap under
  its icon, so every row is the same height.
- **Phone: calmer type and tighter pages.** Page titles, section headings,
  the status line and stack names are a step smaller on a phone, so a
  heading reads as a heading and not a second title. On Home, the Server
  card is one row of numbers with their bars, and uptime sits beside the
  title instead of alone on a second row. Apps under icons show no names
  on a phone (an app in trouble still gets its name). On Server, the line
  under the title is clear of Customize and of the part picker, and the
  picker rides on a clean strip while the page scrolls under it. On Apps,
  Add and Edit sit level with the title, tiles have room between them,
  and "Running here, not listed yet" and "Also connected" are small whole
  rows instead of a shelf that ran off the edge. Logs shows a dot only
  for a container in trouble. A board's title in the bar is the board
  alone ("Media"), and the first download client's line has room under
  the heading's rule.
- **Hide the name.** Settings, Look, Name: "Show the name in the top bar
  on this browser". Hidden, a phone's bar names the board instead.
- **The version left the board's foot.** It shows there only when there
  is an update or something new to read; otherwise it is in Help and at
  the foot of the More sheet.
- **Phone: hold to arrange.** Hold a card on a board, or a tile on Apps,
  and the page goes into arranging, as a phone's home screen does. Hold
  a section's heading on Server or Stacks and Customize opens. A
  board's foot is one line on a phone: Header, Add widget, Arrange and
  New board.
- **Phone: pick your tabs.** Settings, Look, Phone tabs: choose two to
  five pages for the bar along the bottom and put them in order; More
  holds the rest. Kept with the browser's look. Media, Downloads,
  Library, Requests, Logs and Ad blocking have tab icons of their own.
- **Phone: Reading is a feed.** Under the lead story each topic is a
  list of rows, the headline on the left and its picture on the right,
  in place of cards to swipe sideways. Filter and Mark all read are
  two quiet words on one line.
- **Car: sharper drawings, whole tires.** The Model 3's side view was
  cut a few pixels short and sliced the bottoms off its tires; it is
  whole now. The front, rear and top views of both cars were a few
  hundred pixels wide and went soft on a phone's screen; they are
  redrawn at four times the size with firm lines. `npm run car-art`
  does this for any view cut small from a sheet.
- **A sweep for small things.** Every page was gone over on a phone and
  on a wide screen:
  - The chosen tab in a long row (Library's Subtitles, Indexers and Add,
    Settings' Backup) scrolls into view, and the row fades at the edge
    where more waits. Before, the highlight could sit off screen.
  - A chosen tab is filled and thinly edged, like every other chosen
    button; its heavy ring looked like keyboard focus.
  - An app's page lights Stacks in the bar, where it lit nothing.
  - The browser tab names Media, Downloads, Library, Requests and Ad
    blocking, and a board by its name; they all read just "Patchboard".
  - Phone: a block list's domains and a switched-off indexer's name sat
    in a 48px column and broke a letter or a word to a line.
  - Phone: Weather and a container's logs repeated their title in the
    bar while it was in plain view under it.
  - Phone: filter boxes on Downloads and Library are the page's width,
    as on Apps and Logs. Apps tiles have no pencil each (Edit, or a
    hold, edits); names no longer wrap around one.
  - Ad blocking: what to show and which of it are two groups with a gap,
    not four buttons in a row with two of them lit.
  - Everything that opens in place (a runbook, release notes, "What's in
    it", "Seasons and episodes", header sizes) has the same chevron.
  - Buttons that move something one place carry a drawn arrow, centered,
    in place of a text character that sat where the font put it.
  - An app's page shows its light for trouble only, as Logs does.
  - Apps on a wide screen: Add and Edit are the height of the sort
    buttons beside them.
  - Weather's next 24 hours draws a bar only for an hour with rain; a
    dry hour had an empty track, and a dry day had 24 of them. A dry day
    has no rain row.
  - E-ink: a row that runs past the edge is cut clean there, not faded.
  - Weather on a phone: the next 24 hours ends on half an hour, so it
    reads as a row to swipe. On some phones eight hours fit exactly and
    nothing showed that more waited.
  - Editing Apps explains itself in one line instead of three sentences.
  - Page titles start at the same height on every page. Stacks, Apps,
    Reading and Logs sat a few pixels off, and Logs on a phone was set in
    4px further than every other page.
  - E-ink: app icons are ink on Home, Stacks and an app's page as they
    are on Apps. Under a dark scheme they had stayed in color.
  - E-ink: the small marks in Logs and on app icons are a square for down
    and a ring for a warning, as the large ones are. Both were a black dot.
- **A phone keeps its own board order.** Arranging a board on a phone used
  to rewrite the order, and pin the columns, that wider screens show. A
  phone now saves an order of its own the first time you arrange there, and
  a tablet or desktop keeps its layout as placed; neither undoes the other.
  Cards, their settings and what's hidden are still one board. A card added
  on a wide screen lands on the phone under the card it follows, one added
  on the phone goes last there, and "Match the wide layout" under More
  drops the phone's order.
- **The fit check measures what was drawn.** It could measure a board in
  the instant between new data arriving and the frame that gives a grown
  card its room, and report cards lying over each other that never
  appeared on screen: about one run in three on Home at tablet width. It
  now waits two frames first.
- **Hide the name, finished.** With the name hidden a phone's bar is 44px,
  not 56px, and everything under it moves up; on a wide screen the first
  page's word lines up with the page's edge.
- **Settings, Look: less explaining.** Theme and Accent lost their notes
  and the theme count; a theme's description is its tooltip. A phone
  shows every theme at once, four across, with nothing to swipe.
- **E-ink on a device set to dark.** Checkboxes, menus and the car's
  drawing followed the device's dark preference onto white paper: empty
  boxes drew filled and the car drew white on white. Paper is light
  now whatever the device prefers.
- **No cut-off app icons on a phone.** A group of apps wraps onto another
  line instead of swiping sideways, so every icon is whole and on screen
  and an app in trouble is never out of sight. Icons keep to one grid
  across every group. The App icon choices in Settings wrap the same way,
  three to a row. The fit check now fails on any icon cut by the edge of
  its box.
- **Compact look on a phone: the last status line can be tapped.** The
  "more" button's tap area no longer covers the line above it.
- **Upcoming's calendar fills the window and measures right at every
  density.** Two weeks now take the whole height instead of two thirds of
  it, so more releases show without "1 more". In the Large and Compact
  densities a day cut its list in the wrong place: a sliver of the next
  release showed under "1 more" and took its taps, or the last one was
  cut short. In a narrow day the source goes under the time instead of
  being clipped ("Sor").
- **An app's page on a tablet: "What's new" can be tapped in the compact
  look.** It sat under the tap areas of Dismiss and Hold.
- **Fit no longer gives up on a slow first load.** On a busy first load,
  a board that fits its screen could come up with every list at full
  length and the page scrolling, or with one list cut to a row or two
  for no reason. Fit now waits for the cards to settle into place before
  each measure.
- **Wall cameras line up with their card.** When the pictures on a tight
  wall board come out a little narrower than the card, they spread to its
  edges instead of sitting inset.
- **E-ink wall boards run to the bottom.** With no card edge to keep clear
  of, what's in the last card runs down to where its edge would be,
  instead of stopping short.
- **Downloads' filter shares the tabs' row on a tablet** instead of sitting
  alone on a line under them.
- **Media and Requests keep their rows to a readable width** on a wide
  screen, so Stop and Approve sit near their titles.
- **Fixed:** every card flashed an amber light for a moment as the page
  loaded, before the live connection had opened. A card's light now means
  the connection was refused or lost.
- **Fixed:** in half of a small panel, a filled Sun and moon or Countdown
  stacked as if the room were tall and spilled over the card's edge. They
  stack only where the room is tall too, and a card whose room is far
  under its own height keeps its own height.
- **A wall board that can't quite fit keeps its lists short.** When a
  fitted board was still too tall with every list at its shortest, the
  lists went back to full length, which suits a page you scroll and not a
  wall nobody does: on a 720p screen the Media board showed two cards and
  hid the rest. On a wall board the lists now stay trimmed, so as much of
  the board as can be is on screen.
- **A short wall card grows level with its neighbor.** A short card beside
  a taller one, above a card as wide as both, left a hole over the wide
  card. It now grows down to its neighbor's bottom edge.
- **Fixed:** a wall board with Cameras under other cards stopped well short
  of the bottom of a TV. The board mistook the moment its cards were still
  loading for room it didn't have, and never took the room back.
- **Fixed:** cards lay over one another for a frame while Home loaded. A
  card's place followed its new height one frame late; it now moves in the
  same frame.
- **Wall boards run to the bottom of the screen.** The board's links
  (Edit header, Add widget, Arrange board) kept a strip of the screen even
  while out of sight, which left about 80 pixels empty under the cards.
  They now slide in as a bar across the bottom, with the top bar, when you
  move the mouse or tap, and the cards reach to 16 pixels from the edge.
- **The Weather display fills its wall card.** On a fitted wall board the
  office-display Weather takes the whole room under its title, and runs
  wider than 16:9 when the screen does, instead of a small sheet in the
  middle of an 800 by 480 panel. Alone on its board, the card's title gives
  way to the sheet's own place and time.
- **Graphite's light grays lose their blue cast too,** to match the dark
  ones: the same lightness, barely warm.
- **Home's apps fill a tablet.** Icon-only app groups sat one per row on a
  tablet and left the right half of the card empty; they now share two even
  columns. On a TV, a filled Sun and moon or Countdown uses more of its
  card's height.
- **Activity on a phone leads with what happened,** with who and when on
  one quiet line under it, and deleting a board reads "deleted a board".
  Ad blocking's Pause label sits on the same line as its times on a phone.
- **Fixed:** on an upright tablet or e-ink panel, a filled Sun and moon
  card ran its daylight note into the moon's caption, and a filled
  Countdown squeezed the name into a column one word wide. In a tall,
  narrow card both now stack (times over the moon, days over the name) and
  size by the card's width as well as its height.
- **No stripe on a stream's preview.** The card that opens from a stream in
  Right now lost the colored line along its top; the service's name already
  carries its color.
- **App tiles speak in one face.** A tile's second line ("2 streams",
  "37 ms", "Stopped 2h ago") is in the text face like the rest of the page;
  only a container or host name there stays monospace. On e-ink, Server's
  part picker on a phone shows which part is chosen, and the agenda hangs
  each day from a rule.
- **The phone's More sheet reads like a phone's.** A grab handle, the
  pages as two columns of tiles (ten pages are five rows, so the sheet
  stops well short of the top), and Jump to anything, Help and feedback as
  a quiet pair of lines under a rule. Settings' Connections keeps its four
  parts on one line that slides, Edit on a working connection is quiet so
  Set up is the only accent down the column, and the hints in Jump to are
  in the text face.
- **Fixed:** Settings, Alerts read the server's state in a different order
  on its first draw than on later ones, which React reports as an error and
  can leave the tab blank. It reads it once, up front.
- **Markets fills a wall card.** On a fitted wall board, Markets with big
  numbers shares the whole card among its tiles (three to a row, the last
  row sharing its width), and each price and line grows with its tile,
  instead of a short row of small tiles in a tall empty card.
- **Weather's six facts never orphan one.** On a tablet they are three over
  three, instead of five in a row with Sunset alone underneath.
- **Lists keep their color for trouble.** On Downloads, Library, Requests,
  Media and Ad blocking, the actions repeated on every row (Details,
  Remove, Decline, Stop, Seasons and episodes) rest in quiet ink and take
  their blue or red when you point at, focus or hold them, so a failed
  download is the only red on the page. A blocked query's reason is plain
  text instead of warning orange: blocking is the blocker doing its job.
- **Phone: Library, Media and Downloads start higher.** Library's seven
  views are one row that slides sideways instead of three wrapped lines,
  Stop on Media sits beside its stream instead of alone under the poster,
  and Downloads keeps the add form behind an Add a download button.
- **Graphite's dark grays lean a hair warm.** The default dark theme lost
  its faint blue cast: the page, cards, lines and text are the same
  lightness as before, tinted barely toward warm, so it reads as graphite
  and not as steel. The accent and the status colors are unchanged.
- **E-ink is its own design, drawn for paper.** With E-ink on, the whole
  app reads as a printed page instead of the usual look with the color
  taken out. Headings, the clock and the big figures are set in a serif,
  with labels and units still in the text face. The sky gets fine line
  icons (sun, moon, cloud, rain, snow, storm) beside each condition, on
  Weather, the weather widget and the header's Today card. A day's
  temperature range is a hairline with the range in solid ink and an open
  ring for now. Charts are a thin line over a light fill; the hourly chance
  of rain is an outlined tube filled with ink, and a dry hour is only a
  tick. The moon is inked, with its lit part left as paper. Upcoming is a
  planner page, each day hanging from a rule with today's date in an inked
  circle. Figures stand still at their own widths, since e-ink never
  animates.
- **Self-signed certificates are trusted on first use, and only that one.**
  The reachability check on a private or Tailscale address no longer
  accepts any certificate. The first time an app shows a self-signed one,
  Patchboard reads it once and remembers it; every check after that is a
  fully verified connection that trusts that certificate and no other. If a
  different one turns up, the app raises "certificate changed" at once,
  and its page offers Trust the new certificate (a hold) for when you
  replaced it yourself. A check link with a user name or password in it
  never takes this path.
- **Wall boards own the screen.** On a computer or TV the navigation and
  the board's own links (Edit header, Arrange board) step out of sight on a
  wall board and slide back on a mouse move, a tap or a key, as household
  devices already did without them. A fitted wall board now reaches the
  bottom of the screen: the lowest card in each column grows to meet it,
  cameras take the grid that makes each picture largest (five on a TV become
  three over two), a weather card with room shows the whole week, and a clock
  or countdown sits in the middle of its card. On a TV-sized screen the board
  draws larger for reading across the room, stepping back if that would
  cost a row that fit before.
- **Wall cards fill their room.** On a fitted wall board, Sun and moon and
  Countdown grow with the height they're given (larger times, a larger
  moon, the days in big type, centered) instead of sitting small in a tall
  empty card.
- **Time and weather, redone.** The header's third card no longer stacks
  five centered lines. The time and the temperature share its top line at
  the two edges, in the same face; the date and the sky sit under them;
  today's low and high frame a bar with a dot for now, the same bar the
  Weather page draws for each day; a weather alert takes one amber line.
  The place moved into the tooltip, and the whole card opens Weather. On a
  phone it spans the screen with larger figures.
- **A phone feels like a phone.** The tab bar shows each icon over its
  label, with a pill behind the current one. Scroll past a page's title
  and it moves into the top bar. Server splits into Storage, Backups and
  Machine segments that stay under the bar as you scroll. Reading's
  topics, the themes and app icons in Settings, and Also connected and
  Links on Apps become rows you swipe. Home's lists stop at five rows on a
  phone (a limit you set yourself still wins), and an app group on Home is
  one row you slide instead of a wrapped block. Server is about 2,000
  pixels shorter, Reading 1,800, Apps 800.
- **Blocking shows 30 queries at a time** with Show more, instead of the
  whole log at once.
- **One typeface, with monospace kept for machine names.** Times, counts,
  section labels, app names under their icons, calendar days and figures
  now share the text face, with figures that still line up in columns.
  Monospace is left for what a machine named: containers, images, hosts,
  paths, logs and keys. Figures in the header and on a container's page
  are medium weight.
- **Today on the calendar** is its date in a filled circle instead of a
  colored stripe across the top of the day.
- **Numbers lead, units follow.** In the header's Server card, a
  container's resources and the storage figure on Server, a unit (GB, %,
  d, h) is smaller and quieter than the figure and sits on its baseline.
  On an upright tablet, Server uses the same Storage, Backups and Machine
  segments as a phone.
- **Books shows progress.** A book you're reading shows how far in you are,
  and one without a cover shows its first letter instead of an empty frame.
- **Downloads stays a page.** It shows 30 at a time with Show more, so a
  long seeding list no longer runs to tens of thousands of pixels. Ratio
  is plain text instead of green, amber or red, since a new seed isn't
  trouble. The tracker and Remove and delete files moved into Details, so
  each row reads as name, progress, size and one Remove. On a phone the
  state filters are one row that slides sideways.
- **Tablets balance their columns.** A board arranged in three columns and
  shown in two puts each card in the shorter column, instead of piling
  everything from the third column under the second.
- **Smaller touches:** the phone header's server numbers sit three to a row;
  the header's Server card says Storage, with the pool's name in its
  tooltip; Changes and calendar rows are full 44-pixel taps on touch screens;
  on a wide screen a stack's container names no longer push their history
  halfway across the page. Right now keeps who is watching and the paused
  or transcoding note on one line; a stack's totals line up with its
  columns; Logs ends a long status with an ellipsis instead of wrapping;
  drives in a narrow column use the two-line layout; an open stack's Hide is
  gray until you point at the stack, so the names lead; the navigation no
  longer flickers over the page when the live status changes.
- **An icon you pick for an app you added now sticks.** A leftover icon
  override saved under the app's name won over every later choice, so a new
  upload showed in the editor and vanished after the save. Editing the app
  now clears that override.

## 1.28.1 (2026-12-06)

- **Self-signed certificates no longer read as down.** An app link to
  HTTPS on a private or Tailscale address, such as Frigate's sign-in port,
  Proxmox or TrueNAS, raised "isn't answering" because the reachability
  check rejected the app's own certificate. The check now accepts that
  certificate there, since it only asks whether the app answers and sends
  nothing to it. Links on your own domains (CHECK_DOMAINS) still get the
  full certificate check.

## 1.28.0 (2026-12-06)

- **SiteWatcher:** each site on a SiteWatcher status page joins the Uptime
  widget, with its uptime over the last day and its recent checks. A site
  that is down right now shows in Needs attention; one that failed earlier
  and recovered only shows a lower uptime. It needs only the page's address,
  public or private link. Tested against a SiteWatcher built from its main
  branch and against its public demo. Thanks to NikKurkov (#24).

## 1.27.0 (2026-12-06)

- **SSDs get their own temperature limits.** Settings, Alerts, Drives now
  has a second pair for SSD and NVMe drives (65 and 75 °C to start), so a
  warm cache drive no longer lands in Needs attention under limits meant for
  hard drives. TrueNAS, Unraid and Synology report which drives are SSDs;
  on QNAP, "SSD" or "NVMe" in the model name decides. A drive of unknown
  kind keeps the hard drive limits. Unraid needs API 4.8 or later to tell
  them apart. Thanks to leberblock for the idea (#25).

## 1.26.0 (2026-12-04)

- **A Web page widget:** any page in a frame, such as a Grafana panel or an
  app Patchboard has no integration for, at one of three heights. Patchboard
  still refuses to frame anything else: only the sites your boards name are
  let in, so a new one shows after a reload. A site that doesn't allow being
  framed says so in the widget, with a link to open it instead.
- **Kavita and Komga:** what you are part-way through now shows in the Books
  widget, with covers and how far along. Kavita gives its On Deck shelf,
  Komga its books in progress. The widget shows each under its own heading
  when you connect more than one. Tested against Kavita 0.9 and Komga 1.30.
- **Backrest:** each backup plan joins the Uptime widget, with its recent
  backups. A plan whose last backup failed shows in Needs attention with what
  restic said, until a later backup succeeds. It needs only Backrest's
  address, plus a name and password if sign-in is on there.

## 1.25.0 (2026-12-04)

- **Traefik:** every route you defined joins the Uptime widget. A route
  Traefik refused, or one whose servers all fail their health check, shows in
  Needs attention with the reason. It needs only the address the dashboard
  answers on, plus a name and password if you put a login in front of it.
  Tested against Traefik 2.11 and 3.8.
- **Nginx Proxy Manager:** every host that is switched on joins the Uptime
  widget, with the certificates they use. A host nginx could not load, or a
  certificate within a week of running out, shows in Needs attention. Sign
  in with a view-only user you add for Patchboard. Tested against 2.17.
- **Proxmox Backup Server:** each datastore joins the Uptime widget, with one
  line for its jobs. A datastore that is nearly full or unreadable, or a
  backup, sync, verify or prune whose last run failed, shows in Needs
  attention until a later run puts it right. Connect it with an API token
  that has the Audit role. Tested against 4.2.
- **authentik:** each outpost joins the Uptime widget, with one line for the
  workers. An outpost that has gone quiet, or no worker running, shows in
  Needs attention. Connect it with an administrator's API token. Tested
  against 2025.6 and 2026.11.

## 1.24.0 (2026-12-04)

- **Grafana:** alerts firing in Grafana now join Needs attention and the
  Monitoring alerts widget, beside Netdata and Prometheus. Connect it with a
  Viewer service account token. Silenced alerts stay out. Tested against
  Grafana 9.5 and 13.
- **Fewer scanner findings in the image:** the image now takes Alpine's
  current package fixes at build time and no longer carries npm, which the
  server never used. On Docker Scout that takes the slim image from 1
  critical and 30 high findings to 2 high, both in Alpine packages with no
  fix published yet. None were in Patchboard's own dependencies.
- **On Docker Hub:** releases are also published as
  `sourpatchdad/patchboard`, the same images as on GHCR.

## 1.23.0 (2026-12-04)

- **The internet connection in the Network widget:** with a UniFi gateway,
  the widget now shows whether the internet is up, its latency and uptime,
  your provider and address, traffic right now and the gateway's last speed
  test. It reads the first site with the API key you already entered; a
  console that doesn't give it shows the widget as before.
- **Ignore an offline UniFi device:** an access point or switch you unplugged
  on purpose no longer sits in Needs attention. Press Ignore beside it and it
  stays quiet until it is online again; a line under the list names what you
  ignored, with Report again to take it back.
- **Docs:** the README's count of integrations (it said 71; there are 72)
  now comes from the list itself, and CI fails when the two differ.
- **Cleanup:** removed styles for 14 class names nothing uses any more and
  four functions nothing calls. Nothing on screen changes.

The first two came from [fir3drag0n's fork](https://github.com/fir3drag0n/patchboard),
written again here.

## 1.22.2 (2026-12-03)

- **Emby shows what you watched:** Emby 4.8 and later leave the date of a
  play out of a list unless the request names it, so the watched list stayed
  empty. Patchboard now asks for it. Tested against Emby 4.7 and 4.10.
- **Healthchecks tells a failed job from a quiet one:** a job that pinged
  /fail still read as "missed its check-in", because Healthchecks sends no
  next ping time for a check that is down. Patchboard now judges by the
  check's own period and grace: still inside them, the job "reported a
  failure". A check on a cron schedule has no period, so it reads as a missed
  check-in either way.
- **Healthchecks with a read-write key:** every check got the same id, so
  they stood in for one another. Each now has its own.
- **Speedtest Tracker times and history:** Patchboard read test times in the
  server's own time zone, hours off on a server with `TZ` set, which put the
  wrong runs in the last day. It also asked for 48 results in a way Speedtest
  Tracker ignored, so the line stopped at 25 or 30. Both are fixed. The
  Connections text now says 1.1 or newer, the first release with the API.
- **Live checks for 22 more apps:** `node scripts/check-live.mjs` now runs
  the adapters against real, throwaway copies of AdGuard Home, Deluge, Emby,
  Gatus, Gitea and Forgejo, Glances, Gotify, Healthchecks, Lidarr, Navidrome,
  Netdata, ntfy, NZBGet, Pi-hole, Portainer, Prometheus and Alertmanager,
  Readarr, SABnzbd, Speedtest Tracker, Syncthing, Transmission and Uptime
  Kuma, each on an older release and the latest. They found the Emby,
  Healthchecks and Speedtest Tracker problems above.

## 1.22.1 (2026-12-03)

- **Paperless-ngx 3 connects:** Patchboard asked for an API version that
  Paperless-ngx 3.0 retired, so the connection failed with "HTTP 406: Invalid
  version in "Accept" header". It no longer names a version, which works on
  Paperless-ngx 2 and 3 alike. Tested against 2.13, 2.20 and 3.5.
- **Live checks for contributors:** `node scripts/check-live.mjs paperless`
  starts real Paperless-ngx releases in throwaway containers and runs the
  adapter against them. CONTRIBUTING.md explains how to cover another app.
- **Faster CI:** the fit check runs as eight parallel jobs, one per screen
  size and look, and waits for each page to settle instead of a fixed time.

## 1.22.0 (2026-11-29)

Updates you can trust and leave alone, media lists without repeats, and
screens that skim.

**Updates**

- **A bad update undoes itself:** not healthy within two minutes, and the
  previous image goes back on its own. `AUTO_ROLLBACK=0` turns this off.
- **Hold at this version:** keeps a container where it is, with no update
  marks or alerts, until you press Release.
- **Update history:** each container lists its last 20 updates and
  rollbacks, kept through a restart.
- **An honest clock:** each step shows its own time on the server's clock,
  so a device with the wrong time no longer shows 0:00.

**Media**

- **Recently added shows a show once,** even when Plex labels it "2010"
  and Jellyfin "38 new".
- **A binge is one line** in Watched: "S01E06 to S01E12, 7 episodes".
- **Listening** colors its progress bars by service, like Right now.

**Alerts**

- **A failed job says it failed:** a Healthchecks job that pinged `/fail`
  reads "reported a failure", not "missed its check-in".

**Tidier screens**

- **Connections show, not tell:** each row lists the widgets and pages it
  fills, instead of a paragraph.
- **Upcoming** keeps every release inside its day, with "N more" in the box.
- **Changes** folds repeats into one line with a count; on-purpose actions
  read "by hand".
- **Poster captions** stop at two lines; **Backups** read "took 2 min,
  17 GB".
- **On a phone,** the board's foot actions sit two by two.
- **No more failed icon lookups** for apps that have no icon.
- **Docs that skim:** INTEGRATIONS.md groups connections the way Settings
  does, one line each; CONFIGURATION.md is a third shorter.

**A public demo you can host:** `examples/public-demo.yml` runs it with no
Docker socket, a read-only filesystem, and a fresh start every 30 minutes
(`DEMO_RESET_MINUTES`). It never fetches an address a visitor typed.

## 1.21.0 (2026-11-28)

Setting Patchboard up now shows you what you get before you get it, and
does most of the connecting for you. Updates say what they bring, and a
weekly summary tells you how the server did.

- **Add widget shows you the widget:** every widget appears as it will on
  your board, live, in five groups you can search. One whose app isn't
  connected shows made-up data marked Sample, and says what it needs. Pick
  one and it opens large: choose its width and the preview follows, set
  its options beside it, and Add to Home. If it needs an app, Connect sits
  first, and Add turns on once it's connected. Add widget is also at
  the foot of every board now, so adding one no longer means arranging
  first. Clocks, Countdown, Markets, RSS feeds and Releases show sample
  entries until you type your own; nothing sample is saved.
- **Connect for me:** Sonarr, Radarr, Lidarr, Readarr and Prowlarr running
  here connect with one press. Patchboard reads the key from the app's own
  settings through Docker, tests it, and saves it encrypted; the key never
  reaches a browser, and the audit log records who did it and from which
  container. A socket proxy needs `ARCHIVE=1` for this; without it you
  paste the key as before.
- **It knows what you run:** connecting an app Patchboard already found in
  Docker starts with its address filled in, and says so, so you paste
  only the key. Settings, Connections opens on Running here when any app
  runs here unconnected: the whole server, one key each, on one page. A
  widget waiting on an app that is running says so by name, and its
  Connect opens that app.
- **Every connection in one list:** Settings, Connections, All connections
  lists every service Patchboard can connect, each set up in place, one
  line each, where it used to list a few and send you to Apps for the rest.
  A field's variable name shows when you point at it, not under it. A
  link to one (an alert, a widget) opens its row there. Discord, email,
  ntfy and the other ways to be told about trouble moved to Alerts, as
  Where alerts go, first on that tab; thresholds show only for what you
  have, so no tire pressures without a car. Home's "Can't see Docker." leads
  to Docker's connection.
- **What an update brings:** a container with an update waiting lists the
  releases since the version it runs, read from its image's source on
  GitHub, with Security fix or Breaking change marked up front.
- **A weekly summary:** turn it on in Settings, Alerts and it lands where
  your alerts do on the day and hour you pick: what needs you, what
  updated, what went down by itself, what waits, and how storage moved.
  The preview shows what it would say now, and Send one now tries it.
- **A widget says what it's waiting for:** a widget on a board whose app
  isn't connected used to draw nothing, so a new Home looked half empty.
  It now shows its name, which apps it needs, and Connect. Household
  screens keep it hidden, since they can't connect anything.
- **A new board says where to start:** a board with nothing to show yet
  has Add widget, Add an app and Connections where its widgets would be,
  and it goes away once anything shows. The gallery's Notes, Links and
  Chores show sample content instead of their empty state, and a sample
  preview leaves out setup hints.
- **Widget settings show the widget:** a widget's settings open beside a
  large preview of it, so a change shows before you keep it, and Cancel
  puts it back as it was. A Container widget picks its container in the
  same place.
- **A widget on your home screen:** open one widget on its own and Add to
  Home Screen installs it under its own name, opening straight to it.
- **Connect one goes somewhere:** an empty Downloads, Library, Media,
  Requests or Ad blocking page used to send you to a Settings list those
  apps aren't on. Connect one now asks which one you run, with the ones
  running here first, and opens its connection in place. Home's "Can't
  reach" line opens the one connection it means, TrueNAS's note opens
  TrueNAS, and the Wake widget and Trakt's sign-in offer to set themselves
  up instead of naming a variable.
- **Add an app adds apps:** Weather, Calendar, Trakt, Books, Wake-on-LAN and
  Other Docker hosts have nothing to open, so they're no longer offered as
  apps. Connect them from their widget or from Settings, Connections.
- **Updating Patchboard says one thing at a time:** Settings could show
  "A newer image is out" next to "Already the newest image", the result of
  an earlier Update. A newer image that comes out after that brings back
  the Update button. Check now also clears the mark when you already run
  the newest image, and an image an Update proved current is not flagged
  again an hour later.
- **The car draws itself:** the Car widget no longer asks you to upload
  pictures. Patchboard ships the drawings (Model 3, 2017 to 2023, and
  Model Y, 2020 to 2024, so far) with the tires and charge port already
  placed, and picks the one for the model Tessie reports. Choose a different one, or a plain
  outline, with Drawing on the Tessie connection in Settings
  (`TESSIE_CAR`). Pictures you uploaded before are no longer used; you can
  delete them from the data folder's `icons`.
- **The car shows while it sleeps:** on a phone the Car widget drew no
  car at all whenever Tessie had no tire pressures, which a sleeping car
  often sends. The car is drawn either way now, with the figures when
  there are readings.
- **The car on a phone:** the drawing is line art on a clear background,
  so it sits on the card without a white box or halo in light or dark. The
  car takes more of the width, each tire's position sits under its figure,
  and the arrows are gone: swipe to turn the car, or tap one of the dots
  under it. The unit shows once at the end of that row.
- **Every tire where it is:** each view marks all four tires, and a tire
  a view hides is listed beside the one it shares an axle with. The front
  view puts the car's left on your right, the top view runs the driver side
  along the bottom, and the leaders land on the hubs. The top view keeps
  both mirrors, and the stray guide lines by the mirrors are gone.
- **The drawing sheet's height:** the arrow that turns the car to the next
  view sits past the height figure instead of over it.
- **Adding a car's drawing:** `npm run car-art -- scripts/car-art/<id>.json`
  cuts a spec sheet and three-quarter renders into the widget's
  transparent views and prints the entry for `shared/car-art.ts`. The
  Model 3's spec is the example.
- **The car with a TV remote:** closing a part or a detail sheet marks
  the panel you opened it from again, so the next press carries on from
  there instead of starting over at the top.
- **Safer Releases widget:** a repository name has to be a GitHub
  owner/name before it reaches the request, so a saved board can't steer
  the server to another address.
- **One name for each thing:** the RSS widget is RSS feeds, so it no
  longer shares a name with Reading. Restore a setup file is one action in
  first run and in Settings. Help says connecting your apps, and the rest
  of the app says connection where it said integration.
- **Code scanning:** the check that sends a magnet link or `.torrent` to a
  torrent client, the demo's rule for which files start skipped, and the
  Pi-hole test's fake server now read in a way CodeQL can follow. Nothing
  behaves differently.

## 1.20.0 (2026-11-24)

- **The weather as an office display:** the weather widget's Display
  style fills a screen with what it's doing now, large, the next 24 hours
  as one chart of temperature over the chance of rain with night shaded and
  sunrise and sunset marked, and the week with each day's low and high on
  one scale. Show it alone on a TV or wall tablet, or start a board from
  "Wall: weather".
- **The weather as a drawing sheet:** the weather widget's Drawing style
  matches the car's engineering drawing, with the same border, pen and
  title block. It plots the conditions as a weather station does: cloud
  cover in the circle, a barb for the wind's direction and speed, and
  temperature, dew point and pressure called out at its corners. The next
  24 hours sit on the grid, and the week runs as dimension lines on one
  scale. On a screen too narrow to read it, the Display style takes its
  place. The date and time keep clear of the top-right corner, where a
  Fire TV draws its microphone indicator.
- **Cameras from a TV remote:** on a wall screen, up and down mark a
  camera, the arrows move between them without turning the page, and the
  center button opens it live. Back, or an arrow past the last camera,
  lets go, so left and right turn the page again. In the live view, the
  arrows or the new previous and next buttons go camera to camera, and
  Back closes it.
- **Fixes:** on a computer, the last app in a group no longer fades as if
  the row scrolled on past it. On a phone, the app rows and Reading's
  categories fade at their edge only while more waits past it. The live
  camera view's name reads in light mode.

## 1.19.0 (2026-11-24)

- **Your car as a live engineering drawing:** the car widget's Dashboard
  style turns the card into a drawing sheet for a wall screen, a TV or an
  e-ink frame.
  - **The sheet:** front, rear and top views across the top, the side view
    in the middle with its real dimensions in millimeters, live charge,
    range, power and temperatures beside it, and panels for status,
    charging, range by charge and the four tires. The title block gives the
    odometer, and a callout at the charge port gives the rate while it
    charges.
  - **Turn it:** swipe across the car, press an arrow key or tap the marks
    either side to step through your drawings: front, three-quarter, side,
    rear and top.
  - **Open any part:** each metric, panel and tire opens a detail sheet as
    large as the first, with the part drawn and its week or day of history
    on ruled axes. Drag along the history, or use the arrow keys, to read
    every line at one moment.
  - **Control the car:** tap a door, the frunk, the trunk, the glass, a tire
    or the charge port, and hold to lock or unlock, open the frunk or
    trunk, start or stop charging, set the limit, or switch climate or
    Sentry. Each command goes through Tessie into the audit log. A
    household device never commands the car, and unlocking or opening it
    needs sign-in.
  - **A poster for any screen:** show the car widget alone on a device and
    the sheet fills the screen, 4:3 on a squarer e-ink frame. On a TV the
    remote drives it: up and down move between the metrics, the car and
    the panels, the center button opens one, and Back closes it. Left and
    right turn the car once it's marked.
  - **Where it's been:** where the car is parked, by your name for the
    place in Tessie or else the town, never the street; the last drive,
    the week's distance and the energy per mile.
  - **Your own drawings:** Pictures takes a side, front, rear, top or
    three-quarter view. Box the part of a sheet to use and tap its tires
    and charge port. "Wall: car" sets up a board, and demo mode shows a
    Tesla drawn from every side.
- **A TV remote turns a wall screen's pages:** left and right, or rewind
  and fast-forward, move between a device's pages, so a Fire TV can show
  the same car, Monitor, weather and cameras as a wall tablet.
- **A Blueprint theme:** drafting blue with white lines on a faint grid, or
  a pale whiteprint in light.
- **Update several containers at once:** hold Update on one row after
  another. They run one at a time, and each row says what it's doing
  ("Pulling 0:42") or what it waits for. When an update can't start, the
  row says why.
- **Fewer false alarms:**
  - **A failed integration retries** in 30 seconds, then a minute, then
    two, so one hiccup from the weather service clears in seconds instead
    of 15 minutes.
  - **Weather, calendars, books, feeds and mail** stay a note in the list
    when they can't be reached, and Home's headline still says "All quiet".
  - **A container must fail its health check for three minutes** before it
    shows in Changes, the Monitor feed or Needs attention.
  - **Errors give the app's reason** when it sends one, as in "HTTP 503:
    Too many requests".
- **Tighter on a phone and a tablet:**
  - **App icons wrap** onto a second line on a phone, and Weather's next
    24 hours and the rows of named apps fade at the edge while more wait
    past it.
  - **Downloads name what's downloading** ("iCarly S06") and show how far
    along a stalled one is, not "0 KB/s".
  - **Right now keeps a long title readable,** and Upcoming's Search sits
    under a poster's title.
  - **Requests opens on what's moving** when nothing waits for approval.
- **Fixes:** Home stops flickering on a smaller screen where the board
  trims its lists to fit. A wall screen's page dots count each page once.
  Setting one browser to e-ink no longer makes new browsers start as e-ink.
  Icons from an address on your network load over HTTPS and a tunnel. The
  moon shows its lit side pale on a light page and e-ink. Weather's high
  and low wrap after a comma, and an hour with no rain chance shows an
  empty track.

## 1.18.0 (2026-11-23)

- **Install it your platform's way:** paste examples/truenas.yml into
  TrueNAS's Install via YAML, or add the Unraid template with the one
  command in README.
- **Every machine you run:**
  - **A Server tab for each Docker host:** its containers, stopped ones
    first, and with Beszel its CPU, memory, disks, CPU by hour and busiest
    containers. Unraid, Synology and QNAP storage shows on Server too.
  - **Mailcow:** its containers and the mail queue join the Uptime widget.
    A stopped container, or a queue past the limit you set (20 by
    default), shows in Needs attention.
- **Ignore a container you stopped on purpose:** Needs attention and the
  container's page get an Ignore button. It stays quiet until the
  container runs again, so a later crash still shows.
- **Easier to read and to hear:**
  - **Every theme passes 4.5:1:** light themes' warning, problem and OK
    colors, and the Teal and Blue accents, are a shade darker. On e-ink, a
    count in a selected tab is no longer gray on black.
  - **Screen readers** hear "40 minutes ago" instead of "40m", app groups
    and Ad blocking's Pause buttons as groups, and a name on every search
    field.
- **Pull to refresh in a phone browser,** not only in the installed app.
- **Fixes:** Reading shows in the navigation only when Miniflux is
  connected. A locally built image on another Docker host gets the right
  icon.

Ignore, Mailcow, the Server tabs, pull to refresh and both fixes come from
fir3drag0n's fork. Thank you.

## 1.17.0 (2026-11-18)

- **Every app in one place:**
  - **Press the pencil on a tile** in Apps and its sheet opens: icon,
    link, connection, the number on its tile, and where it shows up, with
    Add to Home for a widget you don't have yet. Done saves it.
  - **Add an app** lists what runs on your server and isn't on Apps yet,
    then every app Patchboard can connect, with a search. Pick Emby and you
    connect it in the same sheet.
  - **Weather, calendars, Trakt** and anything else you connected without
    a tile sit under Also connected and open the same sheet.
  - **A tile's number uses its app's connection,** so you type Sonarr's key
    once. The first choice reads "Sonarr's own number".
  - **Settings, Connections is shorter:** its Integrations list keeps the
    ways alerts reach you and what the server sets itself. Edit apps moves
    and groups apps.
- **The 2 AM fix takes one click:** "Can't reach" and a widget's Check the
  connection open that app's sheet with its connection form open.
- **Arranging the board:**
  - **Add widget shows the widget live,** with your own numbers, before
    you add it.
  - **A widget waiting on an app** opens that app's sheet over the board.
    Connect it and the widget lands where you're arranging. Next up asks
    whether you run Jellyfin or Emby; Storage asks Unraid, Synology or QNAP.
  - **Edit header opens over the board,** below the header, so you see
    each change as you make it.
- **A 3D printer widget** for Bambu Lab printers, through Home Assistant's
  Bambu Lab integration: the print and its picture, progress, layer, time
  left and finish time, nozzle and bed heat, the spool in use, and any
  error in the printer's own words. As one number it shows the progress on
  a wall screen. Search "bambu" in Add widget, Add an app or Jump to; with
  no printer yet, Home Assistant's sheet links the integration.
- **Jump to finds more:** "connect emby" opens Emby's connection, and a
  widget's name or what it shows finds the widget.
- **One name for each thing:** Edit on a widget and a connection, More for
  Arrange board's extra tools, Saved secrets for pasted keys, and Links for
  what were Bookmarks and Elsewhere.
- **Audiobookshelf shows each book's cover** in Listening.
- **Fixes:**
  - **Add widget is back on a phone:** More opened Arrange board's tools
    off the side of the bar.
  - **Enlarged text keeps the top bar in order:** with Firefox's Zoom Text
    Only, More no longer covers Home, and a widget's link drops below its
    title.
  - **Bigger taps on a phone** for Connections' parts, and Edit apps'
    sections read as headings to a screen reader.

## 1.16.0 (2026-11-17)

- **Open a library** on the Media page: its episodes or tracks, the folders
  it reads, and what came in last, with posters that open in Plex or
  Jellyfin. A show's new episodes share one poster with how many came in.
- **Downloads reads like a torrent client:** small arrows mark speeds and
  totals down and up, figures line up in columns, the bar is a thin line,
  and a finished torrent's ratio turns green at 1.00. On a phone, a torrent
  lists with Details alone, and its controls open with it.
- **Suggest an idea or report a problem from Patchboard:** Help (the `?`)
  and a phone's More open the matching GitHub form with the version, browser
  or page filled in, and nothing private.
- **Patchboard tells you when something doesn't connect:**
  - **Save tests the connection:** saving an app in Settings, Connections
    shows what it found or why it failed.
  - **A turned-away webhook raises a warning:** when Diun posts without the
    token sign-in needs, Home says so and points to the address to copy.
  - **Plex reads On** in Connections once it's saved.
- **Updates go smoothly:**
  - **No more "Unexpected Application Error" after an update:** a tab or
    home-screen app opened before an update asked for build files the
    update replaced. Patchboard now answers 404 for those, the app reloads
    onto the new build by itself, and any other failure shows its own page
    with Reload.
  - **Restarts take a second, not ten:** Patchboard stops when Docker asks
    and closes its live lines to Jellyfin and the rest, instead of waiting
    to be killed.
- **Fixes:**
  - **Jellyfin's newest arrivals survive a season drop:** 28 new episodes
    of one show used to leave 3 items in all. Patchboard now reads the
    newest 120 and groups them itself.
  - **Copy works at a plain http address,** such as http://your-server:3200:
    Diun's webhook, API keys, a device's link, runbook code, carried
    settings and the catalog's YAML. Diun's address sits in a field that
    selects itself if a browser still refuses.
  - **A wall page's clock is right the moment you swipe to it,** not up to a
    minute behind.
  - **Monitor trusts an app's own level:** Jellyfin's "[WRN] … error
    receiving data" shows as a warning, not an error.
  - **Posters open from anywhere:** when your app's tile uses plain http and
    Connections holds an https address, posters link through the https one.
  - **Touch targets on a wall tablet:** the busiest containers on Server
    take the whole row, and Edit board and Colors on a device's pages no
    longer overlap when they wrap.
  - **A stream's card no longer scrolls,** and hold hints no longer stretch
    the box they sit in.
  - **A show with nothing yet** reads "No episodes yet" in Library.
- **Fit, taps and hovers checked on every page:** `npm run test:fit` opens
  everything on every page at phone, tablet, laptop and desktop sizes, with
  `--full` for an iPad on its side, a wall tablet, a 1080p kiosk and Compact
  density. `FIT_BASE` points it at your own install, read-only.

## 1.15.0 (2026-11-16)

- **A page for each app you run:** manage Sonarr, Radarr, Plex and the rest
  from Patchboard instead of opening each one.
  - **Downloads:** every torrent and NZB in qBittorrent, Transmission,
    Deluge, SABnzbd and NZBGet on one list, with progress, speed, time left,
    ratio, category and tracker. Pause, resume, remove, or remove with the
    files, and add a magnet link, a web address or a file. Details opens a
    torrent: set each file to Skip, Normal or High, give it its own speed
    limits, and in qBittorrent move it to another category.
  - **Library:** Sonarr's shows and Radarr's films with posters, what's on
    disk and monitoring. Missing, Queue (with Try another release) and Add
    by name sit beside it. Open a show for its seasons and episodes, to
    monitor or search one season or one episode. History shows what was
    grabbed, imported or failed, and why.
  - **Subtitles and Indexers:** with Bazarr, what still lacks subtitles and
    in which languages, with Search. With Prowlarr, how each indexer has
    done, which are failing and when they try again, with Test and Turn off.
  - **Requests:** everything waiting for Overseerr or Jellyseerr, with
    Approve and Decline, what's on the way, and New request to find a film
    or show by name and ask for it.
  - **Media:** who's watching on Plex, Jellyfin and Emby, on what device,
    with Stop; the viewer sees a note that you stopped it. Libraries shows
    each library's size and last scan, with Scan.
  - **Ad blocking:** Pi-hole's or AdGuard Home's live query log with Allow
    and Block on each domain, your own lists, and Pause. On Pi-hole, list
    changes with an app password need `webserver.api.app_sudo` on, and the
    page says so.
  - **When an app refuses,** you read its own reason, not an error code.
- **Plex on its own:** add Plex's address and token in Settings, Connections,
  and Right now, Recently added and Watched read from Plex itself, posters
  included, with no Tautulli needed. The token stays on your server.
- **A stream's card everywhere it plays:** the card from Home's Right now
  opens on the Media page and on each media server's page too, with Stop,
  and on a phone, Open in the Plex app.
- **Finding your way:**
  - **Counts in the menu:** Downloads shows what's unfinished and Requests
    what waits for you, as Reading shows unread. More carries a dot when a
    page inside it has a count.
  - **Every app leads to its page:** Home's widgets and each app's own page
    link to its Patchboard page, so Plex leads to Media and Prowlarr to
    Indexers.
  - **Pages that don't fit go under More,** so the top bar keeps the
    Patchboard name whole.
  - **Read a chart by pointing:** hover a line, or tap it on a phone, for
    the value and the time.
  - **Jump to** lists every board, wall boards too, and a device's Edit
    board brings you back to that device.
- **Setting up:**
  - **A first run that takes a minute:** one sheet names the server, finds
    your town for the weather, ticks the apps it found and offers a
    password. Settings, Weather finds your town by name later too.
  - **Connect where the app is:** a tile for an app Patchboard can read
    shows Connect, and it opens that setup.
  - **Several Docker hosts:** add your other machines through a socket proxy
    and their containers join Stacks, named like `pihole@pi`, with logs,
    alerts, start, stop and restart.
  - **Icons for nearly everything:** each app finds its icon in two icon
    sets by image, container or name. Upload your own for any app, any
    image up to 10 MB, or replace the P with your own logo on every device.
  - **A read-only API, with MCP:** a key per tool lets scripts, Home
    Assistant or Claude read what needs you, the containers and any number.
    It changes nothing. docs/API.md has the details.
  - **The setup file in YAML,** to read, edit and keep in git. Import takes
    JSON or YAML.
  - **Search shortcuts:** `!yt`, `!gh` and the like in the Search widget,
    plus one for each app with a search page, and your own.
  - **Tire warnings on your terms** in Settings, Alerts.
  - **Settings in your language:** German, Spanish, French, Italian, Dutch
    and Brazilian Portuguese.
- **How it looks:**
  - **Color e-ink** for Kaleido and Spectra panels: the still paper page,
    with status, the accent and app icons in color.
  - **A board's own colors:** set a theme, mode and accent per board in
    Arrange board, Tools, Colors.
  - **Lights only when they mean something,** so a warning or a stop stands
    out.
  - **A color pass over every theme:** e-ink meters show their track,
    Forest's accent is teal, and the Monitor's trouble colors match the rest.
  - **Hide all and Show all on Stacks,** and E-ink in Look no longer moves
    the page when picked.
- **On a phone:**
  - **Rows use the whole width:** buttons and opened panels run under the
    poster, and search boxes take a line of their own.
  - **Every tap lands where you aim:** buttons that wrap no longer cover the
    line above. The accessibility check now taps through every page as a
    phone.
  - **No text cut off** in a box; anything too long ends in an ellipsis.
- **Fixes:**
  - **Quick clicks stick:** two changes in a row to AdGuard, Pi-hole or a
    show's seasons both hold, a Deluge file set low stays low, and a speed
    limit over 2 GB/s no longer wraps around in qBittorrent.
  - **Reading's count follows Miniflux** within a minute, and hides while
    Miniflux can't be reached.
  - **Hold hints stay on screen** at the end of a row.
  - **Plainer words** across the README, the docs and the app, and
    Showcase mode is gone; the demo covers it.

## 1.14.0 (2026-11-15)

- **Needs attention can leave a board:** any board but Home can remove it, so
  a board of media stats holds only media. In Arrange board, remove the card
  like any widget, or use Tools when it sits in the header. That board's
  status line still counts problems and leads to Home's list. Home always
  keeps it. Asked for by @smoofus in #16.
- **The UPS beside the server:** with NUT connected, the Server header shows
  the UPS charge, or "On battery, 23 min left" when the power is out.
- **Wall boards stay on the wall:** Home's tabs leave out boards set For a
  wall screen. Settings, Devices lists them, each a link to edit.
- **A black-and-white app icon:** with E-ink on, the home-screen icon, the
  install manifest and the tab icon go black and white from the first paint,
  and the phone's status bar goes white. Dark becomes a white P on black,
  Light a black P on white, each with a gray leg. White on black and Black on
  white are App icon choices of their own too. A phone keeps the icon it was
  added with, so remove and add it again to switch.
- **No zoom on a phone:** pages scroll and never zoom, by pinch, double tap
  or tapping into a search box. Density in Settings, Look still makes
  everything bigger.
- **Phone and e-ink polish, from a week on e-ink:**
  - **Less to read:** captions and settings notes no longer explain colors,
    bars or dots. Settings, Server, Stacks and Upcoming say what they show in
    fewer words, and with E-ink on, Look leaves out Theme and Accent.
  - **Alerts:** the why behind an alert folds away on a phone; tap a line
    without a link to read it. A long title wraps beside its light instead
    of under it, and a low-tire alert reads "sudo ./drive's tires are low"
    with "All four at 36 psi" behind the tap.
  - **Pull to refresh:** the page follows your finger down, with the ring in
    the gap, instead of the ring drawing over the alerts.
  - **Stacks:** every stack folds and unfolds, on any screen. The sort
    choices wrap to a second row instead of clipping.
  - **One edge, one size:** in E-ink, cards drop their inset along with
    their shading, so Home, Upcoming and the app rack line up with every
    other page. Reading sits on the same edge, and section headings share
    one size on a phone.
  - **Tidier:** the Server header's five readings shrink to keep their gap
    on a tablet, a phone's board links line up on the left, and a long
    action wraps instead of running off a phone. Opening a page no longer
    draws a box around its title, and This week lays out without the nested
    grids Safari stalled on.
  - **Fewer repeats:** Reading's count shows once, and an idle torrent
    client says "qBittorrent is seeding 218, nothing downloading" in one
    line.
  - **Ink only:** playback bars lose their brand colors, the top bar and the
    phone's tab bar are solid paper with no blur, pale app icons darken until
    they read, an empty poster or unwatched day keeps a gray outline, and a
    chosen tab or chip is a filled black block everywhere.
- **Edge is the beta:** releases now come about weekly, and `edge` carries
  every change in between. An edge image's version names its commit
  (1.14.0, edge 4f2c1a9), so Settings shows exactly which build runs and wall
  tablets reload onto each new one.

## 1.13.0 (2026-11-12)

- **The house, from Home Assistant:** five widgets beside the general one.
  - **List:** a to-do list such as Shopping list. Add an item, tick one off,
    and the done ones fold away.
  - **Thermostat:** the temperature inside, the set point with minus and plus,
    and whether it's heating or cooling.
  - **Shades:** blinds, shades and curtains, how far open, with open, stop and
    close. Garage doors, gates and doors stay read-only: the server checks the
    cover's class with Home Assistant before it moves anything.
  - **People:** who's home, who's out, and since when.
  - **Rooms:** each room's last day of temperature as a strip, blue when cool
    and orange when warm, from Home Assistant's own history.
- **Chores:** name the jobs and how often (Water the plants=7). The widget
  counts the days since each, turns amber when one is due, and starts over at
  Done, with a moment to undo. It needs no Home Assistant.
- **Kitchen tablets:** a household device can keep a list, set a thermostat,
  move shades and mark chores done, all limited to what's pinned on a board.
- **The car, redrawn:** charge and range with a line of the last week, the
  cabin and outside temperatures with a line of the last day, and the four
  tires around the car with a line of each. A tire under 38 psi, or 3 psi
  under the others, turns amber, is named, and shows in Needs attention before
  the car's own warning would. A wide card splits into two columns. Range and
  odometer follow your units, and One number adds the lowest tire.
  Patchboard records each reading Tessie has for a month, without waking the
  car.
- **BitAxe:** a Miners widget for BitAxe and other AxeOS miners, from their
  local API with no key: hashrate with its last day, the ASIC temperature,
  power and joules per terahash, the best difficulty and shares. List one
  address or several. A miner turns amber at 65 °C and red at 70 °C, and one
  that runs hot or stops answering shows in Needs attention.
- **One widget on an e-paper panel:** a TRMNL, Inky or ESP32 panel can show
  one widget as a big number with its line along the bottom, in place of the
  server summary. Panel shows, in Settings, Devices, builds the address. A
  board's One number and the panel use the same code, so they always agree.
- **Five more languages:** German, Spanish, Italian, Dutch and Brazilian
  Portuguese for the boards, the wall screens and the Monitor, chosen in
  Settings, Look, Language and region, or set for a wall device in Settings,
  Devices.
- **Fixed:** a Home Assistant widget showed its entities only at the next
  poll, up to 15 seconds after the board was saved. They show at once now.

## 1.12.0 (2026-11-12)

- **Five new widgets** for apps that had only a number on their tile:
  - **Media managers:** Lidarr, Readarr, Prowlarr and Bazarr, a line each,
    healthy or what's wrong, with the queue or the missing subtitles.
  - **Documents:** the Paperless-ngx inbox and how many documents it holds.
  - **Nextcloud:** files, people on today, free space and app updates.
  - **Git:** notifications waiting in Gitea or Forgejo, and the repositories.
  - **Monitoring alerts:** what's firing in Netdata or Prometheus, critical
    first, each linking back.

  Each can show as one number too, and Add widget offers them once their app
  is set up. Files and work is a new group there.

## 1.11.1 (2026-11-12)

- **One number, level in a row:** every number gets the room of the largest
  and keeps space for its line, so the labels under a row of them sit on one
  line and the cards end level, whatever the figure's length.
- **One number on e-ink:** a critical number is underlined and a warning's
  line is bold, as problems are marked everywhere else on an e-ink screen.

## 1.11.0 (2026-11-12)

- **Show as, on every widget that has more than one way:** Detailed is the
  whole widget. Compact keeps the top three items and drops the small print.
  One number shows the figure that matters, as large as the card allows, with
  a faint line of its day under it where there is one.
- **One number for 17 widgets:** Server (CPU, memory, storage or uptime),
  Needs attention, Weather (now, the high or the chance of rain), Markets
  (the first price, so one coin is one line), Countdown, Car, Ad blocking,
  Internet, Power, Photos, Requests, Docker hosts, Network, Drives, Sync,
  Inbox and Reading. Which number is in the widget's settings.
- **One widget on a screen:** Settings, Devices offers every widget on every
  board as a page of its own, filling the screen with nothing around it. For
  a Pi with a 3.5 inch display, or one page among a wall tablet's others.

## 1.10.1 (2026-11-12)

- **New widget settings load at once:** Markets, Feeds and Releases fetch
  again as soon as you save the board. Before, a coin you just added showed
  nothing for up to two minutes, feeds up to five and releases up to half an
  hour. Before you save, the widget says to save the board instead of
  sitting blank.

## 1.10.0 (2026-11-12)

- **Settings, Devices:** every wall tablet, e-ink panel and family phone in
  one place. Pick a device to set the page it opens on and the pages it
  swipes through, in order, with Edit board beside each board; its screen,
  night dimming and Monitor colors; and its theme, mode, density, time
  format, temperature, language, region and currency. The device follows
  within a second, and a device can be renamed or given a new link.
- **Settings, sorted:** time format and temperature moved to Language and
  region under Look, beside the rest of the region. The Name shows it applies
  to every device. Connections' Apps part is now App catalog, so it isn't
  mistaken for the Apps page. On a phone, the six tabs sit in two rows.
- **Cameras on a compact tablet:** a camera opened full screen fills the
  screen at Compact and Large density too. Five other full-height panels got
  the same fix.

## 1.9.4 (2026-11-12)

- **Wall boards on a swipe:** a household device fetches every board's layout
  before it draws the pages out of sight, so the next page shows as a wall
  board straight away. Before, it could flash the top bar and board tabs for
  half a second.

## 1.9.3 (2026-11-12)

- **Faster swiping on wall tablets:** a household device draws each of its
  pages once and keeps them, so a swipe shows the next page instead of
  building it. On a Fire HD 8, going between the Monitor and a board took
  over two seconds. While you drag, only the page showing moves.
- **Swipes on a busy tablet:** a quick flick counts by when your finger
  moved, so a slow page no longer drops it.
- **Updating Patchboard from the UI:** after the update hands off, the sheet
  says Patchboard is restarting and loads the new version when it's back.
  Before, the Update button came back as if nothing had happened. Patchboard
  also checks for a newer image of itself every hour, up from every six.

## 1.9.2 (2026-11-12)

- **Cameras full screen:** tapping a camera fills the screen with it, black
  around the picture and nothing cut off, on a wall tablet as on a desktop.
  A tap on the picture closes it.

## 1.9.1 (2026-11-12)

- **Smoother swiping on wall tablets:** the page leans with your finger as it
  moves, boards you've seen draw at once, and a tablet fetches all its pages
  ahead, so the first swipe is as quick as the rest. The touch that ends a
  swipe no longer opens a preview or link underneath, and long-press menus
  stay out of the way.
- **Large camera frames:** the Cameras widget can show its frames as big as
  the card allows, without today's detections. The wall cameras board starts
  that way.

## 1.9.0 (2026-11-12)

- **Scan to join:** a new household link comes with a QR code, so a tablet
  or phone opens it with its camera instead of someone typing it.

## 1.8.1 (2026-11-12)

- **Sign-in never falls open:** `AUTH=Password` or a password set without
  `AUTH` used to leave Patchboard with no sign-in. Now `AUTH` reads in any
  case, a password turns sign-in on by itself, and a value Patchboard
  doesn't know stops it from starting. With sign-in off, a visitor from the
  internet puts a warning at the top of Needs attention.
- **Keys stay with their servers:** pointing an integration at a new address
  asks for its key again, and a key an API widget uses goes only to the
  server it was first sent to. Keys typed into an app's live number move to
  the key store, as they already did on boards.
- **Stricter single sign-on:** `OIDC_ALLOWED` matches an email only once the
  provider has verified it, and takes typed entries (`email:`, `group:`,
  `user:`, `sub:`) so a username can't pass for a group. An empty list
  shows a warning until you fill it or set `OIDC_ALLOW_ANYONE=1`.
- **Sign-in behind a tunnel:** wrong passwords count per visitor, not per
  proxy, so a stranger can't lock you out; failures from many addresses
  slow every try instead. Settings' current-password check counts the same.
- **Household devices:** a panel picture gets its own address, which can't
  join as a device; a signed-in browser asks before becoming a household
  device; and household devices no longer receive the inbox.
- **Logs:** passwords, keys, cookies and tokens in more spellings are masked.

- **Safer to trust:** release images now carry a signed record of how they
  were built and a list of what's inside them, and GitHub's code scanning
  reads every change. Report a security problem privately from the
  repository's Security tab.

## 1.8.0 (2026-11-12)

- **Français:** Settings, Look, Language switches the boards, the wall
  screens, the Monitor, the navigation and the Home header to French, with
  dates and numbers written the French way to match. Settings and the
  problem titles the server writes stay in English for now. Another language
  is one file in `web/i18n`, and a check in CI catches any string it misses.

- **A picture for panels with no browser:** a TRMNL, an Inky or an ESP32
  e-paper screen can show the server as a one-bit PNG or BMP: the status
  and what needs you, the weather, and CPU, memory and the pool. Make a
  household device for it and Settings shows the picture's address beside
  the link; `?w=` and `?h=` set the size. It's drawn on the server in a
  bitmap font, with nothing added to the image.

## 1.7.0 (2026-11-12)

- **Wall tablets swipe between pages:** give a household device more pages
  in Settings, next to Opens: the Monitor, any board, Server, Weather. A
  swipe or an arrow key moves between them, dots show where it is, and it
  can turn them by itself every 30 seconds to 10 minutes, waiting three
  minutes after anyone touches it.
- **Boards for the wall:** New board offers five layouts made for a screen
  on the wall: clock and weather, markets, house, cameras, and media. A
  board set For a wall screen trades the header for one status line and
  drops the tabs; on a household device the navigation goes too.
- **Markets:** coins, stocks, funds, indexes and currencies, each with its
  price, the day's change and a line of the day. Write `BTC`, `AAPL`,
  `^GSPC` or `EUR/USD`; no key needed. Big numbers draws a tile for each.
- **Sun and moon:** sunrise, sunset, how long the day is and how it changes
  tomorrow, and tonight's moon, from the weather's place.
- **Countdown:** days until the dates you name; a date without a year comes
  round every year.
- **Big clock:** Clocks can show your own time and date large, for across
  the room, with other places underneath.
- **E-ink:** set a household device's Screen to E-ink in Settings, or turn
  on E-ink under Look on any browser. The page goes black on white with no
  motion, problems show as a solid square or a ring as well as by color,
  photos turn gray, and what changes is drawn once a minute instead of
  flashing the panel all day. The Monitor gets a paper version and drops
  its seconds.
- **Region:** Settings, Look sets how dates, times, numbers and prices are
  written, from 28 regions, and the currency for prices. It follows the
  browser until you pick, and 24-hour time now starts on where the browser
  uses it. On the hour, a 24-hour clock reads 21:00 instead of 21.

## 1.6.1 (2026-11-12)

- **Wall tablets pick up updates:** after you update Patchboard, a household
  device loads the new version by itself. Before, it reconnected but kept
  the old page, so a new setting such as the Monitor's Color did nothing
  until someone reloaded it by hand.

## 1.6.0 (2026-11-12)

- **Showcase mode:** before you share a screenshot, turn it on in Settings,
  Look. Addresses, domain names, email and MAC addresses become made-up ones
  that read like real ones, camera pictures blur, and you list the rest
  (your server's name, family names, your town) for stand-ins. It covers
  every page and widget, and fields you type in keep their real values.
- **Wall tablets dim at night:** pick night hours for each household device
  in Settings, next to Opens and Monitor color. The screen darkens through
  them, and a tap brightens it for two minutes without pressing anything
  underneath.

## 1.5.0 (2026-11-12)

- **Monitor in color:** a third Monitor color in Settings, Household
  devices. Each part of the server gets one cool hue (blue CPU, violet
  memory, cyan network, ice storage) on a near-black that suits a tablet
  screen. Amber and red stay the only warm colors, so trouble still stands
  out from across the room, colorblind or not.

## 1.4.0 (2026-11-11)

- **Remote control for household devices:** in Settings, Connections,
  Sign-in and keys, set where each device opens (Home, any board, Monitor,
  Server, Upcoming, Reading or Weather) and the Monitor's color, gray or
  blue. The device follows within a second, with nobody touching it, and
  opens there again after a restart.
- **Lighter on open screens:** a source whose data didn't change since its
  last poll isn't sent again for a minute, so a tablet on the wall, or any
  tab left open, redraws only when something moved.
- **Monitor on a big screen:** on a TV or a large monitor, labels, numbers,
  lines, squares and bars all step up, so it reads from across the room.
- **Monitor:** the network tile shows the latest recorded reading while
  TrueNAS's live feed reconnects, instead of a blank.

## 1.3.3 (2026-11-11)

- **Monitor feed:** lines from before today show their day ("tue 22:13"),
  and apps that log JSON, such as autobrr, show their message instead of
  the raw line.
- **Monitor, no cut rows:** busiest now, needs you and updates waiting show
  only rows that fit whole. With room for none, the block hides, heading
  and all.

## 1.3.2 (2026-11-11)

- **Monitor feed:** Unpackerr's status line ("0 failed") no longer counts as
  an error, and Immich lines lose their own date prefix like the rest.
- **Monitor fills the screen:** the left column ends with the busiest
  containers right now, the middle with what needs you and the containers
  waiting for an update. Each shows as many rows as fit, and the last one
  fades instead of being cut in half.

## 1.3.1 (2026-11-11)

- **Monitor:** quiet grays now carry everything healthy, so only amber and
  red stand out. CPU and memory waffles and the CPU week sit together on the
  left, backups, cloud sync and the fleet in the middle. Uptime ticks by the
  second, the network line starts with two hours of history, and the pool
  shows its last 30 days.
- **A calmer feed:** the same message from the same app shows once, with a
  count, and apps' own dates, levels and process numbers come off the front.
  A Python crash counts once, by its last line, and errors named like
  `ConnectionError` count as errors.
- **Fixes:** Jellyfin 10.11's live playback works again: Patchboard sends
  its key the way 10.11 expects, which also stops "Token is required" in
  Jellyfin's log. Goodreads, Patchboard and Tailnet keep their capital
  letters in setup messages.

## 1.3.0 (2026-11-11)

- **Monitor:** the server on one full screen for a tablet on the wall, at
  `/monitor`. CPU, memory and network draw live lines, and CPU and memory
  also fill a hundred squares each. Every container, backup night and disk
  gets its own square or bar, beside the CPU week. A feed down the side shows
  container events and the warning and error lines from every log. Household
  devices see it too, and get only those masked problem lines.
- **Signing out:** Settings, Connections, Sign-in and keys has Sign out of
  this browser. Opening a household link signs that browser out too, so a
  wall tablet never keeps full access underneath.
- **Server at a glance:** long container names in Busiest containers give
  way instead of pushing the numbers off the edge, and TrueNAS alerts match
  the rest of the page. A household device no longer shows All stacks.

## 1.2.1 (2026-11-11)

- **Server at a glance:** on a short landscape screen, such as a wall tablet,
  the Server page packs into three tight columns and fits without
  scrolling: storage, datasets, backups, cloud sync, resources, the busiest
  containers, disks and the CPU week.

## 1.2.0 (2026-11-11)

- **Household devices:** a link for a family phone or a wall tablet, made in
  Settings, Connections, Sign-in and keys. Open it once and that device sees
  the boards, cameras, the Server page, reading and calendar, and switches
  the lights and scenes pinned to a board. It gets no update, restart or stop
  buttons, no Settings, logs or container pages, and the server refuses those
  from it too. Remove a device and its link stops working.

## 1.1.3 (2026-11-11)

- **Logs:** apps that color their output, such as Immich, read as plain
  text instead of showing terminal codes.
- **Jump to:** an action matches on its container's name, so "son" finds
  Sonarr's actions and not "Stop nextcloud".
- **Reading:** cards skip feed boilerplate, such as Hacker News link lines
  and affiliate notices, and keep paragraphs apart.
- **Under the hood:** TypeScript 7, cross-env 10, and patch updates to Hono,
  Vite, Playwright, concurrently and ws.

## 1.1.2 (2026-11-10)

- **Fixes:** the board tabs on a phone scroll only sideways, so a swipe
  down the page no longer catches on them. Browsers fetch the icons and
  install files again after an update instead of showing last release's
  copy.
- **App icon:** Dark is the default, and reads on light and dark home
  screens. A phone in dark mode could darken the Light icon until its P
  disappeared.

## 1.1.1 (2026-11-10)

- **New app icon:** a P with a blue tab, in dark and light, on the browser
  tab, home screens and the install prompt. A phone that already added
  Patchboard keeps the old icon until you add it again.
- **Home's foot:** your version on the left; Edit header, Arrange board and
  New board together on the right. On a phone, the version takes its own
  line.
- **Leaner examples:** examples/ holds the plain compose file and a
  hardened one. CONFIGURATION.md covers mounts, host networking for
  Wake-on-LAN, and HTTPS for the phone app. Import from Homepage in
  Settings replaces the command-line importer.

## 1.1.0 (2026-11-10)

- **Version and updates on Home:** Patchboard's version sits beside Header
  settings. When a newer release is out it reads "Update to v1.2.0" and
  opens what each release changed, with Update right there. After you
  update, it shows what's new once.
- **Accessibility:** hold-to-confirm buttons work with screen readers,
  voice control and switches (press twice). Single-key shortcuts can be
  turned off in Settings, Look. Focus stays put after you move or remove a
  widget, open an article or press a busy button. Failed backup nights are
  named in words, and form fields have edges you can see.
- **Security:** Reading fetches pictures only from public addresses,
  checked as each connection opens, including addresses written as IPv6.
  The API widget refuses metadata addresses however they're written, and
  feed downloads stop at 1 MB.
- **Look:** app icons show their own colors by default, and an app with a
  problem shows its name on Home's icon rack. Paper's accent is slate blue,
  apart from its amber warnings, and the accent presets drop green, rose
  and sand, which read as ok, down and warning. Floating panels share one
  shadow, and a chosen sort or filter is edged in the accent.
- **Fixes:** Reading's Mark all read no longer covers the sort buttons.
  Lists in articles, runbooks and release notes show their bullets again.
  Jump to opens an app's page on Enter instead of restarting it. A fresh
  install draws no empty cards, and Add all leaves Patchboard itself out.
- **Faster first load:** about 30 KB smaller; the update notes load when
  you open them.

## 1.0.0 (2026-11-10)

The first public release.

- **Home:** what needs you, the server, your apps,
  what's playing, the week's releases, your reading and what changed, fitted
  to one screen. Add boards for the TV, the rack or the house, on 2 to 6
  columns, each widget sized and placed by dragging.
- **Live playback and cameras:** Jellyfin, Emby and Audiobookshelf push playback as
  it happens; Plex (through Tautulli) and Navidrome poll every 5 seconds while
  something plays. Camera frames refresh while on screen, and a tap opens
  one live.
- **Container pages:** each container has a page with its alerts,
  runbook section, live logs, a 30-day health strip, and restart, update and
  roll back. Jump to (Ctrl K) reaches any app, page or action.
- **Setup in the browser:** add every running container in one click,
  connect any of 68 integrations from Settings with keys encrypted on the
  server, or import Homepage's `services.yaml`. Environment variables and
  `services.yaml` keep working underneath.
- **Alerts** through ntfy, Gotify, Pushover, Discord, email or a
  webhook when a problem lasts two minutes, and again when it clears.
- **Themes:** five themes in dark and light plus a custom one, accent
  colors, three densities, a phone layout with a tab bar, and an installable
  app with its own icon.
- **Security:** sign in with a password, OIDC or your reverse proxy; a
  read-only mode; an activity log of every change; a strict Content Security
  Policy. Your browser talks only to Patchboard: icons, posters and article
  pictures all come through it.
- One container, about 50 MB of memory, for amd64 and arm64, plus a slim
  image without the Docker CLI.
