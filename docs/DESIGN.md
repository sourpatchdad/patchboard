# Design

What Patchboard is for, and the decisions that follow from it. Read this
before you change how it behaves.

## The goal

Patchboard is the one place you open to know where your home server stands
and to act on it, without thinking about the server to use it. Four promises
hold it to that:

1. **It answers before you ask.** In five seconds: is anything broken, what's
   new, what's coming. Healthy things stay quiet. Color means trouble,
   except for the playback service colors described below.
2. **Every glance leads to an action.** A number opens what's behind it. A
   stopped container is two clicks from its logs, a restart or a rollback.
3. **It's yours without config files.** Someone who has never opened YAML can
   add an app, connect its number, move it and hide it. Someone who keeps
   YAML in git keeps that, and the two never fight.
4. **It's safe to trust.** An engineer can read SECURITY.md, narrow what it
   can do, and see who did what.

Test a feature against two people: someone non-technical in your house, who
should understand it on sight, and you at 2 AM, who should reach the fix in
one click.

## In the interface

- **Exceptions first.** A healthy app gets an icon and a quiet number.
  Space goes to what's broken, new, in progress or upcoming. On Home's icon
  rack a healthy app shows only its icon; one with a problem also shows its
  name, so trouble is never an unnamed dot. A widget stays neutral until a
  threshold is crossed. History squares follow the
  same rule: a healthy day is ink, and only a bad day takes color. The
  header, the tab title, Needs attention and Jump to count trouble from
  one list, so they always agree.
- **Playback identity.** Playback rows and previews give each service a
  muted color of its own: Plex teal, Jellyfin purple, Emby green,
  Audiobookshelf olive, Navidrome cyan and Tracearr blue. None is close to
  amber or red, which mean trouble, and Settings, Look can make them gray.
  This is a narrow exception to healthy-neutral color. App icons keep their own colors by default too, because you
  recognize Plex or Sonarr by its mark; Settings, Look turns them gray.
  Paused and buffering states keep explicit text. Previews show artwork, never imply live video, and omit progress the service does not
  report. Hover, Enter (or Down) and a tap reach the same details; Tab
  always moves on. A playing bar moves every second; a paused one holds.
- **Everything links somewhere.** A row, number or poster that leads
  nowhere doesn't belong on screen.
- **Compact header.** Home's header is one surface in three regions: how
  things are, the server, the day. They can't be moved like cards, so they
  stand on the page itself, with a short line between them. One box appears,
  for trouble, holding each problem with its action. Every region has the same
  two lines on the same baselines, and each reading ends on one rule: CPU's
  last day, what memory goes to, how full a pool or a battery is. The lines
  and bars are the accent a shade quieter, and amber or red when a limit is
  passed. Server and the weather each end in a small arrow, because each opens
  a page. The clock opens nothing. A weather alert takes the line under the
  sky, so the header keeps its height. Room is the header's own width: a wider
  window widens the readings up to a limit, and fewer readings stand together.
  A phone sets the regions one under the other and leaves the clock to the
  phone. The top bar says when the connection is lost and nothing while it is
  live. Quiet status stays on one
  desktop line. All of it is on by default, with on/off controls in
  Settings, Home and from Edit header in the board's menu, which opens
  them over the board with the header left in view. Sizes and
  forecasts are secondary controls. Header choices apply per device and
  leave saved boards alone. New boards leave out a duplicate Server card;
  saved widgets stay as they are. An unreachable integration leads with the
  connection problem, never a reassuring line that contradicts it.
- **One toolbar for a board.** Everything that changes a board stands in one
  line over it: the tabs with a plus after them, then Add widget, Arrange and
  a menu for what is needed less often. On a phone the plus is in the menu.
  No action appears twice, and the foot of the page has none. A wall board
  has no such line, so its bar at the bottom holds them.
- **Words stay whole.** A name wraps between words and gets the width its card
  has. Buttons that show only under the mouse lie over the card's end and keep
  no room. An action that is always there stands on the second line.
- **List alignment.** Reading metadata and calendar rows keep consistent
  desktop baselines. When Reading and This week sit side by side at close
  heights, they can share a bottom edge if a small adjustment fits.
  Placement and page fit come before equal heights.
- **Fit without losing the row.** Fit can shorten vertical lists. A single
  horizontal poster row keeps its selected items. Recalculate on width
  changes and changes to the space above the board. Reserve the measured
  footer height, and report any remaining overflow. Fit is a temporary view
  adjustment and never rewrites the saved board. If shorter lists aren't
  enough, artwork can shrink with its proportions intact; every poster stays
  in the horizontal row. Right now gives up its download rows first: each
  client's heading already has the count and the speed. Its stream rows
  keep their progress bars while another list has rows to spare, then fold
  to a heading and one line of titles. A shortened list loses two rows or
  none and ends with "Show 5 more", which opens it in place: the page and
  every card beside it stay where they are. Rows come back where a column has
  room. A board that still runs up to a quarter of a screen over keeps its
  short lists and scrolls a little; past that, every list shows whole.
- **Wall boards own the screen.** On a wall board the navigation and the
  board's foot wait out of sight until a mouse move, a tap or a key (a
  household device drops them entirely). A fitted wall board ends at the
  bottom of the screen: the lowest card in each column grows to the line
  Fit trims to, cameras regrid to the largest pictures that room allows,
  and a card that shows one thing centers it. A TV-sized screen draws the
  board larger, stepping back toward normal size if it would no longer fit.
- **A phone is its own device.** It gets the patterns a phone app would use,
  not a narrow desktop. Tabs are icon over label, with a pill behind the
  current one. A page's title moves into the top bar once its heading
  scrolls under it. A page with several kinds of content (Server) splits
  them into segments under the bar, and the choice lives in the URL.
  Anything you browse rather than read top to bottom (Reading's topics,
  themes, Also connected, Links) becomes a shelf you swipe, with
  the edge of the next item showing. Lists on Home stop at five rows, each
  with its own link to the rest, and long pages (Blocking, Downloads) show
  30 at a time. A number's unit is smaller and quieter than the figure, so
  "14.5 GB" reads as fourteen and a half first.
- **Use the width.** The board has the columns you choose; each widget lays
  itself out for the width it gets (container queries), so nothing clips.
- **The UI sits on top of files.** Apps, groups, icons, live numbers, the
  board and page settings live in Patchboard's database. services.yaml and
  Docker labels keep working underneath, and the UI never rewrites them.
- **One pattern per job.** Every page customizes through the same panel;
  every list sorts through the same control; sorts live in the URL.
  Arrange board keeps the viewed card sizes and fitted item counts, with
  floating controls and a bottom arrange bar: everyday moves in one row,
  the rest under More with Reset apart from Save. Hidden header widgets
  stay out of the grid. Dragging assigns a starting column and relative
  vertical position, so neighboring columns stay put. A screen with fewer
  columns than the board lets cards flow, in order, into the shortest
  column; Arrange holds each on the side it was on, and changes the saved
  column only of a card moved to the other side. A held card follows the pointer and its place waits as an
  open slot. One drag, one resize, one option changed or one name typed is
  one step to undo, and Undo names it. A draft is kept on the device as it
  changes and offered back once the board is there again; it never replaces a
  board saved since. A card's settings sit beside it and the card is the
  preview: one panel for a new widget, an existing one and a quick edit,
  and it never holds the keyboard. On touch the controls stand above each card, and lists
  keep the length they had.
- **Surfaces and corners.** A card on a board is a surface one tonal step
  above the page, with no outline and no rule under its title. On a wall,
  read from across a room, it keeps a hairline edge. Only floating layers
  (sheets, Jump to, previews) cast a shadow. Corners step down as shapes
  nest: 14px sheets, 10px cards and tiles, 8px controls and rows, 6px chips. Selection is a soft accent wash; trouble
  is a tinted outline plus its colored status line, never a side bar.
- **Motion.** Hover and press take 120ms, things that appear 200ms, sheets
  280ms, all easing out. Buttons, tiles and app icons give
  a little when pressed. A playing bar moves once a second
  and doesn't glide, which kept a phone busy. Reduced motion turns all of it off.
- **Two control sizes.** Buttons and Settings choices are 36 pixels tall;
  sort and filter rows inside a list are 30. Every text action (Details,
  Pause, Search, Arrange board) is 14px. A link inside a sentence is
  underlined; a name or action on its own isn't, until you hover it.
- **Keyboard access.** Board drawers contain focus, Escape closes them,
  and focus returns to the opener. The background is inert while a drawer
  is open. Skip to content bypasses the navigation. Each app group is one
  Tab stop with arrow keys inside it, so the widgets below are a few
  presses away.
- **Arriving at a section.** A link to part of a page scrolls there and
  marks the section's heading and rule in the accent, with no glow or
  fade, until you scroll, click or type.
- **One typeface.** Monospace is only for what gets copied or typed
  exactly: a log line, code, an image or a path, an address or key in a
  field, a key to press. Names (a container, a stack, a disk, a host) and
  everything else a person reads (times, counts, labels, episodes, figures,
  versions, image tags)
  are in the text face, with tabular figures so columns of numbers still
  line up. Figures are medium weight; their units are smaller and
  quieter. The wall Monitor page is the one exception: a terminal on
  purpose, all mono.
- **A wall card grows into its room.** A card that shows one thing and was
  stretched to the bottom of the screen sizes its content by the room's
  height (container units), rather than floating it small in the middle.
- **An app is its icon.** No tile or socket holds it. Trouble is a light and
  the app's name in its color, under an icon left whole.
- **No stripes.** Nothing is marked with a colored bar along a card's edge.
  Today on the calendar is its date in a filled circle; trouble is a tinted
  outline and its status line.
- **Row actions rest quiet.** An action repeated on every row of a list
  (Details, Remove, Decline, Stop, Edit) is quiet ink until pointed at,
  focused, open or held, then takes its accent or its red. One action
  outside a list, and Set up on a connection that isn't, keep their color.
  Down a list, the only color at rest is trouble.
- **A widget is rows, figures, or a shape of its own.** `components/Rows.tsx`
  holds the parts: a row (the name, the rest of it quieter, one value or word
  at the right, the reason under trouble), a meter, a figure, a note, and how
  many more there are. A healthy row doesn't say it is healthy. A widget says
  which app it waits for, which one isn't answering and how old its numbers
  are, and keeps the last ones on screen. Posters, the weather, a thermostat
  and people keep their own shapes, with the same words and sizes.
- **Words:** plain, short, active. No em dashes. Name the thing.

## Architecture

- **The server holds every credential.** The browser talks only to
  Patchboard. Keys come from the database, pasted in the UI, or from the
  environment, and never travel to the browser.
- **One adapter per integration,** each polling on its own schedule, each
  with a demo fixture of the same shape. One failing integration marks its
  data stale; nothing else stops. A schedule can follow what's happening:
  media servers and music poll every 5 seconds while someone plays
  something and fall back to 15 or 20 when nobody does, and the slow parts
  (new arrivals, next up) ride along at most once a minute.
- **Live without weight.** Jellyfin, Emby and Audiobookshelf push: one
  WebSocket each, using Node's own client, so a start, stop, pause or seek
  shows at once, and polling drops to once a minute while the line is
  proven to carry news. Steady playing time isn't sent at all: the browser
  runs a playing stream's position on at real speed, at most 30 seconds
  past the last answer. Plex (through Tautulli) and Navidrome can't push,
  so they poll every 5 seconds while something plays. A camera's frame
  refreshes every 5 seconds only while it's on screen and the tab is in
  front, swapped in whole so it never flickers. Tapping a camera opens it
  live: Frigate's motion-JPEG feed passed straight through, one chunk at a
  time, at most three at once, ending when the view closes, the tab goes to
  the back, or ten minutes pass. Patchboard never decodes a frame, so a camera costs bandwidth, not memory.
- **Server-sent events** push changes to every open tab.
- **SQLite** (`node:sqlite`) holds what integrations can't supply: container
  history, minute samples, the boards, the app layout, page settings, keys and
  the activity log.
- **Shared validation.** `shared/` holds the board, layout, page and widget
  rules that both sides use, so the server never stores something the UI
  can't draw.
- **No build step for the server.** Node runs the TypeScript directly, so the
  code uses erasable syntax only: no enums, namespaces or parameter
  properties.
- **Demo mode is a startup switch** (`DEMO=1`), and the screenshots come from
  it.

## Languages

The English is the key: `t('Today')` shows "Today" until a catalog in
`web/i18n` says otherwise, so nothing goes blank while a translation is under
way. `tn(n, one, many)` picks the form by the language's own plural rule.
Section titles and their links go through `t()` in one place, `Section`.
A browser downloads only its own language, before the page draws. If the file
doesn't come, the page opens in English and changes over when it does.
A sentence with a link or code in it uses `tx()`, which fills each `{name}`
with an element wherever the language puts it. English kept in a list and
translated where it shows is marked `msg()`, so the catalog check finds it.

The server writes problem titles in English, for notifications and the API,
and sends each one's template and values beside it (`say()` in
`server/alerts.ts`). A browser in another language says the title from those.

To add a language, copy `web/i18n/fr.json` to the new code, translate each
value, keep every `{value}` its English has, and add the code to `LANGUAGES`
and the file to `FILES` in `web/lib/i18n.ts`. `npm run i18n:check`
lists any string the catalog is missing, any it no longer needs, and any `{value}` changed; CI runs it.

## Themes

A theme is data: an entry in `web/lib/themes.ts` with dark and light color
tokens and a type pairing. `web/lib/appearance.ts` turns it into CSS
variables on `<html>`, and every rule in `web/styles.css` uses those tokens.
Keep `ok`, `warn` and `crit` apart from `accent`. All text colors, quiet
text (`ink3`), the accent, every accent preset and the three status colors
hold 4.5:1 or better on `bg`, `raised` and `surface`; `themes.test.ts`
checks each pair. No text goes below 11px: labels and `<small>`
shrink with their line down to that floor. The inline script in
`web/index.html` paints the saved theme before the page loads; keep it in
step with `appearance.ts`.

E-ink has its own design, drawn from scratch. It looks like a printed
page: serif headings and figures with small labels in the text face,
hairline rules where the other looks have cards, and fine line drawings
(line weather icons, a thin chart line over a light fill, outlined meters
filled with ink). Nothing is pixelated or dithered, and nothing moves.
A new widget or page is designed for e-ink as well as for the screen.

## The status light

Patchboard's one status mark is a light in a patch-panel socket, the same
socket the patch-bay launcher plugs apps into. A quiet glow means live,
amber means stale, red means down and glows, and a dark socket means idle.
A light shows only while something is stale, down or disconnected. A board
widget shows one before its name while its integration is stale or down, or, for a widget
built from several, while Patchboard itself has lost its connection, so a
dropped connection marks the whole board at once. A healthy widget, a
playing stream and an ordinary change show none. Changes, Logs, a
container's state line and every alert (Needs attention, weather, TrueNAS)
use the same light at list size, in place of a colored stripe. An
app's light follows the alerts that name it, so Home, Apps and Needs
attention never disagree. A stop stays red only while it's unexplained: a
container that runs again, a scheduled job, or one you stopped from
Patchboard goes quiet. Color still means trouble; only the top bar's Live light is green.

## Purposeful identity

Every element helps you understand the server or act on it. Status,
welcome, empty and error states carry no illustrations. Status uses
explicit text, counts and consistent severity indicators. Healthy
states stay quiet; recovery actions stay visible.

The app icon is a P: an open bowl in the tile's ink and a blue tab under its
top bar. Dark (ivory on near-black), light (slate on near-white) and black
and white (for e-ink: no blue, the tab a quiet gray) share the geometry.
Black and white comes in two, white on black and black on white, each with a
gray tab. The tab uses the same mark in all states, adding an amber dot for
warnings or a red dot for critical alerts. The title count and installed-app
badge also report attention counts.

Settings, Look, App icon chooses dark (the default), light, match the mode,
white on black, or black on white for this device. With E-ink on, the icon,
the install manifest and the tab icon take the black-and-white twin of the
choice (Dark is white on black, Light black on white), and the status bar
goes white. iOS can darken home-screen icons while the phone stays in light
mode, which a page can't detect, so Patchboard asks instead of guessing.
Dark reads on any home screen; a phone in dark mode can darken a light icon
until its P disappears. The Apple touch icon and install manifest follow that choice before the bundle
loads. Installed home-screen icons may keep their original artwork; badge
counts report trouble where supported. The icon files are
exported by hand from the vector drawing; `docs/brand/README.md` lists them.

An uploaded icon replaces the P on every device. The browser that uploads it
draws each size, in color and in black and white, so the server needs no
image library; it checks the PNGs and answers the P's addresses with them
(`server/appicon.ts`). A picture that fills its frame is cropped square; a
logo with a clear background sits inside a margin, on black if it's light and
on white if it's dark. Each device then picks color or black and white.
