import { useState } from 'react';
import { HoldButton } from '../../components/Hold.tsx';
import { Section } from '../../components/ui.tsx';
import { BrandName } from '../../components/BrandName.tsx';
import { MenuPages } from '../../components/MenuPages.tsx';
import { PhoneTabs } from '../../components/PhoneTabs.tsx';
import { AppIconSection } from '../../components/AppIcon.tsx';
import { Segmented } from '../../components/Segmented.tsx';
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
} from '../../lib/appearance.ts';
import { contrast, FONTS } from '../../lib/themes.ts';
import { CURRENCIES, currency, locale, money, num, REGIONS } from '../../lib/region.ts';
import { LANGUAGES, msg, t as tr } from '../../lib/i18n.ts';
import { copyText } from '../../lib/copy.ts';
import { appearanceSeg, groupLabels } from './appearanceSeg.tsx';

/** Settings, Look: this browser's theme, type, density, language and region. */
export function LookTab() {
  const a = useAppearance();
  const seg = appearanceSeg(a);
  return (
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
          <Segmented
            labelledBy="look-screen"
            options={[['', tr('Standard')], ['bw', tr('E-ink')], ['color', tr('Color e-ink')]]}
            value={a.eink ? (a.einkColor ? 'color' : 'bw') : ''}
            onChange={(v) => setAppearance({ eink: v !== '', einkColor: v === 'color' })}
          />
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
                    <button key={c.id} type="button" className="swatch" style={{ background: document.documentElement.dataset.scheme === 'light' ? c.light : c.dark }} aria-pressed={a.accent === c.id} aria-label={tr(c.name)} title={tr(c.name)} onClick={() => setAppearance({ accent: c.id })} />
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

      <Section title="Playback bars">
        <div className="choice-row">
          {seg('play', [
            ['gray', msg('Grayscale')],
            ['color', msg('Muted color')],
          ])}
        </div>
      </Section>

      <AppIconSection />
      </div>
      <div className="look-col">
      <MenuPages />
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
      <input type="color" value={a.custom[key]} onChange={(e) => setAppearance({ theme: 'custom', custom: { [key]: e.target.value } })} />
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
