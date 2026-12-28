import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { absNames, fromAudiobookshelf, fromSubsonic } from '../adapters/listening.ts';

test('Audiobookshelf: recent sessions with names and progress; stale ones drop', () => {
  const now = 1_800_000_000_000;
  const s = fromAudiobookshelf(
    {
      usersOnline: [{ id: 'u1', username: 'sam' }],
      openSessions: [
        { userId: 'u1', libraryItemId: 'li_abc-123', displayTitle: 'Dune', displayAuthor: 'Frank Herbert', currentTime: 3600, duration: 14400, updatedAt: now - 60_000 },
        { userId: 'u1', displayTitle: 'Old', updatedAt: now - 3_600_000 },
      ],
    },
    now,
  );
  assert.deepEqual(s.map((x) => [x.user, x.title, x.subtitle, x.progress]), [['sam', 'Dune', 'Frank Herbert', 25]]);
  assert.equal(s[0].positionSec, 3600);
  assert.equal(s[0].durationSec, 14400);
  assert.equal(s[0].thumb, '/api/img/audiobookshelf?id=li_abc-123');
  assert.equal(fromAudiobookshelf({ openSessions: [{ libraryItemId: '../etc' }] })[0].thumb, undefined);
});

test('listening timing stays optional, and Subsonic duration does not invent a playback position', () => {
  const abs = fromAudiobookshelf({ openSessions: [{ currentTime: 0, duration: 120 }, { currentTime: -1, duration: Infinity }, {}] });
  assert.equal(abs[0].positionSec, 0);
  assert.equal(abs[0].durationSec, 120);
  assert.equal(abs[0].progress, 0);
  for (const s of abs.slice(1)) {
    assert.equal(s.positionSec, undefined);
    assert.equal(s.durationSec, undefined);
    assert.equal(s.progress, -1);
  }
  assert.equal(fromAudiobookshelf({ openSessions: [{ duration: 120 }] })[0].progress, -1);
  const [track] = fromSubsonic({ 'subsonic-response': { nowPlaying: { entry: [{ title: 'Song', duration: 240 }] } } });
  assert.equal(track.durationSec, 240);
  assert.equal(track.positionSec, undefined);
  assert.equal(track.progress, -1);
});

test('Navidrome: now playing within ten minutes, no progress; a refused login is an error', () => {
  const s = fromSubsonic({ 'subsonic-response': { status: 'ok', nowPlaying: { entry: [{ username: 'jo', title: 'Song', artist: 'Band', album: 'LP', minutesAgo: 1 }, { username: 'jo', title: 'Old', minutesAgo: 30 }] } } });
  assert.deepEqual(s.map((x) => [x.user, x.title, x.subtitle, x.progress]), [['jo', 'Song', 'Band, LP', -1]]);
  assert.throws(() => fromSubsonic({ 'subsonic-response': { status: 'failed', error: { message: 'Wrong username or password' } } }), /Wrong username/);
});

test('a listener Audiobookshelf names only by id gets a name, and nothing else is kept', async () => {
  let now = 0;
  let calls = 0;
  let answer: () => Promise<{ users?: Record<string, unknown>[] }> = async () => ({ users: [{ id: 'u1', username: 'maya', token: 'synthetic-token', email: 'maya@example.org' }] });
  const names = absNames(() => (calls++, answer()), () => now);
  const online = { usersOnline: [{ id: 'u9', username: 'ben' }], openSessions: [{ userId: 'u1', displayTitle: 'A book' }] };

  await names({ ...online, openSessions: [{ userId: 'u9' }, { userId: 'u8', user: { username: 'ana' } }] });
  assert.equal(calls, 0, 'nobody is nameless, so nothing is asked');
  const known = await names(online);
  assert.equal(fromAudiobookshelf(online, 0, known)[0].user, 'maya');
  assert.deepEqual([...known], [['u1', 'maya']], 'no token, no address');
  now += 59 * 60_000;
  await names(online);
  assert.equal(calls, 1, 'kept for an hour');
  now += 60_000;
  await names(online);
  assert.equal(calls, 2);

  // Someone it doesn't know, then a key that may not read the list.
  const other = { openSessions: [{ userId: 'u2' }] };
  now += 10 * 60_000;
  assert.equal(fromAudiobookshelf(other, 0, await names(other))[0].user, 'Someone');
  assert.equal(calls, 3);
  await names(other);
  assert.equal(calls, 3, 'not asked again at the next poll');
  answer = async () => {
    throw new Error('Audiobookshelf answered 403');
  };
  now += 10 * 60_000;
  assert.equal(fromAudiobookshelf(other, 0, await names(other))[0].user, 'Someone');
  assert.equal(fromAudiobookshelf(online, 0, await names(online))[0].user, 'maya', 'names it already had stay');
});
