import { useEffect, useRef, useState } from 'react';
import { HELP } from '../../lib/docs.ts';
import { useStore } from '../../lib/store.tsx';
import { t as tr } from '../../lib/i18n.ts';
import { HoldButton } from '../../components/Hold.tsx';
import { Section } from '../../components/ui.tsx';
import { SetupPreview, type SetupPreviewData } from '../../components/SetupPreview.tsx';
import { Busy } from '../../components/Busy.tsx';
import { ACTION } from './action.ts';

/**
 * The whole setup as a file: the board, apps (groups, hidden, icons, live
 * numbers) and what each page shows. For a backup, a move to a new server,
 * or sharing a layout. Keys aren't in it.
 */
export function SetupFile() {
  const fileInput = useRef<HTMLInputElement>(null);
  const readOnly = !!useStore().snap?.readOnly;
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  /** A file read, previewed and waiting for the hold that replaces everything with it. */
  const [pending, setPending] = useState<{ name: string; body: string; preview: SetupPreviewData } | null>(null);
  const [busy, setBusy] = useState(false);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const previewBox = useRef<HTMLDivElement>(null);
  // A preview that appears takes focus, so a screen reader reads what the file brings;
  // when it goes (Cancel, or Replace done), focus goes back to the button that started it.
  const shown = useRef(false);
  useEffect(() => {
    if (pending && !shown.current) previewBox.current?.focus();
    else if (!pending && shown.current) restoreButton.current?.focus();
    shown.current = !!pending;
  }, [pending]);
  const load = async (f: File) => {
    setMsg('');
    setErr('');
    setPending(null);
    const body = await f.text().catch(() => null);
    if (body === null) return setErr(tr("Patchboard couldn't read that file."));
    // The server reads JSON or YAML and checks the whole file the way Replace will, and says what it holds.
    setBusy(true);
    const res = await fetch('/api/setup/preview', { method: 'POST', headers: { ...ACTION, 'Content-Type': 'text/plain' }, body }).catch(() => null);
    setBusy(false);
    if (!res) return setErr(tr("Can't reach Patchboard. Choose the file once more to try again."));
    const out = (await res.json().catch(() => ({}))) as SetupPreviewData & { error?: string };
    if (!res.ok) return setErr(out.error ?? `HTTP ${res.status}`);
    setPending({ name: f.name, body, preview: out });
  };
  const replace = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setErr('');
    const res = await fetch('/api/setup', { method: 'PUT', headers: { ...ACTION, 'Content-Type': 'text/plain' }, body: pending.body }).catch(() => null);
    setBusy(false);
    // Not reached: the file stays ready, so holding Replace again tries again.
    if (!res) return setErr(tr("Can't reach Patchboard. Hold Replace to try again."));
    // A file the server refused won't work on a second try; one it failed to save might.
    if (res.ok || res.status < 500) setPending(null);
    if (!res.ok) return setErr(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
    setMsg(tr('Replaced. Every open tab shows the new boards.'));
  };
  return (
    <Section title="Setup file">
      <p className="settings-note">
        {tr("Boards, apps, page settings, notes and alert thresholds in one file, to move a setup to another server. Connections, saved secrets and uploaded icons stay behind, so it isn't a full backup.")}{' '}
        <a href={HELP.backup} target="_blank" rel="noreferrer">
          {tr('Backing up Patchboard')}
        </a>
      </p>
      <div className="choice-row">
        <a className="button button-quiet" href="/api/setup" download>
          {tr('Download setup')}
        </a>
        <a className="button button-quiet" href="/api/setup?format=yaml" download>
          {tr('As YAML')}
        </a>
        {!readOnly && (
          <>
            <button ref={restoreButton} type="button" className="button button-quiet" aria-disabled={busy || undefined} onClick={() => !busy && fileInput.current?.click()}>
              <Busy on={busy && !pending} word={tr('Reading...')}>{tr('Restore a setup file')}</Busy>
            </button>
            <input ref={fileInput} type="file" accept="application/json,.json,.yaml,.yml,application/yaml,text/yaml" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              // Cleared, so choosing the same file again after Cancel still counts.
              e.target.value = '';
              if (f) void load(f);
            }}
            />
          </>
        )}
      </div>
      {pending && (
        <div ref={previewBox} tabIndex={-1} className="setup-preview-focus">
          <SetupPreview file={pending.name} p={pending.preview} />
        </div>
      )}
      {pending && (
        <div className="choice-row">
          <HoldButton danger hint={tr('Hold to replace')} label={tr("Replace this server's setup with {file}?", { file: pending.name })} onConfirm={() => void replace()}>
            {tr('Replace')}
          </HoldButton>
          <button type="button" className="text-button" onClick={() => setPending(null)}>
            {tr('Cancel')}
          </button>
        </div>
      )}
      {/* Always here, so a screen reader is listening before the result arrives. */}
      <div role="status">{msg && <p className="settings-note">{msg}</p>}</div>
      {err && <p className="crit-text" role="alert">{err}</p>}
    </Section>
  );
}
