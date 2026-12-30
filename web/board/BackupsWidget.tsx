// "Backups": the last run of each backup, whoever makes it. The ones that
// failed or are late come first, with why; the rest say when they last ran and
// nothing more.

import { t, tn } from '../lib/i18n.ts';
import { agoLong } from '../lib/format.ts';
import { useStore } from '../lib/store.tsx';
import { Empty, Section } from '../components/ui.tsx';
import { More, Row, Rows, Silent, Unread } from '../components/Rows.tsx';
import type { BackupsData, SourceState, UptimeKumaData } from '../../shared/types.ts';
import { type BackupJob, backupJobs, inTrouble } from '../../shared/backups.ts';
import { useWidget } from './widget-context.ts';

/** The last runs, one square each, the newest at the right. In the page it comes first, for the stylesheet to cut the oldest. */
function Past({ past, name }: { past: BackupJob['past']; name: string }) {
  const failed = past.filter((p) => p === 'down').length;
  const label = failed ? tn(failed, '{name}: 1 of the last {total} runs failed', '{name}: {n} of the last {total} runs failed', { name, total: past.length }) : t('{name}: the last {total} runs completed', { name, total: past.length });
  return (
    <span className="squares" role="img" aria-label={label}>
      {[...past].reverse().map((p, i) => (
        <i key={i} className={`sq sq-${p}`} />
      ))}
    </span>
  );
}

const nameOf = (j: BackupJob) => (j.set === 'databases' ? t('Databases') : j.set === 'files' ? t('Files') : j.name);

function Job({ job: j, now }: { job: BackupJob; now: number }) {
  const name = nameOf(j);
  const when = j.at ? agoLong(j.at, now) : '';
  const value = {
    failed: j.failed?.length ? t('{n} of {total} failed', { n: j.failed.length, total: j.total ?? 0 }) : t('Failed'),
    late: t('Late'),
    never: t('No backup yet'),
    running: t('Running now'),
    paused: t('Paused'),
    ok: when,
  }[j.state];
  const why = j.state === 'failed' ? (j.failed?.length ? `${j.failed.join(', ')}. ${when}` : (j.why ?? (j.set ? t('Started {ago} and never finished', { ago: when }) : when))) : j.state === 'late' && when ? t('Last ran {ago}', { ago: when }) : undefined;
  const past = j.past.length > 1 && <Past past={j.past} name={name} />;
  return <Row name={name} sub={past || undefined} value={value} tone={j.state === 'failed' ? 'crit' : j.state === 'late' ? 'warn' : undefined} why={why} muted={j.state === 'paused'} {...(j.link?.startsWith('/') ? { to: j.link } : { href: j.link })} />;
}

export function BackupsWidget({ config, now }: { config?: Record<string, string>; now: number }) {
  const { snap } = useStore();
  const { limit = 8 } = useWidget();
  const at = (id: 'backups' | 'backrest' | 'healthchecks') => snap?.sources[id] as SourceState | undefined;
  const states = [at('backups'), at('backrest'), at('healthchecks')].filter((s): s is SourceState => !!s);
  if (!states.length) return null;
  // One source: its light and its age are the widget's own.
  const one = states.length === 1 ? states[0] : undefined;
  if (states.every((s) => !s.data)) return <Unread title="Backups" source={states[0]} />;
  const jobs = backupJobs({ backups: at('backups')?.data as BackupsData | null, backrest: at('backrest')?.data as UptimeKumaData | null, healthchecks: at('healthchecks')?.data as UptimeKumaData | null }, now, config?.checks === 'all');
  const trouble = jobs.filter(inTrouble).length;
  // What needs a look is never what gets cut.
  const shown = Math.max(limit, trouble);
  return (
    <Section title="Backups" source={one} count={trouble ? tn(trouble, '{n} needs you', '{n} need you') : undefined} className="backups-widget">
      {jobs.length ? (
        <Rows label={t('Backups')}>
          {jobs.slice(0, shown).map((j) => (
            <Job key={`${j.from}-${j.id}`} job={j} now={now} />
          ))}
        </Rows>
      ) : (
        <Empty>{at('healthchecks') && !at('backups') && !at('backrest') && config?.checks !== 'all' ? t('No check has backup in its name or tags.') : t('No backups yet')}</Empty>
      )}
      <More n={jobs.length - shown} />
      {!one && <Silent states={states} />}
    </Section>
  );
}
