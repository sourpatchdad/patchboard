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

export function registerBackup(app: Hono, { hub }: RouteDeps): void {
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
