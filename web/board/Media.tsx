// What was watched and what's being listened to: history across the media
// servers, books in progress and albums played lately. Right now shows what's
// playing this minute; these show what happened and what's half done.

import type { ListeningData } from '../../shared/types.ts';
import { Row, Rows, RowsHead, Silent } from '../components/Rows.tsx';
import { Ago, Empty, episodeText, Section } from '../components/ui.tsx';
import { agoLong } from '../lib/format.ts';
import { itemHref, useMediaServers } from '../lib/media.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { useWidget } from './widget-context.ts';
import { foldBinges } from '../../shared/media.ts';
import { t, tn } from '../lib/i18n.ts';

/** An app's address from your catalog, by name. */
function appHref(snap: ReturnType<typeof useStore>['snap'], name: string): string | undefined {
  const app = snap?.catalog.groups.flatMap((g) => g.services).find((s) => s.name.toLowerCase() === name.toLowerCase());
  return app?.href && app.href !== '#' ? app.href.replace(/\/+$/, '') : undefined;
}

export function WatchedWidget({ now }: { now: number }) {
  const { servers, configured, states } = useMediaServers();
  const { limit = 8 } = useWidget();
  if (!configured) return null;
  const all = servers.flatMap((server) => (server.data.watched ?? []).map((p) => ({ ...p, server }))).sort((a, b) => b.at - a.at);
  // A binge reads as one line; the limit counts lines, so the list shows more than one show.
  const plays = foldBinges(all, (a, b) => a.server.id === b.server.id).slice(0, limit);
  const today = all.filter((p) => now - p.at < 86_400_000).length;
  return (
    <Section title="Watched" count={today ? t('{n} today', { n: today }) : undefined}>
      {plays.length === 0 && servers.length > 0 && <Empty>{t('Nothing watched lately.')}</Empty>}
      <Rows>
        {plays.map((p) => (
          <Row
            key={`${p.server.id}:${p.itemId ?? p.title}:${p.at}`}
            name={p.title}
            sub={[episodeText(p.subtitle), p.episodes ? tn(p.episodes, '{n} episode', '{n} episodes') : '', p.user, servers.length > 1 ? p.server.label : ''].filter(Boolean).join(', ')}
            stacked
            href={p.itemId ? itemHref(p.server, p.itemId) : p.server.href}
            value={<Ago at={p.at} now={now} />}
          />
        ))}
      </Rows>
      <Silent states={states} />
    </Section>
  );
}

export function ListeningWidget({ now }: { now: number }) {
  const { snap } = useStore();
  const abs = useSource<ListeningData>('audiobookshelf');
  const navi = useSource<ListeningData>('navidrome');
  const { limit = 6 } = useWidget();
  if (!abs.state && !navi.state) return null;
  const books = (abs.data?.inProgress ?? []).slice(0, limit);
  const albums = (navi.data?.albums ?? []).slice(0, limit);
  const both = !!abs.state && !!navi.state;
  const absHref = appHref(snap, 'Audiobookshelf');
  const naviHref = appHref(snap, 'Navidrome');
  return (
    <Section title="Listening">
      {!books.length && !albums.length && (abs.data || navi.data) && <Empty>{t('Nothing in progress.')}</Empty>}
      {books.length > 0 && (
        <>
          {both && <RowsHead>{t('Books in progress')}</RowsHead>}
          <Rows>
            {books.map((b) => (
              <Row
                key={b.id}
                className="by-audiobookshelf"
                name={b.title}
                sub={[b.author, agoLong(b.at, now)].filter(Boolean).join(', ')}
                stacked
                href={absHref && `${absHref}/item/${encodeURIComponent(b.id)}`}
                value={`${Math.round(b.progress * 100)}%`}
                meter={{ value: b.progress * 100, label: `${b.title}, ${Math.round(b.progress * 100)}%` }}
              />
            ))}
          </Rows>
        </>
      )}
      {albums.length > 0 && (
        <>
          {both && <RowsHead>{t('Albums played lately')}</RowsHead>}
          <Rows>
            {albums.map((a) => (
              <Row key={`${a.title}:${a.artist ?? ''}`} name={a.title} sub={a.artist} stacked href={naviHref} value={a.at ? <Ago at={a.at} now={now} /> : undefined} />
            ))}
          </Rows>
        </>
      )}
      <Silent states={[abs.state, navi.state]} />
    </Section>
  );
}
