// Settings. Connections and the catalog live on the server and are shared by
// every device; everything else is a per-device preference (appearance.ts).
// Themes are data in themes.ts, so this page renders whatever is there.

import { HELP } from '../lib/docs.ts';
import { HoldButton } from '../components/Hold.tsx';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useUrlChoice } from '../lib/url.ts';
import { useLanding } from '../lib/landing.ts';
import type { SelfCheck } from '../../shared/types.ts';
import { Section } from '../components/ui.tsx';
import { SignIn } from '../components/SignIn.tsx';
import { SecuritySummary } from '../components/SecuritySummary.tsx';
import { BrandName } from '../components/BrandName.tsx';
import { PhoneTabs } from '../components/PhoneTabs.tsx';
import { AppIconSection } from '../components/AppIcon.tsx';
import { ApiKeys } from '../components/ApiKeys.tsx';
import { HeaderSettings } from '../components/HeaderSettings.tsx';
import { THRESHOLDS, type ThresholdState } from '../../shared/setup.ts';
import {
  ACCENTS,
  type Appearance,
  exportAppearance,
  importAppearance,
  resetAppearance,
  setAppearance,
  THEMES,
  tokensFor,
  useAppearance,
} from '../lib/appearance.ts';
import { contrast, FONTS, type FontSet } from '../lib/themes.ts';
import { useNow, useStore } from '../lib/store.tsx';
import { agoLong } from '../lib/format.ts';
import { SelfUpdate } from '../components/Updater.tsx';
import { VersionLine } from '../components/WhatsNew.tsx';
import { CURRENCIES, currency, locale, money, num, REGIONS } from '../lib/region.ts';
import { LANGUAGES, msg, t as tr } from '../lib/i18n.ts';
import { copyText } from '../lib/copy.ts';
import { Devices } from '../components/Devices.tsx';
import { tabKeys } from '../lib/tabs.ts';
import { Busy } from '../components/Busy.tsx';
import { Integrations, NOTIFY } from './settings/Integrations.tsx';
import { SignedInAccounts } from './settings/SignedInAccounts.tsx';
import { SavedSecrets } from './settings/SavedSecrets.tsx';
import { CatalogCheck } from './settings/CatalogCheck.tsx';
import { SetupFile } from './settings/SetupFile.tsx';

type Tab = 'look' | 'home' | 'devices' | 'alerts' | 'connections' | 'activity';

type Part = 'integrations' | 'access' | 'apps' | 'backup';
const PARTS: [Part, string][] = [
  ['integrations', msg('All connections')],
  ['access', msg('Sign-in and keys')],
  ['apps', msg('App catalog')],
  ['backup', msg('Backup')],
];
const TABS: [Tab, string, string][] = [
  ['look', msg('Look'), msg('This browser only. A new browser starts from the last look you saved.')],
  ['home', msg('Home'), msg("This browser only. A board's widgets are shared.")],
  ['devices', msg('Devices'), msg('Wall tablets, e-ink panels and family phones, set up from here.')],
  ['alerts', msg('Alerts'), msg('What counts as trouble, and where you hear about it. Shared by every device.')],
  ['connections', msg('Connections'), msg('Shared by every device.')],
  ['activity', msg('Activity'), msg('Who changed what, newest first.')],
];

export function Settings() {
  const a = useAppearance();
  const [tab, setTab] = useUrlChoice<Tab>('tab', ['look', 'home', 'devices', 'alerts', 'connections', 'activity'], 'look', true, ['part', 'device']);
  // Connections is four pages in one: each part on its own, so none is a long scroll away.
  const [part, setPart] = useUrlChoice<Part>('part', ['integrations', 'access', 'apps', 'backup'], 'integrations', true);
  const { hash, search } = useLocation();
  useEffect(() => {
    if (hash === '#catalog' || new URLSearchParams(search).get('import') === 'homepage') setPart('apps');
  }, [hash, search]);
  // A way to be told about trouble lives under Alerts: a link to one in Connections lands there.
  useEffect(() => {
    const setup = new URLSearchParams(search).get('setup');
    if (setup && NOTIFY.has(setup) && tab !== 'alerts') setTab('alerts');
  }, [search]);
  // Older links point at #catalog.
  useEffect(() => {
    if (hash === '#catalog' && tab !== 'connections') setTab('connections');
  }, [hash]);
  useLanding(!!useStore().snap && (tab === 'connections' || tab === 'home'));
  const groupLabels: Partial<Record<keyof Appearance, string>> = { homeStatusSize: msg('Status size'), homeClockSize: msg('Clock size'), homeWeather: msg('Weather view'), homeApps: msg('App appearance'), clock24: msg('Time format'), temp: msg('Temperature units'), scheme: msg('Color mode'), icons: msg('Service icons'), appIcon: msg('App icon'), font: msg('Typeface'), density: msg('Density') };
  const seg = <K extends keyof Appearance>(key: K, options: [Appearance[K], string][], disabled = false) => (
    <div className="seg" role="group" aria-label={tr(groupLabels[key] ?? '')}>
      {options.map(([v, label]) => (
        <button key={String(v)} type="button" disabled={disabled} aria-pressed={a[key] === v} onClick={() => setAppearance({ [key]: v } as Partial<Appearance>)}>
          {tr(label)}
        </button>
      ))}
    </div>
  );

  return (
    <div className="page settings">
      <div className="page-head">
        <h1 className="page-title">{tr('Settings')}</h1>
      </div>
      <FinishSetup />
      <div className="seg settings-tabs" role="tablist" aria-label={tr('Settings')} onKeyDown={tabKeys}>
        {TABS.map(([v, label]) => (
          <button key={v} type="button" role="tab" tabIndex={tab === v ? 0 : -1} aria-selected={tab === v} onClick={() => setTab(v)}>
            {tr(label)}
          </button>
        ))}
      </div>
      <p className="page-lede">{tr(TABS.find((t) => t[0] === tab)![2])}</p>

      <div className="settings-grid">
      {tab === 'look' && (
      <>
      <BrandName>
        <label className="check brand-show">
          <input type="checkbox" checked={a.showName} onChange={(e) => setAppearance({ showName: e.target.checked })} />
          <span>{tr('Show the name in the top bar on this browser')}</span>
        </label>
      </BrandName>

      {/* The kind of screen comes first: e-ink sets aside the theme, mode and
          accent under it, and nothing above the choice moves when it does. */}
      <Section title="Theme" className="span-all">
        <div className="look-screen">
          <span id="look-screen">{tr('Screen')}</span>
          <div className="seg" role="group" aria-labelledby="look-screen">
            {(
              [
                ['', msg('Standard')],
                ['bw', msg('E-ink')],
                ['color', msg('Color e-ink')],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={(a.eink ? (a.einkColor ? 'color' : 'bw') : '') === v}
                onClick={() => setAppearance({ eink: v !== '', einkColor: v === 'color' })}
              >
                {tr(label)}
              </button>
            ))}
          </div>
        </div>
        {a.eink ? (
          <p className="settings-note">{tr('For an e-ink reader or panel: no motion, and one redraw a minute. Only this screen changes; a wall device is set from Devices.')}</p>
        ) : (
          <>
            <div className="theme-grid">
              {THEMES.map((t) => (
                <ThemeCard key={t.id} id={t.id} name={t.name} note={t.note} active={a.theme === t.id} />
              ))}
              <ThemeCard id="custom" name={tr('Custom')} note={msg('Your background, text and accent.')} active={a.theme === 'custom'} />
            </div>
            {a.theme === 'custom' && <CustomBuilder />}
            <div className="look-row">
              <div>
                <span>{tr('Mode')}</span>
                {seg(
                  'scheme',
                  [
                    ['auto', msg('Match the system')],
                    ['dark', msg('Dark')],
                    ['light', msg('Light')],
                  ],
                  a.theme === 'custom',
                )}
                {a.theme === 'custom' && <p className="settings-note">{tr('A custom theme turns light or dark with its background color.')}</p>}
              </div>
              <div>
                <span>{tr('Accent')}</span>
                <div className="swatches">
                  <button type="button" className="swatch swatch-theme" aria-pressed={a.accent === 'default'} title={tr("The theme's own")} aria-label={tr("The theme's own accent")} onClick={() => setAppearance({ accent: 'default' })} />
                  {ACCENTS.map((c) => (
                    <button key={c.id} type="button" className="swatch" style={{ background: document.documentElement.dataset.scheme === 'light' ? c.light : c.dark }} aria-pressed={a.accent === c.id} aria-label={c.name} title={c.name} onClick={() => setAppearance({ accent: c.id })} />
                  ))}
                  <label className={`swatch swatch-pick ${a.accent === 'custom' ? 'is-on' : ''}`} title={tr('Any color')} style={a.accent === 'custom' ? { background: a.accentHex } : undefined}>
                    <input type="color" value={a.accentHex} onChange={(e) => setAppearance({ accent: 'custom', accentHex: e.target.value })} aria-label={tr('Pick any accent color')} />
                    <span aria-hidden>+</span>
                  </label>
                </div>
              </div>
            </div>
          </>
        )}
      </Section>

      {/* Three columns on a wide screen, each a group that reads top to
          bottom: how it looks, what a phone shows, where and how you read. */}
      <div className="look-cols span-all">
      <div className="look-col">
      <Section title="Type">
        {/* Each tile is set in the face it picks, the way a theme's card wears its colors. */}
        <div className="font-tiles" role="group" aria-label={tr(groupLabels.font ?? '')}>
          {(['theme', ...Object.keys(FONTS)] as Appearance['font'][]).map((k) => {
            const f = FONTS[k === 'theme' ? (THEMES.find((x) => x.id === a.theme)?.fonts ?? 'geist') : k];
            return (
              <button key={k} type="button" className="font-tile" aria-pressed={a.font === k} onClick={() => setAppearance({ font: k })}>
                <b style={{ fontFamily: f.display, fontWeight: f.weight }} aria-hidden>Aa</b>
                <span>{k === 'theme' ? tr("Theme's own") : tr(FONTS[k].label)}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Density">
        <div className="choice-row">
          {seg('density', [
            ['compact', msg('Compact')],
            ['comfortable', msg('Comfortable')],
            ['large', msg('Large')],
          ])}
        </div>
      </Section>

      <Section title="Service icons">
        <div className="choice-row">
          {seg('icons', [
            ['mono', msg('Grayscale')],
            ['color', msg('Full color')],
          ])}
        </div>
      </Section>

      <AppIconSection />
      </div>
      <div className="look-col">
      <PhoneTabs />
      </div>
      <div className="look-col">
      <Section title="Language and region">
        <div className="region-picks">
          <label>
            <span>{tr('Language')}</span>
            <select
              className="field"
              value={a.lang}
              onChange={(e) => {
                setAppearance({ lang: e.target.value });
                // Every word on the page changes: draw it again.
                location.reload();
              }}
            >
              <option value="">{tr('Match this browser')}</option>
              {LANGUAGES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{tr('Dates and numbers')}</span>
            <select className="field" value={a.locale} onChange={(e) => setAppearance({ locale: e.target.value })}>
              <option value="">{tr('Match this browser')}</option>
              {REGIONS.map(([tag, name]) => (
                <option key={tag} value={tag}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{tr('Prices in')}</span>
            <select className="field" value={a.currency} onChange={(e) => setAppearance({ currency: e.target.value })}>
              <option value="">{tr("The region's own ({currency})", { currency: currency() })}</option>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="choice-row">
          {seg('clock24', [
            [false, msg('12-hour')],
            [true, msg('24-hour')],
          ])}
          {seg('temp', [
            ['f', '°F'],
            ['c', '°C'],
            ['both', msg('Both')],
          ])}
        </div>
        <p className="settings-note">
          {tr('Here: {sample}.', {
            sample: [
              new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
              new Date().toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', hour12: !a.clock24 }),
              num(1234567.89, 2),
              money(1234.5, currency(), 2),
            ].join(', '),
          })}
        </p>
      </Section>

      <Section title="Keyboard">
        <label className="check">
          <input type="checkbox" checked={a.keys} onChange={(e) => setAppearance({ keys: e.target.checked })} />
          {tr('Single-key shortcuts')}
        </label>
        <p className="settings-note">{tr('? lists them. Turn them off for speech input; Ctrl K always works.')}</p>
      </Section>

      <Portability />
      </div>
      </div>

      </>
      )}
      {tab === 'home' && (
      <>
      <Section title="Home header" id="home-header" className="span-all">
        <HeaderSettings />
      </Section>

      <Section title="Default app appearance">
        <div className="choice-row">
          {seg('homeApps', [
            ['tiles', msg('Tiles with a live number')],
            ['patchbay', msg('Icons')],
          ])}
        </div>
        <p className="settings-note">
          {tr('An Apps widget can have its own look, set in Arrange board.')}
        </p>
      </Section>

      </>
      )}
      {tab === 'connections' && (
        <>
          <div className="seg settings-tabs settings-parts span-all" role="tablist" aria-label={tr('Connections')} onKeyDown={tabKeys}>
            {PARTS.map(([v, label]) => (
              <button key={v} type="button" role="tab" tabIndex={part === v ? 0 : -1} aria-selected={part === v} onClick={() => setPart(v)}>
                {tr(label)}
              </button>
            ))}
          </div>
          {part === 'integrations' && (
            <>
              <Integrations />
              <SignedInAccounts />
            </>
          )}
          {part === 'access' && (
            <>
              <SecuritySummary />
              <SignIn />
              <SavedSecrets />
              <ApiKeys />
            </>
          )}
          {part === 'apps' && <CatalogCheck />}
          {part === 'backup' && <SetupFile />}
        </>
      )}
      {tab === 'devices' && <Devices />}
      {tab === 'alerts' && (
        <>
          {/* Where you hear about trouble, and the weekly note sent there, side by side. */}
          <div className="alerts-top span-all">
            <Integrations which="notify" />
            <Digest />
          </div>
          <Alerts />
        </>
      )}
      {tab === 'activity' && <Activity />}
      </div>
      <AppVersion />
    </div>
  );
}

/**
 * What first run left for later, in one quiet line at the top: the town for
 * the weather and a password. Gone once both are set, or hidden here.
 */
function FinishSetup() {
  const { snap } = useStore();
  const [auth, setAuth] = useState<{ mode: string; locked?: boolean } | null>(null);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('pb-finish-hidden') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (hidden || snap?.demo || snap?.readOnly) return;
    void fetch('/api/auth/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then(setAuth)
      .catch(() => {});
  }, [hidden]);
  if (!snap || hidden || snap.demo || snap.readOnly || snap.household) return null;
  const items: [string, string][] = [];
  if (!snap.sources.weather) items.push([tr('Set your town'), '/settings?tab=connections&setup=weather']);
  if (auth?.mode === 'none' && !auth.locked) items.push([tr('Turn on a password'), '/settings?tab=connections&part=access']);
  if (!items.length) return null;
  return (
    <p className="finish-setup">
      <span>{tr('Finish setup')}</span>
      {items.map(([label, to]) => (
        <Link key={to} to={to}>
          {label}
        </Link>
      ))}
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem('pb-finish-hidden', '1');
          } catch {
            /* comes back next visit */
          }
        }}
      >
        {tr('Hide')}
      </button>
    </p>
  );
}
/** Patchboard's version, whether a newer image is out, and updating it from here. */
function AppVersion() {
  const { snap } = useStore();
  const now = useNow(60_000);
  const [check, setCheck] = useState<SelfCheck | undefined>();
  const [busy, setBusy] = useState(false);
  const me = snap?.self;
  if (!me) return null;
  const c = check ?? me.check;
  const newer = !!(me.container && snap.updates[me.container]);
  const ro = !!snap.readOnly;
  const status = newer
    ? tr('A newer image is out.')
    : c?.state === 'current'
      ? tr('Up to date, checked {when}.', { when: agoLong(c.at, now) })
      : c?.state === 'unknown'
        ? `${tr("Can't check for updates.")} ${c.reason ?? ''}`
        : tr('Not checked yet.');
  const checkNow = async () => {
    setBusy(true);
    const res = await fetch('/api/self/check', { method: 'POST', headers: { 'X-Patchboard': 'action' } }).catch(() => null);
    const body = res?.ok ? ((await res.json()) as { check?: SelfCheck }) : null;
    if (body?.check) setCheck(body.check);
    setBusy(false);
  };
  return (
    <div className="app-version">
      {/* Opens What's new: every release's notes, and the update when there is one. */}
      <VersionLine />
      <span className={newer ? 'warn-text' : undefined}>{status}</span>
      {!ro && (
        <button type="button" className="text-button" aria-disabled={busy || undefined} onClick={() => !busy && void checkNow()}>
          <Busy on={!!(busy)} word={tr('Checking...')}>{tr('Check now')}</Busy>
        </button>
      )}
      {/* Update shows when there is one, or when Patchboard can't tell; never beside "Up to date". */}
      {!ro && me.container && snap.features?.includes('updates') && (newer || c?.state !== 'current') && <SelfUpdate name={me.container} waiting={newer} />}
      <span className="app-help">
        {tr('Help:')}{' '}
        <a href={HELP.tour} target="_blank" rel="noreferrer">
          {tr('tour')}
        </a>
        ,{' '}
        <a href={HELP.integrations} target="_blank" rel="noreferrer">
          {tr('connecting apps')}
        </a>
        ,{' '}
        <a href={HELP.configuration} target="_blank" rel="noreferrer">
          {tr('configuration')}
        </a>
      </span>
    </div>
  );
}

function ThemeCard({ id, name, note, active }: { id: string; name: string; note: string; active: boolean }) {
  const a = useAppearance();
  const light = a.scheme === 'light' || (a.scheme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  const t = tokensFor({ ...a, theme: id, accent: 'default' }, id !== 'custom' && light ? 'light' : 'dark');
  return (
    <button type="button" className="theme-card" aria-pressed={active} title={tr(note)} onClick={() => setAppearance({ theme: id })}>
      {/* A miniature of the theme: a title bar, two tiles, a health strip. */}
      <span className="theme-mini" style={{ background: t.bg, borderColor: t.line }} aria-hidden>
        <i style={{ background: t.head, width: '38%' }} />
        <span className="theme-mini-row">
          <b style={{ background: t.raised, borderColor: t.lineSoft }}>
            <i style={{ background: t.ink2 }} />
          </b>
          <b style={{ background: t.raised, borderColor: t.lineSoft }}>
            <i style={{ background: t.ink3 }} />
          </b>
        </span>
        <span className="theme-mini-sq">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
            <u key={n} style={{ background: n === 5 ? t.crit : t.accent }} />
          ))}
        </span>
      </span>
      <strong>{name}</strong>
    </button>
  );
}

function CustomBuilder() {
  const a = useAppearance();
  const t = tokensFor({ ...a, theme: 'custom', accent: 'default' }, 'dark');
  const ratio = contrast(t.ink3, t.bg);
  const pick = (key: 'bg' | 'ink' | 'accent', label: string) => (
    <label className="color-field" style={{ ['--swatch' as string]: a.custom[key] }}>
      <input type="color" value={a.custom[key]} onChange={(e) => setAppearance({ theme: 'custom', custom: { ...a.custom, [key]: e.target.value } })} />
      <span>{label}</span>
      <code>{a.custom[key]}</code>
    </label>
  );
  return (
    <div className="custom-builder">
      {pick('bg', tr('Background'))}
      {pick('ink', tr('Text'))}
      {pick('accent', tr('Accent'))}
      <p className={`settings-note ${ratio < 4.5 ? 'warn-text' : ''}`}>
        {ratio < 4.5
          ? tr('Quiet text contrast {ratio}:1. Below 4.5:1, small labels get hard to read; move the text and background further apart.', { ratio: ratio.toFixed(1) })
          : tr('Quiet text contrast {ratio}:1, readable.', { ratio: ratio.toFixed(1) })}
      </p>
    </div>
  );
}

/** Copy settings to another device, or start over. */
function Portability() {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <Section title="Carry these settings">
      <div className="choice-row">
        <button
          type="button"
          className="button button-quiet"
          onClick={async () => {
            setMsg((await copyText(exportAppearance())) ? tr('Copied. Paste it into Settings on the other device.') : tr('This browser didn’t copy. Try again from another browser.'));
          }}
        >
          {tr('Copy settings')}
        </button>
        <HoldButton
          danger
          hint={tr('Hold to reset')}
          onConfirm={() => {
            resetAppearance();
            setMsg(tr('Back to the defaults.'));
          }}
        >
          {tr('Reset to defaults')}
        </HoldButton>
      </div>
      <div className="import-row">
        <input className="field" placeholder={tr('Paste settings here')} aria-label={tr('Paste settings here')} value={text} onChange={(e) => setText(e.target.value)} />
        <button
          type="button"
          className="button button-quiet"
          disabled={!text.trim()}
          onClick={() => {
            const ok = importAppearance(text);
            setMsg(ok ? tr('Applied.') : tr("That isn't a Patchboard settings string. Use Copy settings on the other device."));
            if (ok) setText('');
          }}
        >
          {tr('Apply')}
        </button>
      </div>
      {msg && <p className="settings-note" role="status">{msg}</p>}
    </Section>
  );
}
interface AuditRow {
  id: number;
  at: number;
  who: string;
  action: string;
  target: string;
  detail?: string;
}

const ACTION_TEXT: Record<string, string> = {
  'container.restart': msg('restarted'),
  'container.stop': msg('stopped'),
  'container.start': msg('started'),
  'container.update': msg('updated'),
  'container.rollback': msg('rolled back an update'),
  'board.save': msg('saved the Home board'),
  'board.reset': msg('reset the Home board'),
  'apps.order': msg('rearranged the apps'),
  'apps.order.reset': msg('put the apps back in catalog order'),
  'secret.set': msg('saved the key'),
  'secret.delete': msg('removed the key'),
  'icon.upload': msg('uploaded an icon'),
  'pages.save': msg('customized a page'),
  'setup.import': msg('restored a setup file'),
  'update.dismiss': msg('dismissed an image update mark for'),
  'trakt.connect': msg('started a Trakt sign-in'),
  'trakt.disconnect': msg('disconnected Trakt'),
  'auth.signin': msg('signed in'),
  'household.add': msg('made a household link'),
  'household.remove': msg('removed a household device'),
  'household.join': msg('opened its household link'),
  'household.view': msg('changed what a household device shows'),
  'auth.failed': msg('failed to sign in'),
  'auth.hosts': msg('changed the addresses Patchboard answers on'),
  'auth.off': msg('turned sign-in off'),
  'board.add': msg('added a board'),
  'board.delete': msg('deleted a board'),
  'brand.save': msg('renamed the dashboard'),
  'setup.save': msg('saved the settings for'),
  'setup.find-key': msg('connected with the key from its settings'),
  'digest.save': msg('changed the weekly summary'),
  'update.hold': msg('held the version of'),
  'update.release': msg('released the version hold on'),
  'digest.send': msg('sent the weekly summary'),
  'setup.remove': msg('removed the connection'),
  'setup.test': msg('tested the connection to'),
  'setup.thresholds': msg('changed the alert thresholds'),
  'wake': msg('woke'),
  'downloads.pause': msg('paused every download in'),
  'downloads.resume': msg('resumed every download in'),
  'downloads.altspeed': msg('switched alternative speed limits in'),
  'downloads.item.pause': msg('paused'),
  'downloads.item.resume': msg('resumed'),
  'downloads.item.remove': msg('removed the download'),
  'arr.search': msg('searched again for'),
  'arr.retry': msg('tried another release for'),
  'arr.remove': msg('removed from the queue'),
  'requests.approve': msg('approved'),
  'requests.decline': msg('declined'),
  'ha.toggle': msg('switched'),
  'ha.run': msg('ran'),
  'proxmox.start': msg('started'),
  'proxmox.shutdown': msg('shut down'),
  'proxmox.reboot': msg('rebooted'),
};

/** What an action was done to, in words: a title or name over an id. */
function auditSubject(r: AuditRow): string | undefined {
  if (r.action.startsWith('auth.')) return undefined;
  if (r.action.startsWith('requests.')) return r.detail || tr('request {id}', { id: r.target });
  if (r.action.startsWith('setup.') && r.action !== 'setup.thresholds' && r.action !== 'setup.import') return INTEGRATIONS.find((i) => i.id === r.target)?.name ?? r.target;
  return r.detail && (r.action.startsWith('downloads.item.') || r.action.startsWith('arr.')) ? r.detail : r.target;
}

/** Who changed what, newest first: every action, update, board edit and sign-in. */
function Activity() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  useEffect(() => {
    void (async () => setRows(await (await fetch('/api/audit')).json()))();
  }, []);
  return (
    <Section title="Activity" count={rows ? tr('{n} recent', { n: rows.length }) : undefined} className="span-all">
      {!rows?.length ? (
        <p className="settings-note">{tr('Nothing yet. Container actions, updates, board changes and sign-ins show here, with who did each.')}</p>
      ) : (
        <ul className="audit">
          {rows.slice(0, 60).map((r) => (
            <li key={r.id}>
              <span className={`mono audit-who${r.who === 'local' ? ' is-local' : ''}`}>{r.who}</span>
              <span>
                {ACTION_TEXT[r.action] ? tr(ACTION_TEXT[r.action]) : r.action.replace(/[._]/g, ' ')}
                {auditSubject(r) && !['board.save', 'board.reset', 'apps.order', 'apps.order.reset', 'icon.upload', 'pages.save', 'brand.save', 'trakt.connect', 'trakt.disconnect', 'setup.import', 'setup.thresholds'].includes(r.action) && (
                  <>
                    {' '}
                    <span className={r.action.startsWith('container.') || r.action.startsWith('secret.') || r.action.startsWith('update.') ? 'ident' : undefined}>{auditSubject(r)}</span>
                  </>
                )}
                {r.detail && r.action.startsWith('auth.') ? <span className="ledger-aside"> {tr('from {place}', { place: r.detail })}</span> : null}
              </span>
              <time>{agoLong(r.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
/** Settings, Alerts: thresholds with sensible defaults, one form, saved together. */
/**
 * The weekly summary: off until turned on, sent on the day and hour picked to
 * the channels above. The preview is what it would say right now.
 */
function Digest() {
  const ro = !!useStore().snap?.readOnly;
  const [d, setD] = useState<{ on: boolean; day: number; hour: number; preview: { title: string; body: string }; channels: string[] } | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    void fetch('/api/digest')
      .then((r) => r.json())
      .then(setD)
      .catch(() => {});
  useEffect(load, []);
  if (!d) return null;
  const save = async (patch: Partial<{ on: boolean; day: number; hour: number }>) => {
    setNote(null);
    const res = await fetch('/api/digest', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-patchboard': 'action' }, body: JSON.stringify(patch) }).catch(() => null);
    if (!res?.ok) return setNote({ ok: false, text: (await res?.json().catch(() => ({})))?.error ?? tr('Not saved: Patchboard did not answer') });
    load();
  };
  const sendNow = async () => {
    setBusy(true);
    setNote(null);
    const res = await fetch('/api/digest/send', { method: 'POST', headers: { 'x-patchboard': 'action' } }).catch(() => null);
    setNote(res?.ok ? { ok: true, text: tr('Sent. It should land wherever alerts do.') } : { ok: false, text: (await res?.json().catch(() => ({})))?.error ?? tr('Not sent: Patchboard did not answer') });
    setBusy(false);
  };
  const none = !d.channels.length;
  // Sunday, November 29, 2026 starts the week the names are read from.
  const weekday = (i: number) => new Date(2026, 10, 29 + i).toLocaleDateString(locale(), { weekday: 'long' });
  const hourName = (h: number) => new Date(2026, 10, 29, h).toLocaleTimeString(locale(), { hour: 'numeric' });
  return (
    <Section title="Weekly summary" className="span-all digest">
      <label className="check">
        <input type="checkbox" checked={d.on} disabled={ro || none} onChange={(e) => void save({ on: e.target.checked })} />
        {tr('Send a summary of the week')}
      </label>
      {none ? (
        <p className="settings-note">{tr('Set up a way to be told above first.')}</p>
      ) : (
        <div className="choice-row digest-when">
          <select className="field" aria-label={tr('Day')} value={d.day} disabled={ro || !d.on} onChange={(e) => void save({ day: Number(e.target.value) })}>
            {Array.from({ length: 7 }, (_, i) => (
              <option key={i} value={i}>
                {weekday(i)}
              </option>
            ))}
          </select>
          <select className="field" aria-label={tr('Hour')} value={d.hour} disabled={ro || !d.on} onChange={(e) => void save({ hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {hourName(h)}
              </option>
            ))}
          </select>
        </div>
      )}
      <figure className="digest-preview" aria-label={tr('What it would say now')}>
        <strong>{d.preview.title}</strong>
        {d.preview.body.split('\n').map((l) => (
          <span key={l}>{l}</span>
        ))}
      </figure>
      {!ro && !none && (
        <button type="button" className="button button-quiet" disabled={busy} onClick={() => void sendNow()}>
          <Busy on={!!(busy)} word={tr('Sending...')}>{tr('Send one now')}</Busy>
        </button>
      )}
      {note && (
        <p className={note.ok ? 'settings-note' : 'crit-text'} role="status">
          {note.text}
        </p>
      )}
    </Section>
  );
}

// Numbers typed but not saved, kept while you look at another tab.
let alertsDraft: Record<string, string> | null = null;

function Alerts() {
  const { snap } = useStore();
  const readOnly = !!snap?.readOnly;
  const { temp: unit } = useAppearance();
  const [state, setState] = useState<ThresholdState[] | null>(null);
  const [values, setValuesNow] = useState<Record<string, string>>({});
  const setValues = (v: Record<string, string>) => {
    alertsDraft = v;
    setValuesNow(v);
  };
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const take = (list: ThresholdState[], keep?: Record<string, string> | null) => {
    setState(list);
    alertsDraft = null;
    setValuesNow({ ...Object.fromEntries(list.map((t) => [t.name, t.value])), ...keep });
    if (keep) alertsDraft = keep;
  };
  useEffect(() => {
    void fetch('/api/setup/thresholds')
      .then((r) => r.json())
      .then((b) => take(b.thresholds as ThresholdState[], alertsDraft));
  }, []);
  if (!state) return null;
  const changed = state.some((t) => !t.locked && (values[t.name] ?? '') !== t.value);
  // A number outside its range is caught at the field, before Save.
  const outside = (t: (typeof THRESHOLDS)[number]) => {
    const v = (values[t.name] ?? '').trim();
    if (t.kind !== 'number' || !v || state.find((x) => x.name === t.name)?.locked) return false;
    const n = Number(v);
    return !Number.isFinite(n) || (t.min !== undefined && n < t.min) || (t.max !== undefined && n > t.max);
  };
  // A warning at or above its alarm would never show: say so at the warning.
  const above = (t: (typeof THRESHOLDS)[number]) => {
    if (!t.name.includes('_WARN')) return false;
    const pair = THRESHOLDS.find((x) => x.name === t.name.replace('_WARN', '_CRIT'));
    if (!pair || outside(t) || outside(pair)) return false;
    const num = (x: (typeof THRESHOLDS)[number]) => Number((values[x.name] ?? '').trim() || x.default);
    return num(t) >= num(pair);
  };
  const invalid = THRESHOLDS.some((t) => outside(t) || above(t));
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const body = Object.fromEntries(state.filter((t) => !t.locked).map((t) => [t.name, values[t.name] ?? '']));
      const res = await fetch('/api/setup/thresholds', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-patchboard': 'action' }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      take(j.thresholds);
      setMsg({ ok: true, text: tr('Saved. Needs attention uses the new numbers now.') });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  // Drive temperatures are stored in °C; show the °F equivalent beside them.
  const asF = (c: string) => (c && Number.isFinite(Number(c)) ? `${Math.round(Number(c) * 1.8 + 32)}°F` : '');
  // Thresholds for things this server has: no tire pressures without a car.
  const has = (ids: string[]) => ids.some((id) => !!snap?.sources[id as keyof NonNullable<typeof snap>['sources']]);
  const shown = (g: string) => (g === 'Car' ? has(['tessie']) : g === 'Sync' ? has(['syncthing']) : g === 'Drives' ? has(['truenas', 'scrutiny', 'unraid', 'synology', 'qnap']) : true);
  const groups = [...new Set(THRESHOLDS.map((t) => t.group))].filter(shown);
  return (
    <>
      {groups.map((g) => (
        <Section key={g} title={g}>
          <div className="thresholds">
            {THRESHOLDS.filter((t) => t.group === g).map((t) => {
              const st = state.find((x) => x.name === t.name)!;
              return (
                <label key={t.name} className="threshold">
                  <span className="threshold-label">{tr(t.label)}</span>
                  <span className="threshold-input">
                    {st.locked ? (
                      <span className="setup-locked">
                        {tr('{value} (set in the environment, {name})', { value: `${st.value || tr('none')} ${t.unit ?? ''}`.trim(), name: t.name })}
                      </span>
                    ) : (
                      <>
                        <input
                          className={`field ${t.kind === 'number' ? 'field-num' : ''}`}
                          type={t.kind === 'number' ? 'number' : 'text'}
                          inputMode={t.kind === 'number' ? 'numeric' : undefined}
                          min={t.min}
                          max={t.max}
                          placeholder={t.kind === 'list' ? 'example.com' : t.kind === 'pairs' ? 'Laptop=7' : t.default}
                          value={values[t.name] ?? ''}
                          disabled={readOnly}
                          aria-invalid={outside(t) || above(t) || undefined}
                          aria-describedby={`hint-${t.name}`}
                          onChange={(e) => setValues({ ...values, [t.name]: e.target.value })}
                        />
                        {t.unit && <span className="threshold-unit">{tr(t.unit)}</span>}
                        {t.unit === '°C' && unit === 'f' && <span className="threshold-unit">{asF(values[t.name] ?? '')}</span>}
                      </>
                    )}
                  </span>
                  <small className="threshold-hint" id={`hint-${t.name}`}>
                    {outside(t) && <span className="crit-text" role="alert">{tr('Between {min} and {max}.', { min: String(t.min), max: String(t.max) })} </span>}
                    {above(t) && <span className="crit-text" role="alert">{tr('Lower than the alarm.')} </span>}
                    {tr(t.hint)}
                    {t.kind === 'number' && !st.locked && ` ${tr('Default {value}.', { value: `${t.default}${t.unit === '°C' ? '°C' : t.unit?.startsWith('%') ? '%' : t.unit === 'days' && t.default === '1' ? ` ${tr('day')}` : t.unit ? ` ${tr(t.unit)}` : ''}` })}`}
                  </small>
                </label>
              );
            })}
          </div>
        </Section>
      ))}
      {!readOnly && (
        <div className={`thresholds-save${changed ? ' is-changed' : ''}`}>
          <button type="button" className="button" disabled={!changed || invalid} aria-disabled={busy || undefined} onClick={() => !busy && void save()}>
            <Busy on={!!(busy)} word={tr('Saving...')}>{tr('Save')}</Busy>
          </button>
          {changed && (
            <button type="button" className="text-button" onClick={() => take(state)}>
              {tr('Undo changes')}
            </button>
          )}
          {/* A problem is announced and reads as one; a confirmation is a quiet note. */}
          {msg && <span className={msg.ok ? 'settings-note' : 'crit-text'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
        </div>
      )}
    </>
  );
}
