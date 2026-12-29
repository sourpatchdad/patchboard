// How one board looks, on every screen that shows it: colors, headings,
// density, playback bars, and what its header shows and starts with. A low
// tray along the bottom, so the board above it is what you judge it by. Each
// part left alone keeps the screen's own.

import { useEffect, useRef } from 'react';
import type { BoardLook } from '../../shared/board.ts';
import { type Appearance, useAppearance } from '../lib/appearance.ts';
import { useEink } from '../lib/eink.ts';
import { t } from '../lib/i18n.ts';
import { FONTS } from '../lib/themes.ts';
import { usePhone } from '../lib/phone.ts';
import { BoardColors } from './BoardColors.tsx';
import { HeaderChoices, type HeaderLook } from './HeaderSettings.tsx';
import { Panel } from './Panel.tsx';
import { Segmented } from './Segmented.tsx';

const headerOf = (a: Pick<Appearance, keyof HeaderLook>): NonNullable<BoardLook['header']> => ({ status: a.homeStatusSize, server: a.homeServer === 'hidden' ? 'hidden' : 'card', clock: a.homeClockSize, weather: a.homeWeather });

export function LookPanel({ look, wall, atHeader, onChange, onClose }: { look: BoardLook | undefined; /** Opened to change the header: its choices are in view, however short the screen. */ atHeader?: boolean; /** A wall board has no header. */ wall: boolean; onChange: (next: BoardLook | undefined) => void; onClose: () => void }) {
  const mine = useAppearance();
  const phone = usePhone();
  const eink = useEink();
  const headerRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (atHeader) headerRow.current?.scrollIntoView({ block: 'center' });
  }, []);
  const l = look ?? {};
  const set = (patch: Partial<BoardLook>) => {
    const next = { ...l, ...patch };
    for (const k of Object.keys(next) as (keyof BoardLook)[]) if (!next[k]) delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const own = t("Each screen's own");
  const header: HeaderLook = {
    homeStatusSize: l.header?.status ?? mine.homeStatusSize,
    homeServer: l.header?.server ?? mine.homeServer,
    homeClockSize: l.header?.clock ?? mine.homeClockSize,
    homeWeather: l.header?.weather ?? mine.homeWeather,
  };
  return (
    <Panel title={t('Look')} name={t("This board's look")} close={t('Done')} onClose={onClose} back={[() => document.querySelector('.board-tools-toggle')]} className="look-tray">
      <div className="look-grid">
        <div className="ws-row">
          <span>{t('Colors')}</span>
          {eink ? <p className="ws-hint">{t('An e-ink screen has no colors to set. Change them from another screen.')}</p> : <BoardColors look={look} onChange={onChange} label={false} />}
        </div>
        <label className="ws-row">
          <span>{t('Headings')}</span>
          <select className="field" value={l.heading ?? ''} onChange={(e) => set({ heading: e.target.value || undefined })}>
            <option value="">{own}</option>
            {Object.entries(FONTS).map(([k, f]) => (
              <option key={k} value={k}>
                {t(f.label)}
              </option>
            ))}
          </select>
        </label>
        <div className="ws-row">
          <span>{t('Density')}</span>
          <Segmented label={t('Density')} options={[['', own], ['compact', t('Compact')], ['comfortable', t('Comfortable')], ['large', t('Large')]]} value={l.density ?? ''} onChange={(v) => set({ density: (v || undefined) as BoardLook['density'] })} />
          {(phone || mine.density === 'large') && <small className="ws-hint">{phone ? t('Phones keep their own.') : t('This screen is set to Large, and stays there.')}</small>}
        </div>
        <div className="ws-row">
          <span>{t('Playback bars')}</span>
          <Segmented label={t('Playback bars')} options={[['', own], ['gray', t('Grayscale')], ['color', t('Muted color')]]} value={l.play ?? ''} onChange={(v) => set({ play: (v || undefined) as BoardLook['play'] })} />
        </div>
        {!wall && (
          <>
            <div className="ws-row">
              <span>{t('The header starts with')}</span>
              <Segmented label={t('The header starts with')} options={[['', t('The server')], ['day', t('The day')]]} value={l.lead ?? ''} onChange={(v) => set({ lead: v === 'day' ? 'day' : undefined })} />
            </div>
            <div className="ws-row" ref={headerRow}>
              <span>{t('Header')}</span>
              <Segmented label={t('Header')} options={[[false, own], [true, t("This board's own")]]} value={!!l.header} onChange={(v) => set({ header: v ? headerOf(mine) : undefined })} />
              {l.header && <HeaderChoices value={header} onChange={(patch) => set({ header: { ...l.header, ...headerOf({ ...header, ...patch }) } })} />}
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
