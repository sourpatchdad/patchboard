import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Alert, Snapshot, SourceState } from '../../shared/types.ts';
import { status } from '../api.ts';
import { dockerBlind } from '../blind.ts';
import { composeDigest } from '../digest.ts';
import { Bitmap, drawPanel } from '../panel.ts';

// 2:41 PM and an hour later, wherever this runs.
const since = new Date(2026, 11, 27, 14, 41).getTime();
const now = since + 3_600_000;
const docker = (over: Partial<SourceState> = {}) => ({ id: 'docker', label: 'Docker', ok: false, error: 'refused', failingSince: since, updatedAt: since, data: { containers: [{ name: 'plex', image: 'plex', state: 'running', status: 'Up', health: null }] }, ...over }) as SourceState;
const snap = (d: SourceState, alerts: Partial<Alert>[] = []) => ({ generatedAt: now, sources: { docker: d }, alerts, updates: {}, brand: { name: 'Home' } }) as unknown as Snapshot;

test('Docker out of reach: from when, with the day once it was another one', () => {
  assert.equal(dockerBlind(docker(), now), "Can't see Docker since 2:41 PM.");
  assert.equal(dockerBlind(docker(), now, true), "Can't see Docker since 14:41.");
  assert.match(dockerBlind(docker(), now + 86_400_000)!, /since Sun.*2:41 PM\.$/);
  assert.equal(dockerBlind(docker({ failingSince: undefined }), now), "Can't see Docker.");
  assert.equal(dockerBlind(docker({ ok: true, failingSince: undefined }), now), null);
  assert.equal(dockerBlind(undefined, now), null);
});

test('the API never says all quiet over containers it cannot see, and its status keeps its three values', () => {
  const s = status(snap(docker()));
  assert.equal(s.status, 'ok');
  assert.match(s.summary, /^Can't see Docker since /);
  assert.deepEqual(s.blind, ['docker']);
  const both = status(snap(docker(), [{ id: 'a', level: 'warn', title: 'Storage is 91% full' }]));
  assert.match(both.summary, /^1 thing needs you\. Can't see Docker since /);
  assert.equal(both.status, 'warning');
  const well = status(snap(docker({ ok: true, failingSince: undefined })));
  assert.equal(well.summary, 'All quiet. 1 containers running.');
  assert.ok(!('blind' in well));
});

test('the weekly summary says it too, beside any trouble', () => {
  const input = { name: 'nas', running: 34, events: [], pendingUpdates: [], blind: dockerBlind(docker(), now) };
  assert.equal(composeDigest({ ...input, alerts: [] }).body, "Can't see Docker since 2:41 PM.");
  assert.equal(composeDigest({ ...input, alerts: [{ id: 'a', level: 'warn', title: 'Storage is 91% full' } as Alert] }).body, "One thing needs you: Storage is 91% full. Can't see Docker since 2:41 PM.");
});

test('the panel draws it in place of all quiet', (t) => {
  const said: string[] = [];
  const text = Bitmap.prototype.text;
  t.mock.method(Bitmap.prototype, 'text', function (this: Bitmap, ...a: Parameters<typeof text>) {
    said.push(a[2]);
    return text.apply(this, a);
  });
  const o = { w: 800, h: 480, f: false, clock24: true, invert: false, now };
  drawPanel(snap(docker()), o);
  assert.ok(said.includes("Can't see Docker since 14:41."), said.join(' | '));
  assert.ok(!said.includes('All quiet.'));
  said.length = 0;
  drawPanel(snap(docker({ ok: true, failingSince: undefined })), o);
  assert.ok(said.includes('All quiet.'));
});
