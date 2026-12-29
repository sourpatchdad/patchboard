# Upgrading to 2.0

2.0 is the same app with a new look and a new way to arrange it. Your boards,
apps, connections, devices and history come along, and the addresses and
environment variables stay the same. It updates like any other version, from
1.35.0 or later.

## Before you update

Make a backup, because going back needs one from before.

- **On 1.38 or later:** Settings, Connections, Backup makes a full backup in
  one file. Keep its passphrase somewhere other than the server.
- **On 1.37 or earlier:** stop Patchboard and
  [copy the data folder](BACKUP.md#copying-the-data-folder).

Note the version you run now. It is at the bottom left of Home.

## Update

```sh
docker compose pull patchboard
docker compose up -d patchboard
```

With an exact version in the Compose file, change it to `2.0.0` first. The tag
`1` stays on the last 1.x release and never moves to 2.0. `latest` does.

On TrueNAS and Unraid, update from the app's own page.

To wait, set the tag to `1`. The last 1.x release gets security fixes, and
fixes for anything that loses data, for six months after 2.0.0.

## What you will notice

- **Boards keep their layout.** Cards stay in their columns, and phones keep
  their own order. Spacing is more even, so a card can be a little taller or
  shorter than it was.
- **Arrange and Add widget are beside the board tabs,** with Edit header and New
  board in the menu after them. With a mouse, take a
  card by the handle at its top edge. On a phone, hold it.
- **A widget's settings open beside its card,** and the card changes as you do.
- **Home's header is one line.** What needs you, the server, the time and the
  weather. Edit header still hides the parts you don't want on this browser.
- **Settings is one list.** Links and bookmarks to the old tabs open the
  section they meant.
- **A stopped container's page starts with what happened.** The exit code and
  the last log lines come before your runbook.

## Going back

Follow [Going back a version](BACKUP.md#going-back-a-version). It puts the
backup in place and names the old version in the Compose file.

An older version also starts on data 2.0 has used, with these limits:

- **1.37 is the oldest version to go back to without a backup.** It shows a
  widget it doesn't know as a plain card and keeps its settings.
- **1.36 and earlier can't read a board with a new widget,** such as Pictures or
  Backups. Home shows the default board instead, and any other board is missing
  from the tabs. Both come back when you update, as long as you save no board
  in between.
- **Trakt** has to be connected again on 1.35.0.
- **An upright tablet's own arrangement** is dropped when a board is saved on
  1.36 or earlier.
- **Saved versions** of a board stay in the data folder and are back after you
  update again.

2.0 also writes `boards-before-2.0.json` to the data folder before it first
changes a board. It holds your boards, apps, notes and thresholds as they were.
Any version can restore it in Settings, Connections, Backup.
