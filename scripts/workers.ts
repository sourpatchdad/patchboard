// How check-live.mjs runs several apps side by side, and how it counts them.
// Every app asked for ends in a result: it passed, it failed, or it has
// nothing at the level asked for. A process that was killed, never started or
// stopped halfway is a failure, whatever it had printed by then.
import { spawn } from 'node:child_process';

export interface Line {
  /** `none`: the app has nothing pinned, or nothing that follows its latest. That is no failure. */
  result: 'ok' | 'FAIL' | 'none';
  name: string;
  target: string;
}

/** What a run ends with. Nothing checked is not a pass, and not a failure of any app. */
export const EXIT = { passed: 0, failed: 1, nothing: 3 } as const;

/** One result, as it is printed and as the parent process reads it back. */
export const written = (result: Line['result'], target: string, text: string): string => `${result.padEnd(5)} ${target}: ${text}`;
const RESULT = /^(ok|FAIL|none) +(.+?): /;
/** The last line of a run that passed, with how many checks it means. */
export const allPassed = (n: number): string => `All ${n} live checks passed.`;

export interface Ending {
  code: number | null;
  signal: NodeJS.Signals | null;
  /** Set when the process never started. */
  error?: Error;
}

/** The results one app's process printed, and one more when how it ended doesn't bear them out. */
export function readWorker(name: string, out: string, end: Ending): Line[] {
  const lines = out.split(/\r?\n/).flatMap((l): Line[] => {
    const m = RESULT.exec(l);
    return m ? [{ result: m[1] as Line['result'], name, target: m[2] }] : [];
  });
  const n = (r: Line['result']) => lines.filter((l) => l.result === r).length;
  const ok = n('ok');
  const none = n('none');
  const whole =
    end.code === EXIT.passed
      ? ok > 0 && ok === lines.length && out.includes(allPassed(ok))
      : end.code === EXIT.failed
        ? n('FAIL') > 0
        : end.code === EXIT.nothing && none > 0 && none === lines.length;
  if (whole && !end.error && !end.signal) return lines;
  const why = end.error
    ? `did not start: ${end.error.message}`
    : end.signal
      ? `stopped by ${end.signal}`
      : end.code === null
        ? 'stopped without saying why'
        : end.code === EXIT.passed || end.code === EXIT.nothing
          ? 'ended before it was done'
          : `stopped with exit code ${end.code}`;
  return [...lines, { result: 'FAIL', name, target: `${name} (${why})` }];
}

/** Runs one app's process and waits for it to end, however that goes. */
export function runWorker(name: string, command: string, args: string[]): Promise<{ lines: Line[]; out: string }> {
  return new Promise((resolve) => {
    let out = '';
    // A process that never starts may report an error, a close, or both: the first one counts.
    const done = (end: Ending) => resolve({ lines: readWorker(name, out, end), out });
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    for (const pipe of [child.stdout, child.stderr]) pipe.setEncoding('utf8').on('data', (d: string) => (out += d));
    child.once('error', (error) => done({ code: null, signal: null, error }));
    child.once('close', (code, signal) => done({ code, signal }));
  });
}

/** Every name through `run`, `jobs` at a time. */
export async function sideBySide(names: string[], jobs: number, run: (name: string) => Promise<Line[]>): Promise<Line[]> {
  const queue = [...names];
  const lines: Line[] = [];
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (let name = queue.shift(); name !== undefined; name = queue.shift()) lines.push(...(await run(name)));
    }),
  );
  return lines;
}

export interface Tally {
  passed: Line[];
  failures: Line[];
  none: string[];
  exit: number;
}

/** What it adds up to. A name with no result at all is a failure too. */
export function tally(wanted: string[], lines: Line[]): Tally {
  const lost = wanted.filter((n) => !lines.some((l) => l.name === n)).map((name): Line => ({ result: 'FAIL', name, target: `${name} (never reported)` }));
  const passed = lines.filter((l) => l.result === 'ok');
  const failures = [...lines.filter((l) => l.result === 'FAIL'), ...lost];
  return { passed, failures, none: lines.filter((l) => l.result === 'none').map((l) => l.name), exit: failures.length ? EXIT.failed : passed.length ? EXIT.passed : EXIT.nothing };
}
