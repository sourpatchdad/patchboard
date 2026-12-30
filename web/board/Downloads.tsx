// Downloads: every unfinished download across the clients, and what Sonarr
// and Radarr are stuck on, each with what you can do about it. Pause and
// resume are a tap; removing a download (its files stay) and trying another
// release are a press and hold.

import { sendOrThrow } from '../lib/send.ts';
import { useEffect, useState } from 'react';
import type { ArrData, ArrQueueItem, QueueItem } from '../../shared/types.ts';
import { HoldButton } from '../components/Hold.tsx';
import { Button } from '../components/Button.tsx';
import { Result } from '../components/Result.tsx';
import { More, Row, Rows, RowsHead, Silent } from '../components/Rows.tsx';
import { Empty, Section } from '../components/ui.tsx';
import { msg, t } from '../lib/i18n.ts';
import { type DownloadClient, PauseButton, useDownloadClients } from '../lib/downloads.tsx';
import { releaseTitle } from '../../shared/release.ts';
import { eta, speed } from '../lib/format.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { useWidget } from './widget-context.ts';
import { breakable } from '../lib/format.ts';


const STATUS: Record<QueueItem['state'], string> = { downloading: '', stalled: msg('Stalled'), queued: msg('Queued'), paused: msg('Paused'), errored: msg('Error') };

/** Clients without per-item control still show their active downloads, read-only. */
function rowsOf(c: DownloadClient): { item: QueueItem; canAct: boolean }[] {
  if (c.data.items) return c.data.items.map((item) => ({ item, canAct: true }));
  return c.data.active.map((a) => ({ item: { id: a.name, name: a.name, progress: a.progress, speed: a.speed, etaSec: a.etaSec, state: a.speed ? 'downloading' : 'queued' }, canAct: false }));
}

export function DownloadsWidget() {
  const { snap } = useStore();
  const { clients, configured, states } = useDownloadClients();
  const sonarr = useSource<ArrData>('sonarr');
  const radarr = useSource<ArrData>('radarr');
  const { limit = 8 } = useWidget();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(''), 6000);
    return () => clearTimeout(t);
  }, [done]);
  if (!configured && !sonarr.state && !radarr.state) return null;
  const ro = !!snap?.readOnly;

  async function act(key: string, url: string, said?: string) {
    setBusy(key);
    setError('');
    try {
      await sendOrThrow(url, { act: true, ms: 30_000 });
      if (said) setDone(said);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Only what Sonarr and Radarr are stuck on: the rest is already a download above.
  const stuck = (['sonarr', 'radarr'] as const).flatMap((app) =>
    ((app === 'sonarr' ? sonarr : radarr).data?.queue ?? []).filter((q) => q.state === 'warning' || q.state === 'failed').map((q) => ({ ...q, app })),
  );
  const every = clients.flatMap((c) => rowsOf(c).map((r) => ({ ...r, c })));
  const rows = every.slice(0, limit);
  const rowsFor = (id: string) => rows.filter((r) => r.c.id === id);
  const down = clients.reduce((n, c) => n + c.data.down, 0);

  return (
    <Section title="Downloads" count={down ? speed(down) : undefined} className="downloads" action={configured ? { label: 'All downloads', to: '/downloads' } : undefined}>
      {clients.map((c) => (
        <div className="dl-group" key={c.id}>
          <RowsHead
            to={c.container ? `/c/${encodeURIComponent(c.container)}` : undefined}
            aside={`${c.data.paused ? t('Paused') : c.data.downloading ? t('{n} downloading', { n: c.data.downloading }) : t('Idle')}${c.data.altSpeed ? `, ${t('speed limited')}` : ''}`}
            actions={
              ro ? undefined : (
                <>
                  {c.data.altSpeed !== undefined && (
                    <Button kind="word" disabled={busy === `alt-${c.id}`} onClick={() => void act(`alt-${c.id}`, `/api/downloads/${c.id}/altspeed`)}>
                      {c.data.altSpeed ? t('Full speed') : t('Limit speed')}
                    </Button>
                  )}
                  <PauseButton client={c} />
                </>
              )
            }
          >
            {c.label}
          </RowsHead>
          {rowsFor(c.id).length > 0 && (
            <Rows className="dl-list">
              {rowsFor(c.id).map(({ item, canAct }) => {
                const stopped = item.state === 'paused' || item.state === 'errored';
                const at = Math.round(item.progress * 100);
                return (
                  <Row
                    key={`${c.id}:${item.id}`}
                    className={`dl-row is-${item.state}`}
                    // "iCarly S06", not the whole release name; that stays on hover.
                    name={breakable(releaseTitle(item.name))}
                    title={item.name}
                    // Not moving: how far along says more than "0 KB/s".
                    value={(STATUS[item.state] && t(STATUS[item.state])) || eta(item.etaSec) || (item.speed > 0 ? speed(item.speed) : `${at}%`)}
                    tone={item.state === 'errored' ? 'crit' : item.state === 'stalled' ? 'warn' : undefined}
                    meter={{ value: item.progress * 100, level: item.state === 'errored' ? 'crit' : item.state === 'stalled' ? 'warn' : 'ok', label: `${item.name}, ${at}%` }}
                    actions={
                      !ro && canAct ? (
                        <>
                          <Button
                            kind="word"
                            disabled={busy === item.id}
                            aria-label={stopped ? t('Resume {name}', { name: item.name }) : t('Pause {name}', { name: item.name })}
                            onClick={() => void act(item.id, `/api/downloads/${c.id}/items/${encodeURIComponent(item.id)}/${stopped ? 'resume' : 'pause'}`)}
                          >
                            {stopped ? t('Resume') : t('Pause')}
                          </Button>
                          <HoldButton className="text-button" danger label={t('Remove {name}', { name: item.name })} hint={t('Hold to remove. The files stay.')} onConfirm={() => void act(item.id, `/api/downloads/${c.id}/items/${encodeURIComponent(item.id)}/remove`, t('Removed {name} from {app}. The files stay.', { name: item.name, app: c.label }))}>
                            {t('Remove')}
                          </HoldButton>
                        </>
                      ) : undefined
                    }
                  />
                );
              })}
            </Rows>
          )}
        </div>
      ))}
      <More n={every.length - rows.length} to="/downloads" />
      {rows.length === 0 && stuck.length === 0 && (clients.length > 0 || !configured) && <Empty>{t('Nothing downloading.')}</Empty>}
      {stuck.length > 0 && (
        <>
          <RowsHead aside={String(stuck.length)}>{t('Stuck')}</RowsHead>
          <Rows className="dl-list dl-stuck">
            {stuck.map((q: ArrQueueItem & { app: 'sonarr' | 'radarr' }) => (
              <Row
                key={`${q.app}:${q.id}`}
                className={`dl-row is-${q.state}`}
                name={breakable(releaseTitle(q.title))}
                title={q.title}
                sub={q.app === 'sonarr' ? 'Sonarr' : 'Radarr'}
                value={q.state === 'failed' ? t('Failed') : t('Needs a look')}
                tone={q.state === 'failed' ? 'crit' : 'warn'}
                why={q.message}
                actions={
                  ro ? undefined : (
                    <HoldButton className="text-button" label={t('Try another release of {title}', { title: q.title })} hint={t('Hold to blocklist this release and search for another.')} onConfirm={() => void act(`${q.app}-${q.id}`, `/api/arr/${q.app}/retry/${q.id}`, t('Asked {app} for another release of {title}.', { app: q.app === 'sonarr' ? 'Sonarr' : 'Radarr', title: q.title }))}>
                      {t('Try another release')}
                    </HoldButton>
                  )
                }
              />
            ))}
          </Rows>
        </>
      )}
      <Result done={done} failed={error} />
      <Silent states={[...states, sonarr.state, radarr.state]} />
    </Section>
  );
}
