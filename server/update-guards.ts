// What makes recreating a container from Patchboard unsafe. Each check gets
// what Docker and Compose report and answers with the reason to show, or
// nothing when the update can go ahead. The updater asks before it pulls and
// again before it recreates.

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
  const outside = uses.filter((c) => c.Labels?.['com.docker.compose.project'] !== target.project).map(label).sort();
  const users = names(uses.map(label).sort());
  return (
    `${users} ${uses.length > 1 ? 'use' : 'uses'} this container's network and would lose it. ` +
    `Update on the host instead: docker compose pull, then docker compose up -d, in ${target.dir}.` +
    (outside.length ? ` Then recreate ${names(outside)}, which ${outside.length > 1 ? "aren't" : "isn't"} in this stack.` : '')
  );
}
