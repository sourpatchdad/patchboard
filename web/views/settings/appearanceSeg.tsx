import { type Appearance, setAppearance } from '../../lib/appearance.ts';
import { msg, t as tr } from '../../lib/i18n.ts';

/** What a screen reader calls each row of choices. */
export const groupLabels: Partial<Record<keyof Appearance, string>> = { homeStatusSize: msg('Status size'), homeClockSize: msg('Clock size'), homeWeather: msg('Weather view'), homeApps: msg('App appearance'), clock24: msg('Time format'), temp: msg('Temperature units'), scheme: msg('Color mode'), icons: msg('Service icons'), appIcon: msg('App icon'), font: msg('Typeface'), density: msg('Density') };

/**
 * A row of buttons for one appearance choice, the current one pressed. A
 * function that returns the row, not a component, as it was inside Settings.
 */
export function appearanceSeg(a: Appearance) {
  return <K extends keyof Appearance>(key: K, options: [Appearance[K], string][], disabled = false) => (
    <div className="seg" role="group" aria-label={tr(groupLabels[key] ?? '')}>
      {options.map(([v, label]) => (
        <button key={String(v)} type="button" disabled={disabled} aria-pressed={a[key] === v} onClick={() => setAppearance({ [key]: v } as Partial<Appearance>)}>
          {tr(label)}
        </button>
      ))}
    </div>
  );
}
