// A container's status is Docker's own English. In another language the page
// says it in that language, the number and the unit with it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The page's language is read as the look loads, so it is in place first.
const kept = new Map([['pb-appearance', JSON.stringify({ lang: 'de', locale: 'de-DE' })]]);
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
const { containerDid, tidyDuration, shortStatus } = await import('../../web/lib/services.ts');
const { loadLang, t } = await import('../../web/lib/i18n.ts');
const { dec } = await import('../../web/lib/format.ts');
const { hashrate } = await import('../../shared/reading.ts');

const real = globalThis.fetch;
before(async () => {
  globalThis.fetch = (async (url: string) => new Response(readFileSync(fileURLToPath(url)))) as unknown as typeof fetch;
  await loadLang();
  globalThis.fetch = real;
});

test("Docker's status in the reader's language", () => {
  assert.equal(shortStatus({ name: 'a', state: 'running', status: 'Up 6 days (healthy)' } as Parameters<typeof shortStatus>[0]), '6 Tage');
  assert.equal(tidyDuration('About an hour'), '1 Stunde');
  assert.equal(tidyDuration('Exited (0) 2 hours ago'), 'Angehalten vor 2 Stunden');
  assert.equal(tidyDuration('Exited (137) 1 day ago'), 'Angehalten, Exit-Code 137, vor 1 Tag');
  assert.equal(tidyDuration('Up 3 days (unhealthy)'), '3 Tage in Betrieb');
  assert.equal(tidyDuration('Created'), 'Erstellt');
  // A word Patchboard has no translation for stays as Docker wrote it.
  assert.equal(tidyDuration('Dead'), 'Dead');
});

test('What a container did by itself is not what a person did to it', () => {
  assert.equal(containerDid('stopped'), 'wurde angehalten');
  assert.equal(containerDid('updated'), 'wurde aktualisiert');
  assert.equal(containerDid('stopped by hand'), t('stopped by hand'));
});

test("Decimals follow the reader's region, and a percent sign stays with its number", () => {
  assert.equal(hashrate(1190, dec), '1,19 TH/s');
  assert.equal(hashrate(1190), '1.19 TH/s');
  assert.equal(t('{n} % voll', { n: 64 }), '64\u00a0% voll');
});
