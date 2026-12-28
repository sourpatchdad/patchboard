// What the Monitor feed leaves out. The containers and messages in the feed
// now, each with Mute, and what is muted already, each with Unmute. Mutes are
// kept on the server, so every screen showing the feed leaves the same out.

import { sendOr } from '../lib/send.ts';
import { useEffect, useState } from 'react';
import { feedMuted, feedShape } from '../../shared/feed.ts';
import type { FeedMute } from '../../shared/types.ts';
import { t, tn } from '../lib/i18n.ts';
import { useModal } from '../lib/modal.ts';
import type { FeedLine } from '../views/Monitor.tsx';

const MESSAGES = 4;

interface Group {
  who: string;
  count: number;
  messages: { shape: string; text: string; count: number }[];
}

/** The feed's lines by container, busiest first, with each container's commonest messages. */
function groups(lines: FeedLine[], mutes: FeedMute[]): Group[] {
  const by = new Map<string, Map<string, { text: string; count: number }>>();
  for (const l of lines) {
    if (feedMuted(mutes, l.who, l.text)) continue;
    const shapes = by.get(l.who) ?? new Map<string, { text: string; count: number }>();
    by.set(l.who, shapes);
    const shape = feedShape(l.who, l.text);
    const hit = shapes.get(shape);
    // The newest wording of a message stands for it.
    shapes.set(shape, { text: l.text, count: (hit?.count ?? 0) + (l.count ?? 1) });
  }
  return [...by]
    .map(([who, shapes]) => {
      const messages = [...shapes].map(([shape, m]) => ({ shape, ...m })).sort((a, b) => b.count - a.count);
      return { who, count: messages.reduce((n, m) => n + m.count, 0), messages: messages.slice(0, MESSAGES) };
    })
    .sort((a, b) => b.count - a.count);
}

export function FeedMuteSheet({ lines, mutes, onClose }: { lines: FeedLine[]; mutes: FeedMute[]; onClose: () => void }) {
  const modal = useModal<HTMLDivElement>(onClose);
  const [failed, setFailed] = useState(false);
  // A mute takes away the row its button was in: keep focus in the sheet, so Escape and Tab still work.
  useEffect(() => {
    const d = modal.current;
    if (d && !d.contains(document.activeElement)) d.focus({ preventScroll: true });
  }, [mutes, modal]);
  const mute = async (body: { who: string; shape?: string; sample?: string; mute: boolean }) => {
    setFailed(false);
    if (await sendOr('/api/monitor/mutes', { body })) setFailed(true);
  };
  const live = groups(lines, mutes);
  const title = t('Quiet the feed');

  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div className="palette drawer feed-mutes" ref={modal} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div>
            <h2>{title}</h2>
            <p className="settings-note">{t('A muted line stays off this feed on every screen. Home and alerts still show it.')}</p>
          </div>
          <button type="button" className="text-button" onClick={onClose}>
            {t('Close')}
          </button>
        </header>
        <div className="feed-mutes-body">
          {failed && (
            <p className="warn-text" role="alert">
              {t("That didn't save. Try again.")}
            </p>
          )}
          {mutes.length > 0 && (
            <section aria-label={t('Muted')}>
              <h3>{t('Muted')}</h3>
              <ul className="feed-mute-list">
                {mutes.map((m) => (
                  <li key={`${m.who}|${m.shape ?? ''}`}>
                    <span className="feed-mute-who">{m.who}</span>
                    <span className="feed-mute-text">{m.shape ? (m.sample ?? m.shape.slice(m.who.length + 1)) : t('everything')}</span>
                    <button type="button" className="text-button" aria-label={m.shape ? t('Unmute this message from {who}', { who: m.who }) : t('Unmute {who}', { who: m.who })} onClick={() => void mute({ who: m.who, shape: m.shape, mute: false })}>
                      {t('Unmute')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-label={t('In the feed')}>
            <h3>{t('In the feed')}</h3>
            {live.length === 0 ? (
              <p className="settings-note">{t('Nothing else is in the feed right now.')}</p>
            ) : (
              live.map((g) => (
                <div key={g.who} className="feed-mute-group">
                  <div className="feed-mute-row feed-mute-head">
                    <span className="feed-mute-who">{g.who}</span>
                    <span className="feed-mute-count">{tn(g.count, '{n} line', '{n} lines')}</span>
                    <button type="button" className="text-button" aria-label={t('Mute everything from {who}', { who: g.who })} onClick={() => void mute({ who: g.who, mute: true })}>
                      {t('Mute all')}
                    </button>
                  </div>
                  <ul className="feed-mute-list">
                    {g.messages.map((m) => (
                      <li key={m.shape}>
                        <span className="feed-mute-text">{m.text}</span>
                        <span className="feed-mute-count">{m.count > 1 ? `×${m.count}` : ''}</span>
                        <button type="button" className="text-button" aria-label={t('Mute this message from {who}', { who: g.who })} onClick={() => void mute({ who: g.who, shape: m.shape, sample: m.text, mute: true })}>
                          {t('Mute')}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
