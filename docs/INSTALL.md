# Installing Patchboard

Two ways to run it. Both are one Compose file and the same image, and you
can move from one to the other later without losing anything.

| | [Standard](../examples/docker-compose.yml) | [Hardened](../examples/hardened.yml) |
|---|---|---|
| Sees containers, stats, logs and stacks | Yes | Yes |
| Start, stop and restart buttons | Yes | No, until you allow them in the proxy and take out `READ_ONLY=1` |
| Updates containers from the UI | Yes, once [your Compose folder is mounted](#update-buttons-and-disk-space) | No (slim image, no Docker CLI) |
| Changes from the UI (boards, settings, actions) | Yes | No (`READ_ONLY=1`) |
| Sign-in | Off until you set a password | Your reverse proxy (`AUTH=forward`) |
| Reaches Docker through | The Docker socket, mounted into the container | A socket proxy that allows reads only |
| Runs as | root | The unprivileged `node` user, read-only root filesystem |
| Port | Every address on the host | `127.0.0.1` only, for the proxy in front |

**Standard** is for a home server where you are the only admin and the
network is yours: Tailscale, or a LAN behind a firewall. It is the one the
README starts with.

**Hardened** is for a server other people can reach, a machine that holds
things you can't afford to lose to a bug in a dashboard, or anyone who
wants a dashboard that only looks. It needs a reverse proxy with sign-in
(Authelia, Authentik, Cloudflare Access, oauth2-proxy) in front of it.
Because `READ_ONLY=1` refuses changes, boards, apps and connections
can't be set up from the UI there. So before the first start, set
`ALLOWED_HOSTS` and put a `#` in front of `- READ_ONLY=1`. Set everything up,
take the `#` out, and run `docker compose up -d` again. Do the same when you
want to change something later.

The two ends aren't the only choices. Each line in the hardened file
stands alone: you can keep the standard file and add only the socket proxy,
or only `READ_ONLY=1`, or only a password. [SECURITY.md](../SECURITY.md)
explains each.

## Update buttons and disk space

The Docker socket shows Patchboard your containers. Two things need a folder
from your server as well, and the standard file has a line for each to
uncomment:

```yaml
    volumes:
      - /opt/stacks:/opt/stacks:ro   # the folder with your Compose files
      - /mnt/tank:/pool:ro           # a folder on the disk to show
```

**Update buttons** need the folder your Compose files are in, at the same path
on both sides, read-only. Patchboard runs an app's own Compose file to update
it, so it has to find that file where Docker says it is. Without the mount,
an app's page says an update is there and names the folder to mount.

**Disk space** comes from TrueNAS, Unraid, Synology or QNAP once you connect
one in Settings. On any other server, mount a folder on the disk you want to
see at `/pool`. Patchboard shows how full that filesystem is, and warns before
it fills. It shows one this way. Glances or Beszel show more disks and machines.

Run `docker compose up -d` after a change. [CONFIGURATION.md](CONFIGURATION.md#mounts)
has every mount.

## localhost

Open Patchboard at your server's address, such as `http://192.168.1.10:3200`,
even on the server itself. The apps it finds get links with the address you
used.

With `http://localhost:3200`, those links open on that computer only. Inside
Patchboard's container, `localhost` is Patchboard and not your server, so it
can't check whether an app at a `localhost` address answers. It doesn't try,
and doesn't call the app broken. The container's own state still shows. A
connection to an app needs the server's address for the same reason.

If you set it up through `localhost`, change each link under Apps, Edit apps.

With `network_mode: host`, `localhost` is the server, and none of this applies.

## What Docker access means

Patchboard reads Docker through its socket, `/var/run/docker.sock`. Whoever
can talk to that socket can start a container that mounts the host's disk,
which is root on the host. Mounting it `:ro` doesn't change that: `:ro`
stops writes to the socket file, not the requests sent through it. So in
the standard install, anyone who can use Patchboard's controls, and any
bug that lets someone send Docker a request through Patchboard, reaches as
far as root on the host.

A [socket proxy](https://github.com/Tecnativa/docker-socket-proxy) sits
between them and passes on only the kinds of request you allow. The
hardened file allows reads (`CONTAINERS`, `IMAGES`, `EVENTS`, `INFO`,
`NETWORKS`) and refuses every change (`POST=0`). Restart buttons need
`POST=1` plus `ALLOW_START`, `ALLOW_STOP` and `ALLOW_RESTARTS`. Updates need
image pulls and container creation, which comes close to full access
again.

Settings, Connections, Sign-in and keys shows which of these your server
uses, under Security.

## Sign-in before anyone else can reach it

A new install starts with sign-in off. The first-run sheet recommends a
password, and it won't finish without one unless you tick Use it without
a password. That tick only records your choice. Until a password is set,
anyone who reaches the port first can open the sheet and finish it
themselves, so set sign-in in the environment before the first start if:

- the port is open to the internet, through a forwarded port or a tunnel;
- the network is shared: a dorm, an office, a building's Wi-Fi;
- you can't open Patchboard yourself right after it starts.

Pick one:

```yaml
environment:
  - PATCHBOARD_PASSWORD=a long passphrase   # one password for everyone
  # or
  - AUTH=forward                             # your reverse proxy signs people in
  - TRUSTED_USER_HEADER=Remote-User
```

Or bind the port to an address only you can reach, such as
`"127.0.0.1:3200:3200"` behind a proxy on the same host, or your Tailscale
address, `"100.64.0.5:3200:3200"`. With `AUTH=forward`, bind it this way
always: anyone who can reach the port directly can send the header.

Behind a reverse proxy or tunnel, also set `TRUSTED_PROXIES` to the
proxy's own address, such as `172.18.0.2`, rather than its whole Docker
network, which also covers connections Docker hands to a published port.
Patchboard then counts failed password sign-ins for each visitor instead
of for the proxy as a whole, and Activity shows each visitor's address.

It takes addresses, not names. `docker inspect -f
'{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' caddy` shows a
proxy container's address; give it a fixed one in Compose
(`ipv4_address`), or it can change when the container is recreated. A
proxy installed on the host reaches Patchboard from the Docker network's
gateway, such as `172.18.0.1`: list that only with the port bound to
`127.0.0.1` as above. With a chain, such as a tunnel in front of Caddy,
list each hop that runs on your network. The proxy has to add the address
it heard from to `X-Forwarded-For`;
[CONFIGURATION.md](CONFIGURATION.md#sign-in-and-safety) says how.

A password set in the environment can't be changed in Settings; change it
there and restart. [SECURITY.md](../SECURITY.md) covers OIDC as well.

## A forgotten password

Add a new one to the Compose file, under `environment`, and run
`docker compose up -d`:

```yaml
environment:
  - PATCHBOARD_PASSWORD=a new long passphrase
```

Write a `$` in it as `$$`, or leave it out: Compose reads one as the start of a
variable. It wins over the one set in Settings, which stays saved. Keep the line, and it
is your password from now on. Take it out again and the old one is back.
Nothing else changes: boards, apps and keys stay as they are.

This is for a password. With `AUTH=forward` or OIDC, your proxy or provider
resets it.

## Time zone

Set `TZ` to where you are, as a name from the
[tz database](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones):
`America/Chicago`, `Europe/Berlin`, `Australia/Sydney`. It decides when the
server's day starts: what counts as today on calendars, and when the
weekly summary and anything else on a schedule runs. Without it, or with a
name Node doesn't know, Patchboard runs on UTC, so Monday at 8 arrives at
the wrong hour. Each browser still shows times in its own language and
clock style.

To check it, ask Patchboard's own runtime, which is what uses it:

```sh
docker exec patchboard node -e "console.log(new Date().toString())"
```

## Which version

`latest` follows releases, about one a week. To choose when you update,
pin a version instead:

```yaml
image: ghcr.io/sourpatchdad/patchboard:2.0.0       # exactly this release
image: ghcr.io/sourpatchdad/patchboard:2.0         # fixes to 2.0 only
image: ghcr.io/sourpatchdad/patchboard:2.0.0-slim  # the same, without updates from the UI
```

Every release is listed on the
[releases page](https://github.com/sourpatchdad/patchboard/releases), with
its notes. To update a pinned install, change the number and run
`docker compose up -d`. Take a [backup](BACKUP.md) first. A new version
can change how it saves boards and settings when it first starts, and an
older version isn't tested against what a newer one saved, so the way back
is the backup, not the old number. [RELEASING.md](RELEASING.md) lists every
tag.

## Updating

With `latest`, or a tag such as `2`, from the folder with the Compose file:

```sh
docker compose pull
docker compose up -d
```

With an exact version, change the number in the file first, then
`docker compose up -d`. From 1.x, read [UPGRADING.md](UPGRADING.md).

## Updating from 1.35.0 or earlier

1.36.0 changed how sign-in and keys are kept, and 2.0 keeps them the same
way. Coming from an older one needs nothing entered again, and these few
minutes:

1. **Back up first**, with Patchboard stopped, as [BACKUP.md](BACKUP.md)
   describes. That copy is the way back: 1.35.0 can't read a Trakt sign-in
   the new version has encrypted.
   [Going back a version](BACKUP.md#going-back-a-version) has the steps.
2. **Update**, and change nothing else in that restart. With a pinned
   version, change the number first.

   ```sh
   docker compose pull
   docker compose up -d
   ```

   Use these commands, not Patchboard's own Update button, if your Compose
   file fills in `${DATA_DIR}`, `${PORT}` or another variable Patchboard
   itself uses. Before 1.36.0 the button put Patchboard's own values there,
   which can start it on an empty data folder.

   Then check Settings, Connections, Sign-in and keys, under Security. If
   Patchboard doesn't start, `docker logs patchboard` says why: a sign-in set
   in Settings whose key is missing now stops it instead of leaving it open.
3. **Back up `secret.key`.** The first start makes one if there was none.
4. **Behind a reverse proxy with a password**, set `TRUSTED_PROXIES`.
   Until then everyone behind the proxy shares one count of failed tries.
5. **With `AUTH=forward`, give each wall a long session at the proxy,** such
   as Remember me. Every open page now passes the proxy within the hour, and
   one whose sign-in there has run out clears until someone signs in.
6. **Reload each wall once.** From then on a wall reconnects by itself.
7. **Change a password or provider set in the environment later**, not in
   the restart that updates. From the second start on, a changed
   `PATCHBOARD_PASSWORD`, provider or `OIDC_ALLOWED` signs every browser out.

On TrueNAS and Unraid, update from the app's own page. A new variable goes in
its form or template, as an additional environment variable, and
[BACKUP.md](BACKUP.md#truenas-and-unraid) says where the data is. TrueNAS
updates the app once its catalog has the release, not the moment it is out.

## Changing an install you already run

Everything Patchboard keeps is in its data folder, `./data` in the
standard file, or the `patchboard-data` volume in the hardened one. Keep
that folder and you keep your boards, apps, connections and keys, whatever
else you change.

1. **Back it up.** Stop Patchboard and copy the data folder, as
   [BACKUP.md](BACKUP.md) describes.
2. **Change one thing at a time.** Add the socket proxy, or `READ_ONLY=1`,
   or sign-in, then `docker compose up -d` and check Settings, Connections,
   Sign-in and keys, under Security, before the next change.
3. **Running as `node`** (`user: node`): the files in a folder the
   standard install made belong to root, and the `node` user can't write
   them. Give them to it first: `sudo chown -R 1000:1000 ./data`. A new
   named volume needs nothing; the image makes `/data` belong to `node`.
4. **Moving from `./data` to a named volume** means copying the folder into
   it, `secret.key` included. Without `secret.key`, Patchboard can't
   read the keys you saved, and doesn't start if you turned on a password in
   Settings. To skip the copy, keep `./data:/data` in the hardened file.
5. **`AUTH=forward`** only works with your proxy in front and the port
   bound as above. Set it last, after the proxy reaches Patchboard. Have
   the proxy ask for sign-in on every path, `/api/` included: open pages
   pass it again within the hour, and a path it lets through carries no name.
   Two kinds of address carry a token of their own and can't sign in there,
   so let them through if you use them from outside: `/api/hooks/` for Diun
   and `/panel/` for e-paper panels. You can let `/api/v1`, for API keys,
   through as well. Two rules hold for every path you let through:
   - The proxy removes `TRUSTED_USER_HEADER` from what visitors send.
     Patchboard believes that header, whoever wrote it.
   - Name the path with the proxy's own path rule: `location` in nginx,
     `handle` in Caddy, `PathPrefix` in Traefik. Those read an address the
     way Patchboard does. A pattern on the raw address, such as nginx's
     `$request_uri`, doesn't, and neither does Traefik before 3.4.1, or
     before 2.11.25 on version 2.

If a change goes wrong, put the old Compose file back and run
`docker compose up -d`. If the data folder was changed too, restore the
copy from step 1.

## Removing Patchboard

From the folder with the Compose file:

```sh
docker compose down
```

That removes Patchboard's container and leaves every other app alone. Your
boards, apps and keys are still there, so `docker compose up -d` brings it all
back.

If you put Patchboard in a Compose file with other apps, `down` removes those
too. Use `docker compose rm -sf patchboard` instead, and never `down -v`.

To remove its data too, for good:

- **Standard:** delete the folder you made for it, with `data` inside.
- **Hardened**, in a file of its own: `docker compose down -v` also deletes the `patchboard-data`
  volume. Then delete the folder.

A phone or tablet with Patchboard on its home screen keeps the icon until you
remove it there. On TrueNAS and Unraid, remove the app from its own page.
