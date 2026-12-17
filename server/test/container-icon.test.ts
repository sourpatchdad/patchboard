import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containerIcon, engineIcon, iconAsks, imageName } from '../../shared/container-icon.ts';
import { variants } from '../icon-index.ts';
import type { Container, Service } from '../../shared/types.ts';

const ctr = (name: string, image: string, project?: string): Container => ({ id: name, name, image, state: 'running', status: 'Up 2 days', health: null, project });

test('an image is known by its own name', () => {
  assert.equal(imageName('ghcr.io/immich-app/postgres:15-vectorchord0.4.3@sha256:abc'), 'postgres');
  assert.equal(imageName('valkey/valkey:9.1.3-alpine'), 'valkey');
  assert.equal(imageName('postgres:16'), 'postgres');
  assert.equal(imageName('finance-finance-api'), 'finance-finance-api');
});

test('databases and caches show their engine', () => {
  assert.equal(engineIcon('postgres:16-alpine'), 'postgres');
  assert.equal(engineIcon('postgis/postgis:16-3.4'), 'postgres');
  assert.equal(engineIcon('timescale/timescaledb-ha:pg18.1-ts2.25.0'), 'postgres');
  assert.equal(engineIcon('ghcr.io/immich-app/postgres:15'), 'postgres');
  assert.equal(engineIcon('redis:8-alpine'), 'redis');
  assert.equal(engineIcon('valkey/valkey:9.0.0'), 'valkey');
  assert.equal(engineIcon('mariadb:11'), 'mariadb');
  assert.equal(engineIcon('mongo:7'), 'mongodb');
  // An exporter for Postgres is not Postgres.
  assert.equal(engineIcon('prometheuscommunity/postgres-exporter'), undefined);
});

test('a name counts whole when strict, never by its first word', () => {
  assert.ok(variants('finance-api').includes('finance'));
  assert.ok(!variants('finance-api', true).includes('finance'));
  // Generic words still come off.
  assert.deepEqual(variants('immich-server', true), ['immich-server', 'immich']);
});

test('each container gets the icon its place calls for', () => {
  const all = [
    ctr('finance-web', 'finance-finance-web', 'finance'),
    ctr('finance-api', 'finance-finance-api', 'finance'),
    ctr('finance-postgres', 'postgres:16-alpine', 'finance'),
    // One compose project can hold several apps.
    ctr('dozzle', 'amir20/dozzle:latest', 'monitoring'),
    ctr('immich-server', 'ghcr.io/immich-app/immich-server:release', 'monitoring'),
    ctr('immich-machine-learning', 'ghcr.io/immich-app/immich-machine-learning:release', 'monitoring'),
    ctr('immich-redis', 'valkey/valkey:9.0.0', 'monitoring'),
    ctr('patchboard', 'ghcr.io/sourpatchdad/patchboard:dev', 'patchboard'),
    ctr('patchboard-demo', 'ghcr.io/sourpatchdad/patchboard:latest-slim', 'patchboard-demo'),
    ctr('tracearr', 'ghcr.io/connorgallopo/tracearr:latest', 'tracearr'),
    ctr('tracearr-worker', 'ghcr.io/connorgallopo/tracearr-worker:latest', 'tracearr'),
    ctr('my-script', 'my-script'),
  ];
  const board: Record<string, Service> = {
    'finance-web': { id: 'finance', name: 'Finance', container: 'finance-web', icon: '/api/icons/abc.png' } as Service,
    dozzle: { id: 'dozzle', name: 'Dozzle', container: 'dozzle', icon: 'dozzle' } as Service,
    'immich-server': { id: 'immich', name: 'Immich', container: 'immich-server', icon: 'immich' } as Service,
    patchboard: { id: 'patchboard', name: 'Patchboard', container: 'patchboard', icon: '/api/icons/pb.ico' } as Service,
  };
  const svcOf = (n: string) => board[n];
  const known = (n: string) => n === 'tracearr';
  const icon = (n: string) => containerIcon(all.find((c) => c.name === n)!, all, svcOf, known);
  assert.equal(icon('finance-web'), '/api/icons/abc.png', 'its board app');
  assert.equal(icon('finance-postgres'), 'postgres', 'its engine');
  assert.equal(icon('finance-api'), '/api/icons/abc.png', 'the board app it is named for, not an app called Finance');
  assert.equal(icon('immich-redis'), 'valkey');
  assert.equal(icon('immich-machine-learning'), 'immich', 'the app it is named for, not the first app in its stack');
  assert.equal(icon('patchboard-demo'), '/api/icons/pb.ico', 'the app it is named for, from another stack');
  assert.equal(icon('tracearr'), 'tracearr.png', 'its own name');
  assert.equal(icon('tracearr-worker'), 'tracearr.png', 'a known name in its family');
  assert.equal(icon('my-script'), '', 'nothing named like it: the letter');
  // Nothing is asked about a container whose icon is already settled.
  assert.deepEqual(iconAsks(all[2]), []);
  assert.deepEqual(iconAsks(all[1]), ['finance-api', 'finance-finance-api']);
});
