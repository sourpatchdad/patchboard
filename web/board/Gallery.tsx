// The widget gallery. Every widget shows as it would on the board: live with
// this server's data, or with made-up sample data, marked Sample, when its app
// isn't connected yet. Pick one and it shows at each size it is good at. Press
// a size to add it, or drag it to its place on the board. Its settings open
// beside it there (Editor.tsx).

import { type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Board, SPAN, spanOf, WIDGET_INFO, type Widget, type WidgetType, widgetInfo, widgetTitle } from '../../shared/board.ts';
import { ALSO_READ, sourceOf, WIDGET_SOURCES } from '../../shared/feeds.ts';
import { HA_WIDGETS } from '../../shared/ha.ts';
import type { HomeAssistantData, Snapshot, SourceState } from '../../shared/types.ts';
import { ConnectOne, providersFor } from '../components/ConnectOne.tsx';
import { Section } from '../components/ui.tsx';
import { locale } from '../lib/region.ts';
import { msg, t } from '../lib/i18n.ts';
import { Sheet } from '../components/Sheet.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { containerMap } from '../lib/services.ts';
import { useNow, useStore, WithSources } from '../lib/store.tsx';
import { KINDS, NEEDS_OWN, needsTerms, widgetReady } from './ready.ts';
import type { Press } from '../lib/lift.ts';
import { useLongPress } from '../lib/longpress.ts';
import { Button } from '../components/Button.tsx';
import { spanLabel } from './WidgetOptions.tsx';

/** Draws one widget: Board's own renderer, handed in so this file doesn't import Board. */
export type RenderWidget = (w: Widget, board: string, now: number) => ReactNode;

const GAP_PX = 24;
/** The board name a preview asks the server for: made-up items for widgets that read the web. */
const SAMPLE_BOARD = 'sample';
/** A preview with nothing saved yet: widgets that need a saved board say so. */
const PEEK_BOARD = 'peek';

const kindOf = (w: WidgetType) => KINDS.find(([, list]) => list.includes(w))?.[0] ?? msg('Other');

/** Words people search with that a widget's own description doesn't use. */
export const ALSO: Partial<Record<WidgetType, string>> = {
  drives: 'disks hard drives smart health',
  downloads: 'download client torrents usenet',
  linkding: 'linkding links saved read later tags',
  leaving: 'maintainerr deletes deleting removed expiring cleanup collections',
  storage: 'disks pool space',
  hosts: 'disks machines computers',
  now: 'playing streams watching',
  cameras: 'frigate nvr security',
  halist: 'home assistant shopping grocery todo to-do chores checklist',
  climate: 'home assistant thermostat heat cool temperature hvac',
  shades: 'home assistant blinds curtains covers',
  people: 'home assistant presence family who is home',
  chores: 'plants watering filter recurring days since household',
  rooms: 'home assistant temperature sensors heatmap climate history',
  miners: 'bitaxe nerdqaxe axeos bitcoin mining hashrate asic',
  managers: 'arr lidarr readarr prowlarr bazarr music books subtitles indexers',
  documents: 'paperless scans paper',
  git: 'gitea forgejo code repositories',
  pictures: 'photos photo frame slideshow immich album family',
  backups: 'backrest restic borg healthchecks cron nightly',
  monitoring: 'netdata prometheus alertmanager grafana alarms',
};

/** Beyond what decides whether a widget is offered: Right now also shows downloads, and Weather and Sun and moon need a town. */
const MORE_READS: Partial<Record<WidgetType, string[]>> = { now: ['qbit', 'transmission', 'deluge', 'sabnzbd', 'nzbget'], weather: ['weather'], sky: ['weather'], changes: ['docker'] };

/** The apps a widget shows, any one of which gives it something to show. None: it needs no app. */
export const widgetReads = (w: WidgetType): string[] => [...(WIDGET_SOURCES[w] ?? ALSO_READ[w] ?? []), ...(MORE_READS[w] ?? [])];

/** Whether none of a widget's apps is connected yet. */
export const waitsForApp = (w: WidgetType, snap: Snapshot | null | undefined): boolean => {
  const reads = widgetReads(w);
  return reads.length > 0 && !reads.some((id) => !!snap?.sources[id as keyof Snapshot['sources']]);
};

/** "Plex, Jellyfin or Emby": the apps that could feed these sources, in one phrase. */
export function appsFor(sources: string[], snap: Snapshot | null | undefined): string {
  const names = [...new Set(providersFor(sources, snap).list.map((i) => i.name))];
  const shown = names.length > 4 ? [...names.slice(0, 3), t('another')] : names;
  return new Intl.ListFormat(locale(), { type: 'disjunction' }).format(shown);
}

/**
 * A widget on a board whose app isn't connected yet: its name, what it
 * needs, and Connect, where it would otherwise be a gap with no reason.
 */
export function NeedsApp({ w }: { w: Widget }) {
  const { snap } = useStore();
  const reads = widgetReads(w.type);
  const { list, running } = providersFor(reads, snap);
  // One of its apps runs here already: name it, and Connect goes straight to it.
  const here = list.find((i) => running.has(sourceOf(i.id)));
  return (
    <Section title={widgetTitle(w) || widgetInfo(w.type).name} className="needs-app">
      <p className="settings-note">
        {here ? t('{name} is running here.', { name: here.name }) : list.length > 3 ? t('Connect an app to fill this in.') : t('Shows once {apps} is connected.', { apps: appsFor(reads, snap) })} <ConnectOne sources={here ? [sourceOf(here.id)] : reads} label={t('Connect')} />
      </p>
    </Section>
  );
}

/** What a widget reads beyond the sources that decide whether it's offered. */
const READS: Partial<Record<WidgetType, string[]>> = { weather: ['weather'], sky: ['weather'], vitals: ['system'], changes: ['docker'] };

/** The sources a widget's preview borrows samples for: what it reads, when none of it is connected. */
export function sampleSources(w: WidgetType, snap: Snapshot | null | undefined): string[] {
  const reads = WIDGET_SOURCES[w] ?? ALSO_READ[w] ?? READS[w] ?? [];
  return reads.some((id) => !!snap?.sources[id as keyof Snapshot['sources']]) ? [] : reads;
}

/** Sample values for widgets that show what you type in, until you type it. Never saved. */
const SAMPLE_FIELDS: Partial<Record<WidgetType, Record<string, string>>> = {
  clocks: { zones: 'Home=America/Chicago\nLondon=Europe/London\nTokyo=Asia/Tokyo' },
  countdown: { events: 'Vacation=2027-03-14\nBirthday=06-21' },
  chores: { chores: 'Water the plants=7\nChange the furnace filter=90' },
  rss: { feeds: 'https://example.com/feed.xml' },
  releases: { repos: 'immich-app/immich' },
  markets: { symbols: 'Apple=AAPL\nBitcoin=BTC' },
};

/** The config a preview draws with: yours, with sample values where yours is still empty. */
function previewConfig(w: Widget, snap: Snapshot | null): { config: Record<string, string> | undefined; sample: boolean } {
  const config = { ...(w.config ?? {}) };
  let sample = false;
  for (const [k, v] of Object.entries(SAMPLE_FIELDS[w.type] ?? {}))
    if (!config[k]?.trim()) {
      config[k] = v;
      sample = true;
    }
  const ha = HA_WIDGETS[w.type];
  if (ha && !config.entities) {
    const all = (snap?.sources.homeassistant?.data as HomeAssistantData | null)?.entities ?? [];
    const picks = all.filter((e) => !ha.domains.length || ha.domains.includes(e.id.split('.')[0])).slice(0, Math.min(ha.max, 4));
    if (picks.length) {
      config.entities = picks.map((e) => e.id).join(',');
      sample = true;
    }
  }
  if (w.type === 'container' && !config.container) {
    const first = [...containerMap(snap).values()].find((c) => c.state === 'running');
    if (first) config.container = first.name;
  }
  return { config: Object.keys(config).length ? config : undefined, sample };
}

/** Widget samples for the gallery, fetched once: one request for every source a preview borrows. */
function useSamples(types: WidgetType[]): Record<string, SourceState> {
  const { snap } = useStore();
  const [samples, setSamples] = useState<Record<string, SourceState>>({});
  const want = [...new Set(types.flatMap((w) => sampleSources(w, snap)))].sort().join(',');
  useEffect(() => {
    if (!want) return;
    let gone = false;
    fetch(`/api/samples?sources=${encodeURIComponent(want)}`)
      .then((r) => (r.ok ? r.json() : { sources: {} }))
      .then((b: { sources: Record<string, SourceState> }) => !gone && setSamples(b.sources))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [want]);
  return samples;
}

/**
 * One widget drawn at its width on the board, scaled down to fit the space it
 * has. A picture, not a control: nothing in it takes a click.
 */
function Preview({ w, columns, colWidth, onScreen, samples, render, thumb = false }: { w: Widget; columns: number; colWidth: number; /** Columns this screen shows: fewer than the board has on a narrow window. */ onScreen: number; samples: Record<string, SourceState>; render: RenderWidget; thumb?: boolean }) {
  const { snap } = useStore();
  const borrow = sampleSources(w.type, snap);
  const lent = Object.fromEntries(borrow.filter((id) => samples[id]).map((id) => [id, samples[id]]));
  return (
    <WithSources sources={lent as Partial<Snapshot['sources']>}>
      <PreviewBody w={w} columns={columns} colWidth={colWidth} onScreen={onScreen} render={render} thumb={thumb} borrowed={borrow.length > 0} />
    </WithSources>
  );
}

function PreviewBody({ w, columns, colWidth, onScreen, render, thumb, borrowed }: { w: Widget; columns: number; colWidth: number; /** Columns this screen shows: fewer than the board has on a narrow window. */ onScreen: number; render: RenderWidget; thumb: boolean; borrowed: boolean }) {
  const { snap } = useStore();
  const now = useNow(15_000);
  const stage = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [tall, setTall] = useState(0);
  const [high, setHigh] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => {
      const s = stage.current;
      const pad = s ? parseFloat(getComputedStyle(s).paddingLeft) + parseFloat(getComputedStyle(s).paddingRight) : 0;
      setRoom(s ? s.clientWidth - pad : 0);
      setHigh(s ? s.clientHeight : 0);
      setTall(inner.current?.offsetHeight ?? 0);
    });
    if (stage.current) ro.observe(stage.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);
  const { config, sample } = previewConfig(w, snap);
  // A narrow window shows fewer columns than the board has: a wide widget spans what's there.
  const span = Math.min(spanOf(w, columns), onScreen);
  const width = Math.round(span * colWidth + (span - 1) * GAP_PX);
  // A picture shows the whole card: a tall one is drawn smaller, never cut through.
  const scale = Math.min(1, room ? room / width : 1, thumb && high && tall ? high / tall : 1);
  // A list is as recognizable by its first rows, and larger for being short.
  const rows = widgetInfo(w.type).options.limit;
  const shown = { ...w, config: thumb && rows && !config?.limit ? { ...config, limit: String(Math.max(rows[1], Math.min(4, rows[0]))) } : config };
  const card = w.type !== 'apps' && w.type !== 'json';
  // Nothing drawn: say what it would show instead of an empty frame.
  const empty = tall < 8;
  const own = NEEDS_OWN[w.type];
  const needs = own ? t(own) : appsFor(WIDGET_SOURCES[w.type] ?? [], snap);
  return (
    <div className={`ws-stage ${thumb ? 'is-thumb' : ''}`} ref={stage}>
      <div className="ws-scale" style={{ width: width * scale, height: empty ? undefined : tall * scale }}>
        <div className={`ws-preview cell-body ${card ? 'is-card' : ''} ${w.config?.view ? `is-${w.config.view}` : ''}`} ref={inner} inert style={{ width, transform: scale < 1 ? `scale(${scale})` : undefined }}>
          {render(shown, borrowed || sample ? SAMPLE_BOARD : PEEK_BOARD, now)}
        </div>
      </div>
      {empty && <p className="ws-empty">{needs ? t('Shows here once {name} is connected.', { name: needs }) : t('No preview for this one.')}</p>}
      {borrowed && !empty && <span className="ws-sample">{t('Sample')}</span>}
    </div>
  );
}

/** A picture that can be taken straight to the board: a mouse drags it, a finger holds it first. */
type Carry = (w: Widget, at: Press) => void;
function useDragOut(w: Widget, onCarry?: Carry) {
  const from = useRef<{ x: number; y: number } | null>(null);
  if (!onCarry) return {};
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      // The button under a picture is only pressed.
      from.current = e.pointerType !== 'touch' && e.button === 0 && !(e.target as Element).closest('.size-add') ? { x: e.clientX, y: e.clientY } : null;
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!from.current || !(e.buttons & 1) || Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) < 5) return;
      from.current = null;
      onCarry(w, { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: e.pointerType });
    },
    onDragStart: (e: { preventDefault: () => void }) => e.preventDefault(),
  };
}

/** One size of a widget: its picture, and the button that adds it. */
function Size({ w, name, only, disabled, columns, colWidth, onScreen, samples, render, onAdd, onCarry }: { w: Widget; name: string; /** The only size there is: nothing to tell apart. */ only: boolean; disabled: boolean; columns: number; colWidth: number; onScreen: number; samples: Record<string, SourceState>; render: RenderWidget; onAdd: (w: Widget) => void; onCarry?: Carry }) {
  const span = Math.min(spanOf(w, columns), onScreen);
  const label = spanLabel(spanOf(w, columns), columns);
  const drag = useDragOut(w, disabled ? undefined : onCarry);
  return (
    <li className="size-card" data-size={w.size} data-carry="" style={{ gridColumn: `span ${span}` }} {...drag}>
      <Preview w={w} columns={columns} colWidth={colWidth} onScreen={onScreen} samples={samples} render={render} />
      <Button className="size-add" disabled={disabled} onClick={() => onAdd(w)} aria-label={only ? t('Add {name}', { name }) : t('Add {name}, {size}', { name, size: spanOf(w, columns) >= columns ? t('Full width') : t('{n} of {total} columns wide', { n: spanOf(w, columns), total: columns }) })}>
        {only ? t('Add') : spanOf(w, columns) >= columns ? t('Add at full width') : t('Add at width {n}', { n: label })}
      </Button>
    </li>
  );
}

/** A widget at each size it is good at. */
function Sizes({ type, make, columns, colWidth, onScreen, samples, render, onAdd, onCarry, onBack, onClose, carrying }: { type: WidgetType; make: (size: Widget['size']) => Widget; columns: number; colWidth: number; onScreen: number; samples: Record<string, SourceState>; render: RenderWidget; onAdd: (w: Widget) => void; onCarry?: Carry; onBack: () => void; onClose: () => void; carrying: boolean }) {
  const { snap } = useStore();
  const info = WIDGET_INFO[type];
  const ready = widgetReady(snap)[type] !== false;
  const waiting = waitsForApp(type, snap);
  const sizes = sizesOf(type, columns, onScreen);
  const ways = sizes.map((size) => make(size));
  const list = useRef<HTMLUListElement>(null);
  const [el, setEl] = useState<HTMLUListElement | null>(null);
  const take = useCallback((card: Element, at: Press) => {
    const w = ways.find((x) => x.size === (card as HTMLElement).dataset.size);
    if (w && ready) onCarry?.(w, at);
  }, [ways.map((w) => w.id).join(), ready]);
  useLongPress(el, '.size-card', take, !!onCarry && !carrying);
  return (
    <Sheet title={t(info.name)} name={t('Add {name}', { name: t(info.name) })} action={<span className="head-words"><Button kind="word" onClick={onBack}>{t('All widgets')}</Button><Button kind="word" onClick={onClose}>{t('Cancel')}</Button></span>} onClose={onClose} className="gallery sizes">
      <p className="settings-note">{t(info.about)}</p>
      {waiting && (
        <p className="ws-needs">
          {providersFor(widgetReads(type), snap).list.length > 3 ? t('Connect an app and this shows your own.') : t('Needs {name}. Connect it and this shows your own.', { name: appsFor(widgetReads(type), snap) })} <ConnectOne sources={widgetReads(type)} label={t('Connect')} />
        </p>
      )}
      <div className="gallery-scroll">
        <ul className="size-grid" ref={(node) => ((list.current = node), setEl(node))} style={{ gridTemplateColumns: `repeat(${onScreen}, minmax(0, 1fr))` }}>
          {ways.map((w) => (
            <Size key={w.size} w={w} name={t(info.name)} only={ways.length === 1} disabled={!ready} columns={columns} colWidth={colWidth} onScreen={onScreen} samples={samples} render={render} onAdd={onAdd} onCarry={onCarry} />
          ))}
        </ul>
        {onCarry && ready && <p className="settings-note">{matchMedia('(hover: none)').matches ? t('Hold a picture to put it where you want it.') : t('Drag a picture to put it where you want it.')}</p>}
      </div>
    </Sheet>
  );
}

/** The sizes that differ on this screen, narrowest first. */
function sizesOf(type: WidgetType, columns: number, onScreen: number): Widget['size'][] {
  const seen = new Set<number>();
  const info = WIDGET_INFO[type];
  // Where two come out alike, the widget's own usual size speaks for both.
  const all = [info.size, ...info.sizes.filter((s) => s !== info.size)].filter((size) => {
    const n = Math.min(spanOf({ id: '', type, size }, columns), onScreen);
    return !seen.has(n) && !!seen.add(n);
  });
  return all.sort((a, b) => SPAN[a] - SPAN[b]);
}

/** A gallery card: the widget at its usual width, drawn once it scrolls into view. */
function Card({ type, columns, colWidth, onScreen, samples, render, taken, onOpen, onCarry }: { type: WidgetType; columns: number; colWidth: number; /** Columns this screen shows: fewer than the board has on a narrow window. */ onScreen: number; samples: Record<string, SourceState>; render: RenderWidget; taken: boolean; onOpen: () => void; onCarry?: Carry }) {
  const { snap } = useStore();
  const ref = useRef<HTMLLIElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setSeen(true), io.disconnect()), { rootMargin: '200px' });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const info = WIDGET_INFO[type];
  const ready = widgetReady(snap)[type] !== false;
  const w: Widget = { id: 'gallery', type, size: info.size };
  const tag = taken ? t('On this board') : waitsForApp(type, snap) ? t('Not connected') : '';
  const sub = t(info.about);
  const drag = useDragOut(w, taken || !ready ? undefined : onCarry);
  return (
    <li ref={ref} className={`gallery-card ${ready ? '' : 'is-waiting'}`}>
      <button type="button" disabled={taken} onClick={onOpen} {...drag} aria-label={[t(info.name), tag, sub].filter(Boolean).join('. ')}>
        <span className="gallery-thumb" aria-hidden>
          {seen && <Preview w={w} columns={columns} colWidth={colWidth} onScreen={onScreen} samples={samples} render={render} thumb />}
        </span>
        <strong>
          {info.name} {tag && <span className="gallery-tag">{tag}</span>}
        </strong>
        <span className="gallery-sub">{sub}</span>
      </button>
    </li>
  );
}

/**
 * Every widget, as a picture of itself. Pick one to see it at each size.
 * `onCarry`: a picture is on its way to the board by hand; `carrying` while it
 * is, when this keeps out of sight but stays, since a finger's touch belongs to it.
 */
export function WidgetGallery({ board, columns, colWidth, onScreen, initialFind = '', render, carrying, onClose, onAdd, onCarry }: { board: Board; columns: number; colWidth: number; /** Columns this screen shows: fewer than the board has on a narrow window. */ onScreen: number; initialFind?: string; render: RenderWidget; carrying: boolean; onClose: () => void; onAdd: (w: Widget) => void; onCarry?: Carry }) {
  const [find, setFind] = useState(initialFind);
  const [kind, setKind] = useState('');
  const [open, setOpen] = useState<WidgetType | null>(null);
  const all = Object.keys(WIDGET_INFO) as WidgetType[];
  const samples = useSamples(all);
  const { snap } = useStore();
  const ready = widgetReady(snap);
  const present = new Set(board.widgets.map((w) => w.type));
  const taken = (w: WidgetType) => !WIDGET_INFO[w].multiple && present.has(w);
  const matches = (w: WidgetType) => {
    const f = find.trim().toLowerCase();
    return !f || `${t(WIDGET_INFO[w].name)} ${WIDGET_INFO[w].name} ${t(WIDGET_INFO[w].about)} ${WIDGET_INFO[w].about} ${needsTerms(w)} ${ALSO[w] ?? ''}`.toLowerCase().includes(f);
  };
  // Showing this server's own data first, then the ones waiting on an app; what's already on the board last.
  const rank = (w: WidgetType) => (taken(w) ? 3 : ready[w] === false ? 2 : waitsForApp(w, snap) ? 1 : 0);
  const shown = all.filter((w) => matches(w) && (!kind || kindOf(w) === kind));
  const make = (type: WidgetType, size: Widget['size'] = WIDGET_INFO[type].size): Widget => {
    let id: string = type;
    if (WIDGET_INFO[type].multiple) for (let n = 1; board.widgets.some((w) => w.id === id) || id === type; n++) id = `${type === 'json' ? 'api' : type}-${n}`;
    return { id, type, size };
  };
  const pick = (type: WidgetType) => {
    // One size and ready to go: nothing to choose, so it goes on the board.
    if (sizesOf(type, columns, onScreen).length === 1 && ready[type] !== false && !waitsForApp(type, snap)) onAdd(make(type));
    else setOpen(type);
  };

  if (open)
    return (
      <Sizes
        type={open}
        make={(size) => make(open, size)}
        columns={columns}
        colWidth={colWidth}
        onScreen={onScreen}
        samples={samples}
        render={render}
        carrying={carrying}
        onAdd={onAdd}
        onCarry={onCarry}
        onClose={onClose}
        onBack={() => setOpen(null)}
      />
    );

  return (
    <Sheet title={t('Add widget')} onClose={onClose} className="gallery">
      <div className="gallery-tools">
        <input className="field palette-input" type="search" placeholder={t('Search widgets: plex, disks, cameras')} aria-label={t('Search widgets')} value={find} onChange={(e) => setFind(e.target.value)} autoFocus />
        <Segmented label={t('Kind')} options={['', ...KINDS.map(([k]) => k)].map((k) => [k, k ? t(k) : t('All')] as const)} value={kind} onChange={setKind} />
      </div>
      <div className="gallery-scroll">
        {shown.length === 0 && <p className="settings-note">{t('No widget matches "{find}".', { find: find.trim() })}</p>}
        {(kind ? [kind] : [...KINDS.map(([k]) => k), msg('Other')]).map((k) => {
          const list = shown.filter((w) => kindOf(w) === k).sort((a, b) => rank(a) - rank(b));
          if (!list.length) return null;
          return (
            <section key={k} className="gallery-kind" aria-label={t(k)}>
              {!kind && <h3>{t(k)}</h3>}
              <ul className="gallery-grid">
                {list.map((w) => (
                  <Card key={w} type={w} columns={columns} colWidth={colWidth} onScreen={onScreen} samples={samples} render={render} taken={taken(w)} onOpen={() => pick(w)} onCarry={onCarry && ((_, at) => onCarry(make(w), at))} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}
