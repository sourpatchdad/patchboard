// Update one container from the UI: pull its image, recreate only that
// service with Docker Compose, then wait until it's running, healthy and
// (when Patchboard checks it) answering. If it doesn't come back, the
// previous image is one click away.
//
// Safety rules, all enforced here rather than in the browser:
// - Only compose services whose compose files Patchboard can read at the
//   host's own path, which means you mounted that folder for it. COMPOSE_ROOT
//   narrows that to one folder. TrueNAS apps (/mnt/.ix-apps) are refused.
// - Locally built images (no registry to pull from) are refused.
// - A container whose network another one uses is refused: recreating it alone
//   would leave the other with no network. Asked before the pull, again before
//   the recreate, and before a rollback.
// - So is one whose Compose file, read from here, puts its folders or volumes
//   somewhere other than where the running container has them, or would drop
//   values that came from a shell or from an env file out of reach here.
// - One job at a time, server-wide.
// - Patchboard itself: the pull runs here, then a one-off helper container,
//   started from the image just pulled, recreates Patchboard's service. The
//   helper outlives the process it replaces and removes itself after.
// - Compose runs with a minimal environment (PATH and HOME only). Patchboard's
//   own variables hold API keys; if they leaked into a child process they
//   could override a stack's own .env values with the same names. Compose
//   reads each stack's .env itself; Patchboard never opens it.
// - The self-update helper starts from an image that sets its own DATA_DIR,
//   PORT and more, so its Compose runs under `env -i` with those same two
//   variables and nothing else.
// - COMPOSE_BINARY swaps the bundled Compose for the host's own, mounted
//   read-only, so the host and Patchboard agree on each service's config hash.

import { spawn } from 'node:child_process';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, normalize, resolve, sep } from 'node:path';
import type { Container, UpdateBatch, UpdateBatchItem, UpdateEligibility, UpdateJob, UpdateStep } from '../shared/types.ts';
import { dockerCli } from './cli.ts';
import { config, dockerTarget } from './config.ts';
import { kvGet, kvSet, recordEvent, transaction } from './db.ts';
import { clearUpdate, flagUpdate } from './updates.ts';
import { envFilesNeeded, envFilesOptional, mountProblem, networkProblem, envFileVariables, hasProxy, proxies, proxyProblem, settingsChanged, shellProblem, valuesLost, type ComposeFile, type Listed, type Mount } from './update-guards.ts';
import { recordUpdate } from './update-history.ts';
import { redact } from './redact.ts';
import { changesLink, localDigests, remoteDigest, verdict } from './selfcheck.ts';
import type { SelfCheck } from '../shared/types.ts';

interface Inspect {
  Id: string;
  Name?: string;
  Image: string;
  Config: { Image: string; Labels?: Record<string, string>; Env?: string[] };
  State: { Status: string; Health?: { Status: string } };
  Mounts?: Mount[];
  HostConfig?: { NetworkMode?: string };
}

function dockerJson<T>(path: string): Promise<T> {
  return new Promise((ok, fail) => {
    http
      .get({ ...dockerTarget(), path }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (body += c));
        res.on('end', () => ((res.statusCode ?? 500) < 400 ? ok(JSON.parse(body) as T) : fail(new Error(`Docker API ${res.statusCode}`))));
      })
      .on('error', fail);
  });
}

const inspect = (name: string) => dockerJson<Inspect>(`/containers/${encodeURIComponent(name)}/json`);

/** How jobs reach Docker. Tests swap in a stand-in CLI and shorter waits. */
const runner = { command: 'docker', prefix: [] as string[], cli: dockerCli, pollMs: 3000, healthMs: 120_000, autoRollback: config.autoRollback };

/** Tests only: a stand-in docker CLI, CLI presence and health timing. Also forgets which container is Patchboard. */
export function useDockerForTests(o: Partial<typeof runner>): void {
  Object.assign(runner, o);
  selfName = undefined;
}

let selfName: string | null | undefined;

/**
 * Patchboard's own container. Docker names a container's host after its id,
 * so that finds it whatever it's called; outside Docker there is none.
 */
export async function whoAmI(): Promise<string | null> {
  if (selfName !== undefined) return selfName;
  try {
    selfName = (await inspect(hostname())).Name?.replace(/^\//, '') ?? null;
  } catch {
    selfName = null;
  }
  return selfName;
}

/**
 * Whether Patchboard's container has a network of its own. Not with the
 * host's network, another container's, or outside Docker: localhost reaches
 * other apps there. Unknown counts as no.
 */
export async function hasOwnNetwork(): Promise<boolean> {
  const me = await whoAmI();
  if (!me) return false;
  try {
    const { Id, HostConfig } = await inspect(me);
    const mode = HostConfig?.NetworkMode;
    if (!mode || mode === 'host' || mode.startsWith('container:')) return false;
    // A container that joins another's network takes its hostname as well, so
    // the one found by that name may be the other one. Shared either way.
    const all = await dockerJson<{ HostConfig?: { NetworkMode?: string } }[]>('/containers/json?all=1');
    return !all.some((c) => [`container:${Id}`, `container:${me}`].includes(c.HostConfig?.NetworkMode ?? ''));
  } catch {
    return false;
  }
}

let lastCheck: SelfCheck | undefined;

/** What the last look at Patchboard's own image found, for Settings. */
export const selfCheckStatus = (): SelfCheck | undefined => lastCheck;

/**
 * Registry digests a pull proved are the image Patchboard runs. Docker
 * doesn't always record the digest the registry reports for a tag, and
 * without this the hourly check would flag the same image again after every
 * "Already the newest image". Kept per image, so an update starts it over.
 */
const SAME_KEY = 'self.same-digests';
export function rememberSameImage(imageId: string, digest: string): void {
  const prev = kvGet<{ imageId: string; digests: string[] }>(SAME_KEY);
  const digests = prev?.imageId === imageId ? prev.digests : [];
  if (!digests.includes(digest)) kvSet(SAME_KEY, { imageId, digests: [...digests.slice(-9), digest] });
}
function sameDigests(imageId: string): string[] {
  const prev = kvGet<{ imageId: string; digests: string[] }>(SAME_KEY);
  return prev?.imageId === imageId ? prev.digests : [];
}

/**
 * Ask the registry whether Patchboard's own tag has moved past the image it
 * runs. A newer image gets the update mark; the image it runs clears one, so
 * Check now settles a stale mark. True when the mark changed. The result,
 * including why it couldn't tell, is kept for Settings.
 */
export async function checkSelfImage(containers: Container[]): Promise<boolean> {
  const me = await whoAmI();
  const c = me ? containers.find((x) => x.name === me) : undefined;
  if (!c) {
    lastCheck = { at: Date.now(), state: 'unknown', reason: 'Patchboard isn\'t running in Docker here, so it has no image to check.' };
    return false;
  }
  try {
    const r = await inspect(c.name);
    const ref = r.Config.Image;
    const img = await dockerJson<{ RepoDigests?: string[] }>(`/images/${encodeURIComponent(r.Image)}/json`);
    lastCheck = verdict(await remoteDigest(ref), [...localDigests(img.RepoDigests), ...sameDigests(r.Image)]);
    if (lastCheck.state === 'current') return clearUpdate(c.name);
    return lastCheck.state === 'newer' && flagUpdate(c, changesLink(ref));
  } catch {
    lastCheck = { at: Date.now(), state: 'unknown', reason: 'Couldn\'t read Patchboard\'s own container from Docker.' };
    return false;
  }
}

/** The host path of the Docker socket mounted into Patchboard, which the helper needs too. */
async function selfSocket(): Promise<string | null> {
  const me = await whoAmI();
  if (!me || config.dockerHost) return null;
  return (await inspect(me)).Mounts?.find((m) => m.Destination === '/var/run/docker.sock')?.Source ?? null;
}
const imageId = async (ref: string) => (await dockerJson<{ Id: string }>(`/images/${encodeURIComponent(ref)}/json`)).Id;

function under(root: string, p: string): boolean {
  const r = normalize(resolve(root)) + sep;
  return normalize(resolve(p)).startsWith(r);
}

/** Some compose folder is mounted where Docker says it is, so updates can run. */
export function composeMounted(containers: Container[]): boolean {
  if (config.composeRoot) return true;
  const dirs = new Set(containers.map((c) => c.workingDir).filter((d): d is string => !!d && isAbsolute(d) && !d.startsWith('/mnt/.ix-apps')));
  return [...dirs].some((d) => existsSync(d));
}

/**
 * What `~` means to Compose here. Root's home when Patchboard runs as root,
 * as stacks started with sudo have it. Otherwise /tmp: Docker's CLI needs a
 * home it can read, and any other user's isn't knowable from in here.
 */
const HOME = process.getuid?.() === 0 ? '/root' : '/tmp';
/** The whole environment Compose gets, here and in the helper: nothing of Patchboard's own to override a stack's values. */
const composeEnv = () => ({ PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin', HOME });
/** The full image's own PATH, for the helper. */
const IMAGE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

/**
 * The helper that recreates Patchboard: its own new image, run once with the
 * Docker socket and the compose folders at their host paths, removed after.
 */
export function helperArgs(o: { sock: string; dir: string; files: string[]; envFiles?: string[]; image: string; project: string; service: string; at: number; compose?: string; mounts?: Mount[] }): string[] {
  const dirs = [...new Set([o.dir, ...[...o.files, ...(o.envFiles ?? [])].map((f) => dirname(f))])];
  // `compose`: the host path of the host's own Compose, which the helper runs too.
  const own = '/usr/local/bin/host-compose';
  // What Patchboard sees at the host's own paths, the helper sees too: a file the
  // stack links to or names outside its folder reads the same in both.
  for (const m of o.mounts ?? []) if (m.Type === 'bind' && m.Source === m.Destination && m.Destination !== '/var/run/docker.sock' && m.Destination !== own && !dirs.includes(m.Source)) dirs.push(m.Source);
  return [
    'run', '-d', '--rm', '--name', `patchboard-self-update-${o.at}`, '--user', '0:0',
    '-v', `${o.sock}:/var/run/docker.sock`,
    ...dirs.flatMap((d) => ['-v', `${d}:${d}:ro`]),
    ...(o.compose ? ['-v', `${o.compose}:${own}:ro`] : []),
    '-w', o.dir, '--entrypoint', 'env', o.image,
    '-i', `PATH=${IMAGE_PATH}`, `HOME=${composeEnv().HOME}`,
    ...(o.compose ? [own] : ['docker', 'compose']),
    '-p', o.project, ...o.files.flatMap((f) => ['-f', f]), ...(o.envFiles ?? []).flatMap((f) => ['--env-file', f]),
    'up', '-d', '--no-deps', '--pull', 'never', o.service,
  ];
}

/** Where on the host the mounted COMPOSE_BINARY comes from, for the self-update helper. */
async function hostCompose(): Promise<string | undefined> {
  const me = await whoAmI();
  if (!config.composeBinary || !me) return undefined;
  const r = await inspect(me).catch(() => null);
  return r?.Mounts?.find((m) => m.Destination === config.composeBinary)?.Source;
}

/** Whether the mounted COMPOSE_BINARY starts here at all: a reason when it doesn't. Asked once per path. */
const composeProbes = new Map<string, Promise<string | undefined>>();
export function composeProblem(bin: string): Promise<string | undefined> {
  let p = composeProbes.get(bin);
  if (!p) {
    p = probeCompose(bin);
    composeProbes.set(bin, p);
  }
  return p;
}

function probeCompose(bin: string): Promise<string | undefined> {
  const named = `COMPOSE_BINARY is ${bin}`;
  let st;
  try {
    st = statSync(bin);
  } catch {
    return Promise.resolve(`${named}, and nothing is mounted there. Mount the host's docker compose at that path, read-only.`);
  }
  // Docker makes an empty folder when the host side of a mount doesn't exist.
  if (st.isDirectory()) return Promise.resolve(`${named}, and a folder is mounted there, so the host path in that mount doesn't exist. Check it with docker info, or remove COMPOSE_BINARY to use the Compose in Patchboard's image.`);
  return new Promise((done) => {
    let out = '';
    const child = spawn(bin, ['version'], { timeout: 15_000 });
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.on('error', (err) =>
      done(
        err.message.includes('ENOENT')
          ? `${named}, but that file can't start inside Patchboard's image. It is most likely built for glibc, and the image is Alpine. Docker's own Compose release runs anywhere; otherwise remove COMPOSE_BINARY to use the Compose in Patchboard's image.`
          : `${named}, but it didn't start: ${err.message}`,
      ),
    );
    child.on('close', (code) => done(code === 0 ? undefined : `${named}, but docker compose version exited with ${code}${out.trim() ? `: ${redact(out.trim()).slice(0, 200)}` : ''}`));
  });
}

/** Why recreating this container from here would break something, or nothing when it is safe. */
async function unsafe(r: Inspect): Promise<string | undefined> {
  const labels = r.Config.Labels ?? {};
  let all: Listed[];
  try {
    all = await dockerJson<Listed[]>('/containers/json?all=1');
  } catch {
    return "Couldn't check whether other containers use this one's network, so nothing was changed.";
  }
  const net = networkProblem(
    { id: r.Id, name: (r.Name ?? '').replace(/^\//, ''), project: labels['com.docker.compose.project'] ?? '', dir: labels['com.docker.compose.project.working_dir'] ?? '', compose: onHost(labels) },
    all,
  );
  if (net) return net;
  const service = labels['com.docker.compose.service'];
  const dir = labels['com.docker.compose.project.working_dir'];
  const compose = composeArgs(labels);
  // The files `--env-file` named when the stack was started.
  const given = envFilesOf(labels).find((p) => !readable(p));
  if (given) return cantRead('The stack was started with', given);
  let file: ComposeFile;
  try {
    // Without the env files, which this never needs: one that another service names can be out of reach here. An older Compose can't leave them out.
    file = await readCompose(compose, service, dir, ['--no-env-resolution']).catch(() => readCompose(compose, service, dir));
  } catch {
    // What Compose printed can quote the file's values, so it stays out of this.
    return `Docker Compose couldn't read its files here, so nothing was changed. If docker compose config works in ${dir} on the host, the stack uses a file outside the folders mounted into Patchboard, or a variable set only in a shell there.`;
  }
  // Only whether each can be read: Patchboard never opens one.
  const missing = envFilesNeeded(service, file).find((p) => !readable(p));
  if (missing) return cantRead('Its Compose file needs', missing);
  // An older Compose leaves the list out once it has read the files.
  const listed = file.services?.[service]?.env_file || !config.composeBinary ? file : await readCompose(compose, service, dir, ['--no-interpolate']).catch(() => file);
  const optional = envFilesOptional(service, listed).filter((p) => !readable(p));
  if (optional.length) {
    const seen = await seenFolders([dir, ...filesOf(labels).map((f) => dirname(f))]);
    const hidden = optional.find((p) => existsSync(p) || !seen.some((d) => under(d, p)));
    if (hidden) return cantRead('Its Compose file uses', hidden);
  }
  const moved = mountProblem(service, dir, r.Mounts ?? [], file, onHost(labels));
  if (moved) return moved;
  const running = { image: r.Config.Image, values: r.Config.Env ?? [] };
  const changed = settingsChanged(service, file, running);
  if (!changed.length && !file.services?.[service]?.env_file && !config.composeBinary && !hasProxy(running)) return undefined;
  try {
    const [raw, set] = await Promise.all([readCompose(compose, service, dir, ['--no-interpolate']), variablesSet(compose, dir)]);
    const byFile = envFileVariables(service, raw, set);
    let proxy: string[] = [];
    if (byFile.length || hasProxy(running)) {
      // What the env files give counts here, so Compose reads them for this.
      const [whole, image] = await Promise.all([readCompose(compose, service, dir), dockerJson<{ Config?: { Env?: string[] } }>(`/images/${encodeURIComponent(r.Image)}/json`)]);
      const lost = valuesLost(service, whole, running, image.Config?.Env ?? []);
      if (byFile.length) for (const k of lost) if (!changed.includes(k)) changed.push(k);
      proxy = proxies(lost).filter((k) => !changed.includes(k));
    }
    const shell = shellProblem(service, changed, raw, set, running, { dir, compose: onHost(labels), put: envFilesOf(labels)[0] ?? "the project's environment file" }, byFile);
    return shell ?? proxyProblem(proxy);
  } catch {
    return "Couldn't check where its Compose file's values come from, so nothing was changed.";
  }
}

const cantRead = (how: string, file: string) => `${how} ${file}, which Patchboard can't read. Mount that file's folder into Patchboard at the same path, read-only, to update it here.`;

/** Folders Patchboard sees as the host has them, so a file missing from one is missing there too. */
async function seenFolders(own: string[]): Promise<string[]> {
  const me = await whoAmI();
  const mounts = me ? ((await inspect(me).catch(() => null))?.Mounts ?? []) : [];
  return [...own, ...mounts.filter((m) => m.Type === 'bind' && m.Source === m.Destination).map((m) => m.Source)];
}

function readable(path: string): boolean {
  try {
    accessSync(path, constants.R_OK);
    // Docker makes a folder where a mounted file is missing.
    return !statSync(path).isDirectory();
  } catch {
    return false;
  }
}

const filesOf = (labels: Record<string, string>) => (labels['com.docker.compose.project.config_files'] ?? '').split(',').filter(Boolean);
/** What `--env-file` named when the stack was started. Without it Compose reads the project's own. */
const envFilesOf = (labels: Record<string, string>) => (labels['com.docker.compose.project.environment_file'] ?? '').split(',').filter(Boolean);

/** `compose` for a container's own project and files. */
function composeArgs(labels: Record<string, string>): string[] {
  return ['compose', '-p', labels['com.docker.compose.project'], ...filesOf(labels).flatMap((f) => ['-f', f]), ...envFilesOf(labels).flatMap((f) => ['--env-file', f])];
}

/** The same as a person would type it in the stack's folder: with the name it runs under, so it never starts a second copy. */
function onHost(labels: Record<string, string>): string {
  const word = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
  const dir = labels['com.docker.compose.project.working_dir'] ?? '';
  const files = filesOf(labels);
  // Compose finds these by itself, an override beside its own file included.
  const base = /^(docker-)?compose\.ya?ml$/.test(basename(files[0] ?? '')) ? files[0] : '';
  const found = !!base && files.every((f) => dirname(f) === dir) && (files.length === 1 || (files.length === 2 && basename(files[1]) === basename(base).replace('.y', '.override.y')));
  return ['docker compose', '-p', word(labels['com.docker.compose.project'] ?? ''), ...(found ? [] : files.flatMap((f) => ['-f', word(f)])), ...envFilesOf(labels).flatMap((f) => ['--env-file', word(f)])].join(' ');
}

/** The program and arguments that run a docker command here: the host's own Compose, when mounted, in place of `docker compose`. */
function program(args: string[]): [string, string[]] {
  return args[0] === 'compose' && config.composeBinary ? [config.composeBinary, args.slice(1)] : [runner.command, [...runner.prefix, ...args]];
}

function childEnv(): Record<string, string> {
  return { ...composeEnv(), ...(config.dockerHost ? { DOCKER_HOST: config.dockerHost } : {}) };
}

/** One service as Compose would create it from here. It holds the stack's secrets: compare it, never log it or pass it on. */
const readCompose = async (compose: string[], service: string, cwd: string, flags: string[] = []): Promise<ComposeFile> =>
  JSON.parse(await composeSays([...compose, 'config', ...flags, '--format', 'json', service], cwd)) as ComposeFile;

/** What Compose can fill in here, from the project's environment file and the few variables Patchboard gives it. Secrets too: see readCompose. */
const variablesSet = async (compose: string[], cwd: string): Promise<Map<string, string>> =>
  new Map((await composeSays([...compose, 'config', '--environment'], cwd)).split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

function composeSays(args: string[], cwd: string): Promise<string> {
  return new Promise((ok, fail) => {
    const child = spawn(...program(args), { cwd, env: childEnv(), timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const out: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.on('error', fail);
    child.on('close', (code) => {
      try {
        if (code !== 0) throw new Error('compose config failed');
        ok(Buffer.concat(out).toString('utf8'));
      } catch (err) {
        fail(err as Error);
      }
    });
  });
}

/** An update that stopped itself before changing the container: not a failure. */
class Refused extends Error {}

/** The same question asked again where time has passed: an update waits its turn, and a pull can take minutes. */
async function refuseUnsafe(name: string): Promise<void> {
  const problem = await unsafe(await inspect(name));
  if (problem) throw new Refused(problem);
}

/** Whether a container can be updated from Patchboard, and why not. */
export async function eligibility(c: Container): Promise<UpdateEligibility> {
  // An update recreates from the compose files, which live on that other machine.
  if (c.host) return { ok: false, reason: `Updates run on Patchboard's own host. Update ${c.name.replace(/@[^@]+$/, '')} on ${c.host}.` };
  if (!runner.cli) return { ok: false, reason: 'This is the slim image, which has no Docker CLI. Use the full image to update from Patchboard.' };
  if (config.composeBinary) {
    const problem = await composeProblem(config.composeBinary);
    if (problem) return { ok: false, reason: problem };
  }
  if (c.name === (await whoAmI()) && !(await selfSocket())) {
    return { ok: false, reason: 'Updating Patchboard from here needs the Docker socket mounted. Behind a socket proxy, run docker compose pull and up -d in its folder.' };
  }
  let r: Inspect;
  try {
    r = await inspect(c.name);
  } catch {
    return { ok: false, reason: "Couldn't inspect the container." };
  }
  const labels = r.Config.Labels ?? {};
  const dir = labels['com.docker.compose.project.working_dir'];
  const files = (labels['com.docker.compose.project.config_files'] ?? '').split(',').filter(Boolean);
  if (!labels['com.docker.compose.service'] || !dir) return { ok: false, reason: 'Not started by Docker Compose.' };
  if (dir.startsWith('/mnt/.ix-apps')) return { ok: false, reason: 'Managed by TrueNAS Apps. Update it there.' };
  if (files.some((f) => !isAbsolute(f))) return { ok: false, reason: 'Its compose files have relative paths.' };
  if (config.composeRoot && (!under(config.composeRoot, dir) || files.some((f) => !under(config.composeRoot!, f)))) {
    return { ok: false, reason: `Its compose folder isn't under ${config.composeRoot}.` };
  }
  if (!files.length || files.some((f) => !existsSync(f))) {
    return { ok: false, reason: `Mount ${dir} into Patchboard at the same path, read-only, to update it here.` };
  }
  const image = r.Config.Image;
  const project = labels['com.docker.compose.project'];
  const service = labels['com.docker.compose.service'];
  if (image.startsWith('sha256:') || image === `${project}-${service}` || image === `${project}_${service}`) {
    return { ok: false, reason: 'Built locally from source. Update it by rebuilding the stack.' };
  }
  const problem = await unsafe(r);
  if (problem) return { ok: false, reason: problem };
  return { ok: true };
}

const jobs = new Map<string, UpdateJob & { listeners: Set<(j: UpdateJob) => void>; oldImageId?: string; compose?: string[]; self?: boolean }>();

// Jobs outlive a restart, with what a rollback needs: the image the container
// ran before and the Compose command that made it. Kept: anything running or
// waiting, the current Update all run's, and each container's newest two
// (its update and a rollback of it) from the last 30 days.
const SAVED = 'update-jobs';
const KEEP_PER_CONTAINER = 2;
const KEEP_MS = 30 * 86_400_000;

/** Save the jobs as they are. Patchboard's own update isn't saved: a helper finishes it after this process ends. */
function saveJobs(): void {
  kvSet(
    SAVED,
    [...jobs.values()].filter((j) => !j.self).map(({ listeners: _, ...rest }) => rest),
  );
}

/** Drop finished jobs past what's kept, then save the rest. */
function persist(): void {
  const live = (j: Job) => j.status === 'running' || j.status === 'queued';
  const inBatch = new Set(batch?.entries.map((e) => e.jobId) ?? []);
  const seen = new Map<string, number>();
  for (const j of [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt)) {
    if (live(j) || inBatch.has(j.id)) continue;
    const n = (seen.get(j.container) ?? 0) + 1;
    seen.set(j.container, n);
    if (n > KEEP_PER_CONTAINER || Date.now() - (j.finishedAt ?? j.startedAt) > KEEP_MS) jobs.delete(j.id);
  }
  saveJobs();
}

/**
 * At startup: the saved jobs back in place. One that was running when
 * Patchboard stopped is marked failed, so the page says so and still offers
 * the rollback; one that was waiting its turn never started. What changed is
 * saved in the same write as the history, so the next start finds it settled
 * and doesn't record it again. Nothing is dropped here: that is for persist.
 */
function loadSaved(): void {
  const cutOff: Job[] = [];
  let changed = false;
  for (const saved of kvGet<Omit<Job, 'listeners'>[]>(SAVED) ?? []) {
    const j: Job = { ...saved, listeners: new Set() };
    if (j.status === 'queued') {
      j.status = 'cancelled';
      j.waitingFor = undefined;
      j.finishedAt = Date.now();
      changed = true;
    } else if (j.status === 'running') {
      j.status = 'failed';
      j.error = 'Patchboard restarted before this finished. Check the container, then update or roll back again.';
      for (const st of j.steps) if (st.status === 'running') st.status = 'failed';
      j.finishedAt = Date.now();
      cutOff.push(j);
      changed = true;
    }
    jobs.set(j.id, j);
  }
  if (!changed) return;
  transaction(() => {
    for (const j of cutOff) remember(j);
    saveJobs();
  });
}
let running: string | null = null;
/** Containers whose update is being set up (eligibility, inspect), so a double click makes one job. */
const preparing = new Set<string>();
/** Updates waiting their turn: one runs at a time, the next starts when it ends. */
const queue: { j: Job; begin: () => Promise<void> }[] = [];

function publicJob(j: UpdateJob): UpdateJob {
  const { id, container, kind, status, steps, log, startedAt, finishedAt, from, to, error, refused, waitingFor } = j;
  // A step that began with the job is timed from the job's start.
  const timed = steps.map((s) => (s.status === 'running' && !s.startedAt ? { ...s, startedAt } : s));
  return { id, container, kind, status, steps: timed, log, startedAt, finishedAt, from, to, error, refused, waitingFor, serverNow: Date.now() };
}

/** An update for this container that is running or waiting, if there is one. */
function activeJobFor(container: string): Job | undefined {
  return [...jobs.values()].find((j) => j.container === container && (j.status === 'running' || j.status === 'queued'));
}

/** The container whose job holds the slot now. */
const holder = () => (running && running !== 'starting' ? (jobs.get(running)?.container ?? '') : '');

/**
 * Run `begin` now if nothing else runs, or queue it. A queued job says what it
 * waits for, and starts on its own when the slot frees: `begin` must call
 * `release()` when it ends, whether it worked or not.
 */
function schedule(j: Job, begin: () => Promise<void>): void {
  if (!running) {
    running = j.id;
    void begin();
    return;
  }
  j.status = 'queued';
  j.waitingFor = holder() || queue[queue.length - 1]?.j.container;
  for (const s of j.steps) s.status = 'waiting';
  queue.push({ j, begin });
  if (!config.demo) persist();
  emit(j);
}

/** The running job ended: hand the slot to the next one in line. */
function release(): void {
  running = null;
  const next = queue.shift();
  if (!next) return;
  running = next.j.id;
  next.j.status = 'running';
  next.j.waitingFor = undefined;
  next.j.startedAt = Date.now();
  next.j.steps[0].status = 'running';
  // Its clock starts now, not when it joined the line.
  next.j.steps[0].startedAt = next.j.startedAt;
  if (!config.demo) persist();
  emit(next.j);
  // The rest of the line now waits for this one.
  for (const q of queue) {
    q.j.waitingFor = next.j.container;
    emit(q.j);
  }
  void next.begin();
}

export function getJob(id: string): UpdateJob | undefined {
  const j = jobs.get(id);
  return j && publicJob(j);
}

export function watchJob(id: string, fn: (j: UpdateJob) => void): () => void {
  const j = jobs.get(id);
  if (!j) return () => {};
  j.listeners.add(fn);
  fn(publicJob(j));
  return () => j.listeners.delete(fn);
}

/** The newest job for a container, so a reloaded page can pick up where it was. */
export function latestJobFor(container: string): UpdateJob | undefined {
  // A cancelled job changed nothing, so it is not this container's news.
  const list = [...jobs.values()].filter((j) => j.container === container && j.status !== 'cancelled').sort((a, b) => b.startedAt - a.startedAt);
  return list[0] && publicJob(list[0]);
}

function emit(j: UpdateJob & { listeners: Set<(j: UpdateJob) => void> }): void {
  for (const fn of j.listeners) fn(publicJob(j));
  batchMaybeEnded();
}

function step(j: UpdateJob & { listeners: Set<(j: UpdateJob) => void> }, key: string, status: UpdateStep['status'], note?: string): void {
  const s = j.steps.find((x) => x.key === key);
  if (s) {
    // Each step keeps its own time, so the clock on screen is this step's, not the whole job's.
    if (status === 'running' && s.status !== 'running') s.startedAt = Date.now();
    if (status === 'running' && !s.startedAt) s.startedAt = Date.now();
    if (status === 'done' || status === 'failed') {
      // A step that began with the job (Pull) is timed from the job's start.
      s.startedAt ??= j.startedAt;
      s.endedAt = Date.now();
    }
    s.status = status;
    if (note !== undefined) s.note = note;
  }
  // Saved at each step, so a restart partway knows how far it got: one cut
  // off while recreating may already run the new image, and can roll back.
  if (!config.demo) persist();
  emit(j);
}

function run(j: UpdateJob & { listeners: Set<(j: UpdateJob) => void> }, args: string[], cwd: string): Promise<void> {
  return new Promise((ok, fail) => {
    // Minimal environment on purpose: see the note at the top of the file.
    const own = args[0] === 'compose' ? config.composeBinary : undefined;
    const child = spawn(...program(args), { cwd, env: childEnv() });
    const onData = (buf: Buffer) => {
      for (const line of buf.toString('utf8').split(/\r?\n|\r/)) {
        const t = line.trim();
        if (t) j.log.push(redact(t).slice(0, 400));
      }
      if (j.log.length > 400) j.log.splice(0, j.log.length - 400);
      emit(j);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => fail(new Error(!err.message.includes('ENOENT') ? err.message : own ? `Nothing runs at COMPOSE_BINARY, ${own}` : 'The docker CLI is missing from the image')));
    child.on('close', (code) => (code === 0 ? ok() : fail(new Error(`docker ${args.includes('pull') ? 'pull' : 'compose'} exited with ${code}`))));
  });
}

async function waitHealthy(name: string, isAnswering: () => Promise<boolean | null>, timeoutMs = runner.healthMs): Promise<string> {
  const end = Date.now() + timeoutMs;
  let lastHealth = '';
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, runner.pollMs));
    try {
      const r = await inspect(name);
      if (r.State.Status !== 'running') continue;
      const h = r.State.Health?.Status;
      lastHealth = h ?? 'no health check';
      if (h && h !== 'healthy') continue;
      const answering = await isAnswering();
      if (answering === false) continue;
      return h ? 'healthy' : 'running';
    } catch {
      // Mid-recreate the container briefly doesn't exist.
    }
  }
  throw new Error(`Not healthy after ${Math.round(timeoutMs / 1000)} s (${lastHealth || 'not running'})`);
}

/** Keep a finished update or rollback in the container's history; an update that found nothing new, or refused, changed nothing. */
function remember(j: UpdateJob, auto = false): void {
  if (j.refused) return;
  if (j.kind === 'update' && j.status === 'done' && j.to === j.from) return;
  recordUpdate(j.container, {
    at: j.startedAt,
    kind: j.kind === 'update' ? 'update' : auto ? 'auto-rollback' : 'rollback',
    status: j.status === 'done' ? 'done' : 'failed',
    ...(j.from ? { from: j.from } : {}),
    ...(j.to ? { to: j.to } : {}),
    ...(j.finishedAt ? { tookMs: j.finishedAt - j.startedAt } : {}),
    ...(j.error ? { error: j.error.slice(0, 200) } : {}),
  });
}

type Job = UpdateJob & { listeners: Set<(j: UpdateJob) => void>; oldImageId?: string; compose?: string[]; self?: boolean };

export async function startUpdate(c: Container, isAnswering: () => Promise<boolean | null>, onDone: () => void): Promise<UpdateJob> {
  // Pressed again while it runs or waits: the same job, not a second one.
  const active = activeJobFor(c.name);
  if (active) return publicJob(active);
  if (preparing.has(c.name)) throw new Error('This update is starting.');
  preparing.add(c.name);
  let r: Inspect;
  try {
    const el = await eligibility(c);
    if (!el.ok) throw new Error(el.reason);
    r = await inspect(c.name);
  } finally {
    preparing.delete(c.name);
  }
  const labels = r.Config.Labels ?? {};
  const dir = labels['com.docker.compose.project.working_dir'];
  const project = labels['com.docker.compose.project'];
  const service = labels['com.docker.compose.service'];
  const files = labels['com.docker.compose.project.config_files'].split(',').filter(Boolean);
  const compose = composeArgs(labels);

  const j: Job = {
    id: randomUUID(),
    container: c.name,
    kind: 'update',
    status: 'running',
    steps: [
      { key: 'pull', label: 'Pull the image', status: 'running' },
      { key: 'recreate', label: 'Recreate the container', status: 'waiting' },
      { key: 'healthy', label: 'Wait until it is healthy and answering', status: 'waiting' },
    ],
    log: [],
    startedAt: Date.now(),
    from: r.Image.replace(/^sha256:/, '').slice(0, 12),
    listeners: new Set(),
    oldImageId: r.Image,
    compose,
  };
  jobs.set(j.id, j);
  persist();

  schedule(j, async () => {
    try {
      const self = c.name === (await whoAmI());
      j.self = self;
      if (self) persist();
      await refuseUnsafe(c.name);
      // Asked before the pull: if the pull then brings nothing new, this
      // digest is the image Patchboard runs, and the hourly check knows it.
      const before = self ? await remoteDigest(r.Config.Image) : null;
      await run(j, [...compose, 'pull', service], dir);
      const fresh = await imageId(r.Config.Image);
      if (fresh === r.Image) {
        // Diun flags a new digest for the tag even when the image you run is
        // the same one (a re-published tag). Pulling proves it: clear the mark.
        clearUpdate(c.name);
        if (before && 'digest' in before) {
          rememberSameImage(r.Image, before.digest);
          lastCheck = { at: Date.now(), state: 'current' };
        }
        step(j, 'pull', 'done', 'Already the newest image');
        step(j, 'recreate', 'skipped');
        step(j, 'healthy', 'skipped');
        j.status = 'done';
        j.to = j.from;
        return;
      }
      j.to = fresh.replace(/^sha256:/, '').slice(0, 12);
      step(j, 'pull', 'done', `New image ${j.to}`);
      // Nothing is recreated yet, so a refusal here leaves nothing to roll back.
      await refuseUnsafe(c.name);
      step(j, 'recreate', 'running');
      recordEvent('container.action', c.name, 'update');
      if (self) {
        // Recreating our own container ends this process, so a helper does it.
        await run(j, helperArgs({ sock: (await selfSocket())!, dir, files, envFiles: envFilesOf(labels), image: r.Config.Image, project, service, at: Date.now(), compose: await hostCompose(), mounts: r.Mounts }), dir);
        step(j, 'recreate', 'done', 'Handed to a helper. Patchboard restarts on the new image and this page reconnects.');
        step(j, 'healthy', 'skipped');
        j.status = 'done';
        return;
      }
      await run(j, [...compose, 'up', '-d', '--no-deps', '--pull', 'never', service], dir);
      step(j, 'recreate', 'done');
      step(j, 'healthy', 'running');
      step(j, 'healthy', 'done', await waitHealthy(c.name, isAnswering));
      j.status = 'done';
    } catch (err) {
      j.error = (err as Error).message;
      const current = j.steps.find((s) => s.status === 'running');
      if (current) current.status = 'failed';
      j.status = 'failed';
      if (err instanceof Refused) {
        j.refused = true;
        if (current) current.status = 'skipped';
      }
    } finally {
      j.finishedAt = Date.now();
      remember(j);
      persist();
      // Recreated on the new image and it never came back healthy: put the
      // previous one back now, instead of leaving it broken until someone looks.
      const unhealthy = j.status === 'failed' && j.steps.find((s) => s.key === 'healthy')?.status === 'failed';
      if (unhealthy && runner.autoRollback) j.log.push('Not healthy on the new image: putting the previous one back.');
      emit(j);
      onDone();
      if (unhealthy && runner.autoRollback) {
        // The rollback takes the slot this update held, so the next one in
        // line waits for it instead of starting on top of it.
        running = null;
        void startRollback(j.id, onDone, true).catch((err) => {
          j.log.push(`Couldn't roll back on its own: ${(err as Error).message}`);
          emit(j);
          // It never took the slot: hand it on.
          if (!running) release();
        });
      } else release();
    }
  });
  return publicJob(j);
}

/** Put the previous image back under the same tag and recreate on it. `auto`: Patchboard did it after a failed update. */
export async function startRollback(fromJobId: string, onDone: () => void, auto = false): Promise<UpdateJob> {
  const prev = jobs.get(fromJobId);
  if (!prev?.oldImageId || !prev.compose || prev.self) throw new Error('Nothing to roll back to.');
  // Only after a recreate: a failed pull left the container on its old image.
  if (prev.steps.find((s) => s.key === 'recreate')?.status === 'waiting') throw new Error('Nothing changed, so there is nothing to roll back.');
  // A rollback is urgent, so it doesn't wait in line: it asks you to wait instead.
  if (running) throw new Error(holder() ? `${holder()} is updating. Roll back once it finishes.` : 'Another update is starting. Try again in a moment.');
  running = 'starting';
  let r: Inspect;
  try {
    r = await inspect(prev.container);
    const problem = await unsafe(r);
    if (problem) throw new Error(problem);
  } catch (err) {
    release();
    throw err;
  }
  const labels = r.Config.Labels ?? {};
  const dir = labels['com.docker.compose.project.working_dir'];
  const service = labels['com.docker.compose.service'];
  const ref = r.Config.Image;
  const [repo, tag] = ref.includes(':') && !ref.endsWith(']') ? [ref.slice(0, ref.lastIndexOf(':')), ref.slice(ref.lastIndexOf(':') + 1)] : [ref, 'latest'];

  const j: Job = {
    id: randomUUID(),
    container: prev.container,
    kind: 'rollback',
    status: 'running',
    steps: [
      { key: 'tag', label: 'Point the tag back at the previous image', status: 'running' },
      { key: 'recreate', label: 'Recreate the container', status: 'waiting' },
      { key: 'healthy', label: 'Wait until it is healthy', status: 'waiting' },
    ],
    log: [],
    startedAt: Date.now(),
    from: r.Image.replace(/^sha256:/, '').slice(0, 12),
    to: prev.oldImageId.replace(/^sha256:/, '').slice(0, 12),
    listeners: new Set(),
    compose: composeArgs(labels),
  };
  jobs.set(j.id, j);
  running = j.id;
  persist();

  void (async () => {
    try {
      await new Promise<void>((ok, fail) => {
        const req = http.request(
          { ...dockerTarget(), method: 'POST', path: `/images/${encodeURIComponent(prev.oldImageId!)}/tag?repo=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}` },
          (res) => {
            res.resume();
            (res.statusCode ?? 500) < 400 ? ok() : fail(new Error(res.statusCode === 404 ? 'The previous image was already removed' : `Docker API ${res.statusCode}`));
          },
        );
        req.on('error', fail);
        req.end();
      });
      step(j, 'tag', 'done');
      step(j, 'recreate', 'running');
      recordEvent('container.action', prev.container, auto ? 'auto-rollback' : 'rollback');
      await run(j, [...j.compose!, 'up', '-d', '--no-deps', '--pull', 'never', service], dir);
      step(j, 'recreate', 'done');
      step(j, 'healthy', 'running');
      step(j, 'healthy', 'done', await waitHealthy(prev.container, async () => null));
      j.status = 'done';
    } catch (err) {
      j.error = (err as Error).message;
      const current = j.steps.find((s) => s.status === 'running');
      if (current) current.status = 'failed';
      j.status = 'failed';
    } finally {
      j.finishedAt = Date.now();
      remember(j, auto);
      persist();
      emit(j);
      onDone();
      release();
    }
  })();
  return publicJob(j);
}

/**
 * Update all: every container handed in, one after another through the same
 * line single updates wait in. One that can't be updated from here is skipped
 * with its reason; one that fails doesn't stop the rest.
 */
let batch: { id: string; startedAt: number; preparing: boolean; stopping: boolean; entries: { container: string; jobId?: string; reason?: string }[] } | null = null;

export function getBatch(): UpdateBatch | null {
  if (!batch) return null;
  const items: UpdateBatchItem[] = batch.entries.map((e) => {
    const j = e.jobId ? jobs.get(e.jobId) : undefined;
    if (!j) return { container: e.container, status: 'skipped', reason: e.reason };
    if (j.status === 'done') return { container: e.container, status: j.to === j.from ? 'current' : 'done' };
    if (j.status === 'failed') return { container: e.container, status: j.refused ? 'skipped' : 'failed', reason: j.error };
    if (j.status === 'running') {
      const step = j.steps.find((x) => x.status === 'running');
      return { container: e.container, status: 'running', step: step?.key, stepStartedAt: step?.startedAt ?? j.startedAt };
    }
    return { container: e.container, status: j.status };
  });
  const active = batch.preparing || items.some((i) => i.status === 'queued' || i.status === 'running');
  const ends = batch.entries.map((e) => (e.jobId ? jobs.get(e.jobId)?.finishedAt : undefined)).filter((t): t is number => !!t);
  return {
    id: batch.id,
    startedAt: batch.startedAt,
    ...(!active ? { finishedAt: ends.length ? Math.max(...ends) : batch.startedAt } : {}),
    active,
    ...(batch.stopping && active ? { stopping: true } : {}),
    items,
    serverNow: Date.now(),
  };
}

// An Update all run is told about once, when its last update ends.
let onBatchEnd: ((b: UpdateBatch) => void) | null = null;
let toldBatch = '';

/** Call `fn` once for each Update all run, when nothing in it is running or waiting any more. */
export function watchBatchEnd(fn: ((b: UpdateBatch) => void) | null): void {
  onBatchEnd = fn;
}

function batchMaybeEnded(): void {
  if (!batch || batch.id === toldBatch) return;
  const b = getBatch()!;
  if (b.active) return;
  toldBatch = b.id;
  onBatchEnd?.(b);
}

/** Start one. `start` begins a single container's update, or throws with the reason it can't. */
export async function startBatch(list: Container[], start: (c: Container) => Promise<UpdateJob>): Promise<UpdateBatch> {
  const now = getBatch();
  if (now?.active) return now;
  const mine = { id: randomUUID(), startedAt: Date.now(), preparing: true, stopping: false, entries: [] as { container: string; jobId?: string; reason?: string }[] };
  batch = mine;
  try {
    for (const c of list) {
      // Stopped while the line was still forming: the rest never join it.
      if (mine.stopping) break;
      try {
        mine.entries.push({ container: c.name, jobId: (await start(c)).id });
      } catch (err) {
        mine.entries.push({ container: c.name, reason: (err as Error).message });
      }
    }
  } finally {
    mine.preparing = false;
  }
  batchMaybeEnded();
  return getBatch()!;
}

/** Stop after the update that is running: those still waiting are let go, unchanged. */
export function stopBatch(): UpdateBatch | null {
  if (!batch) return null;
  batch.stopping = true;
  const ids = new Set(batch.entries.map((e) => e.jobId));
  for (let i = queue.length - 1; i >= 0; i--) {
    const j = queue[i].j;
    if (!ids.has(j.id)) continue;
    queue.splice(i, 1);
    j.status = 'cancelled';
    j.waitingFor = undefined;
    j.finishedAt = Date.now();
    emit(j);
  }
  persist();
  return getBatch();
}

/** Tests start from an empty line. */
export function resetUpdaterForTests(): void {
  jobs.clear();
  kvSet(SAVED, null);
  queue.length = 0;
  running = null;
  batch = null;
  toldBatch = '';
  onBatchEnd = null;
}

/** Tests: forget what's in memory and start the way a restarted Patchboard does. */
export function restartUpdaterForTests(): void {
  jobs.clear();
  queue.length = 0;
  running = null;
  batch = null;
  loadSaved();
}

/** Demo mode: a rollback with the same steps as the real one, timed. */
export function startDemoRollback(fromJobId: string, onDone: () => void): UpdateJob {
  const prev = jobs.get(fromJobId);
  if (!prev?.from || !prev.to || prev.from === prev.to) throw new Error('Nothing to roll back to.');
  const j: Job = {
    id: randomUUID(),
    container: prev.container,
    kind: 'rollback',
    status: 'running',
    steps: [
      { key: 'tag', label: 'Point the tag back at the previous image', status: 'running' },
      { key: 'recreate', label: 'Recreate the container', status: 'waiting' },
      { key: 'healthy', label: 'Wait until it is healthy', status: 'waiting' },
    ],
    log: [],
    startedAt: Date.now(),
    from: prev.to,
    to: prev.from,
    listeners: new Set(),
  };
  jobs.set(j.id, j);
  let i = 0;
  const tick = setInterval(() => {
    if (i === 1) {
      step(j, 'tag', 'done');
      step(j, 'recreate', 'running');
      j.log.push(` Container ${prev.container}  Recreate`);
    } else if (i === 3) {
      step(j, 'recreate', 'done');
      step(j, 'healthy', 'running');
      j.log.push(` Container ${prev.container}  Started`);
    } else if (i === 5) {
      step(j, 'healthy', 'done', 'healthy');
      j.status = 'done';
      j.finishedAt = Date.now();
      remember(j);
      clearInterval(tick);
      recordEvent('container.action', prev.container, 'rollback');
      onDone();
    }
    emit(j);
    i++;
  }, 900);
  return publicJob(j);
}

/** Demo mode: the same job shape, with timed steps and no Docker. */
export function startDemoUpdate(name: string, onDone: () => void): UpdateJob {
  const active = activeJobFor(name);
  if (active) return publicJob(active);
  const j: Job = {
    id: randomUUID(),
    container: name,
    kind: 'update',
    status: 'running',
    steps: [
      { key: 'pull', label: 'Pull the image', status: 'running' },
      { key: 'recreate', label: 'Recreate the container', status: 'waiting' },
      { key: 'healthy', label: 'Wait until it is healthy and answering', status: 'waiting' },
    ],
    log: [],
    startedAt: Date.now(),
    from: '3f2a9c81d0e4',
    listeners: new Set(),
  };
  jobs.set(j.id, j);
  const lines = ['latest: Pulling from linuxserver/' + name, 'Digest: sha256:9b1e…', 'Status: Downloaded newer image', ` Container ${name}  Recreate`, ` Container ${name}  Started`];
  // It waits in line like a real update, so the demo shows the queue too.
  schedule(j, async () => {
    let i = 0;
    const tick = setInterval(() => {
    if (i < lines.length) j.log.push(lines[i]);
    if (i === 2) {
      j.to = '8c41e07ab2d9';
      step(j, 'pull', 'done', 'New image 8c41e07ab2d9');
      step(j, 'recreate', 'running');
    } else if (i === 4) {
      step(j, 'recreate', 'done');
      step(j, 'healthy', 'running');
    } else if (i === 6) {
      step(j, 'healthy', 'done', 'healthy');
      j.status = 'done';
      j.finishedAt = Date.now();
      remember(j);
      clearInterval(tick);
      // Updated: the mark goes, as a real update clears it once the new image runs.
      clearUpdate(name);
      recordEvent('container.action', name, 'update');
      onDone();
      emit(j);
      release();
      return;
    }
    emit(j);
    i++;
  }, 900);
  });
  return publicJob(j);
}

// Jobs saved before a restart, back in place. The demo starts empty every time.
if (!config.demo) loadSaved();
