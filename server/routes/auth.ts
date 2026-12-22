// Signing in and out, the sign-in settings and allowed addresses, API keys
// for /api/v1, the security summary and the activity log.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import * as oidc from '../oidc.ts';
import { listKeys, createKey, revokeKey } from '../apikeys.ts';
import { recordAudit, listAudit } from '../db.ts';
import { who } from './util.ts';
import { config, authLocked, envHas } from '../config.ts';
import { currentUser, login, startSession, checkPassword, endAllSessions, hashPassword, logout } from '../security.ts';
import { householdOf } from '../household.ts';
import { currentPosture } from '../posture.ts';
import { saveValues } from '../setup.ts';
import { randomBytes } from 'node:crypto';

export function registerAuth(app: Hono, { hub }: RouteDeps): void {
  app.get('/api/keys', (c) => c.json({ keys: listKeys() }));
  app.post('/api/keys', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const r = createKey(((await c.req.json().catch(() => ({}))) as { name?: unknown }).name);
    if ('error' in r) return c.json({ error: r.error }, 400);
    recordAudit(who(c), 'api-key.add', r.info.name);
    return c.json(r);
  });
  app.delete('/api/keys/:id', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const gone = revokeKey(c.req.param('id'));
    if (!gone) return c.json({ error: 'No such key' }, 404);
    recordAudit(who(c), 'api-key.revoke', gone.name);
    return c.json({ ok: true });
  });

  // Who's here, how sign-in works, and whether changes are allowed.
  app.get('/api/session', (c) => c.json({ auth: config.auth.mode, user: currentUser(c), readOnly: config.readOnly, household: householdOf(c)?.name, provider: config.auth.mode === 'oidc' ? config.auth.oidc.name : undefined }));

  // OIDC: send the browser to the provider, then take it back.
  const oidcRedirect = (c: Parameters<typeof currentUser>[0]) => {
    if (config.auth.oidc.redirectUrl) return config.auth.oidc.redirectUrl;
    const u = new URL(c.req.url);
    const proto = c.req.header('x-forwarded-proto') ?? u.protocol.replace(':', '');
    return `${proto}://${c.req.header('host') ?? u.host}/api/oidc/callback`;
  };

  app.get('/api/oidc/login', async (c) => {
    if (config.auth.mode !== 'oidc') return c.json({ error: 'OIDC sign-in is not enabled' }, 400);
    try {
      return c.redirect(await oidc.start(config.auth.oidc, oidcRedirect(c)));
    } catch (e) {
      return c.redirect(`/?signin_error=${encodeURIComponent((e as Error).message)}`);
    }
  });

  app.get('/api/oidc/callback', async (c) => {
    if (config.auth.mode !== 'oidc') return c.json({ error: 'OIDC sign-in is not enabled' }, 400);
    const err = c.req.query('error_description') ?? c.req.query('error');
    if (err) return c.redirect(`/?signin_error=${encodeURIComponent(err.slice(0, 200))}`);
    try {
      const { user } = await oidc.finish(config.auth.oidc, c.req.query('code') ?? '', c.req.query('state') ?? '');
      startSession(c, user);
      return c.redirect('/');
    } catch (e) {
      recordAudit('?', 'auth.failed', 'oidc', (e as Error).message.slice(0, 200));
      return c.redirect(`/?signin_error=${encodeURIComponent((e as Error).message)}`);
    }
  });

  app.post('/api/login', async (c) => {
    if (config.auth.mode !== 'password') return c.json({ error: 'Password sign-in is not enabled' }, 400);
    const body = await c.req.json<{ password?: string }>().catch(() => ({ password: undefined }));
    const r = await login(c, typeof body.password === 'string' ? body.password.slice(0, 500) : '');
    return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, r.status);
  });

  // Sign-in from Settings: off, or one password. A reverse proxy or OIDC stays
  // in the environment, where a mistake can't lock anyone out of the fix.
  app.get('/api/auth/settings', (c) =>
    c.json({
      mode: config.auth.mode,
      locked: authLocked(),
      hookToken: config.auth.mode === 'none' ? undefined : (config.auth.hookToken ?? null),
      hosts: config.allowedHosts,
      hostsLocked: envHas('ALLOWED_HOSTS'),
    }),
  );

  // Settings, Security: how this server is set up (server/posture.ts). Names, never values.
  app.get('/api/security', (c) => c.json(currentPosture(!!hub.snapshot().sources.docker?.ok)));

  // Other names Patchboard answers to, like the domain a reverse proxy serves.
  app.put('/api/auth/hosts', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (envHas('ALLOWED_HOSTS')) return c.json({ error: 'Set in the environment (ALLOWED_HOSTS). Change it there.' }, 409);
    if (config.demo) return c.json({ error: "Demo mode doesn't change this." }, 400);
    const body = (await c.req.json().catch(() => null)) as { hosts?: unknown } | null;
    const hosts = (typeof body?.hosts === 'string' ? body.hosts : '').split(/[\s,]+/).map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[:/].*$/, '')).filter(Boolean);
    const bad = hosts.find((h) => !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) || h.length > 253);
    if (bad) return c.json({ error: `${bad} isn't a host name.` }, 400);
    if (hosts.length > 20) return c.json({ error: 'Twenty names at most.' }, 400);
    saveValues({ ALLOWED_HOSTS: hosts.length ? [...new Set(hosts)].join(',') : null });
    recordAudit(who(c), 'auth.hosts', 'sign-in', hosts.join(', ') || 'none');
    return c.json({ hosts: config.allowedHosts });
  });

  app.put('/api/auth/settings', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (authLocked()) return c.json({ error: 'Sign-in is set in the environment. Change it there.' }, 409);
    if (config.demo) return c.json({ error: "Demo mode doesn't change sign-in." }, 400);
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown; password?: unknown; current?: unknown } | null;
    const password = typeof body?.password === 'string' ? body.password : '';
    const current = typeof body?.current === 'string' ? body.current.slice(0, 500) : '';
    const was = config.auth.mode;
    // Counted like a sign-in: a stolen session can't guess the password here either.
    if (was === 'password') {
      const r = await checkPassword(c, current);
      if (!r.ok) return c.json({ error: r.status === 429 ? r.error : 'The current password is wrong.' }, r.status === 429 ? 429 : 403);
    }
    if (body?.mode === 'none') {
      saveValues({ AUTH: null, PATCHBOARD_PASSWORD_HASH: null });
      endAllSessions();
      recordAudit(who(c), 'auth.off', 'sign-in');
      return c.json({ mode: 'none' });
    }
    if (body?.mode !== 'password') return c.json({ error: 'Choose no sign-in or a password.' }, 400);
    if (password.length < 8 || password.length > 200) return c.json({ error: 'Use at least 8 characters.' }, 400);
    saveValues({ AUTH: 'password', PATCHBOARD_PASSWORD_HASH: hashPassword(password), HOOK_TOKEN: config.auth.hookToken ?? randomBytes(24).toString('base64url') });
    // A new password signs everyone else out; whoever set it stays in.
    endAllSessions();
    startSession(c, 'admin');
    recordAudit(who(c), was === 'password' ? 'auth.password-changed' : 'auth.on', 'sign-in');
    return c.json({ mode: 'password' });
  });

  app.post('/api/logout', (c) => {
    logout(c);
    return c.json({ ok: true });
  });

  app.get('/api/audit', (c) => c.json(listAudit(200)));
}
