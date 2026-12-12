# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner of a home server. One person runs the server, opens Patchboard a
few times a day on a desktop or a phone, and wants to know in seconds whether
anything needs them. Family members and wall displays use it too, but the
owner's quick check sets the priorities.

## Product Purpose

Patchboard is a self-hosted dashboard and start page for a home server. It
reads Docker, finds the apps, and puts what is broken at the top: a stopped
container, a full pool, a stuck download, an app that stopped answering.
Success is the owner seeing the problem and reaching its fix without opening
another tab.

## Positioning

Problems first, with the fix one click away. Home opens on what needs the
owner, and each problem links to its container, its logs and the action that
fixes it. Neighboring dashboards (Homepage, Homarr, Dashy) are launchers with
status tiles.

## Operating Context

- Runs as one Docker container on the owner's server, reached on the home
  network or over a private tunnel.
- Used on a desktop browser and as an app added to an iPhone or Android home
  screen. Also shown on wall tablets and e-ink panels.
- Connects to the apps the owner already runs: media servers, download
  clients, NAS systems, monitoring and notification services. The list is in
  `shared/integrations.ts` and `docs/INTEGRATIONS.md`.
- Alerts reach the owner through ntfy, Gotify, Pushover, Discord, email or a
  webhook.

## Capabilities and Constraints

- Everything is set up in the app. No YAML is required; `services.yaml`,
  Docker labels and environment variables keep working for those who want
  them.
- It acts as well as shows: updates containers with rollback, approves
  requests, pauses downloads, restarts a container.
- Phone and wide layouts save separately.
- English plus six translated languages. A new interface string needs all six
  catalogs.
- E-ink work is parked. The translation review pass is parked.

## Brand Commitments

- Name: Patchboard. Mark: the P with the blue stem, in `docs/brand/`.
- Free and open source under AGPL-3.0. No account, no telemetry, no paid
  version. Design and copy never imply otherwise.
- Voice: plain and declarative, in the owner's words. No slogans, no dashes,
  US English. Wording is never lifted from other products.
- One typeface (Geist) for everything, names included. Monospace only for
  text meant to be copied.

## Evidence on Hand

- Real screenshots of every page in `docs/screenshots/`, made by
  `npm run screenshots` from demo data.
- Demo mode (`DEMO=1`) with invented data.
- Counts taken from the repository at build time: integrations, releases,
  tests, languages. GitHub stars from the API.
- No testimonials, customer logos or usage figures exist. Do not invent any.

## Product Principles

1. Calm at a glance. When nothing is wrong the page is quiet and says so.
2. A problem is a sentence at the top, with its fix next to it. The owner
   should not have to read a graph to learn that something is wrong.
3. The iPhone app and the desktop page set the bar. Tablet, wall and e-ink
   follow them.
4. Every setting has a place in the interface.

## Accessibility & Inclusion

Keyboard paths, screen-reader names, contrast in every theme, reflow, zoom and
reduced motion are tested. Coverage and what remains are in
`docs/ACCESSIBILITY.md`.
