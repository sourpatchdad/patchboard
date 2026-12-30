import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// React counts a component's hooks. One that comes after an early return is
// missing from the first pass and there on the next, and the page breaks.

/** Hooks at a component's own level that follow a return at that level. */
function late(source: string): string[] {
  const out: string[] = [];
  let left = false;
  for (const [i, line] of source.split('\n').entries()) {
    if (/^(export )?(default )?(async )?function \w|^(export )?const \w+ = /.test(line)) left = false;
    else if (left && /^ {2}\S.*\buse[A-Z]\w*(<[^>]*>)?\(/.test(line)) out.push(`${i + 1}: ${line.trim().slice(0, 80)}`);
    if (/^ {2}(if \(.*\) )?return\b/.test(line)) left = true;
  }
  return out;
}

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

test('no hook comes after an early return', () => {
  assert.deepEqual(late("function A() {\n  const a = useNow();\n  if (!a) return null;\n  const [b] = useState('');\n  return b;\n}"), ["4: const [b] = useState('');"]);
  assert.deepEqual(files('web').flatMap((f) => late(readFileSync(f, 'utf8')).map((l) => `${f}:${l}`)), []);
});
