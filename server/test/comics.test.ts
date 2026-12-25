import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromKavita, fromKomga } from '../adapters/comics.ts';

test('kavita: the On Deck shelf becomes books with covers and progress', () => {
  assert.deepEqual(
    fromKavita([
      { id: 2, name: 'Quiet Harbor', libraryName: 'Comics', pages: 8, pagesRead: 2 },
      { id: 7, name: 'No pages yet', pages: 0, pagesRead: 0 },
      { name: 'No id' },
    ]),
    [
      { title: 'Quiet Harbor', author: 'Comics', cover: '/api/img/kavita?id=2', progress: 0.25 },
      { title: 'No pages yet', cover: '/api/img/kavita?id=7' },
    ],
  );
});

test('komga: books in progress, latest first, with who wrote them or their series', () => {
  assert.deepEqual(
    fromKomga([
      { id: 'A1', seriesTitle: 'Quiet Harbor', name: 'Quiet Harbor 002', metadata: { title: 'Quiet Harbor 002', authors: [] }, media: { pagesCount: 4 }, readProgress: { page: 2, completed: false, readDate: '2026-12-01T10:00:00Z' } },
      { id: 'B2', seriesTitle: 'Dune', metadata: { title: 'Dune', authors: [{ name: 'Frank Herbert', role: 'writer' }, { name: 'Someone', role: 'cover' }] }, media: { pagesCount: 400 }, readProgress: { page: 500, completed: false, readDate: '2026-12-03T10:00:00Z' } },
      { id: 'C3', metadata: { title: 'Finished' }, readProgress: { page: 4, completed: true, readDate: '2026-12-04T10:00:00Z' } },
      { id: 'D4', metadata: { title: 'Never opened' }, readProgress: null },
    ]),
    [
      { title: 'Dune', author: 'Frank Herbert', cover: '/api/img/komga?id=B2', progress: 1 },
      { title: 'Quiet Harbor 002', author: 'Quiet Harbor', cover: '/api/img/komga?id=A1', progress: 0.5 },
    ],
  );
});
