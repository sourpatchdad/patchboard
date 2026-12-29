// The last versions of a board: when each was saved and what changed. Pick
// one and the board shows it, before anything is decided.

import { useEffect, useState } from 'react';
import type { Board } from '../../shared/board.ts';
import type { BoardChange } from '../../shared/boardchange.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { dayAndTime, midDayAndTime, sayChanges } from '../lib/changes.ts';
import { t } from '../lib/i18n.ts';

interface Listed {
  id: number;
  at: number;
  who: string;
  changes: BoardChange[];
  now?: true;
}

export interface OldVersion {
  at: number;
  board: Board;
  /** The board as it was found when versions began. */
  first?: boolean;
}

/** The first is the board as it was found: when that was saved, nobody knows. */
const isFirst = (v: Listed) => v.changes[0]?.kind === 'first';
const at = (board: string, version?: number) => `/api/board-versions/${encodeURIComponent(board)}${version === undefined ? '' : `/${version}`}`;

async function ask<T>(url: string): Promise<{ data: T } | { error: string }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json()) as T & { error?: string };
    return res.ok ? { data: body } : { error: body.error ?? t("Couldn't load the saved versions.") };
  } catch {
    return { error: t("Couldn't load the saved versions.") };
  }
}

export function Versions({ board, onPick, onClose }: { board: string; onPick: (v: OldVersion) => void; onClose: () => void }) {
  const [got, setGot] = useState<{ versions: Listed[]; copy?: string } | null>(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(0);
  const load = async () => {
    const r = await ask<{ versions: Listed[]; copy?: string }>(at(board));
    if ('data' in r) (setGot(r.data), setError(''));
    else setError(r.error);
  };
  useEffect(() => void load(), [board]);
  const pick = async (v: Listed) => {
    setOpening(v.id);
    const r = await ask<OldVersion>(at(board, v.id));
    setOpening(0);
    if ('data' in r) onPick({ ...r.data, first: isFirst(v) });
    else setError(r.error);
  };
  // Named only when more than one person saves here.
  const people = new Set(got?.versions.map((v) => v.who).filter(Boolean)).size > 1;
  return (
    <Sheet title={t('Saved versions')} onClose={onClose} className="versions" note={<p className="settings-note">{t('The last 20 times this board was saved. Pick one to see it.')}</p>}>
      {error && <LoadFailed text={error} retry={load} />}
      {!got && !error && <p className="settings-note" role="status">{t('Loading...')}</p>}
      {got?.versions.length === 0 && <p className="settings-note">{t('None yet. Each save from now on is kept here.')}</p>}
      {!!got?.versions.length && (
        <ol className="drawer-list version-list">
          {got.versions.map((v) => (
            <li key={v.id}>
              <button type="button" disabled={v.now} aria-disabled={!!opening || undefined} onClick={() => !opening && void pick(v)}>
                <strong>
                  {isFirst(v) ? sayChanges(v.changes) : dayAndTime(v.at)}
                  {v.now && <span className="gallery-tag">{t('On the board now')}</span>}
                </strong>
                <span>
                  {isFirst(v) ? t('Until {when}', { when: midDayAndTime(v.at) }) : sayChanges(v.changes)}
                  {people && v.who ? ` (${v.who})` : ''}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {got?.copy && <p className="settings-note version-copy">{t("Your boards from before 2.0 are also in {file}, in Patchboard's data folder.", { file: got.copy })}</p>}
    </Sheet>
  );
}
