import './isolate.ts';
import { strict as assert } from 'node:assert';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fetchPaperless, toArr, toNextcloud } from '../adapters/apps.ts';

/**
 * Paperless-ngx as its API versioning behaves: a version in the Accept header
 * that the release does not allow gets the 406 below, no version gets the
 * default, and a wrong token gets a 401. Bodies are the ones real releases sent.
 */
async function paperless(allowed: string[], body: unknown, run: (url: string, accepts: string[]) => Promise<void>): Promise<void> {
  const accepts: string[] = [];
  const server = http.createServer((req, res) => {
    const accept = req.headers.accept ?? '';
    accepts.push(accept);
    const send = (status: number, json: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
    const version = /;\s*version=([^;,\s]+)/.exec(accept)?.[1];
    if (req.url !== '/api/statistics/') return send(404, { detail: 'Not found.' });
    if (version !== undefined && !allowed.includes(version)) return send(406, { detail: 'Invalid version in "Accept" header.' });
    if (req.headers.authorization !== 'Token good') return send(401, { detail: 'Invalid token.' });
    send(200, body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, accepts);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const STATS_3 = { documents_total: 3, documents_inbox: 2, inbox_tag: 1, inbox_tags: [1], document_file_type_counts: [{ mime_type: 'text/plain', mime_type_count: 3 }], character_count: 258, tag_count: 1, correspondent_count: 0, document_type_count: 0, storage_path_count: 0, current_asn: 0 };

test('Paperless-ngx: counts from 3.x, which retired the old API versions, and from 2.x', async () => {
  for (const allowed of [['9', '10'], ['1', '2', '3', '4', '5', '6', '7', '8', '9'], ['1', '2', '3', '4', '5'], ['1', '2', '3']]) {
    await paperless(allowed, STATS_3, async (url, accepts) => {
      assert.deepEqual(await fetchPaperless(url, 'good'), { total: 3, inbox: 2, webUrl: url }, `allowed versions ${allowed.join(',')}`);
      assert.equal(accepts.length, 1);
      assert.doesNotMatch(accepts[0], /version/, 'no API version to retire');
      assert.match(accepts[0], /application\/json/);
    });
  }
});

test('Paperless-ngx: no inbox tag is an empty inbox, and a wrong token says so', async () => {
  // What a fresh install answers: documents_inbox is null until a tag is the inbox.
  await paperless(['9', '10'], { documents_total: 0, documents_inbox: null, inbox_tag: null, inbox_tags: null, character_count: 0 }, async (url) => {
    assert.deepEqual(await fetchPaperless(url, 'good'), { total: 0, inbox: 0, webUrl: url });
    await assert.rejects(fetchPaperless(url, 'bad'), (e: Error) => e.message === 'HTTP 401 Unauthorized: Invalid token.' && !e.message.includes('127.0.0.1'));
  });
});

test('the *arr family: stuck downloads and non-ok health; Prowlarr has no queue', () => {
  const a = toArr(
    { totalRecords: 4, records: [{ title: 'Album', trackedDownloadStatus: 'warning', statusMessages: [{ messages: ['No files found'] }] }, { title: 'Fine', trackedDownloadStatus: 'ok' }] },
    [{ type: 'error', message: 'Indexer down' }, { type: 'ok', message: '' }],
  );
  assert.equal(a.queueTotal, 4);
  assert.deepEqual(a.problems, [{ title: 'Album', message: 'No files found' }]);
  assert.deepEqual(a.health, [{ level: 'error', message: 'Indexer down' }]);
  assert.equal(toArr(null, []).queueTotal, 0);
});

test('Nextcloud: files, users and app updates from serverinfo', () => {
  const n = toNextcloud({ ocs: { data: { nextcloud: { system: { version: '30.0.2', freespace: 5e11, apps: { num_updates_available: 3 } }, storage: { num_users: 4, num_files: 120000 } }, activeUsers: { last24hours: 2 } } } }, 'https://cloud');
  assert.deepEqual([n.version, n.files, n.users, n.appUpdates, n.activeToday], ['30.0.2', 120000, 4, 3, 2]);
});
