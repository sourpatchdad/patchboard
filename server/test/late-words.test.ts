import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseSync } from 'vite';

type Node = Record<string, unknown> & { type: string };
const isNode = (x: unknown): x is Node => !!x && typeof x === 'object' && typeof (x as Node).type === 'string';

/** Calls to the words made while a file loads, before this device's language has: they would stay English. */
function early(name: string, code: string): string[] {
  const { program, errors } = parseSync(name, code);
  assert.deepEqual(errors, [], name);
  const names = new Set<string>();
  const found: string[] = [];
  const walk = (n: Node): void => {
    if (n.type === 'ImportDeclaration') {
      if (!/(^|\/)i18n\.ts$/.test((n.source as { value: string }).value)) return;
      for (const s of n.specifiers as { imported?: { name: string }; local: { name: string } }[]) if (['t', 'tn', 'tx', 'tc', 'lang'].includes(s.imported?.name ?? '')) names.add(s.local.name);
      return;
    }
    // What a function or a component holds runs later.
    if (/Function/.test(n.type) || (n.type === 'PropertyDefinition' && !n.static)) return;
    const callee = n.callee as { type: string; name: string } | undefined;
    if (n.type === 'CallExpression' && callee?.type === 'Identifier' && names.has(callee.name)) found.push(`${name}:${code.slice(0, n.start as number).split('\n').length}`);
    for (const v of Object.values(n)) for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) walk(x);
  };
  walk(program as unknown as Node);
  return found;
}

test('nothing asks for its words before the language has loaded', () => {
  assert.deepEqual(early('a.ts', "import { t as tr } from './i18n.ts';\nconst A = [{ b: tr('Now') }];\nconst B = () => tr('Now');\n"), ['a.ts:2']);
  const files = readdirSync('web', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
  assert(files.length > 100);
  assert.deepEqual(files.flatMap((f) => early(f, readFileSync(join('web', f), 'utf8'))), []);
});
