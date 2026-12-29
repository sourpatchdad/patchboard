import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { registerHooks } from 'node:module';

// The rule alone: the page's own cleaning needs a browser.
registerHooks({ resolve: (spec, ctx, next) => (spec.endsWith('/purify.ts') ? { url: 'data:text/javascript,export const purify = { sanitize: (s) => s }', shortCircuit: true } : next(spec, ctx)) });
const { appNotes, isRead, ownNotes } = await import('../../web/lib/release-notes.ts');

test('versions, image tags, tickers and words in release notes read as text', () => {
  for (const c of ['latest', '1', '1.35.0', '1.36.0-rc.1', '1.35.0-slim', 'v2', 'edge', 'edge-', 'dev-', 'main', 'XNO', 'BTC', 'noticed']) assert.ok(isRead(c, true), c);
});

test('commands, flags, settings, files and paths stay in monospace', () => {
  for (const c of ['docker compose up -d', 'npm run test:settings', '--env-file', '--pinned', 'PATCHBOARD_SECRET_KEY', 'READ_ONLY=1', 'AUTH=forward', 'secret.key', '~', '/fail', '.torrent', 'group:', 'sourpatchdad/patchboard', 'ghcr.io/sourpatchdad/patchboard:1.36.0-rc.3']) assert.ok(!isRead(c, true), c);
});

test("a setting whose name is one word isn't taken for a ticker", () => {
  const config = readFileSync(new URL('../config.ts', import.meta.url), 'utf8');
  const names = new Set([...config.matchAll(/(?:str\('|\benv\.)([A-Z]+)(?![A-Z0-9_])/g)].map((m) => m[1]));
  assert.ok(names.has('AUTH') && names.has('PORT'));
  for (const n of [...names, 'TZ']) assert.ok(!isRead(n, true), n);
});

test("another project's lone words stay as they were written", () => {
  assert.ok(!isRead('DEBUG', false) && !isRead('retry', false) && isRead('2.4.1', false));
});

test('both kinds stay code marks, and nothing in one becomes markup', () => {
  assert.equal(ownNotes('Tag `latest`, then `docker pull <image>`').trim(), '<p>Tag <code class="as-text">latest</code>, then <code>docker pull &lt;image&gt;</code></p>');
  assert.match(ownNotes('## Before you update'), /^<h3>/);
  assert.match(appNotes('## Fixed'), /^<h2>/);
});
