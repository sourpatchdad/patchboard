// Every configured download client behind one hook, plus the Pause/Resume
// button that works the same on all of them.

import { t } from './i18n.ts';
import { Button } from '../components/Button.tsx';
import { sendOrThrow } from './send.ts';
import { findContainer } from './services.ts';
import { useState } from 'react';
import type { DownloadClientId, QbitData, SourceState } from '../../shared/types.ts';
import { useSource, useStore } from './store.tsx';

export interface DownloadClient {
  id: DownloadClientId;
  label: string;
  /** The container its app page lives under, when one runs here. */
  container?: string;
  data: QbitData;
}

export const CLIENTS: { id: DownloadClientId; label: string; container: string }[] = [
  { id: 'qbit', label: 'qBittorrent', container: 'qbittorrent' },
  { id: 'transmission', label: 'Transmission', container: 'transmission' },
  { id: 'deluge', label: 'Deluge', container: 'deluge' },
  { id: 'sabnzbd', label: 'SABnzbd', container: 'sabnzbd' },
  { id: 'nzbget', label: 'NZBGet', container: 'nzbget' },
];

export function useDownloadClients(): { clients: DownloadClient[]; configured: boolean; /** The clients set up, answering or not. */ states: SourceState[] } {
  const states = [useSource<QbitData>('qbit'), useSource<QbitData>('transmission'), useSource<QbitData>('deluge'), useSource<QbitData>('sabnzbd'), useSource<QbitData>('nzbget')];
  const snap = useStore().snap ?? null;
  const clients: DownloadClient[] = [];
  CLIENTS.forEach((c, i) => {
    const data = states[i].data;
    if (data) clients.push({ ...c, container: findContainer(snap, c.container, c.label), data });
  });
  const set = states.flatMap((s) => (s.state ? [s.state] : []));
  return { clients, configured: set.length > 0, states: set };
}

/** Pause or resume everything in one client. Hidden in read-only mode. */
export function PauseButton({ client }: { client: DownloadClient }) {
  const { snap } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (snap?.readOnly) return null;
  const action = client.data.paused ? 'resume' : 'pause';
  async function go() {
    setBusy(true);
    setError(null);
    try {
      await sendOrThrow(`/api/downloads/${client.id}/${action}`, { act: true, ms: 30_000 });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button kind="word" className="now-action" busy={busy} onClick={() => void go()} aria-label={action === 'pause' ? t('Pause everything in {name}', { name: client.label }) : t('Resume everything in {name}', { name: client.label })}>
        {busy ? (action === 'pause' ? t('Pausing') : t('Resuming')) : action === 'pause' ? t('Pause') : t('Resume')}
      </Button>
      {error && <span className="crit-text now-error">{error}</span>}
    </>
  );
}
