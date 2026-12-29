// "Pictures": one at a time, the person's own or Immich's. The server says
// which (server/picture-lists.ts). Every screen shows the same one at the same
// time, and pressing it shows the next on this screen. The one before stays
// up until the next has loaded, so there is never a gap.

import { useEffect, useRef, useState } from 'react';
import { pictureAt, type WidgetPictures } from '../../shared/pictures.ts';
import { ConnectOne } from '../components/ConnectOne.tsx';
import { Empty, Section } from '../components/ui.tsx';
import { t, tn } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';
import { SetupLink } from './SetupLink.tsx';
import { useWidget } from './widget-context.ts';

const AGAIN = 30 * 60_000;

function usePictures(path: string, settings: string): { list: WidgetPictures | null; error: string } {
  // Saved, the server reads the settings itself, and new ones ask again.
  const asked = `${path} ${settings}`;
  const [got, setGot] = useState<{ asked: string; list: WidgetPictures | null; error: string }>({ asked: '', list: null, error: '' });
  useEffect(() => {
    let gone = false;
    const load = async () => {
      let error = '';
      let list: WidgetPictures | null = null;
      try {
        const r = await fetch(path);
        const b = (await r.json()) as WidgetPictures & { error?: string };
        if (r.ok) list = b;
        else error = b.error ?? String(r.status);
      } catch {
        error = t("Can't reach Patchboard. Try again.");
      }
      // The last list still shows its pictures while a new one can't be had.
      if (!gone) setGot((was) => ({ asked, list: list ?? (was.asked === asked ? was.list : null), error }));
    };
    void load();
    const again = setInterval(load, AGAIN);
    return () => {
      gone = true;
      clearInterval(again);
    };
  }, [path, asked]);
  return got.asked === asked ? got : { list: null, error: '' };
}

/** What is up, and what was before it. */
interface Up {
  src: string;
  /** Tall or wide. */
  ratio: number;
  under?: string;
}

/** How much of a picture may be cut to fill the frame. Past this it is shown whole. */
const CUT = 1.7;

export function PicturesWidget({ board, id, config, now, saved }: { board: string; id: string; config?: Record<string, string>; now: number; saved: boolean }) {
  const { preview } = useWidget();
  const { snap } = useStore();
  const height = config?.height === 'short' || config?.height === 'tall' ? config.height : 'medium';
  const [from, album, ticked] = [config?.from ?? '', config?.album ?? '', config?.pictures ?? ''];
  const { list, error } = usePictures(saved ? `/api/pictures/of/${encodeURIComponent(board)}/${encodeURIComponent(id)}` : `/api/pictures/try?${new URLSearchParams({ from, album, pictures: ticked.split('\n').slice(0, 60).join('\n') })}`, [from, album, ticked].join());
  const [pressed, setPressed] = useState(0);
  const [bad, setBad] = useState<string[]>([]);
  // One that didn't load is passed over until the list comes again: the network may only have been away.
  useEffect(() => setBad([]), [list]);
  const [up, setUp] = useState<Up | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(1.5);

  const none = !!list && !list.pictures.length;
  // The gallery draws one of the demo's, so an empty server still shows what this is.
  const pictures = preview && none && !from ? [{ src: '/api/img/own/demo-1.svg' }] : (list?.pictures ?? []).filter((p) => !bad.includes(p.src));
  const at = pictureAt(now, config?.every, pressed, pictures.length);
  const want = pictures[at];
  const next = pictures.length > 1 ? pictures[(at + 1) % pictures.length].src : '';
  const src = want?.src;

  useEffect(() => {
    if (!src) return;
    let gone = false;
    const img = new Image();
    img.onload = () => {
      if (gone) return;
      setUp((was) => (was?.src === src ? was : { src, ratio: img.naturalWidth / img.naturalHeight || 1, under: was?.src }));
      // Ready for whoever presses.
      if (next) new Image().src = next;
    };
    img.onerror = () => !gone && setBad((was) => [...was, src]);
    img.src = src;
    return () => {
      gone = true;
      img.onload = img.onerror = null;
    };
  }, [src, next]);

  const shown = !!src && !!up;
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => el.clientHeight && setRoom(el.clientWidth / el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown]);

  const year = want && 'year' in want && up?.src === src ? want.year : undefined;
  const ago = year ? new Date(now).getFullYear() - year : 0;
  let body;
  if (shown) {
    const whole = Math.max(room / up.ratio, up.ratio / room) > CUT;
    const drawn = (
      <>
        {up.under && <img key={up.under} src={up.under} alt="" className="picture-under" />}
        <img key={up.src} src={up.src} alt={pictures.length > 1 ? '' : t('Picture')} className={whole ? 'is-whole' : undefined} />
      </>
    );
    body = (
      <div className="picture" ref={frame}>
        {pictures.length > 1 ? (
          <button type="button" aria-label={t('Picture {n} of {total}. Show the next one.', { n: at + 1, total: pictures.length })} onClick={() => setPressed((n) => n + 1)}>
            {drawn}
          </button>
        ) : (
          drawn
        )}
      </div>
    );
  } else if (list?.needs === 'immich')
    body = (
      <Empty>
        {t('Shows once {apps} is connected.', { apps: 'Immich' })} {!snap?.household && <ConnectOne sources={['immich']} label={t('Connect')} />}
      </Empty>
    );
  else if (list?.needs === 'album')
    body = (
      <Empty>
        {t('No album yet.')} <SetupLink>{t('Choose one')}</SetupLink>
      </Empty>
    );
  else if (error) body = <Empty>{error}</Empty>;
  else if (none)
    body = <Empty>{from === 'thisday' ? t('No pictures from this day in other years.') : from ? t('No pictures there yet.') : <>{t('No pictures yet.')} <SetupLink>{t('Add some')}</SetupLink></>}</Empty>;
  else if (list && !pictures.length) body = <Empty>{t("The pictures didn't load.")}</Empty>;
  // Loading: the room it will take, so nothing under it moves.
  else body = <div className="picture" aria-hidden />;

  return (
    <Section title="Pictures" count={ago > 0 ? tn(ago, '1 year ago', '{n} years ago') : undefined} className={`pictures frame-${height}`}>
      {body}
    </Section>
  );
}
