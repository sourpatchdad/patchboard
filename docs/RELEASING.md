# Releasing

## Branches, tags and images

| Name | What it is | Image |
|---|---|---|
| `dev` | Where work lands. Features and fixes go here first. | `dev`, and `dev-<sha>` per commit |
| `main` | The beta: what the next release will be, running on the maintainer's own server before it ships. | `edge`, and `edge-<sha>` per commit |
| `release/1.2` | Made only when 1.2 needs a fix after `main` has moved on to 1.3. It starts at the newest 1.2 tag. | None of its own |
| `v1.2.0` | A tag on `main`: one released version, never moved or deleted. | `1.2.0`, `1.2`, `1`, `latest`, and the same with `-slim` (`latest-slim`) |
| `v1.2.0-rc.1` | A pre-release tag, for a change that needs testing on real installs first. | `1.2.0-rc.1` and `1.2.0-rc.1-slim` only |
| GitHub Release | The page for a tag, with that version's CHANGELOG section. The release workflow writes it. | |

Demo mode ships in every image (`DEMO=1`), so the demo needs no branch or
image of its own.

An image follows its checks. A push to `dev` or `main` runs CI, and only
when every check has passed on that commit does the same run build its image
for amd64 and arm64, push it as `dev-<sha>` or `edge-<sha>`, and then move
`dev` or `edge` to it. A failed, cancelled or unfinished run publishes
nothing. Running it again publishes once it passes. When a newer commit is
already published, an older one changes nothing, whichever finished first,
and neither does a commit that changes only documents.

The per-commit tags (`dev-<sha>`, `edge-<sha>`) are for trying or rolling
back a recent build. A workflow, Prune images, keeps `dev` and `edge` and
the ten builds before each, however long ago the last push was. Each week
it lists the older ones, and it removes them only when someone runs it by
hand with dry run unticked. What it never removes:

- every release, full and slim, from 1.0.0 on, with the tags that follow
  them. A version tag is what a rollback pins, so none expires.
- pre-releases, `edge`, `dev`, and any tag it doesn't know.
- the platform images and attestations inside anything it keeps.
- an untagged image less than a day old, which a release may still be
  about to name.

It lists everything first, what stays and what goes with the reason, and a
run that removes takes that list and nothing else. If any image can't be
read, or the registry has a tag the list lacks, it removes nothing. GitHub
refuses to delete a public image pulled more than 5,000 times, and a run
stops there. A run by hand from the Actions tab lists too, unless you untick
dry run. One that is cut off leaves loose pieces for the next removal, never
a tag that can't be pulled. Docker Hub has releases only, and nothing there is pruned.

## Which tag to pull

- `latest`: the newest release. Most installs want this.
- `1`: every 1.x release, never a breaking 2.0.
- `1.2`: fixes to 1.2 only.
- `1.2.0`: exactly that build, for rollbacks and reproducible setups.
- `1.2.0-rc.1`: a pre-release, for trying 1.2.0 before it is out. No other
  tag ever points at one.
- `edge`: the beta. Every change on `main`, run on a real server for two
  days to two weeks before it's tagged. It updates often, and a change can land here
  before it's polished.
- `dev`: work in progress. It can break.

Each release also comes as a slim image: add `-slim` to any tag above
(`latest-slim`, `1.2-slim`). It leaves out the Docker CLI, about 90 MB,
so updating a container from Patchboard is off. Everything else works the
same. Pick it for a read-only install or a small disk. `edge` and `dev`
have no slim build.

## Releases come in batches

Changes land on `main` and run as `edge`. A release then tags what has been
running, with its changes grouped in one set of notes. Every release reaches
`latest` after running on a real server, for as long as its riskiest change
asks:

| What changed | Time on `edge` |
|---|---|
| Documents, the site, styles and translations | 2 days |
| Pages, widgets and integrations | 4 days |
| Anything that saves, sign-in, devices, the server, containers and updates | 7 days |
| A new major version | 14 days |

When it isn't clear which applies, it is the longer one. A fix made while a
release is on `edge` starts the time over at the fix's own row, and never ends
it sooner than it would have ended.

Each `edge` and `dev` image carries the commit it was built from, so its
version reads `1.13.0+edge.4f2c1a9` and Settings shows "1.13.0, edge
4f2c1a9". Wall tablets reload onto each new build as they do onto a release.
Release images are the plain version.

## What the public sees

- **patchboard.run shows the latest stable release.** Cloudflare builds it from
  `main`, and only while the version in `package.json` is the latest stable
  release on GitHub and nothing is under `## Unreleased`. Otherwise the
  build says why, deploys nothing and passes, and the live site stays as it
  was. It fails only when GitHub can't be read. Once `main` is ahead, a correction to the site waits for the
  release too.
- **`dev` never publishes to it.** Where Cloudflare builds another branch, that
  is a preview: every page says so at the top and asks search engines not to
  list it.
- **A release candidate gets one line** under Install, with a link to its
  release page. Its pictures and features wait for the release.
- **No release waits for the site.** A release asks for CI's `checks` job on its
  commit and nothing else. The Site workflow skips its checks while `main` is
  ahead. Run it by hand once the release's site is live.
- **The question is asked twice**, by `npm run site` and by Cloudflare's deploy
  command, `npm run site:deploy`. A checkout without that script can't deploy.
  When a branch that is older than this rule is merged, keep both, and
  `server/test/site-publish.test.ts` with them.
- **A release that becomes `latest` builds the site again** once its GitHub
  Release is up. A candidate shows at the next daily build, or when you run
  Site rebuild by hand.
- **The demo runs `latest-slim`** and is pulled by hand after a release. The
  Demo workflow fails when it is more than a day behind, and at once when it
  runs a pre-release or a `dev` or `edge` build.

## Day to day

Commit to `dev`, or open a PR against it. CI runs on both. Add a line under
`## Unreleased` at the top of CHANGELOG.md for anything a user would notice.

Each section becomes a GitHub Release and the What's new sheet on Home, so
write it for the person running Patchboard: what changed for them, in plain
words and active voice, with no em dashes.

### Writing the notes

People read the notes in a sheet, between other things, so a release reads
in a minute. `npm run changelog:check` holds every release after 1.33.0 to
this, and CI runs it:

- **An opening of a sentence or two** (60 words at most) on what the
  release is about, then a screenshot when it shows on screen.
- **Lines grouped under `### New`, `### Better`, `### Fixed` or
  `### Behind the scenes`**, in that order, leaving out empty groups.
  Behind the scenes is for the demo, dependencies and tooling.
- **Each line is a bold headline and a sentence or two**: 12 words for the
  headline, 40 for the line. The headline says the change in plain words
  ("Syncthing devices can sync on their own schedule."), and the sentence
  says what it means for you.
- **`### Community contributions` comes last**, when the release has work
  or an idea from someone outside the project. See below.
- **Leave the walkthrough to the docs.** Settings, variable names and edge
  cases go in docs/ or the in-app text; link there instead. Name a variable
  only when you have to set one.

### Crediting contributors

Everyone who helped with a release is named in its notes, so they are named in
What's new and on the GitHub Release too. That covers code, docs, translations,
an idea that led to a change, and a bug report clear enough to act on. A
question, a thank-you or an automated account isn't a contribution.

- **Their commit stays theirs.** Merge a pull request with a merge commit.
  Never copy the change into a commit of your own, squash it or rebase it.
  GitHub counts someone as a contributor from the commits on `main`.
- **The line about their change thanks them**, with links to their GitHub
  profile and then the pull request. Write both links out in full. GitHub turns a
  bare `@name` or `#48` into a link in some places, and What's new never does.
- **Community contributions names each person once**, with the same two links
  and what they did. A first contribution says so, under a line of welcome.
  Someone who has contributed before is thanked for this one, and is not
  welcomed again.
- **Credit people for their own work only.** When their change led to more
  work here, say who did which.
- **A bug report or an idea is thanked the same way**, with a link to the
  issue in place of the pull request. Read the issue again first, and credit
  what the person asked for or found. When the idea is from someone's fork, and
  written again here, link the word fork.

`npm run docs` makes the README's Contributors section from these links. A pull
request puts someone under code contributions, and an issue under ideas,
feedback and bug reports. Each person is there once, in alphabetical order.

To list who has commits in a release, see whether someone was here before it,
and list the issues other people opened:

```sh
git shortlog -sne v1.35.0..HEAD
git shortlog -sne v1.35.0
gh issue list -R sourpatchdad/patchboard --state all --search "-author:sourpatchdad"
```

## Cutting a release

1. Batch the work. A release is a set of features or a set of fixes, not a
   commit.
2. Pick the version: fixes bump the patch (1.1.1), features bump the minor
   (1.2.0), and a change that breaks a setup bumps the major.
3. On `dev`, set `version` in `package.json` and rename `## Unreleased` in
   CHANGELOG.md to `## 1.2.0 (date)`. Update the root and package version
   in `package-lock.json` too. Check that everyone who helped since the last
   release is credited (above), and open each contributor link.
4. Run `npm run typecheck`, `npm test`, `npm run docs:check`,
   `npm run build`, and `npm run screenshots` when the change shows on screen.
   Run `npm run test:ui` for Home, Fit or board keyboard changes,
   `npm run test:settings` for Settings, and
   `npm run test:a11y` for accessible names, reflow and high-contrast graphics.
   Run `npm run test:zoom` for browser zoom and enlarged-text checks, and
   `npm run test:fit` for anything that changes layout, taps or hovers.
   Run `npm run test:wall` for anything a wall board shows: it opens every
   wall layout on landscape and upright tablets in three languages. Run
   `npm run test:household` for anything a household device shows: it opens
   Home, Server, Monitor, Weather and every wall board on the Fire tablet's
   screen, by touch and mouse, in large text and other languages. Run
   `npm run test:steady` for Fit or anything that changes a page's height:
   it watches the main pages with scrollbars showing, in every density, for
   a layout that keeps changing on its own.
   See [Accessibility checks](ACCESSIBILITY.md) for coverage and manual checks.
5. Run `npm run release:check -- v1.2.0`. It checks the tag against
   `package.json` and both lockfile versions, and requires one matching,
   nonempty changelog section.
6. Merge `dev` into `main` and push both:

   ```sh
   git checkout main
   git merge --ff-only dev
   git push --atomic origin main dev
   ```

7. Wait for CI on `main` to pass on that commit, then tag it and push the
   tag. A tag can't be moved, so it goes last:

   ```sh
   git tag -a v1.2.0 -m "Patchboard 1.2.0"
   git push origin v1.2.0
   ```

The release workflow then goes step by step, and a step that fails stops
every one after it:

1. **Preflight.** The version and notes agree, the commit is on `main`, and
   CI passed there on this very commit. It waits up to 45 minutes for a CI
   run still going. A pre-release may come from `dev`.
2. **Build.** The full and slim images for amd64 and arm64, pushed without
   a tag.
3. **Check.** Each image is pulled and started on both kinds of processor:
   healthy, every packaged file served, the right version, the Docker CLI
   only in the full one.
4. **Publish.** `1.2.0-slim` and `1.2.0`, then the tags people follow:
   `1.2`, `1` and `latest`, each after its `-slim` twin, `latest` last. One
   that already points at a newer version stays there.
5. **Docker Hub and the notes**, side by side: the copy, in the same order,
   and the GitHub Release.

### A pre-release

The same steps, with these differences:

- The version is `1.2.0-rc.1`, and `## Unreleased` becomes
  `## 1.2.0-rc.1 (date)`. Its opening says it is a pre-release and which image
  to name, since no tag people follow points at one.
- It is tagged on `dev`, once CI there has passed on that commit. Nothing
  merges into `main` for it, and the checks by hand run on its `dev` image.
- Only its two version tags are published. `1.2`, `1` and `latest` stay.
- What lands after it goes under a new `## Unreleased`. For the next
  pre-release or the release itself, fold that into the section, rename the
  section and write its opening again, so each change is in the changelog
  once. `release:check` refuses a release that still opens as a pre-release.
- If its code is at fault, the next one is `1.2.0-rc.2`.
- Someone running it is told of the next pre-release of the same version and of
  the release. Everyone else is told of releases only.

## If a release stops halfway

Open the run, fix what it names, and choose Re-run all jobs. Version tags
it already made are kept and used, never rebuilt, so running it again is
safe at any point. That is true from 1.36.0 on. Never re-run a release
before it: GitHub runs a tag's own workflow, and the old one moves `latest`
back.

| It stopped at | What people have | What to do |
|---|---|---|
| Preflight, Build or Check | Nothing changed. No tag was made. | Re-run. If the code is at fault, fix it on `dev` and release the next patch version: the tag stays where it is. |
| Publish, at a version tag | Nothing changed for anyone following a tag. | Re-run. |
| Publish, at a tag people follow | Both version tags are whole. Some followed tags have moved. | Re-run: it finishes them. |
| Docker Hub | GHCR is complete. Docker Hub may be part way, in the same order. | Re-run, or run the Docker Hub workflow by hand with the tag. |
| Notes | Every image is out. The GitHub Release is missing. | Re-run. |

Tags can't move together. A registry moves one at a time and the two
registries know nothing of each other, so for some seconds `1` can be the
new version while `latest` is the old one, and Docker Hub is minutes behind
GHCR. Each tag always points at one whole, checked image. Prune images
counts the untagged builds of a stopped run as old after a day, and the next
removal takes them, which is why to re-run all jobs and not only the failed
ones.

## If a release is bad

A version tag never moves, and neither does its image. What moves is the
tags people follow.

1. Point `latest`, `1` and the minor tag back at the previous release, and
   the `-slim` tags with them, on both registries:

   ```sh
   docker buildx imagetools create -t ghcr.io/sourpatchdad/patchboard:latest ghcr.io/sourpatchdad/patchboard:1.1.4
   docker buildx imagetools create -t ghcr.io/sourpatchdad/patchboard:latest-slim ghcr.io/sourpatchdad/patchboard:1.1.4-slim
   ```

   When the bad release is the first of its minor (1.2.0), leave its minor
   tag alone: `1.2` never means 1.1.4.

   Don't run the bad version's release workflow again afterward: it would
   move those tags forward to it. The same goes for its Docker Hub copy.

2. Say so at the top of the bad version's GitHub Release, with what to do
   for people who already have it. [BACKUP.md](BACKUP.md#going-back-a-version) covers
   going back a version: some releases save data an older one can't read.
   Tell them to pin the bad version until the fix is out. To Patchboard any
   other image behind `latest` is a newer one, so its Update button, or an
   automatic updater, would put the old version on the new version's data.
3. Fix it on `dev` and ship a patch release the usual way.

## A fix after the next version is on main

While `main` still holds the release, a fix goes to `main` and is tagged there.
Once `main` has moved on to 1.3, a fix for 1.2:

1. Start `release/1.2` at the newest 1.2 tag, and commit the fix, the version
   and its CHANGELOG section there. CI runs on it and publishes no image.
2. When CI has passed, tag it `v1.2.1`. The release workflow takes a fix from
   its own release branch and nothing else from there: 1.3.0 comes from `main`.
   `latest`, `1` and `1.2` move only when nothing newer has them.
3. Merge the branch into `dev`, so 1.3 has the fix too.

## Before a release candidate goes out

The checks can't stand in for these. Do them on the `edge` image of the
commit you mean to tag, or its `dev` image for a pre-release, and write down
what you saw:

- What's new: the links to contributors and pull requests open the right pages
- a real TrueNAS: pull it, open it, turn on a password, restart it
- the installed iPhone app: open it, sign out, sign in
- VoiceOver on the first-run sheet and the restore preview
- a wall left open through the update, then reconnecting by itself
- an install of the last release: back it up, update it, restore the backup
  with the last release's image
- for a release, a run of CI on `main` that published `edge`, and one failed run that
  published nothing
- `node scripts/check-live.mjs --pinned` and `--latest`
- `node scripts/check-update-parity.mjs <the image>`, on a computer with
  Docker: an update from Patchboard and one from the host give the same
  container, with its files, whichever came last. It takes three minutes and
  removes what it made. A server's Compose version can follow the image.

## Upgrades to test

An upgrade is tested from the latest release: start its image on an empty
volume, set it up, then start the new image on the same volume. Once a
release ships it becomes the version to upgrade from. Keep an older one in
the test as well when it was the last to save something in an old form:
1.35.0 is the last release that kept Trakt's sign-in unencrypted, so an
upgrade straight from it stays worth testing.

## Docker Hub

Releases can go to Docker Hub as well as GHCR. The release workflow copies
the images it just pushed, by digest, so both registries serve the same
image under the same tags. It needs three things, set once under the
repository's Settings, Secrets and variables, Actions:

- `DOCKERHUB_REPO`, as a variable or a secret: the Docker Hub repository,
  `sourpatchdad/patchboard`
- a secret `DOCKERHUB_USERNAME`: the Docker Hub account
- a secret `DOCKERHUB_TOKEN`: an access token for it with Read, Write and
  Delete (Docker Hub, Account settings, Personal access tokens). Read and
  Write is enough to copy images; Docker Hub asks for Delete as well before
  it lets a token edit the repository's overview

Without all three a release skips the copy. To copy a version released
before the setup, run the Docker Hub workflow by hand (Actions, Docker Hub,
Run workflow) with its tag. `1.2`, `1` and `latest` move only when the
version is the current release.

The current release's README becomes the overview on Docker Hub, with its
relative links and pictures rewritten to full GitHub addresses at that tag
(`node scripts/dockerhub-readme.mjs v1.2.0` prints it). If Docker Hub
refuses it, the run warns and the images are still copied.
