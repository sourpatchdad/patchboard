// What makes recreating a container from Patchboard unsafe. Each check gets
// what Docker and Compose report and answers with the reason to show, or
// nothing when the update can go ahead. The updater asks before it pulls and
// again before it recreates.

import { posix } from 'node:path';

/** One entry of Docker's container list, as far as these checks read it. */
export interface Listed {
  Id: string;
  Names?: string[];
  Labels?: Record<string, string> | null;
  HostConfig?: { NetworkMode?: string };
}

const names = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/**
 * Containers that run on this one's network (`network_mode: service:...` or
 * `container:...`, the way apps sit behind a VPN container). They hold on to
 * the container they joined, not its name, so recreating it alone leaves them
 * running with no network, and a stopped one can't start again.
 */
export function networkProblem(target: { id: string; name: string; project: string; dir: string }, all: Listed[]): string | undefined {
  const uses = all.filter((c) => {
    const on = /^container:(.+)$/.exec(c.HostConfig?.NetworkMode ?? '')?.[1];
    return !!on && c.Id !== target.id && (on.replace(/^\//, '') === target.name || (on.length >= 12 && target.id.startsWith(on)));
  });
  if (!uses.length) return undefined;
  const label = (c: Listed) => c.Names?.[0]?.replace(/^\//, '') ?? c.Id.slice(0, 12);
  const here = (c: Listed) => !!target.project && c.Labels?.['com.docker.compose.project'] === target.project;
  const outside = uses.filter((c) => !here(c)).map(label).sort();
  // Named, because `up -d` alone brings back `service:` joins but not `container:` ones, and Docker lists both the same way.
  const services = [...new Set(uses.filter(here).map((c) => c.Labels?.['com.docker.compose.service'] ?? label(c)))].sort();
  const users = names(uses.map(label).sort());
  return (
    `${users} ${uses.length > 1 ? 'use' : 'uses'} this container's network and would lose it. ` +
    `Update on the host instead, in ${target.dir}: docker compose pull, then docker compose up -d` +
    (services.length ? `, then docker compose up -d --no-deps --force-recreate ${services.join(' ')}.` : '.') +
    (outside.length ? ` Then recreate ${names(outside)}, which ${outside.length > 1 ? "aren't" : "isn't"} in this stack.` : '')
  );
}

/** A Compose file with its variables and paths filled in, as `docker compose config --format json` prints it. */
export interface ComposeFile {
  services?: Record<string, { volumes?: { type?: string; source?: string; target?: string }[] | null; tmpfs?: string | string[] | null; env_file?: { path?: string; required?: boolean }[] | null; secrets?: FileRef[] | null; configs?: FileRef[] | null } | undefined>;
  volumes?: Record<string, { name?: string } | null> | null;
  secrets?: Record<string, { file?: string } | null> | null;
  configs?: Record<string, { file?: string } | null> | null;
}
interface FileRef { source?: string; target?: string }
/** One entry of a container's Mounts, from Docker's inspect. */
export interface Mount { Type?: string; Name?: string; Source: string; Destination: string }

const tidy = (p: string) => posix.normalize(p).replace(/(.)\/+$/, '$1');
/** `compose config` doubles every `$` it prints. */
const plain = (s: string) => s.replaceAll('$$', '$');
const SOCKET = '/var/run/docker.sock';
/** A host path as the person wrote it: Docker Desktop reports its own view of the disk, and its own name for the Docker socket. */
const hostPath = (p: string) => {
  const at = tidy(p.replace(/^\/(host_mnt|run\/desktop\/mnt\/host)(?=\/)/, ''));
  return at === '/run/host-services/docker.proxy.sock' || at === '/run/docker.sock' ? SOCKET : at;
};

/**
 * Host folders and named volumes the Compose file, read from here, puts
 * somewhere other than where the running container has them. `~` and
 * variables from the shell that started the stack can come out differently in
 * Patchboard, and Docker makes a missing host folder without a word, so the
 * app would start empty with its data left behind in the old place.
 */
export function mountProblem(service: string, dir: string, running: Mount[], file: ComposeFile): string | undefined {
  const s = file.services?.[service];
  if (!s) return `Its Compose file has no service named ${service} any more, so there is nothing to update it from.`;
  const wants: { at: string; from: string; volume: boolean }[] = [];
  const memory = [s.tmpfs ?? []].flat().map((x) => plain(x.split(':')[0]));
  for (const v of s.volumes ?? []) {
    if (v.type === 'tmpfs' && v.target) memory.push(plain(v.target));
    if (!v.source || !v.target) continue;
    if (v.type === 'bind') wants.push({ at: plain(v.target), from: hostPath(plain(v.source)), volume: false });
    if (v.type === 'volume') wants.push({ at: plain(v.target), from: file.volumes?.[v.source]?.name ?? v.source, volume: true });
  }
  for (const [refs, from, base] of [[s.secrets, file.secrets, '/run/secrets/'], [s.configs, file.configs, '/']] as const) {
    for (const x of refs ?? []) {
      const path = x.source ? from?.[x.source]?.file : undefined;
      const at = plain(x.target ?? x.source ?? '');
      if (path) wants.push({ at: at.startsWith('/') ? at : base + at, from: hostPath(plain(path)), volume: false });
    }
  }
  const lost = memory.find((at) => running.some((m) => m.Type !== 'tmpfs' && tidy(m.Destination) === tidy(at)));
  if (lost) return `Its Compose file now keeps ${lost} in memory, but the running container has files there. An update would start it without them. Run docker compose up -d in ${dir} on the host if that is what you want.`;
  for (const w of wants) {
    const now = running.find((m) => tidy(m.Destination) === tidy(w.at));
    const is = now && (now.Type === 'volume' ? now.Name : hostPath(now.Source));
    if (is === w.from && (now?.Type === 'volume') === w.volume) continue;
    const kind = w.volume ? 'the volume ' : '';
    return (
      `Read from here, its Compose file puts ${w.at} in ${kind}${w.from}, but the running container has ${is ? `it in ${is}` : 'nothing there'}. An update could start it without its data. ` +
      `If the file uses ~ or a variable there, write out the full path. Otherwise run docker compose up -d in ${dir} on the host once, then update here. If this comes back after that, keep updating it from the host.`
    );
  }
  return undefined;
}

/** Env files this service can't start without, by path. Compose reads them only when it recreates, after the pull. */
export const envFilesNeeded = (service: string, file: ComposeFile): string[] =>
  (file.services?.[service]?.env_file ?? []).filter((e) => e.path && e.required !== false).map((e) => plain(e.path!));
