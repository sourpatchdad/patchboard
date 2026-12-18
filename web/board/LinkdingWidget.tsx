// Bookmarks from Linkding: the latest, or those with the tag in this widget's
// settings. The latest come with the live snapshot; a tag is asked of the
// server, which reads it from the saved board, as the feed widgets do.
// Favicons are Linkding's own copies, fetched through Patchboard; a bookmark
// without one gets its first letter. Titles that repeat in the list are named
// from their links instead (shared/bookmarks.ts).

import { useState } from 'react';
import { type ShownBookmark, tidyTitles } from '../../shared/bookmarks.ts';
import type { LinkdingBookmark, LinkdingData } from '../../shared/types.ts';
import { Empty, Section } from '../components/ui.tsx';
import { useSource } from '../lib/store.tsx';
import { useWidget } from './widget-context.ts';
import { useWidgetData } from './widget-data.ts';

function Favicon({ b }: { b: ShownBookmark }) {
  const [broken, setBroken] = useState(false);
  if (b.favicon && !broken) return <img className="lk-icon" src={`/api/img/linkding?f=${encodeURIComponent(b.favicon)}`} alt="" width={18} height={18} loading="lazy" onError={() => setBroken(true)} />;
  return (
    <span className="icon-mono lk-icon" aria-hidden>
      {(b.site || b.title).slice(0, 1).toUpperCase()}
    </span>
  );
}

export function LinkdingWidget({ board, id, config }: { board: string; id: string; config?: Record<string, string> }) {
  const { state, data } = useSource<LinkdingData>('linkding');
  const { limit = 8 } = useWidget();
  const tag = config?.tag ?? '';
  // No tag: nothing to ask, the snapshot has the latest.
  const tagged = useWidgetData<{ bookmarks: LinkdingBookmark[]; unsaved?: boolean }>(tag ? `/api/bookmarks/${encodeURIComponent(board)}/${encodeURIComponent(id)}` : '', 5 * 60_000, tag);
  if (!state || !data) return null;
  // Titles are tidied over the whole list, so a repeat past the limit still counts.
  const raw = tag ? tagged.data?.bookmarks : data.latest;
  const list = raw ? tidyTitles(raw) : undefined;
  const open = tag ? `${data.webUrl}/bookmarks?q=${encodeURIComponent(`#${tag}`)}` : data.webUrl;
  return (
    <Section title="Bookmarks" source={state} className="linkding" count={tag ? `#${tag}` : undefined} action={{ label: 'Open Linkding', href: open }}>
      {tag && tagged.data?.unsaved ? (
        <Empty>Save the board to load this tag.</Empty>
      ) : tag && tagged.failed && !list ? (
        <Empty>Linkding didn't answer. Patchboard tries again in a few minutes.</Empty>
      ) : !list ? null : list.length === 0 ? (
        <Empty>{tag ? `No bookmarks with #${tag}.` : 'No bookmarks yet.'}</Empty>
      ) : (
        <ul className="lk-list">
          {list.slice(0, limit).map((b) => (
            <li key={b.id}>
              <a className="lk" href={b.url} target="_blank" rel="noopener noreferrer" title={b.description ? `${b.title}\n${b.description}` : b.title}>
                <Favicon b={b} />
                <span className="lk-text">
                  <span className="lk-title">{b.title}</span>
                  <span className="lk-site">{b.site}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
