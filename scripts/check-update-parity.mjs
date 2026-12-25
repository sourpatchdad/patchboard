// Do an update from Patchboard and one from the host end in the same place?
//
//   node scripts/check-update-parity.mjs <patchboard image> [host Compose version]
//
// Real containers, a private registry and made-up apps on the local Docker.
// "The host" is a container running the Compose a server has (2.38.1 unless
// told otherwise), against the Compose in Patchboard's image. Every container,
// volume, network, image and folder it makes is its own and goes at the end.
// Needs about three minutes, so it belongs with the release checks, not in CI.

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PB = process.argv[2];
const COMPOSE = process.argv[3] ?? '2.38.1';
if (!PB) {
  console.error('Usage: node scripts/check-update-parity.mjs <patchboard image> [host Compose version]');
  process.exit(2);
}

const run = process.env.DEV_RUN_ID ?? `parity-${Date.now().toString(36)}`;
const id = `p${Date.now().toString(36)}`;
const REG_PORT = 5055;
const REG = `localhost:${REG_PORT}/${id}`;
const VOL = `${id}-files`;
/** The volume's folder on the Docker host: every path below exists there, and at the same path in the containers that need it. */
const P = `/var/lib/docker/volumes/${VOL}/_data`;
const LABELS = ['--label', 'dev.disposable=1', '--label', 'dev.project=patchboard', '--label', `dev.run=${run}`];
const N = (s) => `${id}-${s}`;

const raw = (args, input) => spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 1e8 });
const docker = (...args) => {
  const r = raw(args);
  if (r.status) throw new Error(`docker ${args.join(' ').slice(0, 160)}\n${r.stderr}`);
  return r.stdout.trim();
};
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** fetch, after a moment to notice connections that closed while a docker command held everything up. */
const ask = async (...a) => {
  await wait(20);
  return fetch(...a);
};

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? `\n     ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
};
const section = (t) => console.log(`\n${t}`);

// Each stack's folder carries this run's id, because Compose names networks and
// volumes after it: a plain `web` could be somebody's real stack.
// The host: its files, its Compose, and the two commands people update with.
const put = (file, text) => {
  const at = `${P}/${id}-${file}`;
  const r = raw(['exec', '-i', N('host'), 'sh', '-c', `mkdir -p "$(dirname ${at})" && cat > ${at}`], text);
  if (r.status) throw new Error(r.stderr);
};
const compose = (stack, home, ...args) => composeWith(stack, [`HOME=${home}`], ...args);
const composeWith = (stack, vars, ...args) => {
  const r = raw(['exec', ...vars.flatMap((v) => ['-e', v]), '-w', `${P}/${N(stack)}`, N('host'), `${P}/bin/docker-compose`, ...args]);
  return { ok: !r.status, out: `${r.stdout}${r.stderr}`.trim() };
};
const hostUp = (stack, home = '/root') => {
  const r = compose(stack, home, 'up', '-d', '--remove-orphans');
  if (!r.ok) throw new Error(r.out);
};
const hostUpdate = (stack, home = '/root') => {
  const r = compose(stack, home, 'pull');
  if (!r.ok) throw new Error(r.out);
  hostUp(stack, home);
};

// Images: small apps whose every revision has its own id, pushed to the private registry.
const made = new Set();
const imageOf = (ref) => raw(['image', 'inspect', '-f', '{{.Id}}', ref]).stdout.trim();
/** Push a new revision. The local tag goes back to what it was, so only a pull brings the new one here. */
const publish = (from, name, changes) => {
  const ref = `${REG}/${name}`;
  const had = imageOf(ref);
  docker('create', '--name', N('new'), ...LABELS, from);
  const now = docker('commit', ...changes.flatMap((x) => ['--change', x]), N('new'), ref);
  made.add(now);
  docker('rm', '-v', N('new'));
  docker('push', '-q', ref);
  if (had) docker('tag', had, ref);
  return now;
};
const app = (name, rev, extra = []) => publish('alpine:3', `${name}:dev`, [`ENV REVISION=${rev}`, 'VOLUME /scratch', 'CMD ["sleep","99999"]', ...extra]);

// What Docker says.
const inspect = (name) => JSON.parse(docker('inspect', name))[0];
const cid = (name) => raw(['inspect', '-f', '{{.Id}}', name]).stdout.trim();
const interfaces = (name) => Number(raw(['exec', name, 'sh', '-c', 'ls /sys/class/net | grep -c eth']).stdout.trim() || -1);
const read = (name, file) => raw(['exec', name, 'cat', file]).stdout.trim();
const write = (name, file, text) => docker('exec', name, 'sh', '-c', `echo ${text} > ${file}`);
const exists = (path) => {
  const { status, stderr } = raw(['run', '--rm', ...LABELS, '-v', '/root:/h:ro', 'alpine:3', 'test', '-e', path.replace(/^\/root/, '/h')]);
  if (status !== 0 && status !== 1) throw new Error(stderr);
  return status === 0;
};

/** Labels Compose writes about its own work. They can differ with nothing about the container differing. */
const OWN = ['config-hash', 'version', 'image', 'replace', 'depends_on'].map((k) => `com.docker.compose.${k}`);
/** Everything about a container that matters, in one order, without what is new on each recreate. */
const shape = (name) => {
  const i = inspect(name);
  const { Hostname: _, ...cfg } = i.Config;
  return {
    Image: i.Image,
    Config: { ...cfg, Env: [...cfg.Env].sort(), Labels: Object.fromEntries(Object.entries(cfg.Labels).filter(([k]) => !OWN.includes(k)).sort()) },
    // A recreate names the anonymous volume it carries over here; Mounts below shows it is the same one.
    HostConfig: { ...i.HostConfig, Binds: [...(i.HostConfig.Binds ?? [])].sort(), Mounts: (i.HostConfig.Mounts ?? []).filter((m) => !(m.Type === 'volume' && /^[0-9a-f]{64}$/.test(m.Source ?? ''))) },
    Mounts: i.Mounts.map((m) => `${m.Type} ${m.Type === 'volume' ? m.Name : m.Source} ${m.Destination} ${m.RW}`).sort(),
    Networks: Object.entries(i.NetworkSettings.Networks).map(([k, v]) => `${k} ${(v.Aliases ?? []).filter((x) => !i.Id.startsWith(x)).sort()}`).sort(),
  };
};
const differ = (a, b, at = '') => {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object') return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differ(a[k], b[k], `${at}.${k}`));
  return [`${at}: ${JSON.stringify(a)} became ${JSON.stringify(b)}`];
};
const same = (name, a, b, ignore = /^$/) => {
  const d = differ(a, b).filter((x) => !ignore.test(x));
  check(name, !d.length, d);
};

/** One Patchboard, spoken to the way the browser does. */
const patchboard = (port) => {
  const url = `http://127.0.0.1:${port}`;
  const post = async (path) => {
    const r = await ask(url + path, { method: 'POST', headers: { 'X-Patchboard': 'action' } });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const ready = async () => {
    for (let i = 0; i < 200; i++) {
      if (await ask(`${url}/healthz`).then((r) => r.ok, () => false)) return;
      await wait(300);
    }
    throw new Error(`Patchboard on ${port} didn't start`);
  };
  /** Follow a job's stream until it ends. A stream that is cut off gives what it said last. */
  const follow = async (jobId) => {
    let last;
    for (let i = 0; i < 400; i++) {
      try {
        const res = await ask(`${url}/api/jobs/${jobId}`);
        let text = '';
        for await (const chunk of res.body) {
          text += Buffer.from(chunk).toString();
          for (const m of text.matchAll(/^data: ?(\{.*\})\s*$/gm)) last = JSON.parse(m[1]);
          if (last && !['running', 'queued'].includes(last.status)) return last;
        }
      } catch {
        if (last) return last;
      }
      await wait(300);
    }
    return last;
  };
  /** Press Update. A refusal comes back as { refused }. */
  const update = async (name) => {
    let r;
    // A container just made is known after the next poll.
    for (let i = 0; i < 60; i++) {
      r = await post(`/api/containers/${name}/update`);
      if (r.status !== 404) break;
      await wait(500);
    }
    return r.status === 200 ? follow(r.body.id) : { refused: r.body?.error ?? `HTTP ${r.status}` };
  };
  const rollback = async (jobId) => {
    const r = await post(`/api/jobs/${jobId}/rollback`);
    return r.status === 200 ? follow(r.body.id) : { refused: r.body?.error ?? `HTTP ${r.status}` };
  };
  /**
   * Press Update all until every one of these has been through it, and give
   * back what became of each. Patchboard can look while the host is partway
   * through pulling, so they needn't all be in the same run.
   */
  const updateAll = async (among) => {
    const seen = new Map();
    for (let i = 0; i < 60 && !among.every((n) => seen.has(n)); i++) {
      if ((await post('/api/updates/all')).status === 200) {
        let b;
        const until = Date.now() + 150_000;
        do {
          await wait(500);
          b = await ask(`${url}/api/updates/batch`).then((r) => r.json());
        } while (b?.active && Date.now() < until);
        for (const x of b.items) seen.set(x.container, x);
      }
      await wait(1000);
    }
    return [...seen.values()];
  };
  const save = async (name, value) => (await ask(`${url}/api/secrets/${name}`, { method: 'PUT', headers: { 'X-Patchboard': 'action', 'content-type': 'application/json' }, body: JSON.stringify({ value }) })).ok;
  return { ready, update, rollback, updateAll, save };
};
const step = (j, key) => j?.steps?.find((s) => s.key === key);
const brief = (j) => (j?.refused ? `refused: ${j.refused}` : `${j?.status}: ${j?.steps?.map((s) => `${s.key} ${s.status}`).join(', ')} ${j?.error ?? ''}`);

const tag = `labels: { dev.disposable: "1", dev.project: patchboard, dev.run: ${run} }`;
const web = ({ image = `${REG}/web:dev`, env = '', side = false } = {}) => `services:
  web:
    image: ${image}
    container_name: ${N('web')}
    init: true
    restart: unless-stopped
    env_file: ./app.conf
    environment: { ZONE: "\${ZONE:-unset}", PORT_IN: "\${PORT:-unset}", DIR_IN: "\${DATA_DIR:-unset}"${env} }
    ports: ["127.0.0.1:5061:80"]
    volumes: ["./conf:/conf:ro", "\${DATA_DIR:-./wrong}:/data", "stuff:/stuff"]
    healthcheck: { test: ["CMD", "true"], interval: 1s, retries: 2 }
    networks: [default, front]
    depends_on: [db]
    ${tag}
  db:
    image: ${REG}/db:dev
    container_name: ${N('db')}
    init: true
    ${tag}
${side ? `  joined:\n    image: ${REG}/base:dev\n    container_name: ${N('joined')}\n    init: true\n    network_mode: container:${N('web')}\n    depends_on: [web]\n    ${tag}\n  side:\n    image: ${REG}/base:dev\n    container_name: ${N('side')}\n    init: true\n    network_mode: service:web\n    ${tag}\n` : ''}volumes:
  stuff:
networks:
  front: { external: true, name: ${N('front')} }
`;
const board = (name, port, extra = '') => `services:
  ${name}:
    image: ${REG}/pb:dev
    container_name: ${N(name)}
    restart: unless-stopped
    environment: { CHECK_DOMAINS: example.invalid${extra} }
    ports: ["127.0.0.1:\${PORT:-1}:3200"]
    volumes: ["/var/run/docker.sock:/var/run/docker.sock:ro", "\${DATA_DIR:-./wrong}:/data", "${P}:${P}:ro"]
    networks: [default, front]
    ${tag}
networks:
  front: { external: true, name: ${N('front')} }
`.replace('${PORT:-1}', () => (port ? String(port) : '${PORT:-1}'));
const homeStack = `services:
  home:
    image: ${REG}/home:dev
    container_name: ${N('home')}
    init: true
    volumes: ["~/${id}-home:/data"]
    ${tag}
`;
const sick = `services:
  sick:
    image: ${REG}/sick:dev
    container_name: ${N('sick')}
    init: true
    volumes: ["./data:/data"]
    healthcheck: { test: ["CMD-SHELL", "test $$REVISION = 1"], interval: 1s, retries: 2 }
    ${tag}
`;

const vals = `services:
  vals:
    image: ${REG}/home:dev
    container_name: ${N('vals')}
    init: true
    environment: { MODE: "\${MODE:-fallback}", URL: "\${URL:-}" }
    ${tag}
`;

const stacks = ['web', 'pb', 'pb2', 'home', 'sick', 'vals'];
const started = Date.now();
// A recreate leaves the old container's nameless volume behind. Docker says which container mounted which, as it happens.
const notes = mkdtempSync(join(tmpdir(), 'pb-parity-'));
const log = openSync(join(notes, 'events'), 'w');
const events = spawn('docker', ['events', '--filter', 'type=volume', '--filter', 'type=container', '--filter', 'event=mount', '--filter', 'event=create', '--format', '{{json .}}'], { stdio: ['ignore', log, 'ignore'] });
const nameless = () => {
  const seen = readFileSync(join(notes, 'events'), 'utf8').split('\n').filter((l) => l.endsWith('}')).map((l) => JSON.parse(l));
  // A replacement is made as `<old id>_<name>` and renamed.
  const ours = new Set(seen.filter((e) => e.Type === 'container' && e.Actor.Attributes.name.includes(`${id}-`)).map((e) => e.Actor.ID));
  return [...new Set(seen.filter((e) => e.Type === 'volume' && ours.has(e.Actor.Attributes.container) && /^[0-9a-f]{64}$/.test(e.Actor.ID)).map((e) => e.Actor.ID))];
};
/** Everything here is named or tagged by this run, or was mounted by one of its containers. */
const cleanup = () => {
  raw(['run', '--rm', ...LABELS, '-v', '/root:/h', 'alpine:3', 'rm', '-rf', `/h/${id}-home`]);
  const mineIds = new Set(raw(['ps', '-aq', '--filter', `name=${id}-`]).stdout.split('\n').filter(Boolean));
  for (const s of raw(['ps', '-a', '--format', '{{.ID}} {{.Image}}']).stdout.split('\n')) if (s.includes(`${REG}/`)) mineIds.add(s.split(' ')[0]);
  if (mineIds.size) raw(['rm', '-f', '-v', ...mineIds]);
  for (const s of stacks) raw(['network', 'rm', `${N(s)}_default`]);
  raw(['network', 'rm', N('front')]);
  raw(['volume', 'rm', `${N('web')}_stuff`]);
  raw(['volume', 'rm', VOL]);
  const mounted = nameless();
  const still = () => new Set(raw(['volume', 'ls', '-q']).stdout.split('\n'));
  const before = still();
  for (const v of mounted) if (before.has(v)) raw(['volume', 'rm', v]);
  const after = still();
  check('no nameless volume is left either', mounted.length > 0 && !mounted.some((v) => after.has(v)), mounted.length);
  events.kill();
  closeSync(log);
  rmSync(notes, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  const tags = raw(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}']).stdout.split('\n').filter((x) => x.startsWith(`${REG}/`));
  if (tags.length) raw(['rmi', ...tags]);
  for (const x of made) raw(['rmi', x]);
  const left = [['ps', '-a', '--format', '{{.Names}} {{.Image}}'], ['network', 'ls', '--format', '{{.Name}}'], ['volume', 'ls', '-q'], ['image', 'ls', '--format', '{{.Repository}}']].flatMap((a) => raw(a).stdout.split('\n').filter((x) => x.includes(id)));
  check('nothing is left behind', !left.length && !exists(`/root/${id}-home`), left);
};
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => (cleanup(), process.exit(130)));

try {
  docker('volume', 'create', ...LABELS, VOL);
  docker('network', 'create', ...LABELS, N('front'));
  docker('run', '-d', '--name', N('registry'), ...LABELS, '-p', `127.0.0.1:${REG_PORT}:5000`, 'registry:2');
  docker('run', '-d', '--init', '--name', N('host'), ...LABELS, '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${P}:${P}`, 'alpine:3', 'sleep', '3600');
  const bin = docker('create', '--name', N('bin'), ...LABELS, `docker/compose-bin:v${COMPOSE}`, 'none');
  const tar = spawnSync('docker', ['cp', `${bin}:/docker-compose`, '-'], { maxBuffer: 3e8 }).stdout;
  docker('rm', bin);
  const cp = spawnSync('docker', ['exec', '-i', N('host'), 'sh', '-c', `mkdir -p ${P}/bin && tar -xf - -C ${P}/bin && chmod 755 ${P}/bin/docker-compose`], { input: tar });
  if (cp.status) throw new Error(String(cp.stderr));

  for (const a of ['web', 'db', 'base', 'home', 'sick']) app(a, 1);
  publish(PB, 'pb:dev', ['ENV PARITY=1']);
  put('web/docker-compose.yml', web());
  put('web/app.conf', 'ODD=a=b$c\nEMPTY=\nQUOTED="x y"\n');
  put('web/conf/x', 'conf');
  // The project's own values, under names Patchboard's image also sets.
  put('web/.env', `ZONE=America/Chicago\nPORT=4444\nDATA_DIR=${P}/data/web\n`);
  put('pb/docker-compose.yml', board('pb'));
  put('pb/.env', `PORT=5062\nDATA_DIR=${P}/data/pb\n`);
  put('pb2/docker-compose.yml', board('pb2', 5063));
  put('pb2/given.conf', `DATA_DIR=${P}/data/pb2\n`);
  put('vals/docker-compose.yml', vals);
  put('vals/given.conf', 'MODE=production\nURL=real\n');
  put('home/docker-compose.yml', homeStack);
  put('sick/docker-compose.yml', sick);
  for (const s of ['web', 'pb', 'sick']) hostUp(s);
  // These two take their values from a file named on the command line.
  for (const s of ['pb2', 'vals']) {
    const r = compose(s, '/root', '--env-file', 'given.conf', 'up', '-d');
    if (!r.ok) throw new Error(r.out);
  }
  hostUp('home', `${P}/people/nate`);
  const main = patchboard(5062);
  const second = patchboard(5063);
  await Promise.all([main.ready(), second.ready()]);
  console.log(`host Compose ${compose('web', '/root', 'version', '--short').out}, Patchboard's ${docker('exec', N('pb'), 'docker', 'compose', 'version', '--short')}, ${PB}`);

  // An update that never gets healthy takes two minutes to give up on, so it runs beside the rest.
  write(N('sick'), '/data/kept', 'kept');
  app('sick', 2);
  const sickShape = shape(N('sick'));
  const sickRun = second.update(N('sick')).catch((err) => ({ status: err.message }));

  const w = N('web');
  for (const f of ['/data', '/stuff', '/scratch']) write(w, `${f}/kept`, 'kept');
  const kept = () => ['/data', '/stuff', '/scratch'].every((f) => read(w, `${f}/kept`) === 'kept');
  const net = docker('network', 'inspect', '-f', '{{.Id}}', N('front'));

  section('Nothing new');
  const first = shape(w);
  let before = cid(w);
  let job = await main.update(w);
  check('Patchboard leaves the container alone', job.status === 'done' && cid(w) === before, brief(job));
  hostUpdate('web');
  check('so does the host', cid(w) === before);

  section('A new image');
  const newest = app('web', 2);
  check('it is on the registry only', imageOf(`${REG}/web:dev`) === first.Image && newest !== first.Image);
  const db = cid(N('db'));
  job = await main.update(w);
  const byPatchboard = shape(w);
  check('Patchboard updates it', job.status === 'done' && step(job, 'healthy')?.note === 'healthy', brief(job));
  check("it runs the registry's image", byPatchboard.Image === newest && imageOf(`${REG}/web:dev`) === newest && read(w, '/proc/self/environ').includes('REVISION=2'));
  const digest = (await ask(`http://localhost:${REG_PORT}/v2/${id}/web/manifests/dev`, { method: 'HEAD', headers: { accept: 'application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.index.v1+json' } })).headers.get('docker-content-digest');
  check('under the digest the registry gives', !!digest && docker('image', 'inspect', '-f', '{{.RepoDigests}}', `${REG}/web:dev`).includes(digest), digest);
  same('nothing else about it changed', first, byPatchboard, /^\.Image|REVISION/);
  check('its folder, named volume and anonymous volume kept their files', kept());
  check('the service it depends on was left alone', cid(N('db')) === db);
  app('web', 3);
  hostUpdate('web');
  same('the host route makes the same container', byPatchboard, shape(w), /^\.Image|REVISION/);
  check('and keeps the same files', kept());

  section('Taking turns');
  app('web', 4);
  job = await main.update(w);
  const mine = shape(w);
  before = cid(w);
  hostUpdate('web');
  const once = cid(w);
  same('the host after Patchboard: the same container, recreated or not', mine, shape(w));
  hostUpdate('web');
  check('and it settles: a second run on the host changes nothing', cid(w) === once);
  console.log(`     (recreated once, for its own Compose's fingerprint: ${once !== before ? 'yes' : 'no'})`);
  job = await main.update(w);
  check('Patchboard after the host changes nothing', job.status === 'done' && cid(w) === once, brief(job));
  check('files kept through every turn', kept());

  section('A failed pull');
  docker('stop', '-t', '1', N('registry'));
  before = cid(w);
  job = await main.update(w);
  check('says so and leaves the container running', job.status === 'failed' && step(job, 'pull')?.status === 'failed' && cid(w) === before && inspect(w).State.Running, brief(job));
  check('and offers no rollback', !!(await main.rollback(job.id)).refused);
  docker('start', N('registry'));
  for (let i = 0; i < 40 && !(await ask(`http://localhost:${REG_PORT}/v2/`).then((r) => r.ok, () => false)); i++) await wait(250);

  section('A rollback by hand');
  app('web', 5);
  const old = shape(w);
  job = await main.update(w);
  const back = await main.rollback(job.id);
  check('puts the previous image back', job.status === 'done' && back.status === 'done', `${brief(job)} / ${brief(back)}`);
  same('and nothing else changes', old, shape(w));
  check('with its files', kept());

  section("Another container on this one's network");
  put('web/docker-compose.yml', web({ side: true }));
  hostUpdate('web');
  app('web', 6);
  app('db', 2);
  before = cid(w);
  const had = imageOf(`${REG}/web:dev`);
  const onNet = interfaces(N('side'));
  job = await main.update(w);
  check('the update is refused, naming it', job.refused?.startsWith(`${N('joined')} and ${N('side')} use this container's network`), brief(job));
  check('nothing was pulled or recreated', cid(w) === before && imageOf(`${REG}/web:dev`) === had && inspect(w).State.Running);
  const online = () => [N('side'), N('joined')].every((n) => interfaces(n) === onNet);
  check('the others keep their network', onNet > 0 && online());
  // Pulled on the host and not yet recreated: that is what Update all picks up.
  compose('web', '/root', 'pull');
  const all = await main.updateAll([w, N('db')]);
  const said = (n) => all.find((x) => x.container === n);
  check('Update all skips it and updates the rest', said(w)?.status === 'skipped' && said(N('db'))?.status === 'done' && cid(w) === before && cid(N('db')) !== db, all);
  const advised = (job.refused ?? '').match(/docker compose [^,.]+/g) ?? [];
  const ran = advised.map((c) => compose('web', '/root', ...c.split(' ').slice(2)).ok);
  check('the commands in the refusal update it and leave all of them on the network', ran.length === 3 && ran.every(Boolean) && cid(w) !== before && online(), [advised, interfaces(N('side')), interfaces(N('joined'))]);
  put('web/docker-compose.yml', web());
  hostUp('web');
  docker('run', '-d', '--init', '--name', N('outsider'), ...LABELS, '--network', `container:${w}`, `${REG}/base:dev`);
  before = cid(w);
  app('web', 7);
  job = await main.update(w);
  check('one from outside the stack counts too', job.refused?.includes(`Then recreate ${N('outsider')}`) && cid(w) === before, brief(job));
  docker('rm', '-f', '-v', N('outsider'));

  section('A folder under ~');
  const h = N('home');
  write(h, '/data/kept', 'kept');
  app('home', 2);
  before = cid(h);
  job = await main.update(h);
  check('another home here than on the host: refused, showing both places', job.refused?.includes(`/root/${id}-home`) && job.refused.includes(`${P}/people/nate/${id}-home`), brief(job));
  check('the container was left alone, and no empty folder was made', cid(h) === before && !exists(`/root/${id}-home`));
  hostUp('home', '/root');
  write(h, '/data/kept', 'root');
  app('home', 3);
  job = await main.update(h);
  check("root's home on both: it goes ahead with its files", job.status === 'done' && read(h, '/data/kept') === 'root', brief(job));

  section('Values from outside the Compose file');
  const v = N('vals');
  const valsWere = shape(v);
  // 'home' has moved on since this one was made, so there is something to pull.
  app('home', 4);
  job = await main.update(v);
  check('a stack started with --env-file is updated', job.status === 'done' && read(v, '/proc/self/environ').includes('REVISION=4'), brief(job));
  same('and keeps the values from that file', valsWere, shape(v), /^\.Image|REVISION/);
  check('they are the ones from the file', docker('exec', v, 'printenv', 'MODE') === 'production');
  composeWith('vals', ['HOME=/root', 'MODE=typed'], 'up', '-d');
  check('started again with a value typed in a shell', docker('exec', v, 'printenv', 'MODE') === 'typed');
  app('home', 5);
  before = cid(v);
  job = await main.update(v);
  check('a value only the shell had: refused, naming it', job.refused?.includes('uses MODE') && !job.refused.includes('typed') && cid(v) === before, brief(job));
  put('vals/.env', 'MODE=typed\n');
  job = await main.update(v);
  check('put in the project, as the refusal says, it goes ahead with the value', job.status === 'done' && docker('exec', v, 'printenv', 'MODE') === 'typed' && cid(v) !== before, brief(job));
  const dockerConfig = (text) => raw(['exec', '-i', N('host'), 'sh', '-c', text ? 'mkdir -p /root/.docker && cat > /root/.docker/config.json' : 'rm /root/.docker/config.json'], text);
  dockerConfig('{"proxies":{"default":{"httpProxy":"http://proxy.invalid:3128"}}}');
  compose('vals', '/root', 'up', '-d', '--force-recreate');
  dockerConfig('');
  check("the host's Docker client added a proxy", docker('exec', v, 'printenv', 'HTTP_PROXY') === 'http://proxy.invalid:3128');
  before = cid(v);
  job = await main.update(v);
  check('refused, naming it, and left alone', job.refused?.includes('HTTP_PROXY') && !job.refused.includes('proxy.invalid') && cid(v) === before, brief(job));

  section('Patchboard updating itself');
  const p = N('pb');
  // A saved secret, so there is a key and something it opened.
  check('a made-up secret is saved in it first', await main.save('PARITY_TOKEN', 'made-up'));
  const opens = () => raw(['exec', p, 'node', '--input-type=module', '-e', "import{DatabaseSync as D}from'node:sqlite';const{openedBy}=await import('/app/server/vault.ts');const t=JSON.stringify(new D('/data/patchboard.db',{readOnly:true}).prepare('select * from kv').all());console.log(openedBy(/enc1:[^\"\\\\]+/.exec(t)[0]))"]).stdout.trim();
  const keyOf = () => raw(['exec', p, 'sha256sum', '/data/secret.key']).stdout.trim();
  const rows = () => Number(raw(['exec', p, 'node', '-e', "const{DatabaseSync:D}=require('node:sqlite');console.log(new D('/data/patchboard.db',{readOnly:true}).prepare('select count(*) n from audit').get().n)"]).stdout.trim());
  const pbShape = shape(p);
  const [key, audit] = [keyOf(), rows()];
  before = cid(p);
  publish(PB, 'pb:dev', ['ENV PARITY=2']);
  job = await main.update(p);
  for (let i = 0; i < 120 && [before, ''].includes(cid(p)); i++) await wait(500);
  await main.ready();
  check('it comes back on the new image', cid(p) !== before && docker('exec', p, 'printenv', 'PARITY') === '2', brief(job));
  const pbNow = shape(p);
  same("on the project's own DATA_DIR and PORT, with nothing else changed", pbShape, pbNow, /^\.Image|PARITY/);
  check('with the same key, its history, and a secret that still opens', !!key && keyOf() === key && audit > 0 && rows() >= audit && opens() === 'current', [!!key, keyOf() === key, audit, rows(), opens()]);
  hostUpdate('pb');
  await main.ready();
  same('the host route makes the same container', pbNow, shape(p));

  section("With the host's own Compose in Patchboard (COMPOSE_BINARY)");
  put('pb/docker-compose.yml', board('pb', 0, `, COMPOSE_BINARY: ${P}/bin/docker-compose`));
  hostUp('pb');
  await main.ready();
  hostUpdate('web');
  app('web', 8);
  job = await main.update(w);
  before = cid(w);
  hostUpdate('web');
  check('taking turns recreates nothing', job.status === 'done' && cid(w) === before, brief(job));
  check('files kept to the end', kept());

  section('An update that never gets healthy');
  job = await sickRun;
  check('it is reported as failed', job.status === 'failed' && step(job, 'healthy')?.status === 'failed', brief(job));
  for (let i = 0; i < 60 && inspect(N('sick')).State.Health?.Status !== 'healthy'; i++) await wait(500);
  same('Patchboard put the previous image back, and nothing else changed', sickShape, shape(N('sick')));
  check('healthy, with its files', inspect(N('sick')).State.Health.Status === 'healthy' && read(N('sick'), '/data/kept') === 'kept');

  section('Patchboard updating itself, started with --env-file');
  const p2 = N('pb2');
  const pb2Shape = shape(p2);
  before = cid(p2);
  job = await second.update(p2);
  for (let i = 0; i < 120 && [before, ''].includes(cid(p2)); i++) await wait(500);
  await second.ready();
  check('it comes back on the new image', cid(p2) !== before && docker('exec', p2, 'printenv', 'PARITY') === '2', brief(job));
  same('on the same data, with nothing else changed', pb2Shape, shape(p2), /^\.Image|PARITY/);
  check('the shared network was never recreated', docker('network', 'inspect', '-f', '{{.Id}}', N('front')) === net);
} catch (err) {
  failed++;
  console.log(`FAIL stopped early: ${err.stack}`);
  for (const n of ['pb', 'pb2']) console.log(`${n}: ${raw(['inspect', '-f', '{{.State.Status}} restarts={{.RestartCount}}', N(n)]).stdout.trim()}\n${raw(['logs', '--tail', '8', N(n)]).stderr}`);
}
cleanup();

console.log(`\n${failed ? `${failed} failed` : 'All passed'} in ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(failed ? 1 : 0);
