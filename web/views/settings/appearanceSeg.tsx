import { type Appearance, setAppearance } from '../../lib/appearance.ts';
import { msg, t as tr } from '../../lib/i18n.ts';
import { Segmented } from '../../components/Segmented.tsx';

/** What a screen reader calls each row of choices. */
export const groupLabels: Partial<Record<keyof Appearance, string>> = { homeStatusSize: msg('Status size'), homeClockSize: msg('Clock size'), homeWeather: msg('Weather view'), homeApps: msg('App appearance'), clock24: msg('Time format'), temp: msg('Temperature units'), scheme: msg('Color mode'), icons: msg('Service icons'), play: msg('Playback bars'), appIcon: msg('App icon'), font: msg('Typeface'), density: msg('Density') };

/**
 * A row of buttons for one appearance choice, the current one pressed. A
 * function that returns the row, not a component, as it was inside Settings.
 */
export function appearanceSeg(a: Appearance) {
  return <K extends keyof Appearance>(key: K, options: [Appearance[K], string][], disabled = false) => (
    <Segmented label={tr(groupLabels[key] ?? '')} options={options.map(([v, words]) => [v as string | boolean, tr(words)] as const)} value={a[key] as string | boolean} disabled={disabled} onChange={(v) => setAppearance({ [key]: v } as Partial<Appearance>)} />
  );
}
