import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { linkLabel, tidyTitles } from '../../shared/bookmarks.ts';

const mark = (id: number, title: string, url: string) => ({ id, title, url, tags: [], at: 0 });

test('linkLabel: the words of a link, past ids and plumbing', () => {
  assert.deepEqual(linkLabel('https://www.reddit.com/r/selfhosted/comments/1abc2de/my_homelab_setup/'), { title: 'My homelab setup', site: 'reddit.com/r/selfhosted' });
  assert.deepEqual(linkLabel('https://old.reddit.com/r/homelab/comments/xyz789/'), { title: 'Homelab', site: 'old.reddit.com/r' });
  assert.deepEqual(linkLabel('https://example.org/blog/2026/12/how-to-back-up-postgres.html'), { title: 'How to back up postgres', site: 'example.org/blog' });
  assert.deepEqual(linkLabel('https://www.youtube.com/watch?v=abc123'), { site: 'youtube.com' });
  assert.deepEqual(linkLabel('not a link'), { site: '' });
});

test('tidyTitles: only repeated titles change; a link with no words keeps its title', () => {
  const out = tidyTitles([
    mark(1, 'Reddit - The heart of the internet', 'https://www.reddit.com/r/selfhosted/comments/1abc2de/my_homelab_setup/'),
    mark(2, 'reddit - the heart of the internet', 'https://www.reddit.com/r/docker/comments/9zz9zz/compose_tips_for_beginners/'),
    mark(3, 'Compose file reference', 'https://docs.docker.com/reference/compose-file/'),
    mark(4, 'YouTube', 'https://www.youtube.com/watch?v=a1'),
    mark(5, 'YouTube', 'https://www.youtube.com/watch?v=b2'),
  ]);
  assert.deepEqual(
    out.map((b) => [b.title, b.site]),
    [
      ['My homelab setup', 'reddit.com/r/selfhosted'],
      ['Compose tips for beginners', 'reddit.com/r/docker'],
      ['Compose file reference', 'docs.docker.com'],
      ['YouTube', 'youtube.com'],
      ['YouTube', 'youtube.com'],
    ],
  );
});
