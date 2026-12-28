import { useState } from 'react';
import { send } from '../../lib/send.ts';
import type { SelfCheck, SelfRelease } from '../../../shared/types.ts';
import { compareVersions, isVersionTag } from '../../../shared/version.ts';
import { useJson } from '../../lib/api.ts';
import { HELP } from '../../lib/docs.ts';
import { containerMap } from '../../lib/services.ts';
import { useNow, useStore } from '../../lib/store.tsx';
import { agoLong } from '../../lib/format.ts';
import { t as tr } from '../../lib/i18n.ts';
import { SelfUpdate } from '../../components/Updater.tsx';
import { VersionLine } from '../../components/WhatsNew.tsx';
import { Busy } from '../../components/Busy.tsx';

/** Patchboard's version, whether a newer image is out, and updating it from here. */
export function AppVersion() {
  const { snap } = useStore();
  const now = useNow(60_000);
  const [check, setCheck] = useState<SelfCheck | undefined>();
  const [busy, setBusy] = useState(false);
  const { data } = useJson<{ releases: SelfRelease[] }>('/api/self/releases');
  const me = snap?.self;
  if (!me) return null;
  const c = check ?? me.check;
  const newer = !!(me.container && snap.updates[me.container]);
  const ro = !!snap.readOnly;
  // A version tag never moves, so its image is always the newest on it. That isn't up to date once a newer release is out.
  const tag = me.container ? containerMap(snap).get(me.container)?.image?.split(':').pop() : undefined;
  const behind = !!tag && isVersionTag(tag) && !!data?.releases?.some((r) => compareVersions(r.version, me.version) > 0);
  const status = newer
    ? tr('A newer image is out.')
    : c?.state === 'current'
      ? behind ? '' : tr('Up to date, checked {when}.', { when: agoLong(c.at, now) })
      : c?.state === 'unknown'
        ? `${tr("Can't check for updates.")} ${c.reason ?? ''}`
        : tr('Not checked yet.');
  const [err, setErr] = useState('');
  const checkNow = async () => {
    setBusy(true);
    setErr('');
    const sent = await send<{ check?: SelfCheck }>('/api/self/check', { act: true, ms: 60_000 });
    if (!sent.ok) setErr(sent.error);
    else if (sent.data.check) setCheck(sent.data.check);
    setBusy(false);
  };
  return (
    <div className="app-version">
      {/* Opens What's new: every release's notes, and the update when there is one. */}
      <VersionLine />
      <span className={newer ? 'warn-text' : undefined}>{status}</span>
      {!ro && (
        <button type="button" className="text-button" aria-disabled={busy || undefined} onClick={() => !busy && void checkNow()}>
          <Busy on={!!(busy)} word={tr('Checking...')}>{tr('Check now')}</Busy>
        </button>
      )}
      {err && <span className="crit-text" role="alert">{err}</span>}
      {/* Update shows when there is one, or when Patchboard can't tell; never beside "Up to date". */}
      {!ro && me.container && snap.features?.includes('updates') && (newer || c?.state !== 'current') && <SelfUpdate name={me.container} waiting={newer} />}
      <span className="app-help">
        {tr('Help:')}{' '}
        <a href={HELP.tour} target="_blank" rel="noreferrer">
          {tr('tour')}
        </a>
        ,{' '}
        <a href={HELP.integrations} target="_blank" rel="noreferrer">
          {tr('connecting apps')}
        </a>
        ,{' '}
        <a href={HELP.configuration} target="_blank" rel="noreferrer">
          {tr('configuration')}
        </a>
      </span>
    </div>
  );
}
