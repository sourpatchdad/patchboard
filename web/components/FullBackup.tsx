// Settings, Connections, Backup: the full backup, made and restored. The
// server does the work (server/backup.ts); here are its two sheets. Nothing on
// this server changes before the last hold, and the sheet says first what the
// backup holds, who gets back in with it and what sign-in there is afterward.

import { useEffect, useId, useRef, useState } from 'react';
import { type BackupInfo, type BackupPreview, type BackupUpload, PASSPHRASE_MIN } from '../../shared/backup.ts';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import { showVersion } from '../../shared/version.ts';
import { HELP } from '../lib/docs.ts';
import { clock, shortDate, size } from '../lib/format.ts';
import { getJson } from '../lib/get-json.ts';
import { t as tr, tn } from '../lib/i18n.ts';
import { send, SLOW_MS } from '../lib/send.ts';
import { useStore } from '../lib/store.tsx';
import { Button } from './Button.tsx';
import { Field } from './Field.tsx';
import { HoldButton } from './Hold.tsx';
import { Result } from './Result.tsx';
import { Sheet } from './Sheet.tsx';
import { LoadFailed } from './LoadFailed.tsx';
import { Section } from './ui.tsx';

/** A large file over a slow line. */
const FILE_MS = 15 * 60_000;
const day = (at: string | number): string => shortDate(typeof at === 'string' ? Date.parse(at) : at);
const when = (at: string | number): string => tr('{date}, {time}', { date: day(at), time: clock(at) });
const names = (ids: string[]): string => ids.map((id) => INTEGRATIONS.find((i) => i.id === id)?.name ?? id).join(', ');

function Secret({ label, hint, error, value, onChange, auto }: { label: string; hint?: string; error?: string; value: string; onChange: (v: string) => void; auto: string }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(input) => <input {...input} type="password" autoComplete={auto} autoCapitalize="none" spellCheck={false} maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

/** What a server refused, under the field it was about when it named one. */
interface Wrong {
  text: string;
  field?: string;
}
const wrongOf = (r: { error: string; status: number; body?: Record<string, unknown> }): Wrong => ({
  // Not Patchboard's own words, so something in front of it said no.
  text: r.status === 413 && !r.body?.error ? tr("Something in front of Patchboard, such as a reverse proxy, doesn't let a file this large through. Open Patchboard by its own address and try again.") : r.error,
  field: typeof r.body?.field === 'string' ? r.body.field : undefined,
});

/** An iPhone saves a file through its share sheet, and only from a press. */
const shares = (f: File): boolean => window.matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [f] });

async function keepFile(f: File): Promise<void> {
  if (shares(f)) return navigator.share({ files: [f] }).catch(() => {});
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function MakeSheet({ info, onClose }: { info: BackupInfo; onClose: () => void }) {
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const save = useRef<HTMLButtonElement>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  // The button that made it is gone: the next thing to press takes the focus.
  useEffect(() => {
    if (file) save.current?.focus();
  }, [file]);
  const make = async () => {
    if (busy || file) return;
    if (pass.length < PASSPHRASE_MIN) return setWrong({ field: 'passphrase', text: tr('Use {n} characters or more.', { n: String(PASSPHRASE_MIN) }) });
    if (pass !== again) return setWrong({ field: 'again', text: tr("The two passphrases don't match.") });
    if (info.password && !current) return setWrong({ field: 'current', text: tr('Type your password.') });
    setBusy(true);
    setWrong(null);
    const sent = await send<File>('/api/backup', { body: { passphrase: pass, current }, ms: FILE_MS, act: true, file: true });
    // Canceled while it was being made: no file arrives afterward.
    if (gone.current) return;
    setBusy(false);
    if (!sent.ok) return setWrong(wrongOf(sent));
    setFile(sent.data);
    if (!shares(sent.data)) void keepFile(sent.data);
  };
  const at = (field: string) => (wrong?.field === field ? wrong.text : undefined);
  return (
    <Sheet title={tr('Make a backup')} close={file ? tr('Done') : tr('Cancel')} onClose={onClose} onSubmit={() => void make()} className="widget-settings page-panel backup-sheet">
      {file ? (
        <>
          <Result done={tr('The backup is ready: {size}.', { size: size(file.size) })} />
          <p className="settings-note">{tr('Keep it somewhere other than this server, and the passphrase somewhere other than the file.')}</p>
          <div className="choice-row">
            <Button kind="solid" ref={save} onClick={() => void keepFile(file)}>
              {shares(file) ? tr('Save file') : tr('Download again')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="settings-note">{tr('The backup holds every key and password Patchboard has saved. Whoever has the file and its passphrase can use your apps as you do.')}</p>
          <div className="ws-form">
            <Secret label={tr('Passphrase')} hint={tr("Several words work well. Patchboard can't recover a lost one, and without it nobody can open the backup.")} error={at('passphrase')} value={pass} onChange={setPass} auto="new-password" />
            <Secret label={tr('Passphrase once more')} error={at('again')} value={again} onChange={setAgain} auto="new-password" />
            {info.password && <Secret label={tr('Your Patchboard password')} error={at('current')} value={current} onChange={setCurrent} auto="current-password" />}
          </div>
          {info.outside.length > 0 && <p className="settings-note">{tr("Set in the environment, so it isn't in the backup: {names}. Keep your Compose file with it.", { names: names(info.outside) })}</p>}
          {info.unreadable > 0 && <p className="settings-note">{tn(info.unreadable, "1 saved value can't be read with this server's key, so a backup can't bring it back.", "{n} saved values can't be read with this server's key, so a backup can't bring them back.")}</p>}
          {wrong && !wrong.field && <p className="crit-text" role="alert">{wrong.text}</p>}
          <div className="choice-row">
            <Button kind="solid" type="submit" busy={busy} working={tr('Making it...')}>
              {tr('Make backup')}
            </Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

const SIGN_IN = (): Record<BackupPreview['signIn'], string> => ({
  backup: tr("The backup's own password"),
  kept: tr("This server's password. The backup has none"),
  environment: tr('As set in the environment'),
  off: tr('Off, as it is now'),
});

function Brings({ p }: { p: BackupPreview }) {
  const row = (k: string, v: string | number) => (
    <div className="ledger-row">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
  return (
    <>
      <dl className="ledger ledger-wrap">
        {p.name && row(tr('Name'), p.name)}
        {row(tr('Boards'), p.boards)}
        {row(tr('Apps'), p.apps)}
        {row(tr('Connections'), p.connections)}
        {row(tr('Saved secrets'), p.secrets)}
        {row(tr('Uploaded icons'), p.icons)}
        {row(tr('Pictures'), p.pictures)}
        {p.since !== undefined && row(tr('History'), tr('from {date}', { date: day(p.since) }))}
        {row(tr('Sign-in after'), SIGN_IN()[p.signIn])}
      </dl>
      {(p.devices.length > 0 || p.keys.length > 0 || p.outside.length > 0 || p.unreadable > 0 || p.leftOut > 0) && (
        <ul className="setup-preview-after">
          {p.devices.length > 0 && <li>{tr('These household devices work again: {names}', { names: p.devices.join(', ') })}</li>}
          {p.keys.length > 0 && <li>{tr('These API keys work again: {names}', { names: p.keys.join(', ') })}</li>}
          {p.outside.length > 0 && <li>{tr('These were set in the environment there, so set them here too: {names}', { names: names(p.outside) })}</li>}
          {p.unreadable > 0 && <li>{tn(p.unreadable, "1 saved value in it can't be read by any key. Enter it again afterward.", "{n} saved values in it can't be read by any key. Enter them again afterward.")}</li>}
          {p.leftOut > 0 && <li>{tn(p.leftOut, "1 file in it isn't a picture, so it stays behind.", "{n} files in it aren't pictures, so they stay behind.")}</li>}
        </ul>
      )}
    </>
  );
}

/** Patchboard is on its way down and up again: open it once it answers. */
function Restarting() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    let gone = false;
    const began = Date.now();
    let down = false;
    const look = async () => {
      if (gone) return;
      const up = await fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(4000) }).then((r) => r.ok, () => false);
      if (gone) return;
      // The old one can still answer for a moment, so it has to be seen to go, or be long past going.
      if (!up) down = true;
      else if (down || Date.now() - began > 12_000) return location.assign('/settings?tab=connections&part=backup');
      if (Date.now() - began > 90_000) setLate(true);
      setTimeout(() => void look(), 1000);
    };
    void look();
    return () => void (gone = true);
  }, []);
  return (
    <div role="status">
      <p className="settings-note">{tr('Patchboard is restarting. This page opens again by itself.')}</p>
      {late && <p className="settings-note">{tr("It hasn't come back yet. If its container has stopped, start it in Docker, and the restore finishes then.")}</p>}
    </div>
  );
}

export function RestoreSheet({ info, first, onClose }: { info: Pick<BackupInfo, 'password'>; first?: File; onClose: () => void }) {
  const [up, setUp] = useState<(BackupUpload & { file: string }) | null>(null);
  const [pass, setPass] = useState('');
  const [current, setCurrent] = useState('');
  const [brings, setBrings] = useState<BackupPreview | null>(null);
  const [busy, setBusy] = useState<'' | 'file' | 'open' | 'restore'>('');
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [restarting, setRestarting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const passBox = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLParagraphElement>(null);
  const inputId = useId();

  const take = async (f: File) => {
    setBusy('file');
    setWrong(null);
    setUp(null);
    setBrings(null);
    const sent = await send<BackupUpload>('/api/backup/upload', { body: f, type: 'application/octet-stream', ms: FILE_MS, act: true });
    setBusy('');
    if (!sent.ok) return setWrong(wrongOf(sent));
    setUp({ ...sent.data, file: f.name });
  };
  useEffect(() => {
    if (first) void take(first);
  }, [first]);
  // Each step's new part takes the focus its button had.
  useEffect(() => {
    if (up) passBox.current?.querySelector('input')?.focus();
  }, [up]);
  useEffect(() => {
    if (brings) heading.current?.focus();
  }, [brings]);

  const open = async () => {
    if (!up || busy || brings) return;
    if (!pass) return setWrong({ field: 'passphrase', text: tr("Type the backup's passphrase.") });
    setBusy('open');
    setWrong(null);
    const sent = await send<BackupPreview>('/api/backup/open', { body: { id: up.id, passphrase: pass }, ms: FILE_MS, act: true });
    setBusy('');
    if (sent.ok) return setBrings(sent.data);
    setWrong(wrongOf(sent));
    // Gone from the server: it has to be chosen again.
    if (sent.status === 409) setUp(null);
  };
  const restore = async () => {
    if (!brings || busy) return;
    if (info.password && !current) return setWrong({ field: 'current', text: tr('Type your password.') });
    setBusy('restore');
    setWrong(null);
    const sent = await send('/api/backup/restore', { body: { id: brings.id, current }, ms: SLOW_MS, act: true });
    setBusy('');
    if (!sent.ok) return setWrong(wrongOf(sent));
    setRestarting(true);
  };
  const close = () => {
    if (restarting || busy === 'restore') return;
    // What was sent doesn't wait on the server for its half hour.
    if (up) void send('/api/backup/upload', { method: 'DELETE' });
    onClose();
  };
  const at = (field: string) => (wrong?.field === field ? wrong.text : undefined);
  const made = up && when(up.made);
  return (
    <Sheet title={tr('Restore a backup')} action={restarting ? <span /> : undefined} close={tr('Cancel')} onClose={close} onSubmit={() => void open()} className="widget-settings page-panel backup-sheet">
      {restarting ? (
        <Restarting />
      ) : (
        <>
          {!brings && <p className="settings-note">{tr('Nothing changes until you have seen what the backup holds. Restore only a backup you made yourself.')}</p>}
          <input ref={input} id={inputId} type="file" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void take(f);
          }}
          />
          {up && (
            <p className="backup-file" ref={heading} tabIndex={-1}>
              <span>{up.file}</span>
              <small>{tr('Made {when}, by Patchboard {version}', { when: made!, version: showVersion(up.app) })}</small>
            </p>
          )}
          {!brings && (
            <div className="choice-row">
              <Button busy={busy === 'file'} working={tr('Sending...')} onClick={() => input.current?.click()}>
                {up ? tr('Choose another file') : tr('Choose the backup')}
              </Button>
            </div>
          )}
          {up && !brings && (
            <>
              <div className="ws-form" ref={passBox}>
                <Secret label={tr('Its passphrase')} error={at('passphrase')} value={pass} onChange={setPass} auto="off" />
              </div>
              <div className="choice-row">
                <Button kind="solid" type="submit" busy={busy === 'open'} working={tr('Checking...')}>
                  {tr('Check it')}
                </Button>
              </div>
            </>
          )}
          {brings && (
            <>
              <Brings p={brings} />
              <p className="settings-note">
                {tr('Restoring replaces everything Patchboard keeps on this server with this: boards, apps, connections, sign-in and history. Patchboard restarts, and everyone signs in again. A copy of what is here now stays on the server, so you can go back.')}
              </p>
              {info.password && (
                <div className="ws-form">
                  <Secret label={tr('Your Patchboard password')} error={at('current')} value={current} onChange={setCurrent} auto="current-password" />
                </div>
              )}
              <div className="choice-row">
                <HoldButton danger disabled={busy === 'restore'} hint={tr('Hold to restore')} label={tr('Replace everything on this server with the backup made {when}?', { when: made! })} onConfirm={() => void restore()}>
                  {tr('Restore this backup')}
                </HoldButton>
              </div>
            </>
          )}
          {wrong && !wrong.field && <p className="crit-text" role="alert">{wrong.text}</p>}
        </>
      )}
    </Sheet>
  );
}

/** What the last restore replaced: put it back, or let it go. */
function Previous({ info, reload }: { info: BackupInfo; reload: () => void }) {
  const [current, setCurrent] = useState('');
  const [asking, setAsking] = useState(false);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [restarting, setRestarting] = useState(false);
  const p = info.previous!;
  const back = async () => {
    if (info.password && !current) return setWrong({ field: 'current', text: tr('Type your password.') });
    setWrong(null);
    const sent = await send('/api/backup/previous', { body: { id: p.id, current }, ms: SLOW_MS, act: true });
    if (!sent.ok) return setWrong(wrongOf(sent));
    setRestarting(true);
  };
  const drop = async () => {
    setWrong(null);
    const sent = await send(`/api/backup/previous/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    if (!sent.ok) return setWrong(wrongOf(sent));
    reload();
  };
  const about = tr('What was here before is still on this server: {size}, keys included.', { size: size(p.bytes) });
  return (
    <>
      <p className="settings-note">{about}</p>
      <div className="choice-row">
        <Button onClick={() => setAsking(true)}>{tr('Go back to it')}</Button>
        <HoldButton danger className="text-button" hint={tr('Hold to delete')} label={tr('Delete the copy from before the restore?')} onConfirm={() => void drop()}>
          {tr('Delete it')}
        </HoldButton>
      </div>
      {wrong && !asking && <p className="crit-text" role="alert">{wrong.text}</p>}
      {asking && (
        <Sheet title={tr('Go back to before the restore')} action={restarting ? <span /> : undefined} close={tr('Cancel')} onClose={() => !restarting && (setAsking(false), setWrong(null))} className="widget-settings page-panel backup-sheet">
          {restarting ? (
            <Restarting />
          ) : (
            <>
              <p className="settings-note">{tr('Everything Patchboard keeps goes back to how it was, sign-in included, and what changed since the restore goes with it. Patchboard restarts. A copy of what is here now takes the place of this one.')}</p>
              {p.signInOff && <p className="warn-text">{tr('Sign-in was off then. Going back turns it off, and anyone who can reach Patchboard can open it and change it.')}</p>}
              {info.password && (
                <div className="ws-form">
                  <Secret label={tr('Your Patchboard password')} error={wrong?.field === 'current' ? wrong.text : undefined} value={current} onChange={setCurrent} auto="current-password" />
                </div>
              )}
              <div className="choice-row">
                <HoldButton danger hint={tr('Hold to go back')} label={tr('Replace everything on this server with what was here before the restore?')} onConfirm={() => void back()}>
                  {tr('Go back')}
                </HoldButton>
              </div>
              {wrong && !wrong.field && <p className="crit-text" role="alert">{wrong.text}</p>}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}

function lastWords(last: NonNullable<BackupInfo['last']>): { done?: string; failed?: string } {
  const at = when(last.at);
  if (last.why === 'damaged') return { failed: tr('The restore on {when} found its files damaged on the disk, so nothing was changed. Restore the backup again.', { when: at }) };
  if (!last.ok) return { failed: last.why === 'move' ? tr("The restore on {when} couldn't move its files into place, so everything is as it was before.", { when: at }) : tr("Patchboard didn't start on what was restored on {when}, so everything is as it was before.", { when: at }) };
  return { done: last.kind === 'before' ? tr('Went back on {when} to what was here before.', { when: at }) : tr('Restored on {when} from the backup made {made}.', { when: at, made: last.made ? when(last.made) : '?' }) };
}

export function FullBackup() {
  const readOnly = !!useStore().snap?.readOnly;
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [failed, setFailed] = useState('');
  const [sheet, setSheet] = useState<'make' | 'restore' | null>(null);
  const load = () =>
    void getJson<BackupInfo>('/api/backup').then((r) => ('data' in r && r.data ? (setInfo(r.data), setFailed('')) : setFailed(('error' in r && r.error) || tr("Can't reach Patchboard."))));
  useEffect(load, []);
  return (
    <Section title="Full backup">
      <p className="settings-note">
        {tr('Everything Patchboard keeps, in one file locked with a passphrase: boards, apps, connections, saved keys, sign-in, household devices, icons, pictures and history. It restores on this server or a new one.')}{' '}
        <a href={HELP.backup} target="_blank" rel="noreferrer">
          {tr('Backing up Patchboard')}
        </a>
      </p>
      {failed ? (
        <LoadFailed text={failed} retry={load} />
      ) : info?.refused === 'demo' ? (
        <p className="settings-note">{tr("Demo mode doesn't make or restore backups.")}</p>
      ) : info?.refused === 'readonly' || readOnly ? (
        <p className="settings-note">{tr("Read-only mode doesn't make or restore backups.")}</p>
      ) : (
        <>
          <div className="choice-row">
            <Button disabled={!info || info.refused === 'signin'} aria-describedby={info?.refused === 'signin' ? 'backup-needs' : undefined} onClick={() => setSheet('make')}>
              {tr('Make a backup')}
            </Button>
            <Button disabled={!info} onClick={() => setSheet('restore')}>
              {tr('Restore a backup')}
            </Button>
          </div>
          {info?.refused === 'signin' && <p className="settings-note" id="backup-needs">{tr('Turn sign-in on to make one. A backup holds every key Patchboard has, and with sign-in off anyone on your network could take it.')}</p>}
          {info?.last && (info.previous || !info.last.ok) && <Result {...lastWords(info.last)} />}
          {info?.previous && <Previous info={info} reload={load} />}
        </>
      )}
      {sheet === 'make' && info && <MakeSheet info={info} onClose={() => setSheet(null)} />}
      {sheet === 'restore' && info && <RestoreSheet info={info} onClose={() => setSheet(null)} />}
    </Section>
  );
}
