// A Docker of made-up containers for a check or a test: each is stopped, and
// Start runs it for the time given, after which it exits with 2. Zero: it
// keeps running. It answers the list, the event stream and Start, no more.
// `events: false` refuses the stream, as a socket proxy can. `self` adds the
// container the caller runs in, with its network mode, and one that joined it.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { hostname } from 'node:os';

export async function fakeDocker(lives: Record<string, number>, { events = true, self }: { events?: boolean; self?: { mode: string; joined?: boolean } } = {}): Promise<{ port: number; close: () => void }> {
  const all = Object.keys(lives).map((name) => ({ name, up: false, since: Date.now() - 3 * 3_600_000 }));
  const lines = new Set<http.ServerResponse>();
  const tell = (name: string, Action: string, more = {}) => lines.forEach((r) => r.write(`${JSON.stringify({ Type: 'container', Action, Actor: { Attributes: { name, ...more } } })}\n`));
  const ago = (since: number) => {
    const s = Math.round((Date.now() - since) / 1000);
    return s < 1 ? 'Less than a second' : s < 60 ? `${s} seconds` : s < 7200 ? `${Math.floor(s / 60)} minutes` : `${Math.floor(s / 3600)} hours`;
  };
  const more = self ? [['me', self.mode], ...(self.joined ? [['friend', 'container:me-id']] : [])].map(([name, NetworkMode]) => ({ Id: `${name}-id`, Names: [`/${name}`], Image: `local/${name}:1`, ImageID: 'sha256:1', State: 'running', Status: 'Up 2 hours', Created: 1, Labels: {}, Ports: [], HostConfig: { NetworkMode } })) : [];
  const server = http.createServer((req, res) => {
    const path = req.url!.split('?')[0];
    if (self && [`/containers/${hostname()}/json`, '/containers/me/json'].includes(path))
      return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ Id: 'me-id', Name: '/me', Image: 'sha256:1', Config: { Image: 'local/me:1' }, State: { Status: 'running' }, HostConfig: { NetworkMode: self.mode } }));
    if (path === '/containers/json')
      return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([...more, ...all.map((c) => ({ Id: `${c.name}-id`, Names: [`/${c.name}`], Image: `local/${c.name}:1`, ImageID: 'sha256:1', State: c.up ? 'running' : 'exited', Status: c.up ? `Up ${ago(c.since)}` : `Exited (2) ${ago(c.since)} ago`, Created: 1, Labels: {}, Ports: [] }))]));
    if (path === '/events' && events) {
      lines.add(res.writeHead(200));
      return void res.write('\n');
    }
    const c = all.find((x) => path === `/containers/${x.name}/start`);
    if (!c || req.method !== 'POST') return void res.writeHead(404).end('{}');
    Object.assign(c, { up: true, since: Date.now() });
    tell(c.name, 'start');
    if (lives[c.name])
      setTimeout(() => {
        Object.assign(c, { up: false, since: Date.now() });
        tell(c.name, 'die', { exitCode: '2' });
      }, lives[c.name]).unref();
    res.writeHead(204).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => {
      lines.forEach((r) => r.destroy());
      server.closeAllConnections();
      server.close();
    },
  };
}
