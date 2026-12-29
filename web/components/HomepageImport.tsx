// Choose (or paste) Homepage's files; see what would come over, what comes a
// little differently and what stays behind, as you go; then add it beside what
// is already in Patchboard. The server reads the files and names things
// (server/homepage.ts); the sentences are here. Nothing is saved before Add.

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { HomepageSummary, ImportNote, NoteCode } from '../../shared/homepage.ts';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import { t as tr, tn } from '../lib/i18n.ts';
import { sendOrThrow } from '../lib/send.ts';
import { useStore } from '../lib/store.tsx';
import { Button } from './Button.tsx';
import { Sheet } from './Sheet.tsx';

const FILES = ['services', 'bookmarks', 'settings', 'widgets'] as const;
type File4 = Record<(typeof FILES)[number], string>;

const send = (files: File4, opts: { boards: boolean; name: boolean }, apply: boolean) => sendOrThrow<HomepageSummary>('/api/catalog/import-homepage', { body: { ...files, ...opts, apply }, ms: 30_000 });

/** One line of the report. Homepage's own words for its settings stay as they are. */
function sentence({ code, names = [], n = 0 }: ImportNote): string {
  const list = names.join(', ');
  switch (code) {
    case 'renamed':
      return tr('Two things had one name, so these say which: {names}', { names: list });
    case 'lifted':
      return tr('Groups inside other groups stand on their own: {names}', { names: list });
    case 'cut':
      return tr('Shortened, or without its commas, to fit: {names}', { names: list });
    case 'credentials':
      return tr('The link held a sign-in name or password, which stayed behind: {names}', { names: list });
    case 'mixed':
      return tr('These boards use one number of apps in a row for every group: {names}', { names: list });
    case 'already':
      return tr('Already in Patchboard: {names}', { names: list });
    case 'board':
      return tr('A board has this name already: {names}', { names: list });
    case 'link':
      return tr("Without a link, since theirs isn't a plain web address: {names}", { names: list });
    case 'icon':
      return tr('Without its icon, which is a file of Homepage or from a set Patchboard lacks: {names}', { names: list });
    case 'container':
      return tr("Without its container, whose name Docker wouldn't take: {names}", { names: list });
    case 'server':
      return tr('Containers are looked for on this server. Homepage named these Docker servers: {names}', { names: list });
    case 'ping':
      return tr("Without its ping. Patchboard checks the app's web address: {names}", { names: list });
    case 'cluster':
      return tr('Without its Kubernetes or Proxmox status: {names}', { names: list });
    case 'linkgroups':
      return tr('Links are one list, without their groups: {names}', { names: list });
    case 'keys':
      return tr("Keys and passwords. Patchboard doesn't read them out of these files.");
    case 'widgets':
      return tr('Widgets Patchboard has no match for: {names}', { names: list });
    case 'tabs':
      return tr("Tabs that don't become boards: {names}", { names: list });
    case 'nolink':
      return tr("Bookmarks that aren't web addresses: {names}", { names: list });
    case 'option':
      return tr('Settings of single apps and links: {names}', { names: list });
    case 'layout':
      return tr('Settings of single groups: {names}', { names: list });
    case 'absent':
      return tr("Groups in the layout that these files don't have: {names}", { names: list });
    case 'empty':
      return tr('Empty groups: {names}', { names: list });
    case 'settings':
      return tr("Homepage's own settings: {names}", { names: list });
    case 'info':
      return tr('Widgets from the top of the page. Add widget has a clock, weather and search: {names}', { names: list });
    case 'toomany':
      return tr('More than Patchboard holds: {names}', { names: list });
    case 'odd':
      return tn(n, "1 entry in {file} isn't written the way Homepage writes them", "{n} entries in {file} aren't written the way Homepage writes them", { file: list });
  }
}

const CHANGED: NoteCode[] = ['renamed', 'cut', 'lifted', 'mixed', 'server', 'linkgroups', 'link', 'credentials', 'icon', 'container', 'ping', 'cluster'];
const HERE: NoteCode[] = ['already', 'board'];

function Part({ title, notes }: { title: string; notes: ImportNote[] }) {
  if (!notes.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      <ul className="hp-notes">
        {notes.map((n) => (
          <li key={n.code + (n.names?.[0] ?? '')}>{sentence(n)}</li>
        ))}
      </ul>
    </section>
  );
}

function Report({ s }: { s: HomepageSummary }) {
  const pick = (codes: NoteCode[]) => codes.flatMap((c) => s.notes.filter((n) => n.code === c));
  const rest = s.notes.filter((n) => !CHANGED.includes(n.code) && !HERE.includes(n.code));
  const connect = s.integrations.map((id) => INTEGRATIONS.find((i) => i.id === id)?.name ?? id);
  return (
    <div className="hp-report">
      {(s.apps.length > 0 || s.links.length > 0 || s.boards.length > 0) && (
        <section>
          <h3>{s.saved ? tr('Added') : tr('Comes over')}</h3>
          <dl className="ledger ledger-wrap">
            {s.apps.map((g) => (
              <div className="ledger-row" key={g.group}>
                <dt>{g.group}</dt>
                <dd>{g.apps.join(', ')}</dd>
              </div>
            ))}
            {s.links.length > 0 && (
              <div className="ledger-row">
                <dt>{tr('Links')}</dt>
                <dd>{s.links.join(', ')}</dd>
              </div>
            )}
            {s.boards.length > 0 && (
              <div className="ledger-row">
                <dt>{tr('Boards')}</dt>
                <dd>{s.boards.join(', ')}</dd>
              </div>
            )}
          </dl>
        </section>
      )}
      <Part title={tr('Comes over a little differently')} notes={pick(CHANGED)} />
      <Part title={tr('Already here, so it stays as it is')} notes={pick(HERE)} />
      <Part title={tr('Stays behind')} notes={rest} />
      {connect.length > 0 && (
        <section>
          <h3>{tr('To connect')}</h3>
          <p className="hp-note">{tr('Homepage had widgets for {names}. Connect them in Settings for live numbers and alerts.', { names: connect.join(', ') })}</p>
        </section>
      )}
    </div>
  );
}

const count = (s: HomepageSummary): string =>
  [
    s.apps.length ? tn(s.apps.reduce((k, g) => k + g.apps.length, 0), '{n} app', '{n} apps') : '',
    s.links.length ? tn(s.links.length, '{n} link', '{n} links') : '',
    s.boards.length ? tn(s.boards.length, '{n} board', '{n} boards') : '',
  ]
    .filter(Boolean)
    .join(', ');

export function HomepageImport({ onClose }: { onClose: () => void }) {
  const brand = useStore().snap?.brand?.name;
  const [files, setFiles] = useState<File4>({ services: '', bookmarks: '', settings: '', widgets: '' });
  const [boards, setBoards] = useState(true);
  const [name, setName] = useState(false);
  const [preview, setPreview] = useState<HomepageSummary | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<HomepageSummary | null>(null);
  const sheet = useRef<HTMLElement>(null);
  // Adding removes the Add button, which had focus: hand it to Close, over the result.
  useEffect(() => {
    if (done) sheet.current?.querySelector<HTMLElement>('.drawer-head button')?.focus();
  }, [done]);

  const any = !!(files.services.trim() || files.bookmarks.trim());
  // Preview as you paste, a moment after the typing stops. A later answer never gives way to an earlier one.
  useEffect(() => {
    setError('');
    if (!any) return setPreview(null);
    let gone = false;
    const t = setTimeout(() => {
      send(files, { boards, name }, false).then(
        (s) => !gone && setPreview(s),
        (e: Error) => !gone && (setPreview(null), setError(e.message)),
      );
    }, 350);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [files, boards]);

  const pick = async (list: FileList | null) => {
    const next: Partial<File4> = {};
    const strange: string[] = [];
    for (const f of Array.from(list ?? [])) {
      const which = FILES.find((k) => f.name.toLowerCase().startsWith(k)) ?? (list!.length === 1 ? 'services' : undefined);
      const text = which && f.size < 1_000_000 ? await f.text().catch(() => null) : null;
      if (which && text !== null) next[which] = text;
      else strange.push(f.name);
    }
    setFiles((was) => ({ ...was, ...next }));
    if (strange.length) setError(tr("Can't use {names}. Choose services.yaml, bookmarks.yaml, settings.yaml or widgets.yaml.", { names: strange.join(', ') }));
  };

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      setDone(await send(files, { boards, name }, true));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const what = preview && count(preview);
  const rename = name && !!preview?.title;
  return (
    <Sheet title={tr('Import from Homepage')} close={done ? tr('Close') : tr('Cancel')} ref={sheet} onClose={onClose} className="widget-settings page-panel hp-import">
      {done ? (
        <>
          <p className="settings-note" role="status">
            {count(done) ? tr('Added {what}.', { what: count(done) }) : tr('Saved.')} <Link to="/apps">{tr('See them on Apps')}</Link>
          </p>
          <Report s={done} />
        </>
      ) : (
        <>
          <p className="settings-note">{tr("Choose the files in Homepage's config folder, or paste them. Only services.yaml is needed. Tabs, columns and order are in settings.yaml.")}</p>
          <label className="button button-quiet hp-files">
            {tr('Choose files')}
            <input type="file" accept=".yaml,.yml,text/yaml" multiple onChange={(e) => {
              void pick(e.target.files);
              // Cleared, so the same file chosen again after an edit still counts.
              e.target.value = '';
            }}
            />
          </label>
          {FILES.map((k) => (
            <label className="field-label" key={k}>
              <span>{k}.yaml</span>
              <textarea
                className="field"
                rows={k === 'services' ? 7 : 2}
                value={files[k]}
                onChange={(e) => setFiles((was) => ({ ...was, [k]: e.target.value }))}
                placeholder={k === 'services' ? '- Media:\n    - Plex:\n        href: http://192.168.1.10:32400/web\n        icon: plex.png' : undefined}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="none"
              />
            </label>
          ))}

          {error && <p className="crit-text" role="alert">{error}</p>}
          {preview && (
            <>
              {(preview.tabs.length > 0 || (preview.title && preview.title !== brand)) && (
                <div className="hp-choices">
                  {preview.tabs.length > 0 && (
                    <label className="check">
                      <input type="checkbox" checked={boards} onChange={(e) => setBoards(e.target.checked)} />
                      {tr('Make each tab a board')}
                    </label>
                  )}
                  {preview.title && preview.title !== brand && (
                    <label className="check">
                      <input type="checkbox" checked={name} onChange={(e) => setName(e.target.checked)} />
                      {tr('Name this server {name}', { name: preview.title })}
                    </label>
                  )}
                </div>
              )}
              <div className="adopt">
                <p role="status">
                  <strong>{what ? tr('{what} to add.', { what }) : tr('Nothing new: Patchboard has every app here.')}</strong> {tr('Nothing you have changes.')}
                </p>
                <Button kind="solid" disabled={!what && !rename} busy={busy} working={tr('Adding...')} onClick={() => void add()}>
                  {tr('Add to Patchboard')}
                </Button>
              </div>
              <Report s={preview} />
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
