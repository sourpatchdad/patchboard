// The flags of a check that can run on part of what it covers. A name that
// matches nothing stops the check: one that skipped it and passed would say
// a page is fine that nobody looked at.

/** Fails on a flag the check doesn't know. `flags` are plain, `lists` take =value. */
export function knownFlags(args: string[], flags: string[], lists: string[]): void {
  for (const a of args) {
    if (flags.includes(a) || lists.some((l) => a.startsWith(`${l}=`))) continue;
    const all = [...flags, ...lists.map((l) => `${l}=...`)];
    throw new Error(`No such flag: ${a}. This check takes ${all.join(', ') || 'none'}.`);
  }
}

/**
 * What `--flag=a,b` picks out of `all`, in the order of `all`; everything
 * when the flag isn't there. `what` names one of them in the error, and
 * `hint` can say more about a name that isn't there.
 */
export function pick(args: string[], flag: string, all: string[], what: string, hint: (name: string) => string = () => ''): string[] {
  const given = args.filter((a) => a.startsWith(`${flag}=`));
  if (!given.length) return all;
  if (given.length > 1) throw new Error(`${flag} is there ${given.length} times. Give it once, with commas between names.`);
  const names = given[0].slice(flag.length + 1).split(',').map((n) => n.trim());
  for (const name of names) {
    if (all.includes(name)) continue;
    // Git Bash turns an argument like /media into C:/Program Files/Git/media.
    const mangled = /^[A-Za-z]:[\\/]/.test(name) ? ' Git Bash rewrote the path: set MSYS_NO_PATHCONV=1 first.' : '';
    throw new Error(`${flag}: no ${what} "${name}".${mangled || hint(name)} There is: ${all.join(', ')}`);
  }
  return all.filter((a) => names.includes(a));
}
