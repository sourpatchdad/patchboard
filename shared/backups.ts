// The Backups widget: one line for each backup, whoever makes it. Pure, and
// used by the browser and by the panel picture alike. What a line says is
// decided here; the words are the widget's.

import type { BackupRun, BackupsData, KumaMonitor, UptimeKumaData } from './types.ts';

export type BackupState = 'failed' | 'late' | 'never' | 'running' | 'paused' | 'ok';

export interface BackupJob {
  id: string;
  /** Its name there. The scripts' two sets have none of their own. */
  name: string;
  set?: 'databases' | 'files';
  from: 'backups' | 'backrest' | 'healthchecks';
  state: BackupState;
  /** When it last ran, or last checked in. */
  at?: number;
  /** Of a set: how many completed, and the ones that didn't. */
  done?: number;
  total?: number;
  failed?: string[];
  /** In its own words, why it failed. */
  why?: string;
  /** The last nights or runs, oldest first. */
  past: ('up' | 'down')[];
  /** Where it is looked after. */
  link?: string;
}

const HOUR = 3_600_000;
/** The same marks Needs attention goes by (server/alerts.ts). */
const LATE = 36 * HOUR;
const STUCK = 2 * HOUR;
const PAST = 14;
const ORDER: Record<BackupState, number> = { failed: 0, late: 1, never: 2, running: 3, ok: 4, paused: 5 };

export const inTrouble = (j: BackupJob): boolean => j.state === 'failed' || j.state === 'late';

function fromRuns(set: 'databases' | 'files', runs: BackupRun[], now: number): BackupJob[] {
  const last = runs.at(-1);
  if (!last) return [];
  const failed = last.items.filter((i) => !i.ok).map((i) => i.label);
  const age = now - last.startedAt;
  // One that started and never finished says nothing of what it did.
  const stuck = !last.finishedAt && age > STUCK;
  const whole = (r: BackupRun) => !!r.finishedAt && r.items.every((i) => i.ok);
  return [
    {
      id: set,
      name: '',
      set,
      from: 'backups',
      state: failed.length || stuck ? 'failed' : age > LATE ? 'late' : !last.finishedAt ? 'running' : 'ok',
      at: last.startedAt,
      done: last.items.length - failed.length,
      total: last.items.length,
      failed,
      past: runs.slice(-PAST).flatMap((r) => (r === last && !r.finishedAt && !stuck ? [] : [whole(r) ? 'up' : 'down'])),
      link: '/server#backups',
    },
  ];
}

const STATE: Record<KumaMonitor['status'], BackupState> = { up: 'ok', down: 'failed', pending: 'late', maintenance: 'paused', unknown: 'never' };

function fromMonitors(from: 'backrest' | 'healthchecks', data: UptimeKumaData | null | undefined): BackupJob[] {
  return (data?.monitors ?? []).map((m) => ({
    id: String(m.id),
    name: from === 'backrest' ? m.name.replace(/^Backup /, '') : m.name,
    from,
    // A check that went quiet is late, however long ago; one that said it failed, failed.
    state: from === 'healthchecks' && m.status === 'down' && !m.reported ? 'late' : STATE[m.status],
    at: m.last,
    why: m.status === 'down' && from === 'backrest' ? m.msg : undefined,
    past: m.beats.filter((b) => b === 'up' || b === 'down').slice(-PAST) as ('up' | 'down')[],
    link: data!.link,
  }));
}

/** Every backup known, the ones to look at first. `every`: Healthchecks' other jobs too. */
export function backupJobs(s: { backups?: BackupsData | null; backrest?: UptimeKumaData | null; healthchecks?: UptimeKumaData | null }, now: number, every = false): BackupJob[] {
  const checks = s.healthchecks && { ...s.healthchecks, monitors: s.healthchecks.monitors.filter((m) => every || /back.?up/i.test(`${m.name} ${m.group}`)) };
  return [...fromRuns('databases', s.backups?.db ?? [], now), ...fromRuns('files', s.backups?.files ?? [], now), ...fromMonitors('backrest', s.backrest), ...fromMonitors('healthchecks', checks)]
    // In the order they came, among those in the same state.
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}
