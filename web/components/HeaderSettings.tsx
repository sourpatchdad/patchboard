// What Home's header shows on this device: status, server details, time and
// weather, their sizes and the forecast view. The same controls in Settings,
// Home and in a panel over the board, so the header changes where you see it.

import { type Appearance, setAppearance, useAppearance } from '../lib/appearance.ts';
import { msg, t as tr } from '../lib/i18n.ts';
import { Button } from './Button.tsx';
import { Sheet } from './Sheet.tsx';
import { Segmented } from './Segmented.tsx';
import { usePhone } from '../lib/phone.ts';

const LABELS: Partial<Record<keyof Appearance, string>> = { homeStatusSize: msg('Status size'), homeClockSize: msg('Clock size'), homeWeather: msg('Weather view') };

export type HeaderLook = Pick<Appearance, 'homeStatusSize' | 'homeServer' | 'homeClockSize' | 'homeWeather'>;

/** What the header shows, for this device or for one board. */
export function HeaderChoices({ value: a, onChange: set }: { value: HeaderLook; onChange: (patch: Partial<HeaderLook>) => void }) {
  // A phone shows the time itself, so its header keeps only the date.
  const phone = usePhone();
  const seg = <K extends keyof HeaderLook>(key: K, options: [HeaderLook[K], string][], disabled = false) => (
    <Segmented label={tr(LABELS[key] ?? '')} options={options.map(([v, words]) => [v as string | boolean, tr(words)] as const)} value={a[key] as string | boolean} disabled={disabled} onChange={(v) => set({ [key]: v } as Partial<HeaderLook>)} />
  );
  return (
    <>
      <div className="header-switches">
        <label className="check"><input type="checkbox" checked={a.homeStatusSize !== 'hidden'} onChange={(e) => set({ homeStatusSize: e.target.checked ? 'medium' : 'hidden' })} />{tr('Show status')}</label>
        <label className="check"><input type="checkbox" checked={a.homeServer !== 'hidden'} onChange={(e) => set({ homeServer: e.target.checked ? 'card' : 'hidden' })} />{tr('Show server details')}</label>
        <label className="check"><input type="checkbox" checked={a.homeClockSize !== 'hidden'} onChange={(e) => set({ homeClockSize: e.target.checked ? 'small' : 'hidden' })} />{phone ? tr('Show date') : tr('Show time and date')}</label>
        <label className="check"><input type="checkbox" checked={a.homeWeather !== 'hidden'} onChange={(e) => set({ homeWeather: e.target.checked ? 'current' : 'hidden' })} />{tr('Show weather')}</label>
      </div>
      <p className="settings-note">{tr('With status off, Needs attention moves onto the board.')}</p>
      <details className="header-options-details">
        <summary>{tr('Sizes and forecast details')}</summary>
        <div className="header-options">
          <div><span>{tr('Status size')}</span>{seg('homeStatusSize', [['small', msg('Small')], ['medium', msg('Medium')], ['large', msg('Large')]], a.homeStatusSize === 'hidden')}</div>
          {!phone && <div><span>{tr('Clock size')}</span>{seg('homeClockSize', [['small', msg('Small')], ['medium', msg('Medium')], ['large', msg('Large')]], a.homeClockSize === 'hidden')}</div>}
          <div><span>{tr('Weather view')}</span>{seg('homeWeather', [['current', msg('Current')], ['summary', msg('Forecast')], ['hourly', msg('Hourly chart')]], a.homeWeather === 'hidden')}</div>
        </div>
      </details>
    </>
  );
}

export function HeaderSettings() {
  return (
    <>
      <HeaderChoices value={useAppearance()} onChange={setAppearance} />
      <button type="button" className="button button-quiet" onClick={() => setAppearance({ homeStatusSize: 'medium', homeServer: 'card', homeWeather: 'current', homeClockSize: 'small' })}>{tr('Restore default header')}</button>
    </>
  );
}

/** The header's controls over the board: changes show behind the panel as you make them. */
export function HeaderPanel({ own, onClose }: { /** The board has a header of its own, which this browser's choices don't change: where that is edited, if it can be. */ own?: { edit?: () => void }; onClose: () => void }) {
  if (own)
    return (
      <Sheet title={tr('Edit header')} close={tr('Done')} onClose={onClose} className="header-panel">
        <p className="settings-note">{tr('This board has its own header, the same on every device.')}</p>
        {own.edit && <Button onClick={own.edit}>{tr("Edit this board's header")}</Button>}
      </Sheet>
    );
  return (
    <Sheet title={tr('Edit header')} close={tr('Done')} onClose={onClose} className="header-panel">
      <p className="settings-note">{tr('This browser only.')}</p>
      <HeaderSettings />
    </Sheet>
  );
}
