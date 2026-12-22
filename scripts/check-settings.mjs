// Settings in a real browser, against an isolated demo database.
//
// Navigation: a link that opens a notification setup or the Homepage import
// does so once. Another tab or part can then be chosen and stays, an old
// #catalog link lands once, and Back leaves Settings instead of bouncing
// back to the link.
//
// Failed loads: each section that loads its own data (the weekly summary,
// thresholds, activity, saved secrets, API keys, Trakt and the catalog)
// says it can't reach Patchboard when its request fails, is cut off, or
// comes back as a proxy's page, instead of going blank or throwing, and
// Try again fills it in once Patchboard answers. A refusal with a reason
// shows the reason, and a failed save keeps the list. A proxy's 401 on the
// first load asks to sign in again.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const dir = mkdtempSync(join(tmpdir(), 'pb-settings-check-'));
const PORT = 3293;
const base = `http://localhost:${PORT}`;
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { env: { ...process.env, DEMO: '1', DATA_DIR: dir, PORT: String(PORT) }, stdio: 'ignore' });

let failed = 0;
let passed = 0;
function check(what, ok, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${what}${detail ? `: ${detail}` : ''}`);
  }
}

const params = (page) => new URL(page.url()).searchParams;
/** Wait until the address says what it should, then report whether it did. */
const settles = (page, test) => page.waitForURL((u) => test(new URL(u)), { timeout: 8000 }).then(() => true, () => false);
const CANT = "Can't reach Patchboard.";

let browser;
try {
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`${base}/api/session`).then((r) => r.ok, () => false);
    if (up) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  const fresh = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, errors };
  };

  // ---- Navigation
  {
    const { context, page, errors } = await fresh();
    await page.goto(`${base}/`);
    await page.goto(`${base}/settings?tab=connections&setup=ntfy`);
    check('a notification link lands on Alerts', await settles(page, (u) => u.searchParams.get('tab') === 'alerts'), page.url());
    await page.getByRole('tab', { name: 'Connections', exact: true }).click();
    check('Connections can be chosen after that, and stays', await settles(page, (u) => u.searchParams.get('tab') === 'connections' && !u.searchParams.get('setup')), page.url());
    await page.waitForTimeout(500);
    check('and is still chosen a moment later', params(page).get('tab') === 'connections', page.url());
    await page.goBack();
    check('Back returns to Alerts', await settles(page, (u) => u.searchParams.get('tab') === 'alerts'), page.url());
    await page.goBack();
    check('Back again leaves Settings', await settles(page, (u) => u.pathname === '/'), page.url());

    await page.goto(`${base}/settings?tab=connections&part=apps&import=homepage`);
    check('the import sheet opens', await page.locator('[role=dialog], dialog[open]').first().waitFor({ timeout: 8000 }).then(() => true, () => false));
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Backup', exact: true }).click();
    check('from the Homepage import, another part can be chosen and stays', await settles(page, (u) => u.searchParams.get('part') === 'backup' && !u.searchParams.get('import')), page.url());
    await page.getByRole('tab', { name: 'Look', exact: true }).click();
    check('and another tab', await settles(page, (u) => (u.searchParams.get('tab') ?? 'look') === 'look'), page.url());

    await page.goto(`${base}/`);
    await page.goto(`${base}/settings#catalog`);
    check('an old #catalog link opens Connections, Apps', await settles(page, (u) => u.searchParams.get('tab') === 'connections' && u.searchParams.get('part') === 'apps'), page.url());
    await page.getByRole('tab', { name: 'Alerts', exact: true }).click();
    check('then another tab can be chosen and stays', await settles(page, (u) => u.searchParams.get('tab') === 'alerts'), page.url());
    await page.waitForTimeout(500);
    check('without #catalog bringing Apps back', params(page).get('tab') === 'alerts', page.url());
    await page.goBack();
    check('Back from there returns to Apps', await settles(page, (u) => u.searchParams.get('part') === 'apps'), page.url());
    await page.goBack();
    check('and Back again leaves Settings', await settles(page, (u) => u.pathname === '/'), page.url());

    await page.goto(`${base}/settings?import=homepage`);
    check('the import link alone opens Connections, Apps', await settles(page, (u) => u.searchParams.get('tab') === 'connections' && u.searchParams.get('part') === 'apps'), page.url());
    check('no page errors while navigating', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ---- Failed loads
  const SECTIONS = [
    { api: '/api/digest', url: '/settings?tab=alerts', name: 'the weekly summary' },
    { api: '/api/setup/thresholds', url: '/settings?tab=alerts', name: 'thresholds' },
    { api: '/api/audit', url: '/settings?tab=activity', name: 'activity' },
    { api: '/api/secrets', url: '/settings?tab=connections&part=access', name: 'saved secrets' },
    { api: '/api/keys', url: '/settings?tab=connections&part=access', name: 'API keys' },
    { api: '/api/trakt', url: '/settings?tab=connections', name: 'Trakt' },
    { api: '/api/catalog/audit', url: '/settings?tab=connections&part=apps', name: 'the catalog' },
  ];
  const FAILURES = {
    'a server error': (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Something went wrong in Patchboard. The server log has the details."}' }),
    'a dropped request': (r) => r.abort(),
    "a proxy's page": (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Sign in to your proxy</html>' }),
  };
  for (const [how, answer] of Object.entries(FAILURES)) {
    for (const s of SECTIONS) {
      const { context, page, errors } = await fresh();
      await page.route(`**${s.api}`, answer);
      await page.goto(`${base}${s.url}`);
      const shown = await page.locator('.crit-text', { hasText: CANT }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
      check(`${s.name}, after ${how}, says it can't reach Patchboard`, shown);
      if (how === 'a dropped request') {
        // Patchboard answers again: Try again fills the section without a reload.
        await page.unroute(`**${s.api}`);
        const line = page.locator('.load-failed').first();
        await line.getByRole('button', { name: 'Try again' }).click();
        const gone = await line.waitFor({ state: 'detached', timeout: 8000 }).then(() => true, () => false);
        check(`${s.name}, Try again fills it in once Patchboard answers`, gone);
      }
      check(`${s.name}, after ${how}, throws nothing`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
  }

  {
    // A proxy in front of Patchboard whose own sign-in has ended answers 401 with its own page.
    const { context, page } = await fresh();
    await page.route('**/api/snapshot', (r) => r.fulfill({ status: 401, contentType: 'text/html', body: '<html>Sign in</html>' }));
    await page.goto(`${base}/`);
    const fatal = page.locator('.fatal[role="alert"]');
    check("a proxy's 401 asks to sign in again", await fatal.getByRole('heading', { name: 'Sign in again' }).waitFor({ timeout: 8000 }).then(() => true, () => false));
    check('and offers Reload now', await fatal.getByRole('button', { name: 'Reload now' }).isVisible());
    await context.close();
  }

  {
    const { context, page } = await fresh();
    await page.route('**/api/keys', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"A household device can\'t see this."}' }));
    await page.goto(`${base}/settings?tab=connections&part=access`);
    check('a refusal shows its own reason', await page.locator('.crit-text', { hasText: "A household device can't see this." }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
    await context.close();
  }

  {
    const { context, page } = await fresh();
    await page.goto(`${base}/settings?tab=connections&part=access`);
    await page.locator('text=Saved secrets').first().waitFor();
    await page.route('**/api/secrets/**', (r) => r.abort());
    const before = await page.locator('.keys li').count();
    await page.getByLabel('Key name', { exact: true }).fill('SYNTHETIC');
    await page.getByLabel('Key', { exact: true }).fill('synthetic-value');
    await page.getByRole('button', { name: 'Save key' }).click();
    check('a failed save says so', await page.locator('.crit-text', { hasText: CANT }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
    check('and keeps the list it showed', (await page.locator('.keys li').count()) === before);
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}
if (failed) {
  console.error(`${failed} of ${failed + passed} Settings checks failed.`);
  process.exit(1);
}
console.log(`Settings holds up: ${passed} checks of navigation, failed loads in seven sections three ways, a refusal and a failed save.`);
