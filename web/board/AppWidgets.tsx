// Widgets for the apps that had only a number on their tile: the rest of the
// *arr family with Bazarr, Paperless-ngx, Nextcloud, Gitea or Forgejo, and the
// alerts firing in Netdata, Prometheus or Grafana. Each reads the source its tile
// already reads, so turning one on costs no extra requests.

import type { ArrData, GiteaData, MinerData, MonitorAlert, MonitorData, NextcloudData, PaperlessData } from '../../shared/types.ts';
import { MINER_HOT_C, MINER_WARM_C, minerKey } from '../../shared/types.ts';
import { Spark } from '../components/Spark.tsx';
import { hashrate } from '../../shared/reading.ts';
import { useAppearance } from '../lib/appearance.ts';
import { useHistory } from '../lib/api.ts';
import { Figure, Figures, More, Note, Row, Rows, Unread } from '../components/Rows.tsx';
import { Empty, Section } from '../components/ui.tsx';
import { agoLong, dec, deg, size, uptime } from '../lib/format.ts';
import { msg, t, tn } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { useWidget } from './widget-context.ts';

const n = (v: number) => v.toLocaleString(locale());

const PAGE: Record<string, string> = { prowlarr: '/library?view=indexers', bazarr: '/library?view=subtitles' };

/** Lidarr, Readarr, Prowlarr and Bazarr, one line each: what's wrong first, then what's queued. */
export function ManagersWidget() {
  const { snap } = useStore();
  const apps = [
    { id: 'lidarr', name: 'Lidarr', what: msg('{n} in the queue'), s: useSource<ArrData>('lidarr') },
    { id: 'readarr', name: 'Readarr', what: msg('{n} in the queue'), s: useSource<ArrData>('readarr') },
    { id: 'prowlarr', name: 'Prowlarr', what: '', s: useSource<ArrData>('prowlarr') },
    { id: 'bazarr', name: 'Bazarr', what: msg('{n} missing subtitles'), s: useSource<ArrData>('bazarr') },
  ].filter((a) => a.s.state);
  if (!apps.length) return null;
  const household = !!snap?.household;
  const rows = apps.map(({ id, name, what, s }) => {
    const d = s.data;
    const health = d?.health.find((h) => h.level !== 'notice') ?? d?.health[0];
    const stuck = d?.problems.length ?? 0;
    // Waiting for its first answer isn't trouble yet.
    const down = !s.state!.ok && !!s.state!.error;
    return { id, name, down, health, stuck, bad: down || !!health || stuck > 0, sub: d && what ? t(what, { n: n(d.queueTotal) }) : '', waiting: !d && !down };
  });
  const trouble = rows.filter((r) => r.bad).length;
  return (
    <Section title="Media managers" count={trouble ? tn(trouble, '{n} needs you', '{n} need you') : t('all well')}>
      <Rows>
        {rows.map((r) => (
          <Row
            key={r.id}
            name={r.name}
            // Prowlarr and Bazarr have their own view on the Library page.
            to={household ? undefined : PAGE[r.id]}
            sub={r.sub}
            value={r.down ? t('Not answering') : r.health ? t('Needs a look') : r.stuck ? t('{n} stuck', { n: r.stuck }) : r.waiting ? '' : t('Healthy')}
            tone={r.down ? 'crit' : r.bad ? 'warn' : undefined}
            why={r.down ? undefined : r.health?.message}
          />
        ))}
      </Rows>
    </Section>
  );
}

/** Paperless-ngx: documents waiting in the inbox, and how many there are in all. */
export function DocumentsWidget() {
  const { state, data } = useSource<PaperlessData>('paperless');
  if (!state) return null;
  if (!data) return <Unread title="Documents" source={state} />;
  return (
    <Section title="Documents" source={state} action={{ label: 'Open Paperless', href: data.inbox ? `${data.webUrl}/documents?is_in_inbox=1` : data.webUrl }}>
      <Figures>
        <Figure lead value={n(data.inbox)} unit={t('in the inbox')} />
        <Figure value={n(data.total)} unit={data.total === 1 ? t('document') : t('documents')} />
      </Figures>
      {!data.inbox && <Note>{t('Everything is filed.')}</Note>}
    </Section>
  );
}

/** Nextcloud: files and people, free space, and app updates waiting. */
export function NextcloudWidget() {
  const { state, data } = useSource<NextcloudData>('nextcloud');
  if (!state) return null;
  if (!data) return <Unread title="Nextcloud" source={state} />;
  const people = data.users === 1 ? t('person') : t('people');
  return (
    <Section title="Nextcloud" source={state} action={{ label: 'Open Nextcloud', href: data.webUrl }}>
      <Figures>
        <Figure lead value={n(data.files)} unit={data.files === 1 ? t('file') : t('files')} />
        <Figure value={data.activeToday ?? data.users} unit={data.activeToday != null ? tn(data.users, 'of {n} person on today', 'of {n} people on today') : people} />
        {data.freeBytes != null && <Figure value={size(data.freeBytes)} unit={t('free')} />}
      </Figures>
      {data.appUpdates ? (
        <Rows>
          <Row name={tn(data.appUpdates, '{n} app update waiting', '{n} app updates waiting')} sub={data.version ? `Nextcloud ${data.version}` : undefined} href={`${data.webUrl}/settings/apps/updates`} />
        </Rows>
      ) : (
        <Note>{t('Apps up to date')}{data.version ? `. Nextcloud ${data.version}` : ''}</Note>
      )}
    </Section>
  );
}

/** Gitea or Forgejo: notifications waiting, and the repositories it holds. */
export function GitWidget() {
  const { state, data } = useSource<GiteaData>('gitea');
  if (!state) return null;
  if (!data) return <Unread title="Git" source={state} />;
  return (
    <Section title="Git" source={state} action={data.unread ? { label: 'Notifications', href: `${data.webUrl}/notifications` } : { label: 'Repositories', href: data.webUrl }}>
      <Figures>
        <Figure lead value={n(data.unread)} unit={data.unread === 1 ? t('notification') : t('notifications')} />
        <Figure value={n(data.repos)} unit={data.repos === 1 ? t('repository') : t('repositories')} />
      </Figures>
    </Section>
  );
}

/** Netdata, Prometheus and Grafana: the alerts firing now, critical first, each linking back to where it fired. */
export function MonitoringWidget({ now }: { now: number }) {
  const nd = useSource<MonitorData>('netdata');
  const pr = useSource<MonitorData>('prometheus');
  const gf = useSource<MonitorData>('grafana');
  const { limit = 6 } = useWidget();
  const sources = [nd, pr, gf].filter((s) => s.state);
  if (!sources.length) return null;
  const all: (MonitorAlert & { href: string })[] = sources.flatMap((s) => (s.data?.alerts ?? []).map((a) => ({ ...a, href: s.data!.webUrl })));
  all.sort((a, b) => (a.severity === b.severity ? (b.since ?? 0) - (a.since ?? 0) : a.severity === 'critical' ? -1 : 1));
  // One that isn't answering has nothing firing that we know of: it has the header, and isn't named as quiet.
  const broken = sources.find((s) => !s.state!.ok && s.state!.error)?.state;
  const heard = [nd.data && 'Netdata', pr.data && 'Prometheus', gf.data && 'Grafana'].filter(Boolean).join(', ');
  if (!heard) return <Unread title="Monitoring alerts" source={broken ?? sources[0].state!} />;
  return (
    <Section title="Monitoring alerts" source={broken ?? sources[0].state} count={all.length ? t('{n} firing', { n: all.length }) : undefined}>
      {all.length === 0 ? (
        <Empty>{t('Nothing firing in {names}.', { names: heard })}</Empty>
      ) : (
        <Rows>
          {all.slice(0, limit).map((a) => (
            <Row
              key={a.id}
              name={a.name}
              href={a.href}
              value={a.severity === 'critical' ? t('Critical') : t('Warning')}
              tone={a.severity === 'critical' ? 'crit' : 'warn'}
              why={[a.instance, a.detail, a.since ? agoLong(a.since, now) : ''].filter(Boolean).join(', ')}
            />
          ))}
        </Rows>
      )}
      <More n={all.length - limit} />
    </Section>
  );
}

// ---------- Miners ----------


/** BitAxe and other AxeOS miners: a line each, hashrate with its day, the ASIC's temperature, power and efficiency. */
export function MinersWidget() {
  const { state, data } = useSource<MinerData>('bitaxe');
  const { temp: unit } = useAppearance();
  const miners = data?.miners ?? [];
  const day = useHistory(
    miners.map((m) => minerKey(m.name)),
    24,
    96,
  );
  if (!state) return null;
  if (!data) return <Unread title="Miners" source={state} />;
  const total = miners.reduce((n, m) => n + (m.ok ? m.hashGh : 0), 0);
  const watts = miners.reduce((n, m) => n + (m.ok ? (m.powerW ?? 0) : 0), 0);
  return (
    <Section title="Miners" source={state} count={miners.length > 1 ? `${hashrate(total, dec)}, ${Math.round(watts)} W` : undefined}>
      {!miners.length && <Empty>{t('No miners yet.')}</Empty>}
      <Rows>
        {miners.map((m) => {
          const tone = m.tempC != null && m.tempC >= MINER_HOT_C ? 'crit' : m.tempC != null && m.tempC >= MINER_WARM_C ? 'warn' : undefined;
          // Joules per terahash: power over hashrate, the number miners compare.
          const jth = m.ok && m.powerW && m.hashGh ? dec(m.powerW / (m.hashGh / 1000), 1) : null;
          const line = day[minerKey(m.name)];
          return (
            <Row
              key={m.url}
              name={m.name}
              href={m.url}
              sub={[m.model, m.version].filter(Boolean).join(', ')}
              value={m.ok ? undefined : t('Not answering')}
              tone={m.ok ? undefined : 'crit'}
              why={m.ok ? undefined : m.error}
            >
              {m.ok && (
                <>
                  <Figures>
                    <Figure lead value={hashrate(m.hashGh, dec)} />
                    {m.tempC != null && <Figure value={`${deg(m.tempC, unit)}°`} unit="ASIC" tone={tone} />}
                    {m.powerW != null && <Figure value={`${Math.round(m.powerW)} W`} unit={jth ? `${jth} J/TH` : undefined} />}
                  </Figures>
                  {/* On the miner's own scale, so a dip shows. */}
                  <Spark
                    data={line}
                    min={Math.max(0, Math.min(...(line ?? [[0, 0]]).map((p) => p[1])) * 0.95)}
                    max={Math.max(...(line ?? [[0, 1]]).map((p) => p[1])) * 1.02}
                    height={26}
                    format={hashrate}
                    label={t('{name} hashrate, last 24 hours', { name: m.name })}
                  />
                  <Note>
                    {[
                      m.bestDiff ? t('Best {n}', { n: m.bestDiff }) : '',
                      [t('{n} shares', { n: n(m.accepted) }), m.rejected ? t('{n} rejected', { n: n(m.rejected) }) : ''].filter(Boolean).join(', '),
                      m.fanPct != null ? t('Fan {n}%', { n: Math.round(m.fanPct) }) : '',
                      m.uptimeSec != null ? t('Up {time}', { time: uptime(m.uptimeSec) }) : '',
                    ].filter(Boolean).join('. ')}
                  </Note>
                </>
              )}
            </Row>
          );
        })}
      </Rows>
    </Section>
  );
}
