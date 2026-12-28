// Two people changed one board, or the apps. Neither version goes anywhere until someone
// picks: this says what happened and offers each way out, none of them chosen.

import { useState } from 'react';
import { t } from '../lib/i18n.ts';
import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';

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
    <Dialog
      title={title}
      about={t('Your changes are still here, and not saved yet. Pick what to keep.')}
      // Not while it saves: the draft would open again under a save that then takes it away.
      onClose={() => void (busy || onClose())}
      answers={
        <>
          {!gone && <Button busy={busy} onClick={() => void go(onMine)}>{t('Save mine over theirs')}</Button>}
          <Button busy={busy} onClick={onTheirs}>{gone ? t('Discard mine') : t('Use theirs and discard mine')}</Button>
          {onBoth && <Button busy={busy} onClick={() => void go(onBoth)}>{t('Keep mine as a new board')}</Button>}
        </>
      }
    >
      {err && <p className="crit-text" role="alert">{err}</p>}
      <Button kind="word" busy={busy} onClick={onClose}>{t('Go back to my changes')}</Button>
    </Dialog>
  );
}
