import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// A database of its own, so the notes written here are this test's.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pb-notes-'));
const { saveBoardNote } = await import('../board-notes.ts');

test("two devices tick different boxes at once: the second save doesn't write over the first", () => {
  const start = saveBoardNote('home.list', '- [ ] Milk\n- [ ] Eggs', 0);
  assert.ok('note' in start, 'a new note saves against 0');
  const base = start.note.at;
  // Both opened the same copy. The kitchen ticks Milk first.
  const kitchen = saveBoardNote('home.list', '- [x] Milk\n- [ ] Eggs', base);
  assert.ok('note' in kitchen);
  // The phone ticks Eggs from the old copy: refused, with the kitchen's copy.
  const phone = saveBoardNote('home.list', '- [ ] Milk\n- [x] Eggs', base);
  assert.ok('conflict' in phone);
  assert.equal(phone.conflict.text, '- [x] Milk\n- [ ] Eggs');
  // The phone ticks Eggs again on that copy, the way the widget does: both stay ticked.
  const merged = saveBoardNote('home.list', '- [x] Milk\n- [x] Eggs', phone.conflict.at);
  assert.ok('note' in merged);
  assert.equal(merged.note.text, '- [x] Milk\n- [x] Eggs');
});

test('each save is newer than the one before, even within a millisecond', () => {
  const a = saveBoardNote('home.fast', 'one');
  const b = saveBoardNote('home.fast', 'two');
  assert.ok('note' in a && 'note' in b);
  assert.ok(b.note.at > a.note.at);
});

test('a save without a base writes as before, for scripts and older pages', () => {
  saveBoardNote('home.old', 'first');
  const r = saveBoardNote('home.old', 'second');
  assert.ok('note' in r);
  assert.equal(r.note.text, 'second');
});
