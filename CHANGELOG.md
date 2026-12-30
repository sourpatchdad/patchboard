# Changelog

## 2.0.0-rc.2 (2026-12-30)

For testing. Most installs should stay on 1.36.0. To try it, set the image to
`ghcr.io/sourpatchdad/patchboard:2.0.0-rc.2`.

New since rc.1: Start says when a container stopped again, `localhost` apps
don't count as broken, and arranging near a board's end no longer jumps.

**First, stop Patchboard and copy its data folder.**
[Upgrading to 2.0](https://github.com/sourpatchdad/patchboard/blob/main/docs/UPGRADING.md)
has the steps, and the way back.

### New

- **Back up everything in one file, and restore it in Settings.** Boards, apps,
  connections, keys, sign-in, devices, icons and history, locked with a
  passphrase. A restore checks the whole file first and keeps what was there.
- **Import from Homepage brings tabs, columns and order.** Each tab becomes a
  board. Before anything is saved, a report names what comes over, what stays
  behind and why. Nothing you have is replaced.
- **Put the menu in your order, and hide pages.** In Settings, Look. It changes
  on every device; a phone keeps its own order of tabs. Jump to and links still open a
  hidden page.
- **A Pictures widget shows photos.** Your own or Immich's: favorites, an
  album, or this day in other years. Patchboard makes yours smaller and leaves
  out where they were taken. A full backup carries them.
- **A Backups widget says how each backup went.** It reads your scripts' logs,
  Backrest's plans and Healthchecks' backup jobs, and puts the failed and late
  ones first, with why.
- **Choose how many apps stand in a row.** An Apps widget shown as tiles has
  the setting. A narrow card or a phone shows as many as fit.

### Better

- **The install guide covers what newcomers got stuck on.** Update buttons, disk
  space, the hardened setup's order, `localhost`, a forgotten password, updating
  and removing Patchboard. The example files have the optional lines ready to uncomment.
- **Release notes are easier to read.** Text is full strength with more room around it. Versions and image tags read like the words around them, and a command to run has its own line with Copy.
- **All of a Markets widget's coins arrive in one request.** CoinGecko limits how
  often a home may ask, so a list of coins could run into it. A coin it
  doesn't know still says so on its own line.
- **Settings is one list.** It stays beside the page on a wide screen, and on a
  phone each row opens its own page. Sign out is at the end of it. Every old
  link still opens the right section.
- **A stopped container's page says what happened, on one screen.** When it stopped,
  its exit code, its last log lines and when Patchboard noticed, with Start beside it.
  Your runbook comes next, and nothing moves as the page loads.
- **A container's page shows its last 30 days.** Each day has a mark, and each stop,
  restart and update its time and how long it lasted. Time nobody watched says so.
- **Start answers where you pressed it.** On Home, Stacks, Logs and a container's own
  page, the line says when the container is running again, and it keeps its place.
- **Logs can show only the problems.** One box leaves out every line that is not a
  warning or an error.
- **Sign-in stands alone.** The page no longer shows menus that lead nowhere until you
  are signed in.
- **Patchboard remembers when it first noticed each problem.** The time lasts over a
  restart, and starts again only once the problem has been gone for five minutes. The
  API gives it as `noticed`.
- **A day Patchboard was off no longer counts as a healthy one.** The health squares
  leave it empty, or half full when only part of it was watched. A day an app was
  stopped on purpose looks different too.
- **Household devices see other apps' problems, not Patchboard's own log.** The
  Monitor's feed there leaves out the lines Patchboard itself writes.
- **Needs attention names two more setup problems.** A proxy Patchboard doesn't
  know, and a PATCHBOARD_SECRET_KEY it can't use. Notes about the server's setup,
  and Tracearr's about people, stay off household devices.
- **Arranging a board follows your hand.** The card you hold stays under the pointer, an
  open slot shows where it lands, and the others glide aside. Escape puts it back.
- **Arrange has undo and redo.** Every move, resize, edit and removal is one step, with
  buttons in the bar or Ctrl+Z and Ctrl+Shift+Z.
- **Holding a card on a touch screen picks it up.** Arrange opens with that card in hand,
  so one press moves it.
- **Everything that changes a board is in one line above it.** Add widget and
  Arrange stand beside the tabs, with a plus for a new board. A menu holds the
  header, the look and saved versions.
- **A card has a handle at its top edge.** With a mouse, take a card by it and drag,
  without opening Arrange first.
- **App names use the whole card.** Cards no longer keep room for buttons that show only
  under the mouse, so a name wraps between words. Stacks shows a container's full name.
- **A small phone arranges a list of names.** The whole board fits in one short list.
  Cards is one press away.
- **Home is simpler to look at.** Cards have no outlines, the header stands on
  the page, and a box appears only for trouble.
- **Home's header is calmer and lines up.** Status, server, time and weather share the
  same lines, and a weather alert no longer changes the height. Server and the weather
  each show that they open a page.
- **App icons stand by themselves, larger and whole.** Trouble shows beside an app's
  name instead of on top of its icon.
- **An upright tablet keeps more on screen.** Fit takes up empty space first,
  keeps three rows in every list and the bars for what's playing, then lets the
  page scroll a little.
- **A list Fit shortened says how many it holds back.** Show 5 more opens it in
  place, and nothing beside it moves. Rows come back where there is room, and a
  board that nearly fits keeps its lists short.
- **Playback bars wear quieter colors.** Each service keeps one of its own, and none
  looks like a warning any more. Settings, Look can turn them all gray.
- **The top bar says when the connection is lost, on every screen.** The word Live
  is gone. Phones and tablets, which never showed it,
  now say Reconnecting or Offline.
- **Rows, cards and buttons keep the same distances everywhere.** Spaces, corners
  and short motions now come from one small scale, so pages line up with each other.
- **The menu stands still while a page loads.** It starts with the pages it had last
  time. On a phone, a tab used to change from Upcoming to Reading under your thumb.
- **A phone on its side shows the board.** The header there keeps what needs you and the
  temperature, and the rest steps aside. Turn the phone upright and it is all back.
- **Every control takes a whole fingertip on a touch screen.** Small words, dots
  and buttons look the same and answer in the space round them. Compact no
  longer shrinks that space. A few rows and fields grew by some pixels.
- **Leaving with unsaved changes asks in Patchboard's own words.** Keep editing
  or Leave without saving, in your language, in place of the browser's own box.
  Escape keeps your changes.
- **Pinch to zoom works on every page.** Two fingers make anything larger, on a phone,
  tablet or wall. One finger still swipes.
- **Phone tabs have arrows on a touch screen.** Changing the order no longer needs
  a drag.
- **Home opens faster the first time.** A browser now downloads only its own
  language. The six translations together were half of the download.
- **Always ignore a container.** Ignore still ends when it runs again; Always
  doesn't. It's on the alert and the container's page, and Settings, Alerts
  lists every container you ignored.
- **Going back a version keeps what a newer one saved.** Widgets it
  doesn't know stay on the board as a plain card, with their settings. A
  board it can't read keeps its tab and isn't changed.
- **A setup file says what this version can't use.** The preview counts
  widgets and boards from a newer Patchboard, which are kept, and names any part
  of the file it leaves out.
- **The demo shows one made-up household throughout.** Its server, car, miners
  and people now have the same names on every page.
- **Every page starts the same way.** Its name, a line that says how things
  are, then its controls. The way back is one link with the name of where it goes.
- **A page says which app stopped answering.** It names the app and when it last
  answered, and keeps what it had. Before, the page looked current.
- **Search, Approve and Remove answer in the row you pressed.** The words used to
  show at the top, out of sight in a long list. The rows under it stay put.
- **Server marks the part that needs you.** Storage, Backups and Machine show it
  on their tab, and a failed backup is there by name.
- **Upcoming, Weather and Downloads wait before they say nothing is set up.** On a
  slow connection they said so for a moment, with everything connected.
- **Release notes no longer push a container's page down.** Their line is there from
  the start, and says so when an image has none.
- **A container you update stays in the list of updates.** Its row says Updated where
  the button was. It used to vanish the moment it finished.
- **The rest of the widgets follow the same pattern.** Downloads, requests,
  books, feeds, shades, chores and rooms share one row, one meter and the same
  words for the same thing. Buttons are easier to hit on a phone.
- **A widget with several apps says which one isn't answering.** The
  Downloads widget and others used to leave a silent app out, as if it had
  nothing to show.
- **Server and app widgets read the same way.** The name leads, one number or
  word sits at the right, and trouble comes first with its reason under it. One
  text size, one meter, bigger main numbers.
- **A widget whose app is down stays on the board.** It used to vanish until
  the app first answered. Now it says which app it waits for, or why it can't
  reach it.
- **A household device says what works, in words the house uses.** "Photos aren't
  working" instead of a container's name, and otherwise what works now. New devices start
  this way; for others, pick Problems shown in Settings, Devices.
- **Household devices show what's playing, not who's watching.** Tablets
  and family phones leave out who watches, listens and asks for titles, and whose
  phone is whose. To show them again: Settings, Devices.
- **Unsaved changes to a board survive a reload.** Close the tab or let your phone
  drop the app: the board offers them back, undo steps included. If it was saved
  again since, it says so and you keep both.
- **Each board keeps its last 20 saves.** Arrange, More, Saved versions says when each
  was and what changed. Look at one on the board, then use it or go back.
- **Undo says what it takes back.** "Undo: Moved Weather", and the same for Redo.
- **A widget's settings change the card itself.** They open beside it on a wide
  screen and as a sheet on a phone. Point at a card and press Edit: no need to
  arrange the board first.
- **Drag a widget from Add widget onto the board.** It opens a space where it will land.
  Pressing it still adds it, and each size now has its own picture to pick from.
- **A board can have its own look, header included.** Arrange, More, Look sets its
  colors, headings, density, playback bars and header, and whether the day or the
  server comes first. What you leave alone follows each screen's own setting.
- **Clocks finds places by city or country.** Type Dallas or Japan and pick one. Name
  each, drag them into order, or take one out. Your lines of zones still work, under
  Edit as text.
- **Markets knows the top 100 coins by ticker.** Type `HYPE` or `SHIB`. When
  a stock or fund has the same ticker, that still shows the stock: `CAKE` is
  Cheesecake Factory, and `CAKE-COIN` is the coin.
- **Containers say how they are in your language.** "Up 6 days" was always
  English, and so were most of a container's page and the Monitor's feed. What you
  muted there stays muted.
- **Library, Requests and Media use a wide screen.** Titles stand two abreast, so there
  is half the scrolling. Ad blocking has a line for each query, in columns.
- **An app that never answered no longer reads as "nothing".** Media, Upcoming,
  Downloads and Weather say which app can't be reached, in place of "Nobody is
  watching", "Nothing scheduled" or a page that kept loading.
- **Names and states are no longer cut on Apps, Logs and Stacks.** A long one takes a
  second line. On a phone, app tiles line up with the page and the buttons in
  Requests and Library stand beside the poster.

### Fixed

- **Start says when a container stopped again.** It reads Starting until the
  container has stayed up for five seconds. One that exits again says so where you
  pressed, and Home lists it within seconds instead of two minutes later.
- **Apps with a localhost address no longer count as broken.** From Patchboard's
  container, that address is Patchboard itself, so it isn't checked. First run,
  Edit apps and connections say so and ask for your server's address.
- **The keyboard keeps its place after Approve in Requests.** It moves to the next
  request at once, also when the list is slow to load or fails to.
- **Home no longer redraws all the time while something plays.** Playback bars laid the
  page out 60 times a second. They move once a second now, which saves a phone's battery.
- **A container's page opens when Patchboard can't read its last update.** One failed
  request used to replace the page, with its log and its Start and Stop buttons.
- **A tap on an update's release notes no longer presses Hold.** On a touch screen,
  Hold at this version and Dismiss also answered just above the line under them.
- **A log that couldn't be read says so.** Logs and a container's page said it had
  written nothing yet. Try again is beside the line.
- **Downloads doesn't call a client empty when it couldn't be read.** The line for each
  client says what went wrong.
- **Lists that didn't load have Try again.** Library, Requests, Media, Downloads and Ad
  blocking used to stay on the error. Ad blocking keeps the lines it had.
- **Logs waits for the containers before it says there are none.** An Apps page with no
  apps says so too, and offers to add one.
- **A phone shows what each item in Library's queue is doing.** Downloading and Queued
  were left out there.
- **Row buttons in Library and Ad blocking are quiet words everywhere.** On a wide screen
  they stand near the titles again.
- **Server's parts fit a phone in every language.** Storage, Backups and Machine take the width their words need, so none is cut in German or Spanish.
- **What you change while a board is saving is kept.** On a slow line, anything
  changed after Save was gone when the save ended. Now the board stays open with it.
- **Save names an entry it can't use.** A countdown, feed, project, ticker or web
  address typed wrong used to vanish when the board was saved. Now Save waits
  while its field says which one and why.
- **A small upright tablet no longer rearranges the wide layout.** Saving a two-column
  board there also set the column of every card on your computer.
- **Jump to can arrange the board you are on.** Add widget and Arrange did nothing
  there, and Arrange then opened by itself at the next reload.
- **Digits line up.** In a figure such as 113d 3h, some digits sat a hair higher than the ones beside them.
- **Code looks the same everywhere.** Commands and settings named in a sentence used the browser's own font in Settings and a few other places. They now use Patchboard's, at the size of the words beside them.
- **Links in release notes and runbooks open in a new tab.** Following one
  used to leave Patchboard. Now it stays open where you were.
- **Stacks and Jump to show whole words on a phone.** Sort choices, the reason a
  container stopped and long results were cut. Editing an app shows the whole
  icon name, and Edit apps the whole name of each link.
- **Search stays on a phone while Patchboard reconnects.** The word
  Reconnecting pushed it off the screen on a household device. Choices in
  Settings, Devices aren't cut on a computer either.
- **Your language reaches the whole app.** Widgets and their options, Edit
  apps, Jump to, Help, What's new and pull to refresh still said much in
  English whatever language you picked. Jump to finds things in both.
- **A shopping list says when something wasn't added.** The reason vanished as the list loaded again, and what you typed went with it. Both stay now.
- **Save stays in reach while you arrange a board on a phone.** A failed save's reason, or a long language, pushed the button off the edge. The reason now has its own line.
- **Home no longer keeps changing its lists when an alert wraps.** On some window sizes the scrollbar came and went, the header changed height with it, and lists grew and shrank without end.
- **A list of updates no longer breaks when a waiting one starts.** The page showed an error instead of the update's progress. The update itself went on.
- **A Home that didn't load no longer turns into the default.** Saving
  the default there replaced your own. Now any board that doesn't load says
  so and tries again, and you can't change it until it does.
- **Edit apps no longer loses live numbers when a load fails.** Saving then
  removed the live number from every app. Edit apps and an app's own sheet now
  wait until your saved apps have loaded, and offer Try again.
- **A new browser no longer replaces your saved look with the default.** It
  did if the look hadn't loaded when you changed something there. Now that
  change waits until the look loads, then joins it.
- **Security fixes for the web server Patchboard is built on.** If a
  sign-in proxy lets some paths through, check yours against the two rules
  in [the install guide](https://github.com/sourpatchdad/patchboard/blob/main/docs/INSTALL.md#changing-an-install-you-already-run).
- **A wall board no longer ends a few pixels too tall.** Which part
  of the layout measured first decided it. The board now tightens one more step
  instead.
- **One broken widget no longer takes the whole page with it.** Its card says
  it hit an error and offers Try again. A wall screen tries again by itself
  every minute.
- **Two people can change one board without losing either version.** If
  someone else saved meanwhile, Patchboard asks: save yours, use theirs, or keep
  yours as a new board. Edit apps asks too.
- **Pulling down no longer throws away unsaved changes.** On a phone or tablet the
  page now stays put while you arrange a board, edit apps or write a note.
- **A change that fails always says why.** A cut line, a proxy's error page or a
  server that doesn't answer used to leave some buttons stuck. Now the reason
  shows, the button works again and what you typed stays.
- **A container you stopped on purpose is gray everywhere.** Every page says
  ignored, stopped by you or finished. The health strip and a monitor watching
  it stay quiet. The API adds `meant`, and `problems_only` leaves these out.
- **Panels and the API say when Docker is out of reach.** They give the time it was
  last seen, in place of "All quiet", and so does the weekly summary. The API's
  status adds `blind` while that lasts.
- **Audiobookshelf listeners show by name.** Someone on an app that Audiobookshelf
  doesn't count as online was "Someone". This needs an admin's API key.
- **Black and white app icons show on every theme.** One that would vanish against its
  background is drawn in the opposite shade. Colored icons stay as they are.
- **A signed-in browser always asks before becoming a household device.** It asks
  wherever the household link was opened from. A new tablet still joins at once.
- **A page that lost the server says so.** After a minute without an answer, every
  page says it's reconnecting and what time its readings are from, in place of
  "All quiet". Known trouble stays on screen.
- **A crash loop is one alert that stays until it's over.** "photos keeps
  restarting, 11 times in 5 minutes", with Stop and Logs. One message when it
  begins, one after five minutes of running. Ignore holds through it.
- **A container started outside Patchboard counts as running again.** After a stop
  from Patchboard, a later crash used to stay a quiet note.
- **A download's speed no longer nudges the board.** On some widths its line wrapped
  and unwrapped as the number changed, and every card under it moved.
- **The keyboard no longer gets lost.** After Remove, Undo, Approve, Add to Home,
  or All widgets in Add widget, focus went to the top of the page. It now
  goes to what comes next.
- **High contrast shows where you are.** App icons had no focus ring, and a chosen
  button, theme or color looked like the others.
- **A saved board no longer asks about unsaved changes.** It did when you opened
  Arrange from Settings, Devices and then saved or discarded, and kept you on the board.
- **More errors are read aloud.** 23 error messages showed on screen without a word
  to a screen reader.
- **Arranging on a tablet leaves the wide layout alone.** A screen with room for fewer
  columns now keeps its own order, sides and widths, and shows them exactly as you
  saved them. Lists also keep their length while you arrange.
- **Markets recognizes Nano (XNO).** `XNO` now shows the coin's price. Before,
  Markets looked for a stock with that ticker and found none. Thanks to
  [@dhyabi2](https://github.com/dhyabi2) for their first Patchboard
  contribution in [#48](https://github.com/sourpatchdad/patchboard/pull/48).
- **A widget row says everything it has.** A long value no longer squeezes the
  name, and words that don't fit go on a line of their own instead of ending
  in dots. Trouble on an app tile does the same.
- **Long names stay whole in more widgets.** Markets, This week and long widget
  titles take another line on a phone, and Inbox puts a subject under its
  sender. Weather says when it is waiting or can't be reached.
- **An app in trouble shows its whole name on a phone.** Names stand under their
  row of icons, so two in trouble side by side no longer cut each other short.
- **The open board's tab is in view on a phone.** With several boards it could
  sit past the edge of the row.
- **Widgets read right in other languages.** Decimals follow your region, movie
  releases and episode runs are translated, and Sun and moon fits a phone.
  Calendar says 19:00, not 19, on a 24-hour clock.
- **Settings says when a list didn't load.** Devices showed an empty page and
  Connections lost its Set up buttons. Both now say so, with Try again.
- **Set your town works with All connections open.** That link, and Connect in
  Jump to, did nothing there.
- **A setting shows what was saved when its answer gets lost.** On Devices, the
  switch could go back while the server had kept the change.
- **Signing out clears more of this browser.** What you last opened from Jump to
  and the angle of each car stayed behind.
- **Leaving a connection's form asks before it drops what you typed.** Another section,
  another connection or Escape used to take a typed key away without a word.
- **A UPS says 2 hours, not 1 h 60 m.** Minutes that rounded up to 60 didn't
  become an hour. The CPU map's words now follow your language too.

### Behind the scenes

- **Every page can be compared with itself, pixel by pixel.** A change meant to show nothing now has to prove it. Sizes, spaces and colors written by hand are counted, and the counts can only fall.
- **An older release can get a fix after the next is out.** It is built and checked
  on a branch of its own and never touches the `dev` or `edge` images.

### Community contributions

Welcome to our newest contributor.

- [@dhyabi2](https://github.com/dhyabi2) made their first contribution in
  [#48](https://github.com/sourpatchdad/patchboard/pull/48), fixing the Nano
  (XNO) price in Markets. Their fix prompted us to add the top 100 coins.

Thanks for helping make Patchboard better.

## 1.36.0 (2026-12-30)

Updates, sign-in and backups are safer. 1.36 is the last 1.x with new
features. It gets fixes for security and data loss until six months after 2.0.0.

**First, stop Patchboard and back it up.** 1.35.0 can't read a Trakt sign-in
this version has encrypted.
[The steps, in order](https://github.com/sourpatchdad/patchboard/blob/main/docs/INSTALL.md#updating-from-1350-or-earlier),
include what to check behind a reverse proxy.

### Better

- **Markets knows the top 100 coins by ticker.** Type `HYPE` or `SHIB`. When
  a stock or fund has the same ticker, that still shows the stock: `CAKE` is
  Cheesecake Factory, and `CAKE-COIN` is the coin.
- **More of the app speaks your language.** Widget names such as List and
  RSS feeds, what a widget is waiting for, and Mailcow's queue limit are
  translated in all six languages.
- **A new or mistyped secret key moves nothing.** Patchboard keeps
  using `secret.key`, and Settings says so. To move saved keys to a new
  `PATCHBOARD_SECRET_KEY`, set `CHANGE_SECRET_KEY=1` for one start.
  [BACKUP.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/BACKUP.md#changing-the-key)
- **Uptime grids load faster on busy servers.** They read only the
  days shown and each container's last change before them, so a restart
  loop or a busy month of history no longer slows the page.
- **The first-run sheet asks before leaving sign-in off.** The password
  is recommended, and going on without one takes a tick that says who
  can then use Patchboard. Sign-in set in the environment, and servers
  already set up, skip it.
- **Settings shows how your server is secured.** Sign-in and keys opens
  with sign-in, whether changes are allowed, how Patchboard reaches Docker
  and what comes from the environment. It names variables, never values.
- **Restoring a setup file shows what it brings first.** Boards,
  widgets, apps, notes and thresholds are counted, along with saved secrets
  and uploaded icons this server lacks, from the same check Replace uses.
- **Setup file names carry the time,** so two from one day don't collide.
- **The README offers the hardened install beside the standard one.**
  [INSTALL.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/INSTALL.md) compares them, and covers the time zone,
  pinning a version and switching an existing install.
- **Backing up and recovering is written down.**
  [BACKUP.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/BACKUP.md) covers what a setup file leaves out,
  copying the data folder, restoring it on a new server, and what's lost
  without `secret.key`.
- **Live checks tell your bug from the app's news.** `--pinned` runs
  older, fixed releases and `--latest` what each app published last. `--jobs`
  runs several at once. Sonarr and Radarr have live checks too.

### Fixed

- **A Home that didn't load no longer turns into the default.** Saving
  the default there replaced your own. Now any board that doesn't load says
  so and tries again, and you can't change it until it does.
- **Edit apps no longer loses live numbers when a load fails.** Saving then
  removed the live number from every app. Edit apps and an app's own sheet now
  wait until your saved apps have loaded, and offer Try again.
- **A new browser no longer replaces your saved look with the default.** It
  did if the look hadn't loaded when you changed something there. Now that
  change waits until the look loads, then joins it.
- **Security fixes for the web server Patchboard is built on.** If a
  sign-in proxy lets some paths through, check yours against the two rules
  in [the install guide](https://github.com/sourpatchdad/patchboard/blob/main/docs/INSTALL.md#changing-an-install-you-already-run).
- **Markets recognizes Nano (XNO).** `XNO` now shows the coin's price. Before,
  Markets looked for a stock with that ticker and found none. Thanks to
  [@dhyabi2](https://github.com/dhyabi2) for their first Patchboard
  contribution in [#48](https://github.com/sourpatchdad/patchboard/pull/48).
- **Updates check for unexpected changes to storage locations.** When `~` or
  a shell variable in a Compose file would put an app's data somewhere else,
  Patchboard refuses before pulling and shows both places.
- **Patchboard's own update keeps your Compose file's values.** Variables such
  as `DATA_DIR` and `PORT` in the file now come from your project, not from
  Patchboard's image, which could start it on an empty data folder.
- **Updates detect missing environment settings before proceeding.** Patchboard
  reads the file you gave Compose with `--env-file`. It refuses when it finds
  a value only your shell had, or an env file it can't read. It can't notice
  every case. [CONFIGURATION.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/CONFIGURATION.md#mounts)
- **Update all counts refused updates apart from failed ones.** It no longer
  says everything is up to date when it refused some.
- **Updates check for containers that depend on another container's network.**
  When one shares the network of the container you're updating, as apps behind
  a VPN do, Patchboard refuses before pulling and says how to do it on the host.
- **A screen reader now says when a setup file has been restored.** The
  line saying it was replaced showed on the page without being read out.
- **Typing a place into Clocks no longer breaks the page.** The preview
  waits for a whole time zone. An entry that isn't one is named once you
  leave its line, and has to be corrected before the widget is saved.
- **A signed-in browser can become a household device.** Make it a
  household device, on the page its link opens, was refused every time.
  Opening the link in a browser that isn't signed in always worked.
- **A household link's page is no longer kept for offline.** A signed-in
  browser that opened one could show its question in place of Patchboard
  while the server was away.
- **Signing out ends what's still open.** Live updates, logs and camera
  pictures stop when a browser signs out, its session runs out, or a
  household device is removed or gets a new link.
- **A household device can be removed in read-only mode.** With sign-in
  on, Settings, Devices keeps Remove device under `READ_ONLY=1`, and says
  so when a removal fails. Making or changing a device still needs it off.
- **A removed household device stays out behind a sign-in proxy.** With
  `AUTH=forward` it used to come back as whoever signed it in. Now it is
  refused while its cookies last. Sign a lost one out at the proxy too.
  [SECURITY.md](https://github.com/sourpatchdad/patchboard/blob/main/SECURITY.md#whether-it-can-change-anything)
- **The sign-in page keeps its margin on a phone.** Its text and password
  field ran to the edge of the screen.
- **Signing out at your proxy reaches open pages.** With `AUTH=forward`,
  every page passes the proxy again within the hour, without a flicker. One
  the proxy turns away clears and says to sign in.
  [SECURITY.md](https://github.com/sourpatchdad/patchboard/blob/main/SECURITY.md#who-can-reach-it)
- **A sign-in changed in the environment signs every browser out.** Changing
  `PATCHBOARD_PASSWORD`, the provider or `OIDC_ALLOWED` now works like a new
  password in Settings, from the second start after this update. Household
  devices stay.
- **Blocking a domain never costs AdGuard Home its rules.** When its own
  list can't be read, Patchboard changes nothing and says so, instead of
  saving a list with one rule in it.
- **"Fixed" is only sent after a reading shows it.** An app out of reach, a
  missing reading or a restart now leaves its warning up, saying when it was
  read. Disconnecting an app or removing a container clears it silently.
- **Ten apps no longer look healthy when their answer can't be read.**
  Scrutiny, Proxmox Backup Server, Mailcow, Netdata, Grafana, Prometheus,
  Gatus, Healthchecks.io, Traefik and Nginx Proxy Manager now say so. TrueNAS
  does for pools, disks and alerts it had read.
- **Problems deep in a long queue are found.** Sonarr, Radarr, Lidarr and
  Readarr queues are read up to 1,000 items. Patchboard used to look at the
  first 100.
- **A failed Proxmox backup job stays listed until it runs again.** It used to
  drop off after two days, before a weekly job's next run. One that never
  runs again goes after eight days.
- **Glances 5 works.** It changed its API, so hosts that upgraded showed
  HTTP 404. Glances 3 and 4 still work, and an upgrade is picked up on
  its own.
- **Trakt's sign-in is encrypted like every other saved key.** The first
  start encrypts it, and anything an older version left unencrypted;
  nothing needs connecting again. Back up any new `secret.key`. After
  going back a version, connect Trakt again.
  [BACKUP.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/BACKUP.md#versions)
- **Settings no longer holds you on Alerts or Apps.** A link that opens
  a notification setup or the Homepage import does so once: another tab
  stays chosen, and Back leaves Settings.
- **Settings sections say when they can't load.** The weekly summary,
  activity, thresholds, saved secrets, API keys, Trakt and the catalog
  show a line instead of a blank or broken section, keep what they
  showed, and offer Try again.
- **The page shown when the server can't be reached is translated.**
  When a proxy's sign-in has ended, it says to reload and sign in
  instead of pointing at the container.
- **Leaving Monitor early stops its log watching.** A screen closed
  while the first lines were still arriving kept its share of the log
  followers running until Patchboard restarted.
- **Walls reconnect on their own.** After a dropped network, a restart,
  a proxy error or a tablet waking, the live view comes back, asking
  less often the longer the server is away. Reload walls once after this
  update.
- **Requests have a size limit.** Uploads keep room for the largest
  icon, setup file or download each takes, and anything larger is refused
  with a message instead of being read.
- **An unexpected error says so plainly.** The page gets a short message,
  and the server log keeps the details with keys taken out.
- **Sign-in limits trust only the proxies you name.** Behind a proxy, set
  `TRUSTED_PROXIES` to it so failed sign-ins and Activity go by visitor;
  Settings says when it's missing. A browser you've signed in on keeps
  its own count. [CONFIGURATION.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/CONFIGURATION.md#sign-in-and-safety)
- **The first-run sheet grows with large text.** On a phone it stopped
  at one screen's height, and the rest ran past its edge.
- **A restore without secret.key no longer leaves Patchboard open.** It
  used to start with no sign-in. Now it refuses to start, keeps your
  settings and saved sign-in for the key's return, and says how to recover.
  [BACKUP.md](https://github.com/sourpatchdad/patchboard/blob/main/docs/BACKUP.md#without-the-key)
- **Restoring a setup on the first-run sheet keeps your password.** It
  used to drop the password you typed, leaving sign-in off. The sheet
  now checks sign-in is on before it closes, and a failed step stays
  open with the reason.
- **A failed restore leaves your setup as it was.** The whole file is
  written in one go, and other devices hear about it once it lands. A
  file from a newer Patchboard is refused first.
- **Rollback survives a restart.** Patchboard saves which image to go back
  to, and an update cut off by a restart says so. Each container keeps its
  newest two finished updates from the last 30 days.
- **An update cut off by a restart is listed once.** Its failed line stays as
  it is through later restarts, and the container keeps the rest of its
  update history.
- **A pre-release says when the finished version is out.** Patchboard took
  1.36.0-rc.1 and 1.36.0 for the same version. Installs on a release still
  hear about releases only.
- **Two people ticking one note no longer undo each other.** A ticked
  box lands on the newer copy, so both changes stay. A note that fails
  to load keeps its last copy on screen.
- **The first-run sheet fits a phone in every language.** In German,
  the longer Restore label pushed Open Patchboard off the screen. The
  row now wraps.
- **Restore in Settings recovers from a dropped connection.** The file
  stays ready, so holding Replace again tries again.
- **The installed app keeps only a real page as its offline copy.** A
  reverse proxy's error page no longer replaces it, and Patchboard
  leaves other apps' caches on the same address alone.
- **Stopping waits for requests under way.** Patchboard used to leave
  half a second after Docker asked it to stop. Now open requests get 2
  seconds to finish, then camera streams and anything else still open
  are closed.

### Behind the scenes

- **An older release can get a fix after the next is out.** It is built and checked
  on a branch of its own and never touches the `dev` or `edge` images.
- **Tests and adapter checks never open your own data folder.** Each one makes
  a temporary folder first, and stops if it has none.
- **Updates from Patchboard and from the host are compared before a release.** A
  check runs both on real containers and fails if settings, folders, networks or
  files come out different.
- **One cleanup looks after old builds.** Two weekly workflows with
  different rules removed old `edge-` and `dev-` images. The one that stays
  keeps the newest ten of each and only lists the rest. Removing them takes a
  person.
- **A release moves `latest` only when it is whole.** The full and slim
  images are built, then started on amd64 and arm64, before any tag people
  follow moves. A release that stops halfway can be run again.
- **Release notes link to their own version's docs.** The links on a release
  used to follow `main`, so a pre-release could point at a page that isn't
  there yet.
- **Edge and dev images wait for their checks.** Each is built once every
  check has passed on its commit, and an older commit finishing late can't
  replace a newer one.
- **Adding an integration has a small example to copy.** CONTRIBUTING
  points at one app with a plain widget, says what no check covers, and
  takes new text in English only.
- **A demo starts in about a second.** It wrote its day of sample history
  one minute at a time, which took ten seconds or more on some disks. Now it
  is one write.
- **CI starts the images it builds.** It asks each for its icons, fonts,
  manifests and car drawings. A check asked for a page that isn't there now
  fails instead of passing.
- **Forgetting a step in a new integration fails a check.** The
  typecheck and a test now catch a missing factory, widget case, gallery
  section, demo data, label or variable, and name the file to open.
- **A test fetches every built-in car drawing,** so moving the route that
  serves them can't leave the Car widget without its picture.
- **Settings has a browser check.** `npm run test:settings` walks its
  links and Back, and fails each section's request three ways to see it
  say so.
- **Every route's guards are checked.** A test reads the server's routes in
  order and asks each what it answers signed out, from a household device,
  in read-only mode and without the action header, and checks the guards
  against other sites.
- **Settings is split into a file per section.** The page keeps its tabs
  and links. The files are in web/views/settings.
- **The server is split into route modules.** index.ts starts Patchboard and
  lists the routes in order; the routes are in server/routes.
- **A guide to how Patchboard is built.** docs/ARCHITECTURE.md covers
  startup, routes, state, tests and adding things; CONTRIBUTING has the
  current steps for a new widget.

### Community contributions

Welcome to our newest contributor.

- [@dhyabi2](https://github.com/dhyabi2) made their first contribution in
  [#48](https://github.com/sourpatchdad/patchboard/pull/48), fixing the Nano
  (XNO) price in Markets. Their fix prompted us to add the top 100 coins.

Thanks for helping make Patchboard better.

## 1.35.0 (2026-12-21)

Audiobook requests join Seerr's in the Requests widget, and a second
ReadMeABook token lets you approve them there. A Leaving soon widget
shows what Maintainerr deletes next, and hold buttons no longer jump
when tapped.

### New

- **A Leaving soon widget shows what Maintainerr deletes next.** Titles go
  soonest first with their collection and day, days before Needs attention
  speaks up.
- **Approve audiobooks in the Requests widget.** Save a second ReadMeABook token that
  can approve requests, and waiting audiobooks get Approve, as Seerr's
  requests do. Decline opens ReadMeABook, since no token can decline.

### Better

- **Setup closes itself once it connects.** After Save shows the check,
  the form folds away and the row reads On, with what Patchboard found
  kept under it until you leave the page. Typing in it first keeps it
  open.
- **Changes lists what Autobrr grabbed.** Releases it sent to a client
  in the last 48 hours sit beside container events, by title. The newest
  two show, then a count, which moves to the header when Fit cuts the
  list short.
- **Audiobook requests show in the Requests widget.** ReadMeABook's
  waiting and downloading requests sit under Seerr's, with their own
  waiting count and an Open ReadMeABook link, and the widget works with
  ReadMeABook alone.
- **Right now names downloads by title.** "The.Bear.S04E04.1080p.WEB"
  reads "The Bear S04E04" with a quiet 1080p, as on Downloads. The full
  name shows on hover.
- **Hold buttons keep their word.** A short tap shows what holding does
  in a small note beside the button, kept on screen and clear of the
  tab bar, so rows no longer jump. Escape closes it.
- **A focused item scrolls clear of the top bar.** Tabbing upward no
  longer leaves focus hidden under it.
- **Connections on a phone drop the green dot.** A row that is on says
  On; only a row in trouble takes a color.

### Fixed

- **E-ink shows the check after a save.** It stayed blank there,
  because e-ink stops the animation that draws it.

### Behind the scenes

- **Four code scanning warnings are cleared.** The demo writes its
  marker file in one step, and the site check compares whole addresses.

## 1.34.0 (2026-12-18)

Four more apps join the board: Linkding, Maintainerr, Autobrr and
ReadMeABook, which makes 85. Syncthing devices that sync less often stop
raising false alarms, and these notes now read in a minute.

### New

- **Linkding.** Jump to finds your bookmarks by title, address, description
  or tag, and a Bookmarks widget shows the latest or one tag's.
- **Maintainerr.** See what it deletes next and save it in time: its tile
  counts what leaves this week, and Needs attention names a collection due
  in 3 days. [Setup](https://github.com/sourpatchdad/patchboard/blob/main/docs/INTEGRATIONS.md#maintainerr).
- **Autobrr.** Patchboard tells you when an IRC network drops or a
  feed stops reading, since Autobrr then grabs nothing.
  [Setup](https://github.com/sourpatchdad/patchboard/blob/main/docs/INTEGRATIONS.md#autobrr)
- **ReadMeABook.** Its tile and page show audiobook requests waiting,
  downloading and failed, and a failure from the last week shows in Needs
  attention. [Setup](https://github.com/sourpatchdad/patchboard/blob/main/docs/INTEGRATIONS.md#readmeabook)
- **Patchboard is in the TrueNAS app catalog.** Install it from the
  community train; the [TrueNAS page](https://patchboard.run/integrations/truenas)
  starts there now.

### Better

- **Syncthing devices can sync on their own schedule.** Set how many
  days each device may go quiet before it warns, in Settings, Alerts,
  Sync. Thanks to [@leberblock](https://github.com/leberblock) for the idea
  ([#33](https://github.com/sourpatchdad/patchboard/issues/33)).
  [More](https://github.com/sourpatchdad/patchboard/blob/main/docs/CONFIGURATION.md)
- **What's new reads in a minute.** Each release opens with a sentence,
  then short lines grouped under New, Better and Fixed.
- **Unread counts sit in a small gray pill.** On a phone it sits beside
  the icon and stops at 99+, so a big count no longer covers the icon.
- **Stacks shows a database by its engine.** Postgres, Redis, MariaDB and
  the rest get their own icon, and a helper like immich-machine-learning
  borrows its app's.

### Fixed

- **Stacks stopped guessing icons from a name's first word.** A container
  called finance-api no longer wears the icon of an unrelated app called
  Finance.

### Behind the scenes

- **Hono 5.** The server moves up from 4.13.23.
- **A livelier demo.** Trakt shows have posters, and Immich is the stopped
  app, with a runbook on its page that brings it back.
- **Screenshots of Update all part way through.** `npm run screenshots --
  --update-run` takes them, wide and on a phone.

## 1.33.0 (2026-12-15)

This release puts an old tablet back to work. Wall boards, and every page a
household device can show, now fit small tablets and upright ones at every
text size. It was tested on a 10th-generation Fire HD 8 running Fire OS
7.3.3.1 with Fully Kiosk Browser. [Wall display](https://patchboard.run/wall-display)
covers setting one up.

![The clock and weather wall board on a tablet](https://raw.githubusercontent.com/sourpatchdad/patchboard/v1.33.0/docs/screenshots/wall-clock.webp)

- **Wall boards fit small tablets at every text size.** A wall board too
  tall for its screen now gives way a step at a time, each only while it
  still runs past the bottom: less room between and inside the cards, a Home
  Assistant tile's state beside its name instead of under it, shorter lists,
  a download client's rows folded into its heading, on an upright tablet
  Right now's services and the download clients two to a row, and last,
  smaller posters. The text stays the size the device asked for. Every
  count, control and warning stays on screen, and the status line names
  only the most serious alerts and counts the rest.
- **Wall boards fit an upright tablet.** Fit now runs on a wall board with a
  single column, as an upright tablet shows it, and on a phone showing a
  wall board. There the Weather card lets its hourly row go first, and its
  days stay.
- **Server fits a wall tablet.** A household device on a short screen on its
  side, like a Fire HD 8, now shows Server in three columns with no top bar,
  and the page fits without scrolling. Its machines sit in the strip along the
  foot of the screen, left of the page dots, and keep their full height for a
  finger. Busiest containers shows names a household device can't open as
  plain words, so its rows are text height and nothing looks tappable that
  isn't. On Home, Server, Monitor and Weather the page dots sit on a band of
  their own, and the page ends above it.
- **Wall cameras keep their pictures on screen.** The Cameras card counted
  the gaps between its pictures as smaller than they are, so four rows ran
  past the bottom of an upright tablet. Pictures also stay down to 160
  pixels wide before the list of today's events gives up its room, where
  they gave way at 200.
- **Wall cameras and posters make room on a short screen.** On a wall board
  with little room left at the bottom, the Cameras card gave its pictures
  too little height and pushed the list of recent events below the screen.
  It now hides that list when the pictures would otherwise be too small to
  read. The Recently added shelf drops its captions and draws its posters
  smaller before it pushes anything off the screen. The captions stay for
  screen readers.
- **Wall cameras use the room under a short last row.** Five cameras on a
  tablet on its side sat three over two at the same size, with a band of
  empty card below them. When the last row holds two or more pictures and
  there is room under it, those pictures now widen to the edges of the
  card. The pictures above them keep their size.
- **A wall poster shelf no longer widens the page.** When the Recently added
  shelf dropped its captions to fit, the captions of posters past the edge
  of the shelf made the whole page scroll sideways.
- **Sun and moon fits on any wall tablet.** On a tablet hung upright, the
  moon drew over the sunrise and daylight times, and in German or Dutch the
  long labels ran into the times beside them. The times now line up under
  the longest label in any language, the card stacks the sun over the moon
  when it is tall and narrow, and a long moon caption wraps under the moon.
- **The weather chart keeps its temperatures clear of sunrise and sunset.**
  On the full-screen weather display, a temperature written above the line
  could run into the sunrise or sunset label over the chart, most often in
  a longer language or at the large text size. A temperature that would
  touch one is now written under the line at its own hour.
- **French forecasts write Maint. for the first hour.** Maintenant was wider
  than the first hour of a forecast and ran into the next one. Everywhere
  else still says Maintenant.
- **Four Home Assistant tiles keep an even grid.** A Home Assistant card
  with four tiles shows them four across, two by two or one above another,
  and no longer leaves one tile alone under a row of three.
- **Home holds still at every density.** At the compact or large density,
  a board near the height of the window could flicker without end: Fit
  shortened the lists so the page fit, the scrollbar went away, Fit took the
  wider page for new room and put the lists back, and the scrollbar
  returned. Fit now measures the board and the scrollbar in the same units,
  and lets a shift of under two pixels pass, so neither the scrollbar
  coming and going nor the header growing a fraction of a pixel counts as
  new room.
- **The header's other alerts stay on a small screen.** Opening "N more"
  on a small phone at the large text size, or on a phone on its side, made
  a panel that ran past the bottom of the screen and under the tab bar. It
  now ends above the tab bar and scrolls inside, so every alert can be
  reached.
- **Arrange buttons stay 44 pixels at the compact density.** On a touch
  screen the move and size buttons came out 40 pixels square, because the
  compact density shrinks the page to 90%.
- **A new app icon, drawn as clean vectors.** The P is the same shape,
  redrawn with crisp edges, given more room on its square and set in its
  middle. Android gets its own maskable icon with the mark drawn smaller, so
  a launcher that crops icons to a circle keeps all of it. The tab icon and
  favicon are redrawn to match.
- **Logs stay live when a container goes quiet.** A container's logs and the
  Monitor feed stopped following it after 8 seconds without a new line, and
  the page said "Couldn't read logs: aborted". Once Docker starts sending a
  log, Patchboard now keeps it open for as long as the page is.
- **Logs carry on after a restart.** The Logs page stopped at a container's
  restart, or at a dropped connection, and said "It stopped here" while the
  container ran on. It now picks the log up again from its last line, with
  no line twice, and says it stopped only when the container has.
- **The Monitor feed shows each problem once, and only from the last day.**
  When the feed followed a container again, after a restart or when a screen
  opened Monitor after a minute with none open, it added that container's
  last 40 lines again, and on a quiet container those could be weeks old. A
  screen that reconnected counted every line it already had as a repeat. The
  feed now adds only lines it hasn't seen, leaves out any older than a day,
  and keeps the newest by time.
- **An update mark stays until the update is applied.** A container's
  update mark cleared the moment Docker didn't list the container, which
  happens for a few seconds whenever compose recreates it, and for every
  container on another machine while that machine doesn't answer. A
  recreate from the same image, or a host offline for a minute, lost the
  mark for good, since Diun reports each new image once. The mark now
  clears when the container runs a different image, or after it has been
  gone a day.
- **Open Frigate can go to a different address.** Patchboard used
  FRIGATE_URL for both its own camera calls and the Open Frigate links, so
  a Frigate it reaches on a Docker network, such as http://frigate:5000,
  gave a link no browser could open. A new optional web address,
  FRIGATE_WEB_URL, set in Settings or the environment, is where the links
  go. Camera pictures and live views still come through FRIGATE_URL.
- **What's new shows earlier releases.** The sheet now carries the
  Patchboard mark beside its title, and under the newest notes it lists
  the releases before it, one line each with its date. Tap one to read its
  notes in place. GitHub still has every release, one link away. The
  version at the foot of Home opens it when there is news, and the version
  at the foot of Settings opens it any time.
- **The demo's label fits a phone.** On a phone the demo's header label
  reads Demo, so it no longer runs into the page title. Wider screens keep
  the version and Install, and screenshots of Patchboard leave it out.
- **Mute the Monitor feed.** A container that logs the same warning all day
  no longer fills the feed. Mute beside the feed opens what is in it now,
  by container, and quiets a whole container or one of its messages. Every
  screen showing the feed follows, the label says how many are muted, and
  the same sheet unmutes. Home and alerts still show everything. Each Mute
  and Unmute is a full-height button, sized for a finger on a wall tablet.
- **Long JSON log lines keep their message.** The feed cuts each line to
  300 characters, and an app that logs long JSON (Audiobookshelf's Hardcover
  sync, for one) puts its message at the end, so the feed showed the raw
  start of the JSON. The message and error are now read before the cut.
- **Updates can run the host's own Compose.** Patchboard runs the Compose
  bundled in its image. When the host runs a different version, the two
  can compute a different hash for the same service, so each recreates
  containers the other started. Mount the host's docker compose binary
  read-only and set COMPOSE_BINARY to its path, and updates, rollbacks and
  Patchboard's own update run that one instead. Configuration has the lines.
  It has to be a static build, as Docker's own releases are. Patchboard tries
  the binary before it allows an update, so a glibc build, or a mount whose
  host path is wrong, stops with the reason before anything is pulled.
- **Patchboard checks the registries too.** Diun reports a new image once,
  and only for the images it watches. Every 6 hours Patchboard now asks each
  container's registry itself which image its tag points at, and marks the
  containers Diun didn't. It compares the image for your machine's
  processor, so a tag rebuilt only for another one isn't news. Diun's marks
  stay as they are. Docker Hub, GitHub's registry, lscr.io and any other
  registry work with no setup for a public image; for a private one, save
  its sign-in in Settings, Connections, Diun. Settings shows when it last
  looked and which containers it couldn't check, and UPDATE_CHECK_HOURS sets
  the pace or turns it off.
- **A demo starts over without restarting its container.** With
  DEMO_RESET_MINUTES set, Patchboard now stops its demo server on the
  schedule, empties the data folder and starts a fresh one, and pages open
  at the time reload on their own. The container stays up and healthy, so
  its restart count and its list of changes no longer fill with resets. The
  log names each scheduled reset, and a demo server that stops on its own
  is logged as a failure and started again; three in ten minutes stop the
  container. The data folder is emptied only when the demo found it empty,
  and a server that is not a demo takes the demo's mark off its folder.

### Checks and tools

- **Every page a household device can show is checked.** `npm run
  test:household` opens Home, Server, Monitor, Weather and every wall board
  at the Fire HD 8's real screen, 961 by 601, and at 960 by 600, by touch and
  by mouse, in large text, German and Dutch, and Server with one, two and five
  machines with long names. It fails a page that slides sideways, runs under
  the page dots, or scrolls on Server, Monitor or a wall board below large
  text. CI runs it after the wall check.
- **Wall boards are checked on upright tablets.** `npm run test:wall` opens
  every wall layout at three landscape and three upright sizes, in English,
  German at the large text size and Dutch, and fails on words that collide
  or leave their card. Its server clock and forecasts stand still, so a run
  gives the same result every time.
- **Pages are checked for holding still.** `npm run test:steady` watches the
  main pages at eight screen sizes in every density with scrollbars
  showing, and Home at every height from 600 to 1380, and fails on a page
  that keeps moving.
- **The wall pictures agree with each other.** `npm run screenshots --
  --walls` takes the wall boards alone, from demos whose clock stands still
  at 4:18 PM and at 11:40 PM, so the clocks, the forecast and the dimming
  match from one picture to the next. It adds the Monitor page and Settings,
  Devices with the tablet on, and the house wall shows six Home Assistant
  tiles.

## 1.32.1 (2026-12-13)

- **The demo says which version it runs.** Its label in the header reads
  Demo 1.32.1 · Install and goes to the install steps on patchboard.run,
  so you can tell at a glance whether the hosted demo is current.
- **Storage history stays with one pool.** Patchboard keeps storage history
  for one pool, but every pool on the Server page showed it, and adding a
  bigger pool, or TrueNAS missing a poll, could join two pools' numbers into
  one line. The history now remembers which pool it follows and stays with
  it while that pool exists. If the pool goes away, the history starts over
  on the next one. The growth line and forecast show only under that pool,
  on the Server page and in Monitor.

## 1.32.0 (2026-12-13)

- **A household device sees only what is pinned.** It could list every
  Home Assistant entity in the house, including locks, alarms and who is
  home, through the route the widget settings use. The server now refuses
  that route to a household device. Reported privately as
  GHSA-whrj-4hjf-7p2c.
- **Arrange in six more languages.** The arrange bar, More, each card's
  controls and New board now follow the language set in Settings, Look.
  So do the layouts under Start over.
- **A link for each integration.** Every row in docs/INTEGRATIONS.md has
  its own anchor, so a link can point at one integration.
- **Search engines leave Patchboard out.** Every page asks them not to
  index it, so a dashboard on the internet, or the hosted demo, stays out of
  search results.

## 1.31.0 (2026-12-12)

- **Arranging is easier to take back.** Removing a card while arranging
  shows Undo in the bar. A card pinned to a column has up and down arrows,
  which is how it moves. Reset to defaults in Settings, Look is a press
  and hold. On a phone the board's foot says that holding a card
  starts arranging, and More in the arrange bar shows every control.
  More groups its controls: layout, then colors, then starting over. In a
  widget's settings a phone says that Width and Column apply on wide
  screens.
- **Small fixes to errors.** When the server does not answer, the page
  asks again every few seconds and has a Reload button. An alert
  threshold outside its range, or a warning at or above its alarm, says
  so at the field and Save waits for a number that fits. Save stays in
  view while numbers are unsaved, and they survive a look at another tab.
- **Smaller things.** Escape leaves Arrange when nothing has changed.
  The page tells the browser which language it is in, so a screen reader
  pronounces it right. Jump to finds Settings, Alerts by "threshold".
  On a phone the undo line after a removal has its own row.
- **The demo links to the install steps.** In demo mode the Demo data
  label in the top bar opens patchboard.run.
- **Connections shows what is on.** Each group lists the connections you
  use and folds the rest behind one line, as phones already did. A
  connection Patchboard can't reach leads its group.
- **Start a stopped container from Home.** A container that is not
  running has Start beside its line in Needs attention, so the fix is one
  click. One that keeps restarting still opens its logs.
- **Trouble stays on the board.** The Needs attention card has a tinted
  outline while something is wrong and shows every critical problem, not
  only the first three. A shortened Changes list keeps the stops nobody
  has explained and has a link to Logs. On a phone each problem line is a
  full-height tap target.
- **Fit the window keeps the playback bars.** On a full board, Right now
  used to fold to a line of titles before any other list lost a row. Now
  its download rows fold first, since each client's heading has the count
  and the speed, and the streams keep who is watching and how far in until
  the other lists have no rows to spare.
- **Patchboard has a site.** [patchboard.run](https://patchboard.run) shows
  what the app does and lists every integration. The repository has a
  Sponsor button.
- **Overseerr or Jellyseerr is now Seerr.** The two projects merged, so
  Settings, the Requests page and the docs use the one name. Nothing
  changes in your setup: `OVERSEERR_URL` and `OVERSEERR_KEY` stay, and
  Overseerr and Jellyseerr still work.
- **A redrawn mark.** The P keeps its shape, with one stroke weight all the
  way round, a narrower blue stem, and a slanted fold where the stem meets
  the bowl. Home screen icons and the tab icon are redrawn from it, with
  the P placed where its weight is so it looks centered on its tile. An
  installed app or a saved bookmark may show the old one until the device
  refreshes it. On an iPhone, remove the home screen icon and add it again.
- **Update all tells you when it is done.** With a notification channel set
  up, the end of a run sends one message: how many updated, which were
  already newest, anything that failed and why, and how long it took. With
  alerts set to critical only, it is sent only when something failed.

## 1.30.0 (2026-12-11)

- **Empty lists say so the same way.** Devices with none set up and Media
  with nothing added yet use the plain sentence every other empty list
  uses; Devices loses its dashed box.
- **A status that changes fades in.** During Update all, a row's status and
  the card's line fade over a moment when they change. With motion turned
  off they change at once.
- **One bar everywhere.** Storage, memory, playback and download bars are
  the same 4px rounded track as Update all's. They were 3, 6 and 8px.
- **Alerts on a wide screen.** Where alerts go and Weekly summary share a
  row, on the same columns as the limits under them, and each channel's
  description shows in full. Activity stops at a readable width, so the
  time stays near what happened.
- **Update all counts only what will run.** After "Stop after this one" the
  title reads "Updating 3 of 3", not "3 of 5".
- **Update on a Stacks row is a quiet word.** A column of solid buttons
  stood out from the rows and competed with Update all, which is now the
  page's one solid button. In a run, only the container being updated is
  bright; those waiting or already newest step back.
- **A finished Update all says what happened at a glance.** A container that
  was checked and already ran the newest image gets a gray segment, not the
  blue of one that was updated. A run of a minute or more shows its seconds
  ("in 1 m 38 s"), and with no updates left the filter reads "Showing the
  last update run".
- **A busy button keeps its width.** Save, Test connection, Sign in and the
  rest show a small ring and the working word in the space the label had, so
  nothing beside them moves when they start or finish.
- **A page opened cold shows where things will be.** Stacks, Server, Apps,
  Library, Media, Requests and Ad blocking show their title and a few quiet
  rows while the first data arrives, in place of a blank page. A quick load
  shows nothing extra.
- **Figures hold still.** Every number is set in fixed-width digits, so one
  that changes never nudges the text beside it.
- **Rows answer a finger.** On a touch screen a row that opens something
  takes the raised tone while pressed, as it does under a pointer.
- **Settings holds together on a wide screen.** Look no longer spreads six
  thin columns across a large monitor with two sections stranded below. It
  stops at a readable width, and the smaller sections sit in three groups:
  how it looks (Type, Density, Service icons, App icon), Phone tabs, and
  Language and region with Keyboard and Carry these settings. The language
  and region selects share their edges. Connections still uses the full width.
- **Update all.** With image updates showing on Stacks, hold Update all and
  every waiting container updates in turn, on a phone or a wide screen. One
  card says where the run is, with a segment of track per container; each row
  says whether it is waiting, updating or done; and a pill in the top bar
  follows the run to any page. "Stop after this one" lets the current update
  finish and leaves the rest as they were. The server keeps the run, so a
  reload or a second device picks it up where it is. Patchboard itself goes
  last, and containers held back or not updatable from here are left out
  and named.
- **A rollback holds the line.** When an update came back unhealthy and
  rolled itself back, the next queued update could start before the rollback
  had finished. It now waits.
- **The check that draws itself draws again.** A later animation of the same
  name had replaced it, so the check after a saved setting simply appeared.
- **Library rows are quieter on a wide screen.** Monitored, Search, Test and
  Turn off are plain words that take the accent on hover, as on a phone and
  on Downloads, in place of a boxed button on every row.
- **Connections say less.** A connection saved in Patchboard no longer says
  "Set up here" on its row; that is the usual case. One that comes from the
  environment still says so.
- **The Apps legend explains only the marks on the page.** With nothing down
  there is no line about "down", and with no marks at all there is no legend.
- **A finished download shows its size once.** The amount downloaded sat
  beside the size and said the same thing; it now shows only while the
  download is under way.
- **Notes in the header carry no light.** A line such as "5 containers have
  image updates" had an unlit light beside it that read as a smudge. When
  every line is a note they sit flush with the text around them; beside a
  real problem the space stays so titles line up.
- **Reading on a phone: the first story sits in the list.** The gap under it
  matches the gap between any two stories, and the date no longer ends in a
  stray period.
- **The layout check runs against an install with sign-in off.** It used to
  stop at a sign-in that was not there.
- **The layout check no longer fails on a frame nobody saw.** A live update
  landing between a drawn frame and the measurement could show one card over
  the next for an instant. A problem is now reported only when it is still
  there a frame later.
- **A held finger no longer highlights text.** On a touch screen nothing is
  selectable except what is worth copying: fields, logs, code, release notes
  and error text. The installed app also drops the link preview under a
  hold. A mouse selects anything, as before.
- **Six phone tabs show icons alone.** With five pages and More in the tab
  bar, the labels step aside so no word has to shrink or clip. Five or fewer
  keep their labels.
- **One typeface, for names too.** Container, stack, disk and host names
  read in the text face like any other name. Monospace is left for what gets
  copied or typed exactly: logs, code, images, paths, and addresses or keys
  in a field.
- **App tiles say less.** A healthy tile shows its live number, or how long
  it has been up. Response time shows only when an app takes a second or
  more to answer, and stays on hover otherwise. The legend keeps only its
  marks.
- **Downloads reads like a list of things, not release names.** A row shows
  "The Bear S04E04" with its picture size beside it. The full release name
  and the ratio open with the row's details.
- **Devices and Phone tabs explain less.** Notes that restated their labels
  are gone, and the ones that matter show only when they apply: what a
  device can do before the first one exists, and what an empty page list
  means when it is empty.
- **The tab icon lost its tile.** In a browser's tab and bookmarks bar the P
  now sits on the bar itself, in dark ink on a light browser and light ink on
  a dark one, redrawn so its edges stay sharp at bookmark size. The trouble
  dot moved under the bowl so it no longer covers the letter. Home screen
  icons keep their tile. A saved bookmark may show the old icon until the
  browser refreshes it.
- **Reading is a compact list on a phone.** Every story is a row: source,
  age, headline and a small picture. The lead is the first row, not a picture
  that fills the screen, and summaries are left to the article. A topic shows
  five rows, and when there is only one topic the page lists it whole.
- **A phone keeps its own Server sections.** Customize on a narrow screen
  starts from the wide arrangement and saves apart from it, so hiding or
  moving a section on the phone never changes the desktop, or the reverse.
  Match the wide layout goes back to following it.
- **A phone keeps its own Apps order.** Edit apps on a phone arranges the
  groups and the apps in each for that screen size only, on the Apps page
  and in Home's app tiles and icon row. Which group an app is in, what is
  hidden and what things are called stay the same everywhere. A phone
  follows the wide order until you arrange it there, and Match the wide
  layout goes back to that.

## 1.29.0 (2026-12-10)

Every page was gone over for this one, phones first: fewer lines, quieter
controls, and an e-ink look drawn for paper.

- **A phone feels like a phone.** The tab bar shows each icon over its
  label, with a pill behind the current one. Scroll past a page's title
  and it moves into the top bar. Page titles and headings are a step
  smaller, Home's lists stop at five rows (a limit you set yourself still
  wins), and Server splits into Storage, Backups and Machine parts that
  stay under the bar as you scroll.
- **Phone: pick your tabs.** Settings, Look, Phone tabs: two to five pages
  for the bar along the bottom, in a list you drag by its grip; the rest
  sit under More. The More sheet has a grab handle and its pages as two
  columns of tiles. Media, Downloads, Library, Requests, Logs and Ad
  blocking have tab icons of their own.
- **Phone: one control for a choice.** Sorts, filters, a page's views and
  Settings tabs are one track with the chosen one raised out of it, and
  the raised pill slides to the option you pick. Two or three views share
  the track evenly. Tablets and desktops keep their buttons.
- **Phone: hold to arrange.** Hold a card on a board, or a tile on Apps,
  and the page goes into arranging, as a phone's home screen does. Hold a
  section's heading on Server or Stacks and Customize opens. Holding does
  not select the text under your finger.
- **A phone keeps its own board order.** Arranging a board on a phone used
  to rewrite the order that wider screens show. A phone now saves an order
  of its own, and a tablet or desktop keeps its layout as placed. Cards,
  their settings and what's hidden are still one board, and "Match the
  wide layout" under More drops the phone's order.
- **Phone Home.** The header card has no clock, since a phone shows the
  time itself: the date is a small line over the sky, the temperature,
  today's range and the next hours. The Server card is four readings over
  thin bars in plain ink, so the only color is a reading past its limit.
  A group of apps wraps instead of swiping sideways, so no icon is cut off.
- **Phone lists are rows.** A stack is one 44-pixel row that opens. A
  download is two lines; its row opens it and tapping the name again
  closes it. In Library, Monitored and Search are quiet words at the end
  of a row, and its views are one row that slides. Reading is a feed of
  rows under the lead story, in place of cards to swipe.
- **Settings on a phone.** A connection is one line: its name, On or Set
  up, and a mark that it opens. Each group lists what is on and folds the
  rest behind one line ("4 more to add: Emby, Kavita"). Where alerts go
  uses the same rows, Activity is one line an entry, and every theme
  shows at once, four across.
- **E-ink is its own design, drawn for paper.** With E-ink on, the whole
  app reads as a printed page instead of the usual look with the color
  taken out. Headings, the clock and the big figures are set in a serif.
  The sky gets fine line icons, a day's temperature range is a hairline
  with the range in solid ink, charts are a thin line over a light fill,
  and Upcoming is a planner page with today's date in an inked circle.
  App icons are ink everywhere, trouble is a square or a ring instead of
  a colored dot, and paper stays light whatever the device prefers.
- **One typeface, with monospace kept for machine names.** Times, counts,
  labels and figures share the text face, with figures that still line up
  in columns. Monospace is left for what a machine named: containers,
  images, hosts, paths, logs and keys.
- **Graphite leans a hair warm.** The default theme lost its faint blue
  cast in dark and in light: the same lightness, tinted barely toward
  warm. The accent and the status colors are unchanged.
- **Time and weather, redone.** On a wide screen the header's third card
  puts the time and the temperature on its top line, the date and the sky
  under them, and today's low and high around a bar with a dot for now. A
  weather alert takes one amber line, and the whole card opens Weather.
- **Weather: the day as one line.** The next 24 hours are a single
  temperature curve that fits the page, with rain under it as bars only
  on a day that has some. A day's range is plain ink instead of blue
  fading to orange, which read as a warning on every mild day.
- **Home, This week: the day leads its row.** "Today", "Wed", "Thu" stand
  at the left of each day's first release instead of taking a line of
  their own. A release is its title over its episode with the time at the
  far end.
- **Wall boards own the screen.** On a computer or TV the navigation and
  the board's links step out of sight on a wall board and slide back on a
  mouse move, a tap or a key. A fitted wall board reaches the bottom of
  the screen: the lowest card in each column grows to meet it, cameras
  take the grid that makes each picture largest, and Sun and moon,
  Countdown, Markets and the Weather display fill the room they are
  given. Boards fit smaller screens too: Weather over Cameras fits 720p,
  four cards fit an 800 by 480 panel, and a board that still can't fit
  keeps its lists short instead of letting them run.
- **Tablets.** A board arranged in three columns and shown in two puts
  each card in the shorter column. With icons only, each app group on
  Home is a row with its name on the left. An upright tablet uses the
  phone's Storage, Backups and Machine parts on Server, and Downloads'
  filter shares the tabs' row.
- **Lists keep their color for trouble.** On Downloads, Library, Requests,
  Media and Ad blocking, the actions repeated on every row (Details,
  Pause, Remove, Decline, Stop) rest in quiet ink and take their color
  when you point at, focus or hold them, so a failed download is the only
  red on the page. A download's ratio is plain text, and a blocked
  query's reason is no longer warning orange.
- **Long lists stay pages.** Downloads and Ad blocking show 30 at a time
  with Show more. On Downloads the tracker and Remove and delete files
  moved into Details, so a row is name, progress, size and its actions.
- **Readable widths on a wide screen.** Library, Downloads, Media and
  Requests stop at 960 pixels, so a row's buttons sit beside its title.
- **Media: "On the servers".** Media's second view was "Libraries", one
  word away from the Library page. It is one card per server now: a
  library is one row that opens, with Scan as quiet text at its end.
- **Library: tighter show and film rows.** Whether a show is airing or
  ended sits beside its name and year.
- **Upcoming's calendar fills the window.** Two weeks take the whole
  height, so more releases show without "1 more", and today is its date
  in a filled circle.
- **Settings, Look.** App icon is one row of the icons themselves, Type is
  five tiles each set in the face it picks, and Theme and Accent lost
  their notes. "Show the name in the top bar on this browser" hides the
  name; a phone's bar then names the board. The version left the board's
  foot unless there is an update; it is in Help and under More.
- **Small motion, where it says something.** A page that is slow to load
  draws a small outline with one stroke running round it. "Search
  started" and the other confirmations open with a check that draws
  itself. A row you drag lifts with a shadow under it, and a wrong
  password shakes the sign-in field once. Paper and reduced motion keep
  all of it still.
- **A page that breaks says so calmly.** The error page has a smaller
  title, Reload and a way Home; the raw message is folded under "What
  broke".
- **Self-signed certificates are trusted on first use, and only that one.**
  The reachability check on a private or Tailscale address no longer
  accepts any certificate. The first time an app shows a self-signed one,
  Patchboard reads it once and remembers it; every check after that is a
  fully verified connection that trusts that certificate and no other. If
  a different one turns up, the app raises "certificate changed" at once,
  and its page offers Trust the new certificate (a hold) for when you
  replaced it yourself. A check link with a user name or password in it
  never takes this path.
- **Smaller things.** In the Server card and on Server, a unit (GB, %, d,
  h) is smaller and quieter than its figure. Books shows how far into a
  book you are. The car's drawings are redrawn sharper, with whole tires.
  The chosen tab in a long row scrolls into view. The browser tab names
  the page you are on. Everything that opens in place has the same
  chevron. Requests' tab count follows the list under it.
- **Fixed:**
  - Every card flashed an amber light for a moment as the page loaded.
  - Cards lay over one another for a frame while Home loaded.
  - A board set to Fit could come up scrolling, or with a list cut short,
    on a slow first load.
  - Settings, Alerts could come up blank.
  - An icon you picked for an app you added did not stick.
  - Server said "Collecting history" for a few seconds while the history
    was only loading.
  - In the Large and Compact densities, a day on Upcoming cut its list in
    the wrong place.
  - In the compact look, "more" on a phone's status line and "What's new"
    on an app's page could not be tapped.
  - A wall board with Cameras under other cards stopped well short of the
    bottom of a TV, and a filled Sun and moon or Countdown could spill
    over its card in a small or narrow room.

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
  branch and against its public demo. Thanks to
  [@NikKurkov](https://github.com/NikKurkov), who maintains SiteWatcher, for
  asking ([#24](https://github.com/sourpatchdad/patchboard/issues/24)).

## 1.27.0 (2026-12-06)

- **SSDs get their own temperature limits.** Settings, Alerts, Drives now
  has a second pair for SSD and NVMe drives (65 and 75 °C to start), so a
  warm cache drive no longer lands in Needs attention under limits meant for
  hard drives. TrueNAS, Unraid and Synology report which drives are SSDs;
  on QNAP, "SSD" or "NVMe" in the model name decides. A drive of unknown
  kind keeps the hard drive limits. Unraid needs API 4.8 or later to tell
  them apart. Thanks to [@leberblock](https://github.com/leberblock) for the
  idea ([#25](https://github.com/sourpatchdad/patchboard/issues/25)).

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

The first two came from [@fir3drag0n](https://github.com/fir3drag0n)'s
[fork](https://github.com/fir3drag0n/patchboard), written again here.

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
  Thanks to [@leberblock](https://github.com/leberblock) for the
  report ([#21](https://github.com/sourpatchdad/patchboard/issues/21)).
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
[@fir3drag0n](https://github.com/fir3drag0n)'s
[fork](https://github.com/fir3drag0n/patchboard). Thank you.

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
  keeps it. Asked for by [@smoofus](https://github.com/smoofus) in
  [#16](https://github.com/sourpatchdad/patchboard/issues/16).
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
    of under it, and a low-tire alert reads "The car's tires are low"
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
