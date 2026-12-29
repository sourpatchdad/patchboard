// Starts a Patchboard server of its own for a check or a test, and says when
// it is ready. The system picks a free port, so two checks never meet on one
// and an old server left running is never mistaken for this one. Ready means
// the server printed its "listening" line; until then the wait ends at once
// if it stops, and after a minute if it does neither. Both errors carry what
// the server printed.

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Far past a slow machine's start (a few seconds), and short enough to fail before a CI job's own limit. */
const START_MS = 60_000;

/** The server stopped before it was ready: it refused to start, or crashed. */
export class ServerStopped extends Error {
  code: number;
  log: string;
  constructor(how: string, code: number, log: string) {
    super(`The server stopped before it was ready (${how}). It printed:\n${log.trim() || '(nothing)'}`);
    this.code = code;
    this.log = log;
  }
}

type Vars = Record<string, string | undefined>;

/**
 * What Node itself needs from this machine and nothing else: never the
 * developer's own integrations, and a Docker address that leads nowhere.
 * For a test whose answer must not depend on who runs it.
 */
export function cleanVars(): Vars {
  const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA',
    // So a server a test starts knows it is in one.
    'NODE_TEST_CONTEXT'];
  const out: Vars = { DOCKER_HOST: 'tcp://127.0.0.1:9' };
  for (const k of keep) if (process.env[k] !== undefined) out[k] = process.env[k];
  return out;
}

export interface StartOptions {
  /** The data folder. Without one, a temporary folder that `stop` removes. */
  dir?: string;
  /** Variables to add; undefined takes one out. */
  vars?: Vars;
  /** Start from these variables instead of the caller's own. */
  only?: Vars;
  /** Arguments for Node, before the script. */
  node?: string[];
  /** The script to start. */
  entry?: string;
  /** How long it may take, in milliseconds. */
  timeout?: number;
}

export interface RunningServer {
  child: ChildProcess;
  port: number;
  /** http://localhost:<port> */
  base: string;
  dir: string;
  /** Everything it printed so far. */
  log(): string;
  /** Stop it, wait until it is gone, and return its exit code (null after a signal). */
  stop(signal?: NodeJS.Signals): Promise<number | null>;
}

export async function startServer({ dir: given, vars = {}, only = process.env, node = [], entry = 'server/index.ts', timeout = START_MS }: StartOptions = {}): Promise<RunningServer> {
  const dir = given ?? mkdtempSync(join(tmpdir(), 'pb-server-'));
  const env: Vars = { ...only, DATA_DIR: dir, PORT: '0', ...vars };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ...node, entry], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let gone = false;
  const tidy = () => {
    if (given !== undefined) return;
    // Windows can hold the server's files a moment after it stops: retry, and never fail a check over a temp folder.
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  };
  // 'close', not 'exit': by then everything it printed has been read.
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((r) => {
    child.once('close', (code, signal) => {
      gone = true;
      r({ code, signal });
    });
  });
  // A process it started can outlive it and hold its output open: two seconds, then stop listening.
  child.once('exit', () => {
    const hangUp = setTimeout(() => {
      child.stdout!.destroy();
      child.stderr!.destroy();
    }, 2000);
    void closed.then(() => clearTimeout(hangUp));
  });
  // A check that ends early, on an error of its own, doesn't leave its server behind.
  const kill = () => void child.kill('SIGKILL');
  process.once('exit', kill);
  void closed.then(() => process.off('exit', kill));

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const port = await new Promise<number>((ready, fail) => {
      const read = (d: Buffer) => {
        log += String(d);
        const at = /patchboard: listening on :(\d+)\n/.exec(log);
        if (at) ready(Number(at[1]));
      };
      child.stdout!.on('data', read);
      child.stderr!.on('data', read);
      child.once('error', fail);
      void closed.then(({ code, signal }) => fail(new ServerStopped(signal ? `signal ${signal}` : `exit code ${code}`, code ?? -1, log)));
      timer = setTimeout(() => fail(new Error(`The server was still starting after ${timeout / 1000} seconds. It printed:\n${log.trim() || '(nothing)'}`)), timeout);
    });
    return {
      child,
      port,
      base: `http://localhost:${port}`,
      dir,
      log: () => log,
      stop: async (signal) => {
        if (!gone) child.kill(signal);
        const { code } = await closed;
        tidy();
        return code;
      },
    };
  } catch (e) {
    if (!gone && child.pid !== undefined) {
      kill();
      await closed;
    }
    tidy();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
