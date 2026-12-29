# Backing up and recovering Patchboard

There are two ways to back up everything. A **full backup** is one file you
make in Settings while Patchboard runs, and restore there on this server or a
new one. A **copy of the data folder** is for people who already back up
folders, and for getting back when Patchboard won't start. The setup file in
Settings is something else, and smaller.

## A full backup from Settings

Settings, Connections, Backup, **Make a backup**. Sign-in has to be on, and
with a password Patchboard asks for it once more. Choose a passphrase of 10
characters or more. The file comes down as
`patchboard-backup-2026-12-28-2114.patchboard`.

**What the file holds.** Boards and tablet and phone layouts, apps, notes,
connections with their keys, saved secrets, sign-in and its password's hash,
where alerts go, household devices, API keys, uploaded icons, the server's own
icon, your pictures for the Pictures widget, and all history. The key that opens the saved keys goes along, so the
file works on any server. That is also why it is dangerous: whoever has the
file and its passphrase can use your apps as you do.

**The passphrase.** The file is encrypted with it (AES-256-GCM, with a key
made by scrypt). Patchboard doesn't keep it. If you lose it, nobody can open
the backup, and there is no way around that. Keep it in a password manager,
apart from the file.

**What isn't in it:**

- Anything set in the environment. The page names those integrations. Keep
  the Compose file, and any env file it reads, with the backup.
- `services.yaml`, if you mount one.
- Who is signed in. Everyone signs in again after a restore.
- The folder of downloaded icons. Patchboard downloads them again.

### Restoring one

Settings, Connections, Backup, **Restore a backup**. On a new install, the
first sheet takes the file too.

1. Choose the file and type its passphrase. Patchboard unpacks it beside the
   live data and checks all of it. Nothing has changed yet.
2. Read what it brings: boards, apps, connections and history, which password
   will be asked for, and which household devices and API keys work again that
   don't now.
3. Hold **Restore this backup**. Patchboard puts it in place, restarts and
   opens again. That takes the restart policy the example Compose files
   have (`restart: unless-stopped`). With `restart: no`, start the container
   yourself and the restore finishes then.

A file that is damaged, cut short, from a newer Patchboard or not a backup is
refused, and nothing changes. Patchboard checks the files again as it
restarts, before it moves any. If they were damaged in between, it leaves
everything as it is. If it doesn't start on what was restored, the next start
puts back everything that was there. The page says so each time.

What was there before stays in the data folder, as `before-restore-` and a
code. Settings, Connections, Backup can go back to it or delete it. If sign-in was off
then, going back turns it off, and the page says so first. It holds keys like
the rest of the folder does. Only the newest one is kept.

- **Sign-in.** The backup's own password is asked for afterward. If the
  backup has none and this server does, this server's stays. A sign-in set in
  the environment wins, as always.
- **`PATCHBOARD_SECRET_KEY`.** If this server uses it, the restored keys are
  encrypted with it. Its value is never put in a backup.
- **A reverse proxy** can refuse a large file. Open Patchboard by its own
  address and restore from there.
- **Restore only your own.** Whoever made a backup chose everything in it,
  the password included.

A backup restores on the version that made it, or a newer one.

## The setup file is not a backup

Settings, Connections, Backup downloads a setup file: a portable copy of
how Patchboard is arranged, for moving that arrangement to another server
or keeping a copy of it. It is not a way back from a lost disk.

| | Setup file | Full backup, or the data folder |
|---|---|---|
| Boards and their widgets, with their phone and tablet layouts | Yes | Yes |
| Apps: groups, order, hidden apps, icons by name, live numbers | Yes | Yes |
| What each page shows, and the menu's order | Yes | Yes |
| Notes widgets' text | Yes | Yes |
| Alert thresholds set in Settings | Yes | Yes, encrypted |
| The server's name | Yes | Yes |
| Connections: addresses and keys for each app | No | Yes, encrypted |
| Saved secrets, and keys typed into API numbers widgets | No, only `${secret:NAME}` references | Yes, encrypted |
| Uploaded app icons and the server's own icon | No, only references | Yes |
| Your pictures | No, only which ones a widget shows | Yes |
| Sign-in set in Settings, its password and webhook token | No | Yes, encrypted |
| Where alerts go: Discord, email, ntfy and the rest | No | Yes, encrypted |
| Trakt's sign-in | No | Yes, encrypted |
| API keys and household devices | No | Yes |
| Look settings shared by every device | No | Yes |
| History: charts, uptime, updates, the activity log | No | Yes |
| Chores, muted feeds, held updates, ignored alerts | No | Yes |

Restoring a setup file shows what it brings before anything changes, and
names what this server lacks: saved secrets its widgets use and icons
uploaded to the other server. It also counts widgets and boards from a newer
Patchboard, which are kept, and names any part of the file this version
doesn't know, which is left out. Anything set in the environment (the
Compose file, an env file) is in neither; it stays wherever you keep the
Compose file.

## What a copy of the data folder needs

Everything Patchboard keeps lives in one folder: `./data` next to the
standard Compose file, or the `patchboard-data` volume in the hardened
one. Inside it:

| File | What it is | If it's missing |
|---|---|---|
| `patchboard.db`, with `patchboard.db-wal` and `patchboard.db-shm` when they are there, running or stopped | Everything listed above, as [one database](#one-database-up-to-three-files) | Patchboard starts new, with the first-run sheet, and without the sign-in set in Settings |
| `secret.key` | The key that encrypts connections, secrets, sign-in and Trakt's sign-in | See [Without the key](#without-the-key) |
| `icons/` | App icons you uploaded | Those apps show a letter |
| `app-icon/` | The server's own icon | The Patchboard icon shows |
| `pictures/` | The pictures you added for the Pictures widget | The widget says there are none |
| `boards-before-2.0.json` | Your boards, apps and notes as they were before 2.0 | Nothing; it is there in case you go back |
| `icon-cache/` | Icons downloaded from the icon sites | Nothing; Patchboard downloads them again |
| `restore/` | Work in progress and the result of the last restore | Nothing |
| `before-restore-…/` | What the last restore replaced | You can't go back to it |

Outside it, keep with your backup:

- the Compose file, and any env file it reads (keys, `PATCHBOARD_PASSWORD`,
  `PATCHBOARD_SECRET_KEY` if you set one: keep `secret.key` too until
  every saved value has moved to the variable, as
  [Changing the key](#changing-the-key) describes);
- `services.yaml`, if you mount one;
- your reverse proxy's settings, if one signs people in.

The folders Patchboard only reads, such as your pool, logs and docs
mounts, are your own data; back them up the way you already do.

### One database, up to three files

SQLite saves each change to `patchboard.db-wal` first and moves it into
`patchboard.db` later. Patchboard can stop cleanly before that move, so
`patchboard.db-wal` can still be there afterward. It then holds the newest
saved changes. On a new or quiet install that can be everything: boards,
connections and sign-in, with `patchboard.db` close to empty.

So treat the files as one:

- **Back up the whole data folder,** with Patchboard stopped. If there is no
  `patchboard.db-wal` in it, everything is already in `patchboard.db`.
- **Never restore `patchboard.db` without the `patchboard.db-wal` saved
  with it.** Patchboard would start with older data, or as a new install with
  sign-in off.
- **Restore into an empty folder.** A `patchboard.db-wal` left from another
  copy damages the database it is put beside.

## Copying the data folder

**Stopped, the safe way.** With Patchboard stopped, nothing is half
written, so a copy of the whole data folder is complete. Copy every file in
it, `patchboard.db-wal` included when there is one:

```sh
docker compose stop patchboard
sudo tar -C ./data -czf patchboard-$(date +%Y-%m-%d-%H%M).tgz .
docker compose start patchboard
```

`sudo` reads files that belong to root, and `tar` keeps each file's owner,
which matters when you restore. It takes a few seconds; Patchboard is
back as soon as it starts.

**A named volume,** as in the hardened install, is copied by a throwaway
container. Compose puts the folder's name in front of the volume's, so
check it with `docker volume ls` first; in a folder called `patchboard` it
is `patchboard_patchboard-data`:

```sh
docker compose stop patchboard
docker run --rm -v patchboard_patchboard-data:/data:ro -v "$PWD":/backup alpine \
  tar -C /data -czf /backup/patchboard-$(date +%Y-%m-%d-%H%M).tgz .
docker compose start patchboard
```

**While it runs,** a separate method. Copying `patchboard.db` while
Patchboard writes to it can catch it halfway. SQLite can write a consistent
copy itself, and the image's Node can ask it to:

```sh
docker exec patchboard node -e "new (require('node:sqlite').DatabaseSync)('/data/patchboard.db').exec(\"VACUUM INTO '/data/patchboard-backup.db'\")"
```

Then copy `patchboard-backup.db` (as `patchboard.db`), `secret.key`,
`icons/` and `app-icon/` out of the data folder, and delete
`patchboard-backup.db`. The copy holds everything as of that moment in one
file, so there is no `patchboard.db-wal` to keep with it.

Either way, keep more than one, somewhere other than the server's own
disk.

## Restoring a copy of the folder

**On the same server:**

```sh
docker compose stop patchboard
sudo mv data data.old
sudo mkdir data && sudo tar -C ./data -xzpf patchboard-2026-12-21-2114.tgz
docker compose start patchboard
```

Keep `data.old` until you've checked the restore. To go back a version at
the same time, follow [Going back a version](#going-back-a-version) instead:
`start` runs the image you have now.

**Into a named volume,** the old files have to go first, or what is left of
the old database damages the new one. So take a copy of the volume as it is,
as above, and then:

```sh
docker compose stop patchboard
docker run --rm -v patchboard_patchboard-data:/data -v "$PWD":/backup alpine \
  sh -c "tar -tzf /backup/patchboard-2026-12-21-2114.tgz >/dev/null && find /data -mindepth 1 -delete && tar -C /data -xzpf /backup/patchboard-2026-12-21-2114.tgz && chown -R 1000:1000 /data"
docker compose start patchboard
```

**On a new server:** install Docker, put the Compose file (and env file)
in a new folder, unpack the backup into `./data` there as above, then
`docker compose up -d`. Use the same image version as the backup, or a
newer one ([Versions](#versions)).

**For an online copy:** put its `patchboard.db`, `secret.key`, `icons/`
and `app-icon/` in an empty `./data` and start.

## Ownership

The standard install runs as root and reads any files. The hardened one
runs as `node`, user 1000, and needs the files to be its own:

```sh
sudo chown -R 1000:1000 ./data
```

The commands for a named volume above do that already.

Without that, Patchboard as `node` can't open its own files: the container
stops as soon as it starts, and its log ends with `EACCES` and
`/data/secret.key`.

## TrueNAS and Unraid

The files are the same; where they are and how you stop the app differ.
Neither has been tried on a real one for this page, so check the restore.

- **Unraid:** the data folder is `/mnt/user/appdata/patchboard` unless you
  changed it. Stop the container on the Docker tab and copy the whole
  folder. To go back a version, stop it, rename the folder, put the copy in
  an empty one with the old name, edit the container and end Repository in
  the old version, such as `:1.35.0`.
- **TrueNAS, from the catalog:** the data is in the storage the app's form
  names. With a host path, stop the app and take a snapshot of that dataset.
  The app runs as user 568 unless you chose another, so a restored folder
  has to belong to that user, not to 1000. To go back a version, stop the
  app, bring back the snapshot, and pick the older version of the app.
- **TrueNAS, from YAML:** the data is in the folder left of `:/data`. Stop
  the app, snapshot or copy it, and put the version in the `image:` line.

## After a restore

Check these before you delete the old copy:

1. **Sign-in.** A fresh browser asks for the same password as before, and
   it works.
2. **Connections.** Settings, Connections: each one you had shows as set,
   and Test passes.
3. **Saved secrets.** Settings, Connections, Sign-in and keys lists them,
   and API numbers widgets show numbers.
4. **Boards, apps, notes and icons** look as they did.
5. **Security** in Sign-in and keys shows the sign-in, Docker access and
   environment you expect.

### Without the key

Connections, saved secrets, where alerts go, alert thresholds, Trakt's
sign-in and sign-in set in Settings are encrypted with `secret.key` (or
`PATCHBOARD_SECRET_KEY`). Bring the database back without it and those
can't be read; boards, apps, notes, icons and history still can, and
alert thresholds go back to their defaults.

Patchboard keeps what it can't read exactly as it was, so putting the
right key back brings all of it back. Nothing is dropped until you set it
again. Until the key is back, Patchboard also leaves everything else as it
was, rather than encrypt it with a new key the old one couldn't open; only
what you save yourself in the meantime uses a new key. Anything an older
version saved unencrypted stays that way until then, Trakt's sign-in
included. So put the key back before entering anything again if you can:
what you enter in the meantime can't be read once the old key is back,
and would have to be entered once more.

If sign-in was turned on in Settings, Patchboard won't start, rather than
start with no sign-in, and its log says so. There are three ways on.

**Put the key back.** Copy the `secret.key` that was in the data folder
with this `patchboard.db` back beside it, or set `PATCHBOARD_SECRET_KEY` to
the key it was saved with, and start. Everything comes back as it was.

**Get in while you look for it.** Set `PATCHBOARD_PASSWORD` in the
environment and start. That password signs you in, and nothing saved
changes. Take the variable out while the key is still missing and
Patchboard refuses to start again; put the key back first and your own
sign-in returns.

**Replace it, when the key is gone for good.** Set both:

```yaml
environment:
  PATCHBOARD_PASSWORD: the password you want from now on
  REPLACE_LOST_SIGN_IN: "1"
```

Start once. The log says the lost sign-in now uses that password, saved
in Settings with the new key. Take both lines out and start again:
sign-in stays on, with the same password, and Settings can change it.
Patchboard asks for a password at every step.

Connections and saved secrets that can't be read still have to be
entered again; the log names each one. Trakt shows as not connected, with
the reason, until you connect it again in Settings.

### Changing the key

Setting `PATCHBOARD_SECRET_KEY` on a server that already has saved keys
changes nothing by itself. If the variable opens none of them and
`secret.key` does, Patchboard keeps using `secret.key`, logs why, and
Sign-in and keys in Settings says the variable isn't used. A mistyped
variable is caught the same way: correct it, or take it out, and start
again. Nothing was moved, so nothing is lost.

To move to the variable on purpose:

1. Back up the data folder, `secret.key` included.
2. Set the new key and, for one start, `CHANGE_SECRET_KEY`:

   ```yaml
   environment:
     PATCHBOARD_SECRET_KEY: your new key
     CHANGE_SECRET_KEY: "1"
   ```

3. Start. The log says every saved value opens with the variable now.
4. Take `CHANGE_SECRET_KEY` out. Keep the variable, and start again.

If that start was cut off, start again with the new key, with or without
`CHANGE_SECRET_KEY`: once one value opens with the variable, Patchboard
finishes the rest. `secret.key` stays where it is throughout, so a
backup taken before the change still opens with it. Delete it only once
a backup taken after the change has been restored with the variable
alone.

To move from one variable to another, write the old variable's value
into `secret.key` in the data folder (on its own line, owner-only), then
follow the steps above with the new value.

Changing the variable without these steps is like a missing key: what it
can't open is kept exactly as it was, and putting the old value back
brings all of it back.

## Versions

A backup restores on the version that made it, or a newer one. Patchboard
can change how it saves things on the first start of a new version, and
older versions aren't tested against what a newer one saved. So update
after a backup, not before, and to go back a version, restore the backup
taken before the update along with that version's image.

Since the release after 1.35.0, Patchboard encrypts Trakt's sign-in on its
first start, along with any saved secret or connection an older version
left unencrypted. Nothing has to be entered again. If the data folder had
no `secret.key` before, because everything else came from the environment,
it has one now, so back it up with `patchboard.db` from then on.

An older version can't read Trakt's sign-in once that has happened. It
still shows Trakt as connected, but nothing loads from Trakt. Go back with
the backup taken before the update, or connect Trakt again there. Updating
again also brings it back, since the newer version can still read it.

1.36.0 and earlier don't know that a tablet can have an arrangement of its own.
Opening your boards there changes nothing, and the arrangement is back when you
update. Saving one there drops it: saving Home drops Home's, and saving any other
board drops it from every board but Home. The wide and phone layouts stay.

2.0 keeps the last 20 saves of each board in a table of its own, which older
versions ignore. Deleting a board deletes its saves. Before it changes a board
for the first time, it also copies your boards, apps, pages, notes and
thresholds to `boards-before-2.0.json` in the data folder. That is a setup
file: any version can restore it in Settings, Connections, Backup.
[UPGRADING.md](UPGRADING.md) has the way to 2.0 and back.

### Going back a version

`docker compose start` would run the new version on the restored copy and
convert it again, so the image changes first:

1. `docker compose stop patchboard`
2. Put the backup from before the update in place, as in
   [Restoring a copy of the folder](#restoring-a-copy-of-the-folder), without the last command.
3. In the Compose file, name the old version: `1.35.0`, or `1.35.0-slim` for
   the slim image, in place of `latest`.
4. `docker compose up -d`

If the new version has already started on the restored copy, restore it once
more. Patchboard then offers the newer version as an update; leave it until
you want it.

### Setup files

A setup file goes to the same version or a newer one. From the release after
1.35.0 on, Patchboard refuses one whose format is newer than it knows, with a
note to update first. 1.35.0 and earlier don't check.

## Keeping backups safe

A full backup is only as safe as its passphrase, so keep the two apart.

A copy of the folder with `secret.key` in it opens every key Patchboard holds, and the
database holds everything else about your server, from its addresses to
your password's hash.
Treat it like the server itself: keep it where only you can read it, and
encrypt it if it leaves your network. To keep the key apart, set
`PATCHBOARD_SECRET_KEY` in your env file, keep that somewhere else, such as
a password manager, and leave `secret.key` out of the archive; without the
key, the archive alone reveals no connection or secret. On a server that
already has saved keys, [move them to the variable](#changing-the-key) first,
and leave `secret.key` out only once the log has said that every saved value
opens with the variable. Until then only the file opens them.
