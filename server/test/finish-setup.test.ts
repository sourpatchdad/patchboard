import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { setupFinisher } from '../../web/lib/finish-setup.ts';

/** A stand-in server with the same sign-in rules: once a password is on, changing it needs the current one. */
function server(fail: { check?: number; done?: number } = {}) {
  const s = { mode: 'none', password: '', done: false, calls: [] as string[] };
  const post = async (url: string, _method: string, body: unknown) => {
    s.calls.push(url);
    if (url === '/api/auth/settings') {
      const b = body as { password: string; current?: string };
      if (s.mode === 'password' && b.current !== s.password) return 'The current password is wrong.';
      s.mode = 'password';
      s.password = b.password;
      return null;
    }
    if (fail.done && fail.done-- > 0) return "Can't reach Patchboard.";
    s.done = true;
    return null;
  };
  const mode = async () => (fail.check && fail.check-- > 0 ? null : s.mode);
  return { s, finish: setupFinisher(post, mode, (t) => t) };
}

test('the sheet sets the password, checks sign-in is on, then finishes', async () => {
  const { s, finish } = server();
  assert.equal(await finish('correct horse', true), null);
  assert.deepEqual([s.mode, s.password, s.done], ['password', 'correct horse', true]);
});

test('finishing fails after the password is set: trying again finishes without setting it twice', async () => {
  const { s, finish } = server({ done: 1 });
  assert.equal((await finish('correct horse', true))?.field, 'done');
  assert.equal(s.mode, 'password', 'the password took');
  assert.equal(await finish('correct horse', true), null, 'the retry works');
  assert.equal(s.calls.filter((c) => c === '/api/auth/settings').length, 1, 'set once');
  assert.ok(s.done);
});

test("the check that sign-in is on doesn't answer: trying again checks again, and doesn't set it twice", async () => {
  const { s, finish } = server({ check: 1 });
  assert.equal((await finish('correct horse', true))?.field, 'password');
  assert.equal(s.done, false, 'not marked done while unchecked');
  assert.equal(await finish('correct horse', true), null);
  assert.equal(s.calls.filter((c) => c === '/api/auth/settings').length, 1);
});

test('a password changed after it was set sends the one in effect', async () => {
  const { s, finish } = server({ done: 1 });
  await finish('correct horse', true);
  assert.equal(await finish('battery staple', true), null);
  assert.equal(s.password, 'battery staple');
});

test('no password, or one the sheet does not ask for: only the sheet is marked done', async () => {
  for (const [pw, ask] of [['', true], ['correct horse', false]] as const) {
    const { s, finish } = server();
    assert.equal(await finish(pw, ask), null);
    assert.deepEqual([s.mode, s.done, s.calls], ['none', true, ['/api/first-run/done']]);
  }
});
