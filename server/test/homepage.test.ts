import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { adoptYaml } from '../../shared/order.ts';
import { validateBoard } from '../../shared/board.ts';
import { validateOrder } from '../../shared/order.ts';
import { fromHomepage, planHomepage } from '../homepage.ts';

const SERVICES = `
- Media:
    - Plex:
        href: http://192.168.1.10:32400/web
        icon: plex.png
        description: Movies and shows
        container: plex
        widget:
          type: plex
          url: http://192.168.1.10:32400
          key: secret-token
    - Sonarr:
        href: http://192.168.1.10:8989
        icon: sonarr.png
        widget:
          type: sonarr
          key: another-secret
- Infra:
    - Network:
        - Pi-hole:
            href: http://192.168.1.2/admin
            widget:
              type: pihole
    - Paperless:
        href: http://192.168.1.10:8000
        widgets:
          - type: paperlessngx
          - type: somethingelse
`;

const BOOKMARKS = `
- Developer:
    - GitHub:
        - abbr: GH
          href: https://github.com/
- Social:
    - Reddit:
        - icon: reddit.png
          href: https://reddit.com/r/selfhosted
    - GitHub:
        - href: https://github.com/duplicate
`;

test('Homepage import: groups, nested groups, links, and no keys', () => {
  const { catalog, integrations } = fromHomepage(SERVICES, BOOKMARKS);
  assert.deepEqual(
    catalog.groups.map((g) => [g.name, g.services.map((s) => s.name)]),
    [
      ['Media', ['Plex', 'Sonarr']],
      ['Infra', ['Paperless']],
      ['Network', ['Pi-hole']],
    ],
  );
  assert.deepEqual(catalog.groups[0].services[0], { name: 'Plex', href: 'http://192.168.1.10:32400/web', icon: 'plex.png', description: 'Movies and shows', container: 'plex' });
  assert.equal(JSON.stringify(catalog).includes('secret'), false);
  assert.deepEqual(catalog.dock, [
    { name: 'GitHub', href: 'https://github.com/' },
    { name: 'Reddit', href: 'https://reddit.com/r/selfhosted', icon: 'reddit.png' },
    // The second GitHub goes elsewhere, so it comes too, under a name that tells them apart.
    { name: 'GitHub (Social)', href: 'https://github.com/duplicate' },
  ]);
  // Widget types map to Patchboard integrations; unknown ones drop out.
  assert.deepEqual(integrations.sort(), ['paperless', 'pihole', 'plex', 'sonarr']);
});

test('Homepage import: bad YAML and the wrong shape say what to fix', () => {
  assert.throws(() => fromHomepage('- Media:\n  - Plex: [unclosed'), /services\.yaml isn't valid YAML/);
  assert.throws(() => fromHomepage('title: My page'), /should be a list of groups/);
  assert.throws(() => fromHomepage('- A: []', '- x: ['), /bookmarks\.yaml isn't valid YAML/);
  assert.deepEqual(fromHomepage('').catalog, { groups: [], dock: [] });
});

test('Homepage import merges beside saved apps without duplicating them', () => {
  const { catalog } = fromHomepage(SERVICES, BOOKMARKS);
  const once = adoptYaml(catalog, null);
  const twice = adoptYaml(catalog, once);
  assert.equal(once.added?.length, 4);
  assert.equal(twice.added?.length, 4);
  assert.equal(twice.addedLinks?.length, 3);
  assert.deepEqual(twice.apps.Media, ['Plex', 'Sonarr']);
});

const FULL = {
  services: `
- Movies & TV:
    - Plex:
        href: http://192.168.1.10:32400/web
        icon: sh-plex.svg
        server: nas-docker
        container: plex
        siteMonitor: http://192.168.1.10:32400/identity
        showStats: true
        widget: { type: plex, url: http://192.168.1.10:32400, key: hunter2-plex }
    - Wiki:
        href: "{{HOMEPAGE_VAR_WIKI}}"
        icon: mdi-book-#ff0000
        ping: wiki.lan
    - Router:
        href: http://admin:hunter2-router@192.168.1.1/
        weight: 1
- Kitchen:
    - Mealie:
        href: http://192.168.1.10:9925
        icon: /icons/mealie.png
        widgets:
          - { type: mealie, key: hunter2-mealie }
          - { type: proxmoxbackupserver, password: hunter2-pbs }
    - Plex:
        href: http://192.168.1.11:32400/web
- Office, upstairs:
    - Printers:
        - Laser:
            href: http://192.168.1.30
    - Cluster app:
        href: http://192.168.1.40
        namespace: default
    - hunter2-a-bare-word
- Later:
`,
  bookmarks: `
- Reading:
    - News:
        - abbr: NW
          href: https://news.example.org/
          description: The paper
    - Mail:
        - href: mailto:someone@example.org
`,
  settings: `
title: The house
theme: dark
providers:
  openweathermap: hunter2-weather
layout:
  - Kitchen:
      tab: Home
      style: row
      columns: 3
  - Reading:
      tab: Home
  - Movies & TV:
      tab: Media
      columns: 4
      initiallyCollapsed: true
  - From Docker:
      tab: Media
`,
  widgets: `
- search: { provider: duckduckgo }
- openweathermap: { apiKey: hunter2-openweather, latitude: 1 }
`,
};
const EMPTY = { order: null, apps: new Map<string, string>(), links: [], boards: [{ id: 'home', name: 'Home' }] };

test('Homepage import: everything in the files either comes or is named, and no key does', () => {
  const found = fromHomepage(FULL);
  const plan = planHomepage(found, EMPTY, { boards: true });
  assert.equal(JSON.stringify([found, plan]).includes('hunter2'), false, 'nothing secret, in the import or the report');

  // The layout's order, then the rest; weight orders apps in a group.
  assert.deepEqual(plan.apps, [
    { group: 'Kitchen', apps: ['Mealie', 'Plex'] },
    { group: 'Movies & TV', apps: ['Router', 'Plex (Movies & TV)', 'Wiki'] },
    { group: 'Office upstairs', apps: ['Cluster app'] },
    { group: 'Printers', apps: ['Laser'] },
  ]);
  assert.deepEqual(plan.links, ['News']);
  const note = Object.fromEntries(plan.notes.map((n) => [n.code, n.names]));
  assert.deepEqual(note.renamed, ['Plex (Movies & TV)']);
  assert.deepEqual(note.cut, ['Office upstairs']);
  assert.deepEqual(note.lifted, ['Printers']);
  assert.deepEqual(note.credentials, ['Router']);
  assert.deepEqual(note.link, ['Wiki']);
  assert.deepEqual(note.icon, ['Wiki', 'Mealie']);
  assert.deepEqual(note.ping, ['Wiki']);
  assert.deepEqual(note.server, ['nas-docker']);
  assert.deepEqual(note.cluster, ['Cluster app']);
  assert.deepEqual(note.nolink, ['Mail']);
  assert.deepEqual(note.empty, ['Later']);
  assert.deepEqual(note.absent, ['From Docker']);
  assert.deepEqual(note.widgets, ['mealie']);
  assert.deepEqual(note.settings, ['theme']);
  assert.deepEqual(note.info, ['search', 'openweathermap']);
  assert.deepEqual(note.layout, ['style', 'initiallyCollapsed']);
  assert.ok(note.option!.includes('showStats') && note.option!.includes('abbr') && note.option!.includes('description'));
  assert.ok('keys' in note);
  assert.deepEqual(plan.notes.find((n) => n.code === 'odd'), { code: 'odd', names: ['services.yaml'], n: 1 });
  assert.deepEqual(found.integrations.sort(), ['pbs', 'plex']);
  assert.equal(found.title, 'The house');

  const plex = found.catalog.groups[1].services[1];
  assert.equal(plex.icon, 'plex.svg');
  assert.equal(plex.check, 'http://192.168.1.10:32400/identity');
  assert.equal(found.catalog.groups[1].services[0].href, 'http://192.168.1.1/');
  assert.ok('order' in validateOrder(plan.order), 'Patchboard takes it as it is');
});

test('Homepage import: a tab becomes a board with its groups, its columns and the ones every tab shows', () => {
  const plan = planHomepage(fromHomepage(FULL), EMPTY, { boards: true });
  assert.deepEqual(plan.boards.map((b) => b.name), ['Home', 'Media'].filter((n) => n !== 'Home'));
  assert.ok(plan.notes.some((n) => n.code === 'board' && n.names?.[0] === 'Home'), 'a board of that name is here, and says so');
  const apps = plan.boards[0].widgets.find((w) => w.type === 'apps')!;
  assert.deepEqual(apps.config, { style: 'tiles', groups: 'Movies & TV\nOffice upstairs\nPrinters', across: '4' });
  const v = validateBoard(plan.boards[0]);
  assert.ok('board' in v);
  assert.deepEqual(v.board.widgets.find((w) => w.type === 'apps')!.config, apps.config, 'every setting is one a board keeps');
  const none = planHomepage(fromHomepage(FULL), EMPTY, { boards: false });
  assert.deepEqual(none.boards, []);
  assert.deepEqual(none.notes.find((n) => n.code === 'tabs')?.names, ['Home', 'Media']);
});

test('Homepage import: what is here stays as it is and is named', () => {
  const found = fromHomepage(FULL);
  const now = { ...EMPTY, apps: new Map([['Mealie', 'Food']]), links: ['News'] };
  const plan = planHomepage(found, now, { boards: true });
  assert.deepEqual(plan.notes.find((n) => n.code === 'already')?.names, ['Mealie', 'News']);
  assert.equal(plan.order.added?.some((a) => a.name === 'Mealie'), false);
  // Again on top of the first: nothing new, nothing changed.
  const once = planHomepage(found, EMPTY, { boards: true });
  const again = planHomepage(found, { ...EMPTY, order: once.order, boards: [...EMPTY.boards, { id: 'media', name: 'Media' }] }, { boards: true });
  assert.deepEqual([again.apps, again.links, again.boards], [[], [], []]);
  assert.deepEqual(again.order, once.order);
});

test('Homepage import: a mistake is placed, never quoted, and nothing is printed', () => {
  const said: unknown[] = [];
  const was = [console.warn, console.error, console.log, process.emitWarning] as const;
  console.warn = console.error = console.log = (...a: unknown[]) => void said.push(...a);
  process.emitWarning = ((w: unknown) => void said.push(w)) as typeof process.emitWarning;
  try {
    for (const bad of ['- A:\n    - B:\n        key: *hunter2\n', '- A: [hunter2', 'a: hunter2\na: hunter2\n'])
      assert.throws(() => fromHomepage(bad), (e: Error) => /services\.yaml/.test(e.message) && !e.message.includes('hunter2'));
    fromHomepage('- A:\n    - B:\n        href: http://b.lan\n        widget: { type: x, key: !hunter2 abc }\n');
    assert.throws(() => fromHomepage({ services: '', settings: '- hunter2' }), /settings\.yaml should be a map/);
  } finally {
    [console.warn, console.error, console.log] = was;
    process.emitWarning = was[3];
  }
  assert.deepEqual(said, []);
});

test('Homepage import: more than Patchboard holds is named, not refused whole', () => {
  const many = '- Big:\n' + Array.from({ length: 310 }, (_, i) => `    - App ${i}:\n        href: http://app${i}.lan\n`).join('');
  const plan = planHomepage(fromHomepage(many), EMPTY, { boards: true });
  assert.equal(plan.order.added?.length, 300);
  assert.equal(plan.notes.find((n) => n.code === 'toomany')?.names?.length, 10);
  assert.ok('order' in validateOrder(plan.order));
});
