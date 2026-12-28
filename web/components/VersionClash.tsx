// Two people changed one board, or the apps. Neither version goes anywhere until someone
// picks: this says what happened and offers each way out, none of them chosen.

import { useState } from 'react';
import { useModal } from '../lib/modal.ts';
import { t } from '../lib/i18n.ts';

export function VersionClash({ title, gone = false, onMine, onTheirs, onBoth, onClose }: {
  title: string;
  /** They deleted it, so there is no version of theirs to save over or to use. */
  gone?: boolean;
  /** Each says why it failed, or null. */
  onMine: () => Promise<string | null>;
  onTheirs: () => void;
  /** Boards only: there can be one more of them. */
  onBoth?: () => Promise<string | null>;
  onClose: () => void;
}) {
  const modal = useModal<HTMLDivElement>(onClose);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (pick: () => Promise<string | null>) => {
    setBusy(true);
    setErr('');
    const failed = await pick();
    setBusy(false);
    if (failed) setErr(failed);
  };
  return (
    <div className="palette-backdrop">
      <div className="palette version-clash" ref={modal} role="alertdialog" aria-labelledby="clash-title" aria-describedby="clash-about">
        <h2 id="clash-title">{title}</h2>
        <p id="clash-about">{t('Your changes are still here, and not saved yet. Pick what to keep.')}</p>
        <div className="version-clash-picks">
          {!gone && (
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => void go(onMine)}>
              {t('Save mine over theirs')}
            </button>
          )}
          <button type="button" className="button button-quiet" disabled={busy} onClick={onTheirs}>
            {gone ? t('Discard mine') : t('Use theirs and discard mine')}
          </button>
          {onBoth && (
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => void go(onBoth)}>
              {t('Keep mine as a new board')}
            </button>
          )}
        </div>
        {err && <p className="crit-text" role="alert">{err}</p>}
        <button type="button" className="text-button" disabled={busy} onClick={onClose}>
          {t('Go back to my changes')}
        </button>
      </div>
    </div>
  );
}
