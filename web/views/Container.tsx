// One container, everything about it on one page: state, resources, live
// logs, how it's wired, what changed, and the runbook section that applies.
// When something is wrong, the runbook moves to the top.

import { Button } from '../components/Button.tsx';
import { Back } from '../components/PageHead.tsx';
import { sendOr } from '../lib/send.ts';
import { tidyTitles } from '../../shared/bookmarks.ts';
import { Roll } from '../components/Roll.tsx';
import { CertChanged } from '../components/CertTrust.tsx';
import { useAppearance } from '../lib/appearance.ts';
import { Attention } from './Home.tsx';
import { QUEUE_NAMES } from '../board/HomeWidgets.tsx';
import { numberText, useAppNumbers } from '../lib/appstats.ts';
import { marked } from 'marked';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { streamProps, useMediaServers } from '../lib/media.ts';
import { StreamRow } from '../components/StreamRow.tsx';
import { PauseButton, useDownloadClients } from '../lib/downloads.tsx';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type {
  ArrData,
  ContainerDetail,
  FrigateData,
  ImmichData,
  ListeningData,
  MinifluxData,
  NextcloudData,
  SeerrData,
  TracearrData,
  LinkdingData,
  AutobrrData,
  ReadMeABookData,
  MaintainerrData,
  RunbookSection,
  StatsData,
  ContainerHistory,
  UpdateRecord,
} from '../../shared/types.ts';
import { type Container as DockerContainer, daysUntil } from '../../shared/types.ts';
import { codeIn, Days30, troubleIn, WhatHappened } from '../components/Story.tsx';
import { msg, t, tn } from '../lib/i18n.ts';
import { addCopyButtons } from '../lib/copy-buttons.ts';
import { type Action, ContainerActions, IgnoreAlert, IgnoreButtons, useStarts, VERB } from '../components/Actions.tsx';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { PageSkeleton } from '../components/PageSkeleton.tsx';
import { active, UpdateButton, UpdateNotice, UpdatePanel, UpdateUndo, useUpdateJob } from '../components/Updater.tsx';
import { Spark } from '../components/Spark.tsx';
import { breakable, Empty, Icon, Ident, Section } from '../components/ui.tsx';
import { useHistory, useJson } from '../lib/api.ts';
import { ago, agoLong, count, forLong, pct, shortDate, size, speed } from '../lib/format.ts';
import { lineClass, logTime, useLogStream } from '../lib/logs.ts';
import { checkFor, containerMap, ctrState, isExternal, serviceFor, stackKey, keepsRestarting, standingOf } from '../lib/services.ts';
import { begin } from '../lib/started.ts';
import { useNow, useSource, useStore } from '../lib/store.tsx';
import { locale } from '../lib/region.ts';
import { purify } from '../lib/purify.ts';

export function ContainerPage() {
  const { name = '' } = useParams();
  const { snap } = useStore();
  const now = useNow(30_000);
  const ctr = containerMap(snap).get(name);
  const svc = serviceFor(snap, name);
  const upd = useUpdateJob(name);
  // Asked again when Docker reports a new state or a job ends, so start and stop times stay true.
  const jobEnd = upd.last && !active(upd.last) ? upd.last.id : '';
  const again = `${ctr?.status ?? ''} ${jobEnd}`;
  const url = `/api/containers/${encodeURIComponent(name)}`;
  const detail = useJson<ContainerDetail>(url, 30_000, again);
  const story = useJson<ContainerHistory>(`${url}/history`, 60_000, again);
  // Start, stop or restart sent: the state line says so until Docker reports it done.
  const [sending, setPending] = useState<{ name: string; action: Action; status: string; stuck: boolean } | null>(null);
  // A link to another container keeps this page, and what was sent to the last one stays with it.
  const pending = sending?.name === name ? sending : null;
  // A start is followed further: running counts once it has lasted a moment.
  const starts = useStarts();
  // Sent from Jump to: pick it up here and follow it the same way.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const sent = params.get('sent') as Action | null;
    if (!sent || !ctr || !(sent in VERB)) return;
    setPending({ name, action: sent, status: ctr.status, stuck: false });
    if (sent === 'start') starts.sent(name, starts.press(name));
    else starts.drop(name);
    params.delete('sent');
    setParams(params, { replace: true });
  }, [params.get('sent'), !!ctr]);
  // What it came to, said beside the button and left there until the next press.
  const [done, setDone] = useState<{ name: string; ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!pending || pending.action === 'start' || !ctr || ctr.status === pending.status) return;
    const up = ctr.state === 'running';
    setDone({ name, ok: up === (pending.action !== 'stop'), text: pending.action === 'stop' ? (up ? t('It is still running.') : t('Stopped.')) : up ? t('Restarted.') : t('It stopped again.') });
    setPending(null);
  }, [ctr?.status, name]);
  const came = starts.came(name);
  useEffect(() => {
    if (came !== 'running' && came !== 'stopped') return;
    setDone({ name, ok: came === 'running', text: came === 'running' ? t('Started.') : t('It stopped again.') });
    if (pending?.action === 'start') setPending(null);
  }, [came, name, pending?.action]);
  useEffect(() => {
    if (!pending || pending.stuck) return;
    const late = setTimeout(() => setPending((p) => (p ? { ...p, stuck: true } : p)), 30_000);
    return () => clearTimeout(late);
  }, [name, pending?.action, pending?.stuck]);
  const runbook = useJson<{ available: boolean; sections: RunbookSection[] }>(`/api/runbook/${encodeURIComponent(name)}`);
  const { data: stats } = useSource<StatsData>('stats');
  const nums = useAppNumbers();
  // Everything under the buttons comes in together, so nothing on screen moves
  // when a slow part arrives. After a moment, what there is.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const enough = setTimeout(() => setWaited(true), 3000);
    return () => clearTimeout(enough);
  }, []);
  const ready = waited || ![detail, story, runbook].some((x) => x.loading);
  // Trouble keeps its page until you leave: started again, the fix and the log stay where they were.
  const trouble = useRef<{ name: string; noticed?: number } | null>(null);

  if (!snap) return <PageSkeleton className="detail ctr-page" title={name} />;
  if (!ctr) {
    return (
      <div className="page detail ctr-page">
        <Back to="/stacks">{t('Stacks')}</Back>
        <h1 className="page-title">{name}</h1>
        <Empty>
          {snap.sources.docker?.ok ? t('Docker has no container by this name. Someone may have removed or renamed it.') : <>{t("Can't see Docker.")} <Link to="/settings?tab=connections&setup=docker">{t('Check the connection')}</Link></>}
        </Empty>
      </div>
    );
  }

  const state = ctrState(ctr);
  const jobRunning = active(upd.job);
  const problem = state === 'down' || state === 'warn';
  if (trouble.current?.name !== name) trouble.current = null;
  if (problem) trouble.current = { name, noticed: snap.alerts.find((a) => a.id === `ctr-down-${name}` || a.id === `ctr-unhealthy-${name}`)?.seen ?? trouble.current?.noticed };
  const wrong = trouble.current;
  const d = detail.data;
  const live = stats?.containers[name];
  const sections = runbook.data?.sections ?? [];
  const dozzle = snap.links.dozzle;
  // This app's alerts, from the same list as Home's Needs attention.
  // The state line already says stopped or unhealthy; the rest (a failing check, an app's own alert) still shows.
  const mine = snap.alerts.filter(
    (a) => a.id !== `ctr-down-${name}` && a.id !== `ctr-unhealthy-${name}` && (a.subject === name || a.href === `/c/${name}` || (svc && (a.subject === svc.name || a.title.includes(svc.name)))),
  );
  const number = svc ? numberText(nums[svc.name]) : null;
  const running = ctr.state === 'running' || ctr.state === 'restarting';
  const ignored = (snap.ignored ?? []).includes(name);
  const newer = !!snap.updates[name] || !!ctr.staleImage;
  // One solid button for one decision: Start while it's down, and Update only when nothing is wrong.
  const update = !snap.readOnly && d?.update?.ok && (
    <UpdateButton name={name} busy={jobRunning} busyLabel={upd.job?.kind === 'rollback' ? 'Rolling back...' : undefined} locked={!!pending && !pending.stuck} waiting={newer && !wrong && running} onStart={() => void upd.start()} />
  );
  const sent = pending && !pending.stuck ? pending.action : undefined;
  const result = done?.name === name && !pending && !jobRunning ? done : null;
  const days = <Days30 name={name} history={story.data} error={story.error} />;

  return (
    <div className="page detail ctr-page">
      <Back to={ctr.project ? `/stacks#${encodeURIComponent(stackKey(ctr.project, ctr.host))}` : '/stacks'}>{t('Stacks')}</Back>
      <header className="detail-head">
        {/* On a phone the header opens up: name, then state and Start, then these links. */}
        <div className="detail-id">
          {svc?.icon && (
            <span className="detail-icon">
              <Icon name={svc.name} icon={svc.icon} size={36} />
            </span>
          )}
          <div className="detail-titles">
            <h1 className="page-title">{svc?.name ?? name}</h1>
            <p className="detail-ident">
              <Ident>{name}</Ident>
              <span className="mono">{breakable(ctr.image)}</span>
            </p>
          </div>
        </div>
        <div className="detail-actions">
          {svc?.href && isExternal(svc.href) && (
            <a className="button" href={svc.href} target="_blank" rel="noreferrer">
              {t('Open {name}', { name: svc.name })}
            </a>
          )}
          {!snap.readOnly &&
            (svc ? (
              <Link className="text-button" to={`/apps?edit=${encodeURIComponent(svc.name)}`} title={t('Icon, live number, group')}>
                {t('Edit app')}
              </Link>
            ) : (
              <Link className="text-button" to={`/apps?adopt=${encodeURIComponent(name)}`} title={t('Put it on Home and Apps')}>
                {t('Add as an app')}
              </Link>
            ))}
          {/* Dozzle reads Patchboard's own Docker, not another host's. */}
          {dozzle && !ctr.host && (
            <a className="text-button" href={dozzle === '#' ? '#' : `${dozzle}/container/${ctr.id}`} target="_blank" rel="noreferrer">
              Dozzle
            </a>
          )}
        </div>
      </header>

      <div className="detail-state-row">
        <p className={`detail-state tone-${pending || jobRunning ? 'busy' : problem ? (state === 'down' ? 'crit' : 'warn') : 'ok'}`} aria-live="polite" tabIndex={-1} id="ctr-state">
          <span className="status-led" aria-hidden />
          <span>
            {jobRunning
              ? upd.job!.kind === 'rollback'
                ? t('Rolling back to {image}...', { image: upd.job!.to ?? t('the previous image') })
                : t('Updating...')
              : pending
              ? pending.stuck
                ? ctr.state === 'running'
                  ? t('Sent, and after 30 seconds Docker still says it is running.')
                  : t('Sent, and after 30 seconds Docker still says it is stopped.')
                : `${t(VERB[pending.action][1])}...`
              : stateSentence(ctr, d, now, (snap.ignoredAlways ?? []).includes(name), problem ? troubleIn(story.data)?.at : undefined)}
          </span>
          {number && <span className={`detail-number tone-${number.tone}`}>{number.text}</span>}
        </p>
        {!snap.readOnly && (
          <div className="ctr-actions-wrap">
            {running && !wrong && update}
            <ContainerActions name={name} running={running} lead={problem} self={name === (snap.self?.container ?? 'patchboard')} sent={sent} onSent={(action) => {
                setPending({ name, action, status: ctr.status, stuck: false });
                // As it was at the press: it may have stopped again before the answer came.
                if (action === 'start') starts.sent(name, begin(ctr, snap.sources.docker?.updatedAt ?? 0));
                else starts.drop(name);
                // The button you pressed is about to be swapped for another: hold focus on the state line.
                document.getElementById('ctr-state')?.focus();
              }} locked={jobRunning || !!sent} />
            {!running && !wrong && update}
            {!svc?.expectStopped && (ignored ? <IgnoreButtons name={name} ignored stopped quiet /> : !running && <IgnoreAlert name={name} />)}
            <span className={`ctr-actions-result ${result && !result.ok ? 'crit-text' : ''}`} role="status">{result?.text}</span>
          </div>
        )}
      </div>

      {!wrong && <UpdateNotice name={name} stale={ctr.staleImage} busy={jobRunning} />}
      {!upd.job && <UpdateUndo job={upd.last} onRollback={(id) => void upd.rollback(id)} />}

      {!ready ? (
        <div className="detail-grid" aria-busy>
          <div className="detail-main"><div className="skeleton ctr-wait" /></div>
          <div className="detail-side"><div className="skeleton ctr-wait" /></div>
        </div>
      ) : (
      <div className="detail-grid">
        <div className="detail-main">
          <UpdatePanel job={upd.job} error={upd.error} onRollback={(id) => void upd.rollback(id)} onDismiss={upd.dismiss} />
          {wrong && <WhatHappened ctr={ctr} detail={d} history={story.data} noticed={wrong.noticed} now={now} all={containerMap(snap)} />}
          {mine.length > 0 && <Attention alerts={mine} now={now} ofApp />}
          {wrong && sections.length > 0 && <Runbook sections={sections} open />}
          {wrong && runbook.data && !runbook.data.available && <p className="detail-note">{t('Mount the folder holding RUNBOOK.md at /docs and the matching section shows here.')}</p>}
          {wrong && (newer || update) && (
            <Section title="Update">
              <UpdateNotice name={name} stale={ctr.staleImage} busy={jobRunning} />
              {update}
            </Section>
          )}
          {d?.health === 'unhealthy' && d.healthLog.length > 0 && <HealthLog log={d.healthLog} now={now} />}
          {ctr.state === 'running' && <Resources name={name} cpu={live?.cpu} mem={live?.memBytes} />}
          {!wrong && days}
          <AppPanel name={name} />
          {!wrong && sections.length > 0 && <Runbook sections={sections} />}
          <UpdateHistory name={name} jobEnd={jobEnd} />
        </div>

        <aside className="detail-side">
          {wrong ? days : (
            <Section title="Logs" action={{ label: 'Full logs', to: `/logs/${name}` }} className="side-logs">
              <LogTail key={ctr.state} name={name} running={ctr.state === 'running'} />
            </Section>
          )}
          <Section title="Container">
            {d ? (
              <dl className="ledger">
                {svc && checkFor(snap, svc.name) && <AnswersRow name={svc.name} now={now} />}
                <Row k={t('Image')}>
                  <span className="mono wrap">{breakable(d.image)}</span>
                </Row>
                {d.imageCreated && <Row k={t('Image built')}>{agoLong(d.imageCreated, now)}</Row>}
                <Row k={t('Created')}>{shortDate(d.created)}</Row>
                {d.startedAt && <Row k={t('Started')}>{agoLong(d.startedAt, now)}</Row>}
                {d.finishedAt && <Row k={t('Stopped')}>{agoLong(d.finishedAt, now)}</Row>}
                <Row k={t('Restarts')}>
                  <span className="num">{d.restartCount}</span>
                  <span className="ledger-aside">{t('policy {name}', { name: d.restartPolicy })}</span>
                </Row>
                {d.project && (
                  <Row k={t('Stack')}>
                    <Link to={`/stacks#${encodeURIComponent(stackKey(d.project, ctr.host))}`} className="ident">
                      {d.project}
                    </Link>
                    {d.service && <span className="ledger-aside">{t('service {name}', { name: d.service })}</span>}
                  </Row>
                )}
                {d.update && !d.update.ok && (
                  <Row k={t('Updates')}>
                    <span className="ledger-aside">{d.update.reason}</span>
                  </Row>
                )}
                {d.workingDir && (
                  <Row k={t('Compose folder')}>
                    <span className="mono wrap">{breakable(d.workingDir)}</span>
                  </Row>
                )}
              </dl>
            ) : (
              <Empty>{detail.error ?? t('Loading')}</Empty>
            )}
          </Section>
          {d && <Wiring d={d} />}
        </aside>
      </div>
      )}
    </div>
  );
}

const UPDATE_KIND: Record<UpdateRecord['kind'], string> = { update: msg('Updated'), rollback: msg('Rolled back'), 'auto-rollback': msg('Rolled back on its own') };

/** What ran when: this container's updates and rollbacks, kept past a restart. */
function UpdateHistory({ name, jobEnd }: { name: string; jobEnd: string }) {
  const h = useJson<{ updates: UpdateRecord[] }>(`/api/containers/${encodeURIComponent(name)}/updates?j=${jobEnd}`, 120_000);
  const list = h.data?.updates ?? [];
  if (!list.length) return null;
  const when = (at: number) => `${shortDate(at)}, ${new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}`;
  const took = (ms: number) => {
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  return (
    <Section title="Updates" count={list.length > 8 ? t('last {n} of {all}', { n: 8, all: list.length }) : undefined}>
      <ul className="update-history">
        {list.slice(0, 8).map((r) => (
          <li key={`${r.at}:${r.kind}`}>
            <span className="uh-when">{when(r.at)}</span>
            <span className="uh-what">
              {t(UPDATE_KIND[r.kind])}
              {r.from && r.to && r.from !== r.to && (
                <code className="uh-images">
                  {r.from.slice(0, 7)} → {r.to.slice(0, 7)}
                </code>
              )}
            </span>
            {r.status === 'failed' ? (
              <span className="crit-text" title={r.error}>
                {t('failed')}
              </span>
            ) : (
              <span className="uh-took num">{r.tookMs !== undefined ? took(r.tookMs) : ''}</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function AnswersRow({ name, now }: { name: string; now: number }) {
  const { snap } = useStore();
  const ck = checkFor(snap, name);
  const h = useHistory([`svc.ms:${name}`], 24, 120);
  if (!ck) return null;
  return (
    <Row k={t('Answers')}>
      {ck.ok ? (
        <span>
          <span className="num">{ck.ms} ms</span> <span className="ledger-aside">HTTP {ck.status}, {ago(ck.at, now)}</span>
        </span>
      ) : (
        <span className="crit-text">{ck.error ?? t('No answer')}</span>
      )}
      <span className="ledger-aside mono">{ck.target}</span>
      {ck.pinned && (
        <span className="ledger-aside" title={t('Self-signed, trusted on first use. Checks accept this certificate and no other.')}>
          {t('own certificate {id}', { id: ck.pinned })}
        </span>
      )}
      <CertChanged name={name} />
      <span className="ledger-spark">
        <Spark data={h[`svc.ms:${name}`]} height={18} format={(v) => `${Math.round(v)} ms`} label={t('{name} response time, last 24 hours', { name })} />
      </span>
    </Row>
  );
}

/** Docker's "Up 6 days" or "Exited (1) 2 hours ago", as a time: the page can say it before the details arrive. */
function statusTime(status: string, now: number): number | null {
  const m = /(\d+|an?|About an?) (second|minute|hour|day|week|month|year)/i.exec(status);
  const each = { second: 1, minute: 60, hour: 3600, day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000 };
  return m ? now - (Number(m[1]) || 1) * each[m[2].toLowerCase() as keyof typeof each] * 1000 : null;
}

/** The container in a sentence: what it is doing, since when, and how it ended. */
function stateSentence(ctr: DockerContainer, d: ContainerDetail | null, now: number, always: boolean, began?: number): string {
  const { state, health } = ctr;
  const how = standingOf(ctr);
  const said: string[] = [];
  const since = began ? [t('It began {ago}.', { ago: agoLong(began, now) })] : [];
  if (keepsRestarting(ctr) || state === 'restarting') said.push(t('Keeps restarting.'), ...since);
  else if (state === 'running') {
    const at = d?.startedAt ?? statusTime(ctr.status, now);
    said.push(!at ? t('Running.') : now - at < 60_000 ? t('Just started.') : t('Running for {time}.', { time: forLong(now - at) }));
    if (health === 'healthy') said.push(t('Healthy.'));
    if (health === 'starting') said.push(t('Health check starting.'));
    if (health === 'unhealthy') said.push(t('Failing its health check.'), ...since);
  } else if (state === 'paused') said.push(t('Paused.'));
  else if (state === 'created') said.push(t('Created, and not started yet.'));
  else {
    const at = d?.finishedAt ?? statusTime(ctr.status, now);
    const v = { ago: at ? agoLong(at, now) : '', code: d?.exitCode ?? codeIn(ctr.status) ?? '' };
    // 143 is Docker's own stop: a stop, not a crash. 137 is a kill, from whoever sent it.
    const clean = v.code === '' || v.code === 0 || v.code === 143;
    if (!at) said.push(t('Stopped.'));
    else if (how === 'scheduled') said.push(clean ? t('Finished {ago}.', v) : t('Finished {ago} with exit code {code}.', v), t('It runs on a schedule.'));
    else if (how === 'parked') said.push(t('Stopped by you {ago}.', v));
    else if (d?.oomKilled) said.push(t('Stopped {ago} for using too much memory.', v));
    else if (v.code === '') said.push(t('Stopped {ago}.', v));
    else if (clean) said.push(t('Stopped {ago}, cleanly.', v));
    else if (v.code === 137) said.push(t('Killed {ago} (exit code 137).', v));
    else said.push(t('Stopped {ago} with exit code {code}.', v));
  }
  if (always) said.push(t('Always ignored: no alert when it stops.'));
  else if (how === 'ignored') said.push(t('Ignored until it runs again.'));
  return said.join(' ');
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="ledger-row">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Resources({ name, cpu, mem }: { name: string; cpu?: number; mem?: number }) {
  const h = useHistory([`ctr.cpu:${name}`, `ctr.mem:${name}`], 24, 200);
  const cpuSeries = h[`ctr.cpu:${name}`];
  const memSeries = h[`ctr.mem:${name}`];
  const peak = (s?: [number, number][]) => (s?.length ? Math.max(...s.map((p) => p[1])) : undefined);
  const cpuPeak = peak(cpuSeries);
  const memPeak = peak(memSeries);
  return (
    <Section title="Resources" count={t('last 24 hours')}>
      <div className="metrics">
        <div className="metric">
          <Roll className="metric-num" value={cpu == null ? '...' : pct(cpu)} />
          <span className="metric-label">{name.includes('@') ? t('CPU, share of {name}', { name: name.split('@').pop()! }) : t('CPU, share of the server')}{cpuPeak != null && `. ${t('Peak {n}', { n: pct(cpuPeak) })}`}</span>
          <Spark data={cpuSeries} format={pct} label={t('{name} CPU, last 24 hours', { name })} />
        </div>
        <div className="metric">
          <Roll className="metric-num" value={mem == null ? '...' : size(mem)} />
          <span className="metric-label">{t('Memory')}{memPeak != null && `. ${t('Peak {n}', { n: size(memPeak) })}`}</span>
          <Spark data={memSeries} format={size} label={t('{name} memory, last 24 hours', { name })} />
        </div>
      </div>
    </Section>
  );
}

function LogTail({ name, running }: { name: string; running: boolean }) {
  const { lines, status, failure, retry } = useLogStream(name, 150, 400, running);
  const { clock24 } = useAppearance();
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    if (stick.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines]);
  return (
    <div
      className="logs-out wrap log-tail"
      role="log"
      // New lines arrive every few seconds; a screen reader reads the tail on request, not each line.
      aria-live="off"
      aria-label={t('{name} logs, newest last', { name })}
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {lines.map((l) => (
        <div key={l.n} className={lineClass(l)}>
          {l.at && <time className="ll-time" dateTime={new Date(l.at).toISOString()} title={l.own}>{logTime(l.at, clock24)}</time>}
          {l.text || ' '}
        </div>
      ))}
      {status === 'lost' && <LoadFailed text={t("Couldn't read its log.")} retry={retry} />}
      {status === 'failed' && <p className="logs-note">{t("Couldn't read logs: {error}", { error: failure })}</p>}
      {status === 'ended' && lines.length === 0 && <p className="logs-note">{t('It has written nothing yet.')}</p>}
      {status === 'ended' && lines.length > 0 && <p className="logs-note">{t('It stopped here. These are its last lines.')}</p>}
      {status === 'streaming' && lines.length === 0 && <p className="logs-note">{t('Waiting for output.')}</p>}
    </div>
  );
}

function HealthLog({ log, now }: { log: ContainerDetail['healthLog']; now: number }) {
  return (
    <Section title="Health check output">
      <div className="logs-out wrap health-out">
        {log.map((l, i) => (
          <div key={i} className={`ll ${l.exitCode ? 'll-error' : ''}`}>
            {ago(l.at, now)} {t('exit {code}', { code: l.exitCode })}: {l.output || t('(no output)')}
          </div>
        ))}
      </div>
    </Section>
  );
}

function Runbook({ sections, open = false }: { sections: RunbookSection[]; open?: boolean }) {
  return (
    <Section title="Runbook" className={open ? 'runbook runbook-urgent' : 'runbook'} count={sections.length > 1 ? t('{n} sections', { n: sections.length }) : undefined}>
      {sections.map((s) => (
        <RunbookBlock key={s.title} section={s} open={open} />
      ))}
    </Section>
  );
}

function RunbookBlock({ section, open }: { section: RunbookSection; open: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => {
    const raw = marked.parse(section.markdown, { async: false, gfm: true }) as string;
    return purify.sanitize(raw);
  }, [section.markdown]);

  useEffect(() => addCopyButtons(ref.current), [html]);

  return (
    <details className="rb" open={open}>
      <summary>{section.title}</summary>
      <div className="prose rb-body" ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
    </details>
  );
}

function Wiring({ d }: { d: ContainerDetail }) {
  const empty = !d.ports.length && !d.mounts.length && !d.dependsOn.length && !d.usedBy.length;
  if (empty && !d.networks.length) return null;
  return (
    <Section title="Wiring">
      <dl className="ledger">
        {d.ports.length > 0 && (
          <Row k={t('Ports')}>
            <ul className="plain">
              {d.ports.map((p) => (
                <li key={p.container} className="mono">
                  {p.host ? `${p.host} → ${p.container}` : t('{port}, not published', { port: p.container })}
                </li>
              ))}
            </ul>
          </Row>
        )}
        {d.dependsOn.length > 0 && (
          <Row k={t('Depends on')}>
            <CtrLinks names={d.dependsOn} />
          </Row>
        )}
        {d.usedBy.length > 0 && (
          <Row k={t('Used by')}>
            <CtrLinks names={d.usedBy} />
          </Row>
        )}
        {d.networks.length > 0 && (
          <Row k={t('Networks')}>
            <span className="mono wrap">{d.networks.join(', ')}</span>
          </Row>
        )}
        {d.mounts.length > 0 && (
          <Row k={t('Mounts')}>
            <ul className="plain mounts">
              {d.mounts.map((m) => (
                <li key={m.target}>
                  <span className="mono">{breakable(m.target)}</span>
                  {!m.rw && <span className="tag">{t('read-only')}</span>}
                  <span className="mono mount-src">{breakable(m.source)}</span>
                </li>
              ))}
            </ul>
          </Row>
        )}
      </dl>
    </Section>
  );
}

function CtrLinks({ names }: { names: string[] }) {
  const { snap } = useStore();
  const all = containerMap(snap);
  return (
    <ul className="plain">
      {names.map((n) => {
        const c = all.get(n);
        const st = c ? ctrState(c) : 'none';
        return (
          <li key={n}>
            <Link to={`/c/${n}`} className="ctr-link" data-state={st}>
              <span className="dot" aria-hidden />
              <span className="ident">{n}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** What the integration knows about this app, for the containers that have one. */
function AppPanel({ name }: { name: string }) {
  const readOnly = !!useStore().snap?.readOnly;
  const sonarr = useSource<ArrData>('sonarr').data;
  const radarr = useSource<ArrData>('radarr').data;
  const { servers } = useMediaServers();
  const { clients } = useDownloadClients();
  const frigate = useSource<FrigateData>('frigate').data;
  const feeds = useSource<MinifluxData>('miniflux').data;
  const immich = useSource<ImmichData>('immich').data;
  const nextcloud = useSource<NextcloudData>('nextcloud').data;
  const bazarr = useSource<ArrData>('bazarr').data;
  const prowlarr = useSource<ArrData>('prowlarr').data;
  const linkding = useSource<LinkdingData>('linkding').data;
  const abs = useSource<ListeningData>('audiobookshelf').data;
  const navi = useSource<ListeningData>('navidrome').data;
  const seerr = useSource<SeerrData>('overseerr').data;
  const autobrr = useSource<AutobrrData>('autobrr').data;
  const mt = useSource<MaintainerrData>('maintainerr').data;
  const tracearr = useSource<TracearrData>('tracearr').data;
  const rmab = useSource<ReadMeABookData>('readmeabook').data;

  const arr = name === 'sonarr' ? sonarr : name === 'radarr' ? radarr : null;
  if (arr) {
    const next = arr.upcoming.find((u) => Date.parse(u.when) > Date.now() && !u.hasFile);
    return (
      <Section title={t('In {name}', { name: name === 'sonarr' ? 'Sonarr' : 'Radarr' })} action={{ label: 'Library', to: `/library?app=${name}` }}>
        <dl className="ledger">
          <Row k={t('Queue')}>{tn(arr.queueTotal, '{n} item', '{n} items')}</Row>
          <Row k={t('Import problems')}>{arr.problems.length || t('None')}</Row>
          {!readOnly && <SearchMissing app={name as 'sonarr' | 'radarr'} />}
          <Row k={t('Health')}>{arr.health.length ? arr.health.map((h) => h.message).join(' ') : t('No warnings')}</Row>
          {next && (
            <Row k={t('Next')}>
              {next.title} <span className="ledger-aside">{shortDate(Date.parse(next.when))}</span>
            </Row>
          )}
        </dl>
      </Section>
    );
  }
  const media = servers.find((m) => m.container === name || (m.id === 'tautulli' && name === 'tautulli'));
  if (media) {
    const d = media.data;
    const next = 'nextUp' in d ? d.nextUp : [];
    return (
      <Section title={t('In {name}', { name: media.label })} action={{ label: 'Media', to: '/media' }}>
        <dl className="ledger">
          <Row k={t('Streams')}>
            {d.streams.length
              ? <span>{d.streams.map((s, i) => (
                  <span key={`${s.user}:${s.title}:${i}`}>
                    {i > 0 && ', '}
                    {s.user}: <StreamRow compact stream={s} {...streamProps(media, s)} />
                  </span>
                ))}</span>
              : t('Nobody watching')}
          </Row>
          <Row k={t('Transcoding')}>{d.streams.filter((s) => s.transcode).length || t('None')}</Row>
          {d.library && (
            <Row k={t('Library')}>
              {[
                tn(d.library.movies, '{n} film', '{n} films', { n: count(d.library.movies) }),
                tn(d.library.shows, '{n} show', '{n} shows', { n: count(d.library.shows) }),
                tn(d.library.episodes, '{n} episode', '{n} episodes', { n: count(d.library.episodes) }),
                d.library.songs ? tn(d.library.songs, '{n} song', '{n} songs', { n: count(d.library.songs) }) : '',
              ]
                .filter(Boolean)
                .join(', ')}
            </Row>
          )}
          {d.recent[0] && <Row k={t('Last added')}>{d.recent[0].title}</Row>}
          {next.length > 0 && <Row k={t('Next up')}>{next.slice(0, 3).map((n) => n.title).join(', ')}</Row>}
        </dl>
      </Section>
    );
  }
  const dl = clients.find((d) => d.container === name);
  if (dl) {
    const q = dl.data;
    return (
      <Section title={t('In {name}', { name: dl.label })} action={{ label: 'Downloads', to: '/downloads' }}>
        <dl className="ledger">
          <Row k={t('State')}>
            {q.paused ? t('Paused') : q.downloading ? t('Downloading') : t('Idle')} <PauseButton client={dl} />
          </Row>
          <Row k={q.kind === 'usenet' ? t('In the queue') : t('Downloading')}>
            {q.downloading} <span className="ledger-aside">{speed(q.down)}</span>
          </Row>
          {q.kind !== 'usenet' && (
            <Row k={t('Seeding')}>
              {q.seeding} <span className="ledger-aside">{speed(q.up)}</span>
            </Row>
          )}
          {q.kind !== 'usenet' && <Row k={t('Stalled')}>{q.stalled}</Row>}
          <Row k={q.kind === 'usenet' ? t('Failed today') : t('Errored')}>{q.errored.length ? q.errored.join(', ') : t('None')}</Row>
        </dl>
      </Section>
    );
  }
  if (name === 'frigate' && frigate) {
    return (
      <Section title="Cameras">
        <dl className="ledger">
          {frigate.cameras.map((c) => (
            <Row key={c.name} k={c.name}>
              {c.online ? `${c.fps} fps` : <span className="crit-text">{t('Offline')}</span>}
            </Row>
          ))}
        </dl>
      </Section>
    );
  }
  if ((name === 'immich-server' || name === 'immich') && immich) {
    const busy = immich.queues.filter((q) => q.active + q.waiting > 0);
    const failed = immich.queues.reduce((n, q) => n + q.failed, 0);
    return (
      <Section title={t('In {name}', { name: 'Immich' })} action={{ label: t('Open {name}', { name: 'Immich' }), href: immich.webUrl }}>
        <dl className="ledger">
          <Row k={t('Library')}>
            {t('{photos} photos, {videos} videos', { photos: count(immich.photos), videos: count(immich.videos) })} <span className="ledger-aside">{size(immich.usage)}</span>
          </Row>
          <Row k={t('Working on')}>{busy.length ? busy.map((q) => `${QUEUE_NAMES[q.name] ? t(QUEUE_NAMES[q.name]) : q.name} ${(q.active + q.waiting).toLocaleString(locale())}`).join(', ') : t('Nothing')}</Row>
          {failed > 0 && <Row k={t('Failed jobs')}><span className="warn-text">{failed}</span></Row>}
          {immich.version && <Row k={t('Version')}>{immich.version}</Row>}
        </dl>
      </Section>
    );
  }
  if ((name === 'nextcloud' || name === 'nextcloud-app') && nextcloud) {
    return (
      <Section title={t('In {name}', { name: 'Nextcloud' })} action={{ label: t('Open {name}', { name: 'Nextcloud' }), href: nextcloud.webUrl }}>
        <dl className="ledger">
          <Row k={t('Files')}>{nextcloud.files.toLocaleString(locale())}</Row>
          <Row k={t('Users')}>
            {nextcloud.users} {nextcloud.activeToday != null && <span className="ledger-aside">{t('{n} active today', { n: nextcloud.activeToday })}</span>}
          </Row>
          {nextcloud.freeBytes != null && <Row k={t('Free space')}>{size(nextcloud.freeBytes)}</Row>}
          <Row k={t('App updates')}>{nextcloud.appUpdates ? <a href={`${nextcloud.webUrl}/settings/apps/updates`} target="_blank" rel="noreferrer">{nextcloud.appUpdates}</a> : t('None')}</Row>
          {nextcloud.version && <Row k={t('Version')}>{nextcloud.version}</Row>}
        </dl>
      </Section>
    );
  }
  const other = name === 'bazarr' ? bazarr : name === 'prowlarr' ? prowlarr : null;
  if (other) {
    return (
      <Section title={t('In {name}', { name: name === 'bazarr' ? 'Bazarr' : 'Prowlarr' })} action={{ label: name === 'bazarr' ? 'Subtitles' : 'Indexers', to: `/library?view=${name === 'bazarr' ? 'subtitles' : 'indexers'}` }}>
        <dl className="ledger">
          {name === 'bazarr' && <Row k={t('Missing subtitles')}>{other.queueTotal ? other.queueTotal.toLocaleString(locale()) : t('None')}</Row>}
          <Row k={t('Health')}>{other.health.length ? other.health.map((h) => h.message).join(' ') : t('No warnings')}</Row>
        </dl>
      </Section>
    );
  }
  const listening = name === 'audiobookshelf' ? { label: 'Audiobookshelf', d: abs } : name === 'navidrome' ? { label: 'Navidrome', d: navi } : null;
  if (listening?.d) {
    return (
      <Section title={t('In {name}', { name: listening.label })}>
        <dl className="ledger">
          <Row k={t('Listening')}>
            {listening.d.streams.length
              ? <span>{listening.d.streams.map((s, i) => (
                  <span key={`${s.user}:${s.title}:${i}`}>
                    {i > 0 && ', '}
                    {s.user}: <StreamRow compact stream={s} service={name as 'navidrome' | 'audiobookshelf'} label={listening.label} />
                  </span>
                ))}</span>
              : t('Nobody right now')}
          </Row>
        </dl>
      </Section>
    );
  }
  if (['overseerr', 'jellyseerr', 'seerr'].includes(name) && seerr) {
    return (
      <Section title="Requests" action={{ label: 'All requests', to: '/requests' }}>
        <dl className="ledger">
          <Row k={t('Waiting')}>{seerr.pending ? seerr.requests.slice(0, 5).map((r) => r.title).join(', ') : t('Nothing')}</Row>
          <Row k={t('On the way')}>{seerr.processing || t('None')}</Row>
        </dl>
      </Section>
    );
  }
  if (name === 'readmeabook' && rmab) {
    const titles = (list: ReadMeABookData['waitingList'], n: number) => list.slice(0, 5).map((r) => (r.progress != null ? `${r.title} (${r.progress}%)` : r.title)).join(', ') + (n > 5 ? `, ${t('and {n} more', { n: n - 5 })}` : '');
    const last = rmab.arrived[0];
    return (
      <Section title={t('In {name}', { name: 'ReadMeABook' })} action={{ label: t('Open {name}', { name: 'ReadMeABook' }), href: `${rmab.webUrl}/requests` }}>
        <dl className="ledger">
          <Row k={t('Waiting')}>{rmab.waiting ? titles(rmab.waitingList, rmab.waiting) : t('Nothing')}</Row>
          <Row k={t('Downloading')}>{rmab.active ? titles(rmab.activeList, rmab.active) : t('Nothing')}</Row>
          <Row k={t('Failed')}>{rmab.failed ? <span title={rmab.failedList.map((r) => `${r.title}: ${r.error ?? t('no reason given')}`).join('\n')}>{titles(rmab.failedList, rmab.failed)}</span> : t('None')}</Row>
          {last && <Row k={t('Last arrived')}>{`${last.title}${last.at ? `, ${agoLong(last.at, Date.now())}` : ''}`}</Row>}
          {rmab.health && <Row k={t('Health')}>{rmab.health === 'healthy' ? t('Healthy') : <span className="crit-text">{rmab.issues?.join('. ') || rmab.health}</span>}</Row>}
        </dl>
      </Section>
    );
  }
  if (name === 'autobrr' && autobrr) {
    const now = Date.now();
    const words = (state: string) => state.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return (
      <Section title={t('In {name}', { name: 'Autobrr' })} action={{ label: t('Open {name}', { name: 'Autobrr' }), href: autobrr.webUrl }}>
        <dl className="ledger">
          {autobrr.networks.map((n) => {
            const out = n.channels.filter((c) => !c.monitoring);
            const watching = n.channels.filter((c) => c.monitoring).map((c) => c.name);
            return (
              <Row key={n.id} k={n.name}>
                {!n.connected ? (
                  <span className={n.down ? 'crit-text' : undefined} title={n.errors.join('\n') || undefined}>
                    {n.down ? t('Not connected') : t('Connecting')}
                    {n.since ? `, ${agoLong(n.since, now)}` : ''}
                  </span>
                ) : out.length ? (
                  <span className={n.down ? 'crit-text' : undefined} title={n.errors.join('\n') || undefined}>
                    {t('Connected, but not in {names}', { names: out.map((c) => `${c.name}${c.state ? ` (${words(c.state)})` : ''}`).join(', ') })}
                  </span>
                ) : (
                  watching.length ? t('Connected, watching {names}', { names: watching.join(', ') }) : t('Connected')
                )}
              </Row>
            );
          })}
          <Row k={t('Filters')}>{autobrr.filters ? t('{n} on', { n: autobrr.filters }) : t('None on')}</Row>
          {autobrr.feeds > 0 && (
            <Row k={t('Feeds')}>
              {autobrr.staleFeeds.length ? (
                <span className="crit-text">{t('Not reading: {names}', { names: autobrr.staleFeeds.map((f) => (f.lastRun ? t('{name}, last read {ago}', { name: f.name, ago: agoLong(f.lastRun, now) }) : f.name)).join('; ') })}</span>
              ) : (
                tn(autobrr.feeds, '{n} feed, reading', '{n} feeds, all reading')
              )}
            </Row>
          )}
          {autobrr.recent.length ? (
            autobrr.recent.map((p) => (
              <Row key={p.id} k={p.at ? agoLong(p.at, now) : t('Grabbed')}>
                {p.client ? t('{name}, to {client}', { name: p.name, client: p.client }) : p.name}
              </Row>
            ))
          ) : (
            <Row k={t('Grabbed')}>{t('Nothing yet')}</Row>
          )}
        </dl>
      </Section>
    );
  }
  if (name === 'maintainerr' && mt) {
    // A day already past goes on Maintainerr's next run, so it reads as today.
    const when = (on: string) => {
      const d = daysUntil(on);
      return d <= 0 ? t('today') : d === 1 ? t('tomorrow') : t('in {n} days', { n: d });
    };
    return (
      <Section title={t('In {name}', { name: 'Maintainerr' })} action={{ label: t('Open {name}', { name: 'Maintainerr' }), href: `${mt.webUrl}/collections` }}>
        <dl className="ledger">
          {mt.collections.map((c) => (
            <Row key={c.id} k={c.title}>
              {c.items ? `${tn(c.items, '{n} item', '{n} items')}${c.days[0] ? `, ${t('the next deletes {when}', { when: when(c.days[0].on) })}` : ''}` : t('Empty')}
            </Row>
          ))}
          {!mt.collections.length && <Row k={t('Collections')}>{t('None active that delete')}</Row>}
          {mt.leaving.length > 0 && <Row k={t('Leaving first')}>{mt.leaving.map((x) => t('{name}, deletes {when}', { name: x.title, when: when(x.on) })).join('; ')}</Row>}
        </dl>
      </Section>
    );
  }
  if (name === 'linkding' && linkding) {
    const latest = tidyTitles(linkding.latest).slice(0, 5);
    return (
      <Section title={t('In {name}', { name: 'Linkding' })} action={{ label: t('Open {name}', { name: 'Linkding' }), href: linkding.webUrl }}>
        <dl className="ledger">
          <Row k={t('Bookmarks')}>{linkding.bookmarks.toLocaleString(locale())}</Row>
          <Row k={t('Unread')}>{linkding.unread ? linkding.unread.toLocaleString(locale()) : t('None')}</Row>
          {latest.length > 0 && (
            <Row k={t('Latest')}>
              <span>
                {latest.map((b, i) => (
                  <Fragment key={b.id}>
                    {i > 0 && ', '}
                    <a href={b.url} target="_blank" rel="noopener noreferrer">
                      {b.title}
                    </a>
                  </Fragment>
                ))}
              </span>
            </Row>
          )}
        </dl>
      </Section>
    );
  }
  if (name === 'tracearr' && tracearr) {
    return (
      <Section title={t('In {name}', { name: 'Tracearr' })} className="tracearr-panel" action={{ label: t('Open {name}', { name: 'Tracearr' }), href: tracearr.webUrl }}>
        <dl className="ledger">
          {tracearr.servers.map((s) => (
            <Row key={s.id} k={s.name}>
              {s.status === 'down' ? <span className="crit-text">{t('Down')}{s.reason ? `: ${s.reason}` : ''}</span> : s.status === 'up' ? tn(s.streams, 'Up, {n} stream', 'Up, {n} streams') : t('Unknown')}
            </Row>
          ))}
          <Row k={t('To review')}>
            {tracearr.violations.length ? (
              <a href={`${tracearr.webUrl}/violations`} target="_blank" rel="noreferrer">
                {tn(tracearr.violations.length, '{n} violation', '{n} violations')}
              </a>
            ) : (
              t('Nothing')
            )}
          </Row>
        </dl>
      </Section>
    );
  }
  if (name === 'miniflux' && feeds) {
    return (
      <Section title={t('In {name}', { name: 'Miniflux' })} action={{ label: 'Read', to: '/reading' }}>
        <dl className="ledger">
          <Row k={t('Unread')}>{feeds.unread}</Row>
        </dl>
      </Section>
    );
  }
  return null;
}

/** Ask Sonarr or Radarr to search for everything monitored that has no file. */
function SearchMissing({ app }: { app: 'sonarr' | 'radarr' }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'failed'>('idle');
  return (
    <Row k={t('Missing')}>
      <Button
        kind="word"
        busy={state === 'busy'}
        onClick={async () => {
          if (state === 'sent') return;
          setState('busy');
          setState((await sendOr(`/api/arr/${app}/search-missing`, { act: true, ms: 30_000 })) ? 'failed' : 'sent');
        }}
      >
        {state === 'sent' ? t('{name} is searching', { name: app === 'sonarr' ? 'Sonarr' : 'Radarr' }) : state === 'failed' ? t('Try again') : t('Search for everything missing')}
      </Button>
    </Row>
  );
}
