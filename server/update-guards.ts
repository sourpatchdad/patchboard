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
export function networkProblem(target: { id: string; name: string; project: string; dir: string; compose?: string }, all: Listed[]): string | undefined {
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
  const compose = target.compose ?? 'docker compose';
  return (
    `${users} ${uses.length > 1 ? 'use' : 'uses'} this container's network and would lose it. ` +
    `Update on the host instead, in ${target.dir}: ${compose} pull, then ${compose} up -d` +
    (services.length ? `, then ${compose} up -d --no-deps --force-recreate ${services.join(' ')}.` : '.') +
    (outside.length ? ` Then recreate ${names(outside)}, which ${outside.length > 1 ? "aren't" : "isn't"} in this stack.` : '')
  );
}

/** A Compose file with its variables and paths filled in, as `docker compose config --format json` prints it. */
export interface ComposeFile {
  services?: Record<string, { image?: string; environment?: Record<string, string | null> | string[] | null; volumes?: { type?: string; source?: string; target?: string }[] | null; tmpfs?: string | string[] | null; env_file?: string | (string | { path?: string; required?: boolean })[] | null; secrets?: FileRef[] | null; configs?: FileRef[] | null } | undefined>;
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
export function mountProblem(service: string, dir: string, running: Mount[], file: ComposeFile, compose = 'docker compose'): string | undefined {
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
  if (lost) return `Its Compose file now keeps ${lost} in memory, but the running container has files there. An update would start it without them. Run ${compose} up -d in ${dir} on the host if that is what you want.`;
  for (const w of wants) {
    const now = running.find((m) => tidy(m.Destination) === tidy(w.at));
    const is = now && (now.Type === 'volume' ? now.Name : hostPath(now.Source));
    if (is === w.from && (now?.Type === 'volume') === w.volume) continue;
    const kind = w.volume ? 'the volume ' : '';
    return (
      `Read from here, its Compose file puts ${w.at} in ${kind}${w.from}, but the running container has ${is ? `it in ${is}` : 'nothing there'}. An update could start it without its data. ` +
      `If the file uses ~ or a variable there, write out the full path. Otherwise run ${compose} up -d in ${dir} on the host once, then update here. If this comes back after that, keep updating it from the host.`
    );
  }
  return undefined;
}

/** Read before its variables are filled in, a file keeps the short forms people write: one path, or a list. */
const envFiles = (service: string, file: ComposeFile) =>
  [file.services?.[service]?.env_file ?? []].flat().map((e) => (typeof e === 'string' ? { path: e, required: true } : e));
const environment = (service: string, file: ComposeFile): Map<string, string | null> => {
  const e = file.services?.[service]?.environment ?? {};
  if (!Array.isArray(e)) return new Map(Object.entries(e).map(([k, v]) => [k, v === null ? null : String(v)]));
  return new Map(e.map((x) => (x.includes('=') ? [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)] : [x, null])));
};

/** Env files this service can't start without, by path. Compose reads them only when it recreates, after the pull. */
export const envFilesNeeded = (service: string, file: ComposeFile): string[] =>
  envFiles(service, file).filter((e) => e.path && e.required !== false).map((e) => plain(e.path!));

/** Env files it starts without when they are missing. Compose says nothing either way, so one that is only out of reach here would take its values along. */
export const envFilesOptional = (service: string, file: ComposeFile): string[] =>
  envFiles(service, file).filter((e) => e.path && e.required === false).map((e) => plain(e.path!));

/** What the running container has, as Docker reports it. */
export interface Running { image: string; values: string[] }
const valuesOf = (list: string[]) => new Map(list.filter((e) => e.includes('=')).map((e) => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)]));

/** Settings of the running container that come out different when the file is read from here: names of variables, and `image`. */
export function settingsChanged(service: string, file: ComposeFile, running: Running): string[] {
  const s = file.services?.[service];
  const now = valuesOf(running.values);
  const changed = [...environment(service, file)].filter(([k, v]) => now.has(k) && now.get(k) !== (v === null ? null : plain(v)));
  return [...changed.map(([k]) => k), ...(s?.image && plain(s.image) !== running.image ? ['image'] : [])];
}

/** Always set here, to a value that says nothing about the shell on the host. */
const OURS = new Set(['HOME', 'PATH', 'PWD', 'OLDPWD', 'SHLVL', 'HOSTNAME', 'DOCKER_HOST']);
const exactly = (s: string) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const ANY = '[\\s\\S]*';

/**
 * What a text with variables in it can come out as here: a pattern, and the
 * variables that aren't set here. One that is set may have been edited since
 * the container was made, so it can be anything. One that isn't comes out as
 * its default, or as nothing.
 */
function comesOutAs(text: string, set: Map<string, string>): { pattern: string; unset: string[] } {
  const unset: string[] = [];
  const read = (s: string): string => {
    let out = '';
    for (let i = 0; i < s.length; ) {
      const plainName = /^\$([A-Za-z_]\w*)/.exec(s.slice(i));
      const braced = /^\$\{([A-Za-z_]\w*)(:?[-+?])?/.exec(s.slice(i));
      if (s.startsWith('$$', i)) {
        out += '\\$';
        i += 2;
      } else if (plainName || braced) {
        const [all, name, how] = (plainName ?? braced)!;
        i += all.length;
        let rest = '';
        if (braced) {
          // To the brace that closes this one: a default can hold variables of its own.
          for (let depth = 1; i < s.length; i++) {
            if (s.startsWith('${', i)) depth++;
            if (s[i] === '}' && --depth === 0) break;
            rest += s[i];
          }
          i++;
        }
        if (OURS.has(name)) {
          unset.push(name);
          out += exactly(set.get(name) ?? '');
        } else if (set.has(name)) out += ANY;
        else {
          unset.push(name);
          if (how?.endsWith('-')) out += read(rest);
        }
      } else out += exactly(s[i++]);
    }
    return out;
  };
  return { pattern: read(text).replaceAll(ANY + ANY, ANY), unset };
}

/** The variables that decide which env files this service reads, and aren't set here. */
export const envFileVariables = (service: string, raw: ComposeFile, set: Map<string, string>): string[] =>
  envFiles(service, raw).flatMap((e) => comesOutAs(e.path ?? '', set).unset);

/** Names the container has that neither its image nor the file, with its env files read, gives it any more, or gives another value. */
export function valuesLost(service: string, resolved: ComposeFile, running: Running, imageValues: string[]): string[] {
  const now = valuesOf(running.values);
  const given = new Map([...valuesOf(imageValues), ...[...environment(service, resolved)].map(([k, v]) => [k, v === null ? null : plain(v)] as const)]);
  return [...now].filter(([k, v]) => given.get(k) !== v).map(([k]) => k);
}

/**
 * Which of those changes come from variables that aren't set here: the shell
 * that started the stack had them, and an update from here would fall back to
 * a default or to nothing. A value somebody edited in the file, or in the
 * project's environment file, is theirs to change and isn't counted.
 * `raw` is the file before its variables are filled in, `set` what Compose
 * fills in here. Only names go into the reason, never a value.
 */
export function shellProblem(service: string, changed: string[], raw: ComposeFile, set: Map<string, string>, running: Running, advice: { dir: string; compose: string; put: string }, byFile: string[] = []): string | undefined {
  const s = raw.services?.[service];
  const written = environment(service, raw);
  const now = valuesOf(running.values);
  const settings: string[] = [];
  const variables = new Set(byFile);
  for (const k of changed) {
    const text = k === 'image' ? s?.image : written.get(k);
    // From an env file: only which file it is can depend on the shell.
    if (text === undefined) {
      if (byFile.length) settings.push(k);
      continue;
    }
    // `- NAME` with no value takes it from the shell too.
    const { pattern, unset } = text === null ? { pattern: '', unset: set.has(k) ? [] : [k] } : comesOutAs(text, set);
    const value = k === 'image' ? running.image : (now.get(k) ?? '');
    // The container has what the file gives with those variables unset: something else in it was edited.
    if (!unset.length || (text !== null && new RegExp(`^${pattern}$`).test(value))) continue;
    settings.push(k === 'image' ? 'its image' : k);
    for (const v of unset) variables.add(v);
  }
  if (!settings.length) return undefined;
  const vars = [...variables].sort();
  const ours = vars.filter((v) => OURS.has(v));
  const others = vars.filter((v) => !OURS.has(v));
  const many = vars.length > 1;
  return (
    `Its Compose file uses ${names(vars)}, which ${many ? "aren't" : "isn't"} set here${ours.length ? ' the way your shell sets it' : ''}, so an update would change ${names(settings)}. ` +
    (others.length ? `If the running values are right, put ${names(others)} in ${advice.put}. ` : '') +
    (ours.length ? `Write the value out in full where the file uses ${names(ours)}. ` : '') +
    `If the file is right, run ${advice.compose} up -d in ${advice.dir} on the host once, then update here.`
  );
}
