// The person's own pictures, as small squares to tick: in a Pictures widget's
// settings, the ones it shows; in Settings, the ones to delete. Adding draws
// each one again in this browser, smaller, which leaves out what the camera
// wrote in it. Also the field that picks an Immich album.

import { useEffect, useState } from 'react';
import { type OwnPictures as Own, PICTURE_SIDE } from '../../shared/pictures.ts';
import { size } from '../lib/format.ts';
import { t, tn } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { send, SLOW_MS } from '../lib/send.ts';
import { useStore } from '../lib/store.tsx';
import { HoldButton } from './Hold.tsx';
import { LoadFailed } from './LoadFailed.tsx';
import { Result } from './Result.tsx';

/** The picture drawn again at a size for a screen, or null when this browser can't open it. */
async function shrink(f: File): Promise<Blob | null> {
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, PICTURE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = c.getContext('2d')!;
    // A JPEG has no clear parts: they would come out black.
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.86));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function OwnPictures({ label, hint, picked, onPick }: { label: string; hint?: string; /** A widget's: the files it shows. Without it, ticking chooses which to delete. */ picked?: string[]; onPick?: (files: string[]) => void }) {
  const { snap } = useStore();
  const readOnly = !!snap?.readOnly;
  const [own, setOwn] = useState<Own | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [adding, setAdding] = useState<{ n: number; of: number } | null>(null);
  const [done, setDone] = useState('');
  const [failed, setFailed] = useState('');
  const on = picked ?? chosen;
  const change = onPick ?? setChosen;

  const [lost, setLost] = useState(false);
  const load = () =>
    fetch('/api/pictures')
      .then((r) => (r.ok ? (r.json() as Promise<Own>) : Promise.reject()))
      .then((o) => (setOwn(o), setLost(false)), () => setLost(true));
  useEffect(() => void load(), []);

  const add = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length || adding) return;
    setDone('');
    setFailed('');
    const got: string[] = [];
    let why = '';
    for (const [i, f] of files.entries()) {
      setAdding({ n: i + 1, of: files.length });
      const small = await shrink(f);
      if (!small) {
        why ||= t("This browser can't open {name}. Try it as a JPEG.", { name: f.name });
        continue;
      }
      const r = await send<{ file: string }>('/api/pictures', { body: small, type: small.type, ms: SLOW_MS });
      if (r.ok) got.push(r.data.file);
      else why ||= r.error;
    }
    setAdding(null);
    if (got.length) setDone(tn(got.length, '1 picture added.', '{n} pictures added.'));
    if (why) setFailed(files.length > 1 ? `${tn(files.length - got.length, "1 picture wasn't added.", "{n} pictures weren't added.")} ${why}` : why);
    // With some ticked, a new one joins them. With none, it shows already.
    if (onPick && on.length) onPick([...new Set([...on, ...got])]);
    await load();
  };

  const drop = async () => {
    setDone('');
    setFailed('');
    let gone = 0;
    for (const file of chosen) {
      const r = await send<Own>(`/api/pictures/${file}`, { method: 'DELETE' });
      if (!r.ok) {
        setFailed(r.error);
        break;
      }
      gone++;
      setOwn(r.data);
      setChosen((was) => was.filter((f) => f !== file));
    }
    if (gone) setDone(tn(gone, '1 picture deleted.', '{n} pictures deleted.'));
  };

  const boards = [...new Set(own?.pictures.filter((p) => chosen.includes(p.file)).flatMap((p) => p.boards) ?? [])];
  const all = own?.pictures ?? [];
  return (
    <fieldset className="own-pictures">
      <legend className={onPick ? undefined : 'sr-only'}>{label}</legend>
      <div className={`own-grid ${onPick ? 'is-short' : ''}`}>
        {!readOnly && !own?.demo && (
          <label className="own-add" aria-disabled={!!adding || undefined}>
            <span aria-hidden>+</span>
            <span>{adding ? (adding.of > 1 ? t('Adding {n} of {total}', { n: adding.n, total: adding.of }) : t('Adding')) : t('Add pictures')}</span>
            <input type="file" accept="image/*" multiple className="sr-only" disabled={!!adding} onChange={(e) => void add(e.currentTarget)} />
          </label>
        )}
        {all.map((p, i) => (
          <label key={p.file} className="own-picture">
            <img src={`/api/img/own/${p.file}`} alt={t('Picture {n}, added {date}', { n: i + 1, date: new Date(p.at).toLocaleDateString(locale(), { month: 'long', day: 'numeric', year: 'numeric' }) })} loading="lazy" decoding="async" />
            <input type="checkbox" checked={on.includes(p.file)} onChange={(e) => change(e.target.checked ? [...on, p.file] : on.filter((f) => f !== p.file))} />
          </label>
        ))}
      </div>
      {lost && <LoadFailed text={t("Couldn't load your pictures.")} retry={load} />}
      {own?.demo ? <p className="ws-hint">{t('The demo shows drawings of its own.')}</p> : onPick ? all.length > 1 && hint && <p className="ws-hint">{hint}</p> : own && !all.length && <p className="ws-hint">{t('No pictures yet. A Pictures widget shows the ones you add here.')}</p>}
      {!onPick && all.length > 0 && (
        <div className="own-foot">
          <p className="ws-hint">
            {chosen.length
              ? `${tn(chosen.length, '1 chosen.', '{n} chosen.')} ${boards.length ? t('Shown on {boards}.', { boards: new Intl.ListFormat(locale()).format(boards) }) : t('On no board.')}`
              : `${tn(all.length, '1 picture', '{n} pictures')}, ${size(own!.used)}`}
          </p>
          {chosen.length > 0 && !readOnly && (
            <HoldButton danger hint={t('Hold to delete')} onConfirm={() => void drop()}>
              {t('Delete')}
            </HoldButton>
          )}
        </div>
      )}
      <Result done={done} failed={failed} />
    </fieldset>
  );
}

/** Which of Immich's albums: its names, from the server. */
export function AlbumField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [albums, setAlbums] = useState<{ id: string; name: string; count: number }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    fetch('/api/pictures/albums')
      .then(async (r) => ({ ok: r.ok, body: (await r.json()) as { albums?: { id: string; name: string; count: number }[]; error?: string } }))
      .then(({ ok, body }) => !gone && (ok && body.albums ? setAlbums(body.albums) : setError(body.error ?? '')))
      .catch(() => !gone && setError(t("Can't reach Patchboard. Try again.")));
    return () => {
      gone = true;
    };
  }, []);
  return (
    <label>
      <span>{label}</span>
      <select className="field" value={value} disabled={!albums} onChange={(e) => onChange(e.target.value)}>
        {!albums && <option value={value}>{error ? t("Couldn't load the albums") : t('Loading')}</option>}
        {albums && !albums.some((a) => a.id === value) && <option value={value}>{value ? t('An album Immich no longer lists') : t('Pick one')}</option>}
        {albums?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({a.count})
          </option>
        ))}
      </select>
      {error && (
        <small className="ws-hint warn-text" role="alert">
          {error}
        </small>
      )}
    </label>
  );
}
