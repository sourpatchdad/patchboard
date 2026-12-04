// "Web page": any page in a frame. The page's policy lets it frame only the
// sites saved in a board, so a widget added a moment ago shows after a reload.
// Whether the site allows being framed is asked of the server, because a
// browser shows a refusal as a blank box and tells the page nothing.

import { useEffect, useState } from 'react';
import { frameUrl } from '../../shared/fields.ts';
import { Empty, Section } from '../components/ui.tsx';
import { t } from '../lib/i18n.ts';
import { SetupLink } from './SetupLink.tsx';

export function FrameWidget({ board, id, config, saved }: { board: string; id: string; config?: Record<string, string>; saved: boolean }) {
  const url = config?.url ? frameUrl(config.url) : null;
  const height = config?.height === 'short' || config?.height === 'tall' ? config.height : 'medium';
  const [refused, setRefused] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const origin = url ? new URL(url).origin : '';

  useEffect(() => {
    setRefused(false);
    if (!url || !saved) return;
    let gone = false;
    fetch(`/api/frames/${encodeURIComponent(board)}/${encodeURIComponent(id)}?from=${encodeURIComponent(location.origin)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { allowed?: boolean | null } | null) => {
        if (!gone && body?.allowed === false) setRefused(true);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [board, id, url, saved]);

  // The page's own policy turning the frame away: the address is newer than the page.
  useEffect(() => {
    setBlocked(false);
    if (!origin) return;
    const seen = (e: SecurityPolicyViolationEvent) => {
      if (e.effectiveDirective === 'frame-src' && e.blockedURI.startsWith(origin)) setBlocked(true);
    };
    document.addEventListener('securitypolicyviolation', seen);
    return () => document.removeEventListener('securitypolicyviolation', seen);
  }, [origin]);

  const open = url ? (
    <a href={url} target="_blank" rel="noreferrer">
      {t('Open it in a new tab')}
    </a>
  ) : null;
  let body;
  if (!url)
    body = (
      <Empty>
        {t('No page yet.')} <SetupLink>{t('Add an address')}</SetupLink>
      </Empty>
    );
  else if (location.protocol === 'https:' && url.startsWith('http:'))
    body = (
      <Empty>
        {t("A browser won't show an http page inside an https one.")} {open}
      </Empty>
    );
  else if (refused)
    body = (
      <Empty>
        {t("This site doesn't allow other pages to show it.")} {open}
      </Empty>
    );
  else if (blocked)
    body = (
      <Empty>
        {saved ? t('Reload the page to show this.') : t('Save the board, then reload the page to show this.')}{' '}
        {saved && (
          <button type="button" className="text-button" onClick={() => location.reload()}>
            {t('Reload')}
          </button>
        )}
      </Empty>
    );
  else
    body = (
      // The framed page runs its own scripts and keeps its own sign-in, but can't steer this tab anywhere.
      <iframe className="frame-page" src={url} title={config?.title || new URL(url).hostname} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads" />
    );
  return (
    <Section title="Web page" className={`frame frame-${height}`}>
      {body}
    </Section>
  );
}
