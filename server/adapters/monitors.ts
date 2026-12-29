// Gatus and Healthchecks.io, read into the same monitors Uptime Kuma gives,
// so one Uptime widget and one alert rule cover all three.
// Gatus: GET /api/v1/endpoints/statuses, no key (https://github.com/TwiN/gatus).
// Healthchecks.io: GET /api/v3/checks/ with a read-only key
// (https://healthchecks.io/docs/api/), self-hosted or the hosted service.

import type { KumaMonitor, KumaState, UptimeKumaData } from '../../shared/types.ts';
import { config } from '../config.ts';
import { kvGet, kvSet } from '../db.ts';
import { expectKeyed, expectList, fetchText, getJson, HttpError, request } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';

export interface GatusEndpoint {
  name?: string;
  group?: string;
  key?: string;
  results?: { success?: boolean; timestamp?: string; duration?: number; errors?: string[]; conditionResults?: { condition?: string; success?: boolean }[] }[];
}

/** Each endpoint's last result decides; its recent results are the beats. */
export function fromGatus(rows: GatusEndpoint[]): KumaMonitor[] {
  return rows.map((e) => {
    const results = e.results ?? [];
    const last = results.at(-1);
    const status: KumaState = !last ? 'unknown' : last.success ? 'up' : 'down';
    // When the current streak began, as far back as the results go.
    let since: number | undefined;
    for (let i = results.length - 1; i >= 0 && results[i].success === last?.success; i--) since = Date.parse(results[i].timestamp ?? '') || since;
    const failed = last?.conditionResults?.find((c) => !c.success)?.condition;
    const ok = results.filter((r) => r.success).length;
    return {
      id: `gatus-${e.key ?? e.name}`,
      name: e.name ?? e.key ?? 'endpoint',
      group: e.group ?? '',
      status,
      ping: last?.duration != null ? Math.round(last.duration / 1e6) : undefined,
      uptime24: results.length ? Math.round((ok / results.length) * 1000) / 10 : undefined,
      since,
      msg: status === 'down' ? (last?.errors?.[0] ?? failed) : undefined,
      beats: results.slice(-30).map((r) => (r.success ? 'up' : 'down')),
    };
  });
}

export interface Healthcheck {
  name?: string;
  slug?: string;
  tags?: string;
  status?: string;
  last_ping?: string | null;
  /** Null for a check that is down, so it can't say whether the job failed or went quiet. */
  next_ping?: string | null;
  /** Seconds between pings. Checks on a cron schedule have `schedule` instead and no timeout. */
  timeout?: number;
  schedule?: string;
  /** Seconds a ping may run late before the check goes down. */
  grace?: number;
  /** What a read-only key identifies a check by. A read-write key sends `uuid` instead. */
  unique_key?: string;
  uuid?: string;
  ping_url?: string;
}

const HC_STATE: Record<string, KumaState> = { up: 'up', started: 'up', grace: 'pending', down: 'down', paused: 'maintenance', new: 'unknown' };

/**
 * A check is a job that should ping in on time: late (grace) waits, down is down.
 * Down comes two ways, and they mean different things: the job went quiet, or it
 * pinged /fail on time. Still inside its deadline means the job said so itself.
 * The deadline is the last ping plus the period and the grace: Healthchecks
 * sends no `next_ping` for a check that is down, whichever way it got there.
 * A check on a cron schedule has no period to add, so it reads as quiet.
 */
export function fromHealthchecks(rows: Healthcheck[], now = Date.now()): KumaMonitor[] {
  return rows.map((c) => {
    const status = HC_STATE[c.status ?? ''] ?? 'unknown';
    const last = c.last_ping ? Date.parse(c.last_ping) : undefined;
    const due = last != null && c.timeout != null ? last + (c.timeout + (c.grace ?? 0)) * 1000 : NaN;
    const reported = status === 'down' && now < due;
    return {
      // A check with no slug sends an empty one, which is no id at all.
      id: `hc-${c.unique_key || c.uuid || c.slug || c.name}`,
      name: c.name || c.slug || 'check',
      group: c.tags ?? '',
      status,
      since: status === 'down' ? last : undefined,
      last,
      msg: status === 'down' && !last ? 'Never pinged' : undefined,
      ...(reported && { reported }),
      beats: [],
    };
  });
}

export function gatusAdapter(): Adapter<UptimeKumaData> {
  const { url } = config.gatus!;
  return {
    id: 'gatus',
    label: 'Gatus',
    intervalMs: 60 * SECOND,
    async fetch() {
      const rows = await getJson<GatusEndpoint[]>(`${url}/api/v1/endpoints/statuses?pageSize=30`);
      return { link: url, monitors: fromGatus(expectList(rows, "Gatus didn't list its endpoints")) };
    },
  };
}

export function healthchecksAdapter(): Adapter<UptimeKumaData> {
  const { url, key } = config.healthchecks!;
  return {
    id: 'healthchecks',
    label: 'Healthchecks',
    intervalMs: 60 * SECOND,
    async fetch() {
      const body = await getJson<{ checks?: Healthcheck[] }>(`${url}/api/v3/checks/`, { headers: { 'X-Api-Key': key } });
      return { link: url, monitors: fromHealthchecks(expectList(body.checks, "Healthchecks.io didn't list its checks")) };
    },
  };
}

// Mailcow: GET /api/v1/get/status/containers and /api/v1/get/mailq/all with
// a read-only key (X-API-Key), allowed only from the address Patchboard comes from.
// Each container is a monitor; the mail queue is one more, down past queueMax.

export interface MailcowContainer {
  container?: string;
  state?: string;
  started_at?: string;
}

export function fromMailcow(containers: Record<string, MailcowContainer>, queue: unknown[], queueMax: number): KumaMonitor[] {
  const out: KumaMonitor[] = Object.entries(containers)
    .filter(([, c]) => c && typeof c === 'object' && c.container)
    .map(([key, c]) => {
      const up = c.state === 'running';
      return {
        id: `mailcow-${key}`,
        name: `Mailcow ${(c.container ?? key).replace(/-mailcow$/, '')}`,
        group: 'Mailcow',
        status: up ? 'up' : 'down',
        since: up ? Date.parse(c.started_at ?? '') || undefined : undefined,
        msg: up ? undefined : `state ${c.state ?? 'unknown'}`,
        beats: [],
      } satisfies KumaMonitor;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const waiting = queue.length;
  out.push({
    id: 'mailcow-queue',
    name: 'Mail queue',
    group: 'Mailcow',
    status: waiting > queueMax ? 'down' : 'up',
    msg: waiting ? `${waiting} mail${waiting === 1 ? '' : 's'} waiting` : undefined,
    beats: [],
  });
  return out;
}

export function mailcowAdapter(): Adapter<UptimeKumaData> {
  const { url, key, queueMax } = config.mailcow!;
  const headers = { 'X-API-Key': key };
  return {
    id: 'mailcow',
    label: 'Mailcow',
    intervalMs: 60 * SECOND,
    async fetch() {
      const [containers, queue] = await Promise.all([
        getJson<Record<string, MailcowContainer>>(`${url}/api/v1/get/status/containers`, { headers }),
        getJson<unknown[]>(`${url}/api/v1/get/mailq/all`, { headers }),
      ]);
      const known = Object.values(expectKeyed(containers, "Mailcow didn't list its containers"));
      if (!known.some((c) => c?.container)) throw new Error("Mailcow didn't list its containers");
      // An empty queue can come as {}; anything else that isn't a list is no queue.
      const empty = queue && typeof queue === 'object' && !Array.isArray(queue) && !Object.keys(queue).length;
      return { link: url, monitors: fromMailcow(containers, empty ? [] : expectList(queue, "Mailcow didn't list its mail queue"), queueMax) };
    },
  };
}

// Traefik: GET /api/http/routers and /api/http/services, the API its own
// dashboard reads (https://doc.traefik.io/traefik/operations/api/). No key:
// it is open on the API port, or behind whatever login you put in front of
// it, so a name and password are optional. Each router you defined is a
// monitor, down when Traefik refused it or none of its servers is up.

export interface TraefikRouter {
  name?: string;
  status?: string;
  error?: string[];
  service?: string;
  provider?: string;
}

export interface TraefikService {
  name?: string;
  serverStatus?: Record<string, string>;
}

export function fromTraefik(routers: TraefikRouter[], services: TraefikService[]): KumaMonitor[] {
  const byName = new Map(services.map((s) => [s.name ?? '', s]));
  return routers
    // Traefik's own routers (its API and dashboard) are not yours to fix.
    .filter((r) => r.name && r.provider !== 'internal')
    .map((r) => {
      const name = r.name!;
      // A router names its service without the provider when both come from the same one.
      const service = r.service ? byName.get(r.service.includes('@') ? r.service : `${r.service}@${r.provider ?? ''}`) : undefined;
      const servers = Object.values(service?.serverStatus ?? {});
      const up = servers.filter((x) => x === 'UP').length;
      // An error can quote a server's address: the reason stays, the address goes.
      const refused = r.status === 'disabled' ? (r.error?.[0] ?? 'Traefik refused this router').replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '(address)').slice(0, 200) : undefined;
      const dead = !refused && servers.length > 0 && up === 0 ? (servers.length === 1 ? 'Its server is down' : `All ${servers.length} servers are down`) : undefined;
      return {
        id: `traefik-${name}`,
        name: name.replace(/@[^@]*$/, ''),
        group: 'Traefik',
        status: refused || dead ? 'down' : 'up',
        msg: refused ?? dead,
        beats: [],
      } satisfies KumaMonitor;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function traefikAdapter(): Adapter<UptimeKumaData> {
  const { url, username, password } = config.traefik!;
  const headers: Record<string, string> = username || password ? { Authorization: `Basic ${Buffer.from(`${username ?? ''}:${password ?? ''}`).toString('base64')}` } : {};
  // Traefik answers a hundred at a time and names the next page in a header.
  const all = async <T>(path: string): Promise<T[]> => {
    const out: T[] = [];
    for (let page = 1; page <= 20; ) {
      const res = await request(`${url}${path}?per_page=100&page=${page}`, { headers });
      out.push(...expectList((await res.json()) as T[], "Traefik didn't list its routers and services"));
      const next = Number(res.headers.get('x-next-page'));
      if (!(next > page)) break;
      page = next;
    }
    return out;
  };
  return {
    id: 'traefik',
    label: 'Traefik',
    intervalMs: 60 * SECOND,
    async fetch() {
      const [routers, services] = await Promise.all([all<TraefikRouter>('/api/http/routers'), all<TraefikService>('/api/http/services')]);
      return { link: `${url}/dashboard/`, monitors: fromTraefik(routers, services) };
    },
  };
}

// Nginx Proxy Manager: the API its own pages use. POST /api/tokens with the
// name and password you sign in with gives a token; GET /api/nginx/proxy-hosts,
// redirection-hosts, dead-hosts, streams and certificates read with it
// (https://github.com/NginxProxyManager/nginx-proxy-manager). Each host that is
// switched on is a monitor, down when nginx could not load it. Each
// certificate one of them uses is another, down within a week of running out.

export interface NpmHost {
  id?: number;
  domain_names?: string[];
  incoming_port?: number;
  enabled?: boolean | number;
  certificate_id?: number | string;
  meta?: { nginx_online?: boolean; nginx_err?: string | null };
}

export interface NpmCertificate {
  id?: number;
  nice_name?: string;
  domain_names?: string[];
  expires_on?: string;
}

/** Days before a certificate runs out that it starts to count as a problem. */
const NPM_CERT_DAYS = 7;

export function fromNpm(lists: Record<'proxy' | 'redirection' | 'dead' | 'stream', NpmHost[]>, certificates: NpmCertificate[], now: number): KumaMonitor[] {
  const out: KumaMonitor[] = [];
  const used = new Set<number>();
  for (const [kind, hosts] of Object.entries(lists)) {
    for (const h of hosts) {
      // One you switched off is off on purpose.
      if (h.id === undefined || !h.enabled) continue;
      if (Number(h.certificate_id) > 0) used.add(Number(h.certificate_id));
      const offline = h.meta?.nginx_online === false;
      // nginx says why on its first line; the rest repeats that the test failed.
      const why = (h.meta?.nginx_err ?? '').split('\n')[0].replace(/^nginx: \[\w+\] /, '').slice(0, 200);
      out.push({
        id: `npm-${kind}-${h.id}`,
        name: h.domain_names?.[0] ?? (h.incoming_port ? `Port ${h.incoming_port}` : `Host ${h.id}`),
        group: 'Nginx Proxy Manager',
        status: offline ? 'down' : 'up',
        msg: offline ? why || 'nginx could not load it' : undefined,
        beats: [],
      });
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  const certs: KumaMonitor[] = [];
  for (const c of certificates) {
    if (c.id === undefined || !used.has(c.id)) continue;
    // "2026-12-07 21:08:36", in UTC.
    const at = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(c.expires_on ?? '') ? c.expires_on! : `${(c.expires_on ?? '').replace(' ', 'T')}Z`);
    if (!Number.isFinite(at)) continue;
    const days = Math.floor((at - now) / 86_400_000);
    const soon = days < NPM_CERT_DAYS;
    certs.push({
      id: `npm-certificate-${c.id}`,
      name: `Certificate ${c.nice_name || c.domain_names?.[0] || c.id}`,
      group: 'Nginx Proxy Manager',
      status: soon ? 'down' : 'up',
      msg: !soon ? undefined : at <= now ? 'Expired' : days < 1 ? 'Expires today' : `Expires in ${days} day${days === 1 ? '' : 's'}`,
      beats: [],
    });
  }
  return [...out, ...certs.sort((a, b) => a.name.localeCompare(b.name))];
}

export function npmAdapter(): Adapter<UptimeKumaData> {
  const { url, username, password } = config.npm!;
  let token: string | undefined;
  const signIn = async () => {
    const res = await request(`${url}/api/tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identity: username, secret: password }) });
    token = ((await res.json()) as { token?: string }).token;
    if (!token) throw new Error('Nginx Proxy Manager gave no token');
  };
  const read = <T>(path: string) => getJson<T[]>(`${url}/api/nginx/${path}`, { headers: { Authorization: `Bearer ${token}` } }).then((x) => expectList(x, "Nginx Proxy Manager didn't list its hosts"));
  const all = () => Promise.all([read<NpmHost>('proxy-hosts'), read<NpmHost>('redirection-hosts'), read<NpmHost>('dead-hosts'), read<NpmHost>('streams'), read<NpmCertificate>('certificates')]);
  return {
    id: 'npm',
    label: 'Nginx Proxy Manager',
    intervalMs: 60 * SECOND,
    async fetch() {
      if (!token) await signIn();
      // A token lasts a day: one that ran out is replaced once, and the read tried again.
      const [proxy, redirection, dead, stream, certificates] = await all().catch(async (err) => {
        if (!(err instanceof HttpError) || (err.status !== 401 && err.status !== 403)) throw err;
        await signIn();
        return all();
      });
      return { link: url, monitors: fromNpm({ proxy, redirection, dead, stream }, certificates, Date.now()) };
    },
  };
}

// Proxmox Backup Server: GET /api2/json/status/datastore-usage and
// /api2/json/nodes/localhost/tasks with an API token
// (https://pbs.proxmox.com/docs/api-viewer/). Each datastore is a monitor,
// down when it can't be read or is nearly full. One more stands for the
// jobs: down while the last run of any backup, sync, verify or prune failed.

export interface PbsDatastore {
  store?: string;
  total?: number;
  used?: number;
  error?: string;
}

export interface PbsTask {
  worker_type?: string;
  worker_id?: string | null;
  starttime?: number;
  endtime?: number;
  status?: string;
}

/** kv: the jobs whose last run failed. */
const PBS_FAILED = 'pbs-failed';
/** Jobs that come round again. A restore or a console that failed never will. */
const PBS_REPEATS = new Set(['backup', 'syncjob', 'verificationjob', 'prunejob', 'garbage_collection', 'tape-backup-job']);

/** How full a datastore gets before it counts as a problem. */
const PBS_FULL = 0.9;

/** The jobs whose last finished run failed, newest first: a failure that a later run put right is over. */
function failedJobs(tasks: PbsTask[]): [string, PbsTask][] {
  const last = new Map<string, PbsTask>();
  for (const t of tasks) {
    if (!t.worker_type || !t.endtime || !t.status) continue;
    const key = `${t.worker_type} ${t.worker_id ?? ''}`.trim();
    if ((last.get(key)?.endtime ?? 0) <= t.endtime) last.set(key, t);
  }
  return [...last.entries()].filter(([, t]) => t.status !== 'OK' && !t.status!.startsWith('WARNINGS')).sort((a, b) => b[1].endtime! - a[1].endtime!);
}

export function fromPbs(stores: PbsDatastore[], tasks: PbsTask[]): KumaMonitor[] {
  const out: KumaMonitor[] = stores
    .filter((d) => d.store)
    .map((d) => {
      const full = d.total && d.used !== undefined ? d.used / d.total : undefined;
      const msg = d.error ? d.error.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '(address)').slice(0, 200) : full !== undefined && full >= PBS_FULL ? `${Math.floor(full * 100)}% full` : undefined;
      return { id: `pbs-store-${d.store}`, name: `Datastore ${d.store}`, group: 'Proxmox Backup Server', status: msg ? 'down' : 'up', msg, beats: [] } satisfies KumaMonitor;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const failed = failedJobs(tasks);
  const say = ([key, t]: [string, PbsTask]) => `${key.replace(/_/g, ' ')}: ${t.status!.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '(address)').slice(0, 160)}`;
  out.push({
    id: 'pbs-tasks',
    name: 'Backup jobs',
    group: 'Proxmox Backup Server',
    status: failed.length ? 'down' : 'up',
    since: failed.length ? failed[0][1].endtime! * 1000 : undefined,
    msg: !failed.length ? undefined : failed.length === 1 ? `Failed, ${say(failed[0])}` : `${failed.length} failed, the latest ${say(failed[0])}`,
    beats: [],
  });
  return out;
}

export function pbsAdapter(): Adapter<UptimeKumaData> {
  const { url, tokenId, secret, verifyTls } = config.pbs!;
  const get = async <T>(path: string): Promise<T> => (JSON.parse(await fetchText(`${url}/api2/json${path}`, { verifyTls, headers: { Authorization: `PBSAPIToken=${tokenId}:${secret}`, Accept: 'application/json' } })) as { data: T }).data;
  return {
    id: 'pbs',
    label: 'Proxmox Backup Server',
    intervalMs: 5 * 60 * SECOND,
    async fetch() {
      // Two days of jobs: enough to hold last night's run and the one before it.
      const since = Math.floor(Date.now() / 1000) - 2 * 86_400;
      const [stores, tasks] = await Promise.all([get<PbsDatastore[]>('/status/datastore-usage'), get<PbsTask[]>(`/nodes/localhost/tasks?since=${since}&limit=500`)]);
      const jobs = expectList(tasks, "Proxmox Backup Server didn't list its jobs");
      const list = expectList(stores, "Proxmox Backup Server didn't list its datastores");
      // A weekly job that failed leaves the two days long before it runs again,
      // so a failure is remembered until that job's next run, or for eight days.
      const saved = kvGet<{ url: string; tasks: PbsTask[] }>(PBS_FAILED);
      const known = saved?.tasks ?? [];
      const recent = known.filter((t) => saved!.url === url && t.endtime! > Date.now() / 1000 - (PBS_REPEATS.has(t.worker_type!) ? 8 : 2) * 86_400);
      const failed = failedJobs([...recent, ...jobs]).map(([, { worker_type, worker_id, endtime, status }]) => ({ worker_type, worker_id, endtime, status }));
      if (saved?.url !== url || JSON.stringify(failed) !== JSON.stringify(known)) kvSet(PBS_FAILED, { url, tasks: failed });
      const unread = list.filter((d) => !d.error && !(d.total && d.used !== undefined)).map((d) => `pbs-store-${d.store}`);
      if (!jobs.some((t) => t.worker_type && t.endtime && t.status)) unread.push('pbs-tasks');
      return {
        link: url,
        monitors: fromPbs(list, [...recent, ...jobs]),
        ...(unread.length ? { unreadAlerts: unread } : {}),
        // Too old to go on about, or another server's, and never seen to work.
        ...(!failed.length && recent.length < known.length ? { closedAlerts: ['pbs-tasks'] } : {}),
      };
    },
  };
}

// authentik: GET /api/v3/outposts/instances/, each one's /health/, and the
// workers, with an API token (https://docs.goauthentik.io/developer-docs/api/).
// Each outpost is a monitor, down when none of its instances has reported in
// lately: that is the proxy in front of your apps going quiet. One more
// stands for the workers, down when none is running.

export interface AuthentikOutpost {
  pk?: string;
  name?: string;
}

export interface AuthentikOutpostHealth {
  last_seen?: string;
  hostname?: string;
}

/** An outpost reports in every few seconds; past this it has gone quiet. */
const AUTHENTIK_QUIET_MS = 5 * 60_000;

export function fromAuthentik(outposts: { outpost: AuthentikOutpost; health: AuthentikOutpostHealth[] }[], workers: unknown[], now: number): KumaMonitor[] {
  const out: KumaMonitor[] = outposts
    .filter((o) => o.outpost.pk)
    .map(({ outpost, health }) => {
      const seen = health.map((h) => Date.parse(h.last_seen ?? '')).filter(Number.isFinite);
      const up = seen.some((at) => now - at < AUTHENTIK_QUIET_MS);
      return {
        id: `authentik-outpost-${outpost.pk}`,
        name: (outpost.name ?? 'Outpost').replace(/^authentik /, ''),
        group: 'authentik',
        status: up ? 'up' : 'down',
        since: up || !seen.length ? undefined : Math.max(...seen),
        msg: up ? undefined : 'Not connected',
        beats: [],
      } satisfies KumaMonitor;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  out.push({ id: 'authentik-workers', name: 'Workers', group: 'authentik', status: workers.length ? 'up' : 'down', msg: workers.length ? undefined : 'No worker is running', beats: [] });
  return out;
}

export function authentikAdapter(): Adapter<UptimeKumaData> {
  const { url, key } = config.authentik!;
  const get = <T>(path: string) => getJson<T>(`${url}/api/v3${path}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
  return {
    id: 'authentik',
    label: 'authentik',
    intervalMs: 60 * SECOND,
    async fetch() {
      const [list, workers] = await Promise.all([
        get<{ results?: AuthentikOutpost[] }>('/outposts/instances/?page_size=100'),
        // The workers moved between releases: the new place first, the old one where that is not there.
        get<unknown[]>('/tasks/workers/').catch((err) => {
          if (!(err instanceof HttpError) || err.status !== 404) throw err;
          return get<unknown[]>('/admin/workers/');
        }),
      ]);
      const outposts = await Promise.all((list.results ?? []).map(async (outpost) => ({ outpost, health: await get<AuthentikOutpostHealth[]>(`/outposts/instances/${outpost.pk}/health/`).then((h) => (Array.isArray(h) ? h : [])) })));
      return { link: `${url}/if/admin/`, monitors: fromAuthentik(outposts, Array.isArray(workers) ? workers : [], Date.now()) };
    },
  };
}

// Backrest: POST /v1.Backrest/GetSummaryDashboard, the call its own
// dashboard makes (https://github.com/garethgeorge/backrest). Sign-in is
// optional there, so a name and password are optional here. Each plan is a
// monitor: its last backup decides, and its recent backups are the beats.

export interface BackrestPlan {
  id?: string;
  /** Parallel lists, one entry per recent backup. Numbers arrive as text. */
  recentBackups?: { timestampMs?: string[]; status?: string[] };
}

/** `reasons` holds what a failed plan's last backup said, by plan. */
export function fromBackrest(plans: BackrestPlan[], reasons: Record<string, string> = {}): KumaMonitor[] {
  return plans
    .filter((p) => p.id)
    .map((p) => {
      const runs = (p.recentBackups?.status ?? [])
        .map((status, i) => ({ status, at: Number(p.recentBackups?.timestampMs?.[i]) || 0 }))
        // One still running has no verdict yet.
        .filter((r) => r.status !== 'STATUS_INPROGRESS' && r.status !== 'STATUS_PENDING')
        .sort((a, b) => a.at - b.at);
      const failed = (status: string) => status === 'STATUS_ERROR' || status === 'STATUS_SYSTEM_CANCELLED';
      const last = runs.at(-1);
      const down = !!last && failed(last.status);
      // When the current streak began, as far back as the list goes.
      let since: number | undefined;
      for (let i = runs.length - 1; i >= 0 && failed(runs[i].status) === down; i--) since = runs[i].at || since;
      return {
        id: `backrest-${p.id}`,
        name: `Backup ${p.id}`,
        group: 'Backrest',
        status: !last ? 'unknown' : down ? 'down' : 'up',
        since,
        last: last?.at || undefined,
        msg: down ? (reasons[p.id!] ?? 'The last backup failed').replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '(address)').slice(0, 200) : !last ? 'No backup yet' : undefined,
        reported: down || undefined,
        beats: runs.slice(-30).map((r) => (failed(r.status) ? 'down' : 'up')),
      } satisfies KumaMonitor;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function backrestAdapter(): Adapter<UptimeKumaData> {
  const { url, username, password } = config.backrest!;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(username || password ? { Authorization: `Basic ${Buffer.from(`${username ?? ''}:${password ?? ''}`).toString('base64')}` } : {}) };
  const call = <T>(method: string, body: unknown = {}) => getJson<T>(`${url}/v1.Backrest/${method}`, { method: 'POST', headers, body: JSON.stringify(body) });
  type Operation = { status?: string; unixTimeStartMs?: string; displayMessage?: string; operationBackup?: unknown };
  return {
    id: 'backrest',
    label: 'Backrest',
    intervalMs: 5 * 60 * SECOND,
    async fetch() {
      const { planSummaries = [] } = await call<{ planSummaries?: BackrestPlan[] }>('GetSummaryDashboard');
      const first = fromBackrest(planSummaries);
      // Why each failed plan failed: its newest failed backup says. Going without is no reason to fail the read.
      const reasons: Record<string, string> = {};
      await Promise.all(
        first
          .filter((m) => m.status === 'down')
          .map(async (m) => {
            const plan = String(m.id).slice('backrest-'.length);
            const { operations = [] } = await call<{ operations?: Operation[] }>('GetOperations', { selector: { planId: plan }, lastN: '30' }).catch(() => ({ operations: [] as Operation[] }));
            const why = operations.filter((o) => o.operationBackup && o.status === 'STATUS_ERROR' && o.displayMessage).sort((a, b) => Number(b.unixTimeStartMs) - Number(a.unixTimeStartMs))[0]?.displayMessage;
            if (why) reasons[plan] = why.replace(/^failed to backup: /, '');
          }),
      );
      return { link: url, monitors: fromBackrest(planSummaries, reasons) };
    },
  };
}

// SiteWatcher: a public or private-link status page's /data, no key
// (https://github.com/NikKurkov/sitewatcher). Each site on the page is a
// monitor. Its current state comes from SiteWatcher's latest HTTP check, so a
// failure earlier in the day lowers the uptime without raising an alert.
export interface SiteWatcherSite {
  domain?: string;
  current_state?: string;
  totals?: { success_percent?: number | null; latency_ms?: number | null };
  response_times?: { minutes?: number; latency_ms?: number | null }[];
  buckets?: { start_at?: string; successful?: number; failed?: number; sample_count?: number }[];
}

const SITEWATCHER_STATE: Record<string, KumaState> = { available: 'up', unavailable: 'down', paused: 'maintenance' };

export function fromSiteWatcher(sites: SiteWatcherSite[]): KumaMonitor[] {
  return sites
    .filter((s) => s.domain)
    .map((s) => {
      const status = SITEWATCHER_STATE[s.current_state ?? ''] ?? 'unknown';
      // Buckets without a check are left out; one with any failure counts as down.
      const beats = (s.buckets ?? [])
        .filter((b) => (b.successful ?? 0) + (b.failed ?? 0) > 0)
        .map((b) => ({ at: Date.parse(b.start_at ?? ''), state: (b.failed ?? 0) > 0 ? ('down' as const) : ('up' as const) }));
      let since: number | undefined;
      if (status === 'up' || status === 'down') for (let i = beats.length - 1; i >= 0 && beats[i].state === status; i--) since = beats[i].at || since;
      const latency = s.response_times?.find((r) => r.minutes === 15)?.latency_ms ?? s.totals?.latency_ms;
      const pct = s.totals?.success_percent;
      return {
        id: `sitewatcher-${s.domain}`,
        name: s.domain!,
        group: 'SiteWatcher',
        status,
        ping: latency != null ? Math.round(latency) : undefined,
        uptime24: pct != null ? Math.round(pct * 10) / 10 : undefined,
        since,
        msg: status === 'maintenance' ? 'Paused' : status === 'unknown' ? 'No recent data' : undefined,
        beats: beats.slice(-30).map((b) => b.state),
      };
    });
}

export function siteWatcherAdapter(): Adapter<UptimeKumaData> {
  // The page's own address; a pasted /data address works too.
  const page = config.sitewatcher!.url.replace(/\/data$/, '');
  return {
    id: 'sitewatcher',
    label: 'SiteWatcher',
    intervalMs: 2 * 60 * SECOND,
    async fetch() {
      const body = await getJson<{ domains?: SiteWatcherSite[] }>(`${page}/data?days=1`);
      if (!Array.isArray(body?.domains)) throw new Error('That address is not a SiteWatcher status page');
      return { link: page, monitors: fromSiteWatcher(body.domains) };
    },
  };
}
