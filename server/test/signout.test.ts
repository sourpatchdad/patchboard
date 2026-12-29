import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

test('every way to sign out goes through the one that also clears what this browser kept', () => {
  const web = join(import.meta.dirname, '..', '..', 'web');
  const direct = files(web).filter((f) => readFileSync(f, 'utf8').includes('/api/logout')).map((f) => f.slice(web.length + 1).replaceAll('\\', '/'));
  assert.deepEqual(direct, ['lib/signout.ts']);
  assert.match(readFileSync(join(web, 'lib', 'signout.ts'), 'utf8'), /dropDrafts\(\)/);
});
