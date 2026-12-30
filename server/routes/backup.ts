// The whole setup as one file: export, preview and restore. Also the keys
// pasted in the UI, which a setup file refers to by name and never contains.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { exportSetup, setupFileName, readSetup, previewSetup, applySetup } from '../restore.ts';
import { iconDir } from '../icon-store.ts';
import { stringify as stringifyYaml } from 'yaml';
import { config } from '../config.ts';
import { getSecret, listSecrets, SECRET_NAME, setSecret, deleteSecret } from '../secrets.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setCatalogOrder } from '../catalog.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import { Readable } from 'node:stream';
import type { Context } from 'hono';
import { PASSPHRASE_MAX, PASSPHRASE_MIN } from '../../shared/backup.ts';
import { alone, backupInfo, commitPrevious, commitRestore, dropPrevious, dropUpload, makeBackup, openBackup, receiveBackup } from '../backup.ts';
import { BackupError } from '../backup-file.ts';
import { checkPassword } from '../security.ts';

export function registerBackup(app: Hono, { hub, restart }: RouteDeps): void {
  fullBackup(app, restart ?? (() => {}));

  // The whole setup as one file, JSON or YAML (?format=yaml). Import takes either.
  app.get('/api/setup', (c) => {
    const yaml = c.req.query('format') === 'yaml';
    const body = exportSetup();
    const name = setupFileName(new Date());
    if (yaml)
      return c.body(`# Patchboard setup file: boards, apps, page settings, notes and alert thresholds.\n# Not a full backup: connections, saved secrets and uploaded icons aren't in it (docs/BACKUP.md).\n# Restore it in Settings, Connections, Backup.\n${stringifyYaml(body, { lineWidth: 0 })}`, 200, {
        'Content-Type': 'application/yaml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}.yaml"`,
      });
    return c.body(JSON.stringify(body, null, 2), 200, {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${name}.json"`,
    });
  });

  // What a restore would do, from the same reading and checks as the restore itself. Changes nothing.
  app.post('/api/setup/preview', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const checked = readSetup(await c.req.text(), { demo: config.demo });
    if ('error' in checked) return c.json({ error: checked.error }, checked.status);
    return c.json(previewSetup(checked.plan, { secret: (n) => getSecret(n) !== undefined, icon: (f) => existsSync(join(iconDir, f)) }));
  });

  app.put('/api/setup', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const checked = readSetup(await c.req.text(), { demo: config.demo });
    if ('error' in checked) return c.json({ error: checked.error }, checked.status);
    const { plan } = checked;
    try {
      applySetup(plan, undefined, who(c));
    } catch (err) {
      console.error('patchboard: setup restore failed, nothing changed:', (err as Error).message);
      return c.json({ error: "Patchboard couldn't save that setup, so it kept the one it had. Try again." }, 500);
    }
    // Written: now tell every device.
    setCatalogOrder(plan.apps);
    hub.emitBoards('*');
    hub.emitCatalog();
    hub.emitPages(plan.pages);
    if (plan.menu) hub.emitMenu(plan.menu);
    hub.emitBrand(plan.brand);
    if (plan.thresholds) hub.refreshAlerts();
    recordAudit(who(c), 'setup.import', 'setup');
    return c.json({ ok: true });
  });

  // Keys pasted in the UI. Names and dates go out; values never do.
  app.get('/api/secrets', (c) => c.json(listSecrets()));

  app.put('/api/secrets/:name', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const name = c.req.param('name');
    if (!SECRET_NAME.test(name)) return c.json({ error: 'Names use A to Z, 0 to 9 and _' }, 400);
    const body = (await c.req.json().catch(() => null)) as { value?: unknown } | null;
    const value = typeof body?.value === 'string' ? body.value.trim() : '';
    if (!value || value.length > 4000) return c.json({ error: 'Paste the key' }, 400);
    setSecret(name, value);
    recordAudit(who(c), 'secret.set', name);
    return c.json({ ok: true });
  });

  app.delete('/api/secrets/:name', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const name = c.req.param('name');
    if (!deleteSecret(name)) return c.json({ error: 'No such key' }, 404);
    recordAudit(who(c), 'secret.delete', name);
    return c.json({ ok: true });
  });
}

/** A Patchboard backup by its day and time, in the server's time zone. */
const backupName = () => `${setupFileName(new Date()).replace('-setup-', '-backup-')}.patchboard`;

/**
 * The full backup, secret key and all. An administrator's alone: a household
 * device and an API key are refused before they get here, and making one is
 * refused while sign-in is off, when anybody on the network could ask. The
 * passphrase and the password arrive in the body and are never logged.
 */
function fullBackup(app: Hono, restart: () => void): void {
  const read = async (c: Context) => ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

  /** The current password again, counted like a sign-in, so a browser left open isn't enough. */
  const passwordRefused = async (c: Context, current: unknown): Promise<Response | null> => {
    if (config.auth.mode !== 'password') return null;
    const r = await checkPassword(c, text(current, 500));
    return r.ok ? null : c.json({ error: r.status === 429 ? r.error : 'The current password is wrong.', field: 'current' }, r.status === 429 ? 429 : 403);
  };

  const change = (what: string, run: (c: Context) => Promise<Response>) => async (c: Context) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ error: "Demo mode doesn't make or restore backups." }, 400);
    try {
      return await run(c);
    } catch (e) {
      if (e instanceof BackupError) return c.json({ error: e.message, ...(e.status === 403 ? { field: 'passphrase' } : {}) }, e.status);
      console.error(`patchboard: ${what} failed:`, (e as NodeJS.ErrnoException).code ?? (e as Error).name);
      return c.json({ error: `${what} didn't work, so nothing has changed. The server log has the reason.` }, 500);
    }
  };

  /** The plan is on disk and the next start follows it: a note that can't be written doesn't make it a failure. */
  const note = (c: Context, action: string, detail?: string) => {
    try {
      recordAudit(who(c), action, 'patchboard', detail);
    } catch (e) {
      console.error(`patchboard: ${action} couldn't be noted in Activity:`, (e as NodeJS.ErrnoException).code ?? (e as Error).name);
    }
  };

  app.get('/api/backup', (c) => c.json(backupInfo()));

  app.post(
    '/api/backup',
    change('The backup', async (c) => {
      if (config.auth.mode === 'none') return c.json({ error: 'Turn sign-in on first. A backup holds every key Patchboard has, and with sign-in off anyone on your network could take one.' }, 403);
      const body = await read(c);
      const passphrase = typeof body.passphrase === 'string' ? body.passphrase : '';
      if (passphrase.length < PASSPHRASE_MIN || passphrase.length > PASSPHRASE_MAX) return c.json({ error: `Use a passphrase of ${PASSPHRASE_MIN} characters or more.`, field: 'passphrase' }, 400);
      const refused = await passwordRefused(c, body.current);
      if (refused) return refused;
      const file = await makeBackup(passphrase);
      recordAudit(who(c), 'backup.made', 'patchboard');
      return c.body(Readable.toWeb(file) as ReadableStream, 200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${backupName()}"`,
        'Cache-Control': 'no-store',
      });
    }),
  );

  // The file as it is. Its first lines say whether it is a backup, and from which version.
  app.post(
    '/api/backup/upload',
    change('Reading the backup', async (c) => {
      if (!c.req.raw.body) return c.json({ error: 'Choose a backup file first.' }, 400);
      const length = c.req.header('transfer-encoding') ? undefined : Number(c.req.header('content-length') ?? Number.NaN);
      return c.json(await alone(() => receiveBackup(Readable.fromWeb(c.req.raw.body as import('node:stream/web').ReadableStream), Number.isSafeInteger(length) ? length : undefined)));
    }),
  );

  app.delete('/api/backup/upload', change('Leaving the backup', async (c) => (await alone(dropUpload), c.json({ ok: true }))));

  // Everything is unpacked and checked, and what it would bring is said. Nothing has changed after it.
  app.post(
    '/api/backup/open',
    change('Checking the backup', async (c) => {
      const body = await read(c);
      return c.json(await alone(() => openBackup(text(body.id, 60), text(body.passphrase, PASSPHRASE_MAX))));
    }),
  );

  // Puts a checked backup in place: the move is made on the way up again (server/swap.ts).
  app.post(
    '/api/backup/restore',
    change('Restoring the backup', async (c) => {
      const body = await read(c);
      const refused = await passwordRefused(c, body.current);
      if (refused) return refused;
      const plan = await alone(() => commitRestore(text(body.id, 60), who(c)));
      note(c, 'backup.restoring', plan.made);
      restart();
      return c.json({ ok: true });
    }),
  );

  // Back to what was here before the last restore.
  app.post(
    '/api/backup/previous',
    change('Putting it back', async (c) => {
      const body = await read(c);
      const refused = await passwordRefused(c, body.current);
      if (refused) return refused;
      await alone(() => commitPrevious(text(body.id, 60), who(c)));
      note(c, 'backup.putting-back');
      restart();
      return c.json({ ok: true });
    }),
  );

  app.delete(
    '/api/backup/previous/:id',
    change('Deleting it', async (c) => {
      if (!(await alone(() => dropPrevious(c.req.param('id') ?? '')))) return c.json({ error: "It's gone already." }, 404);
      recordAudit(who(c), 'backup.previous-deleted', 'patchboard');
      return c.json({ ok: true });
    }),
  );
}
