// The "What's new" sheet: what each release changed and, where Patchboard
// can update itself, the button that does it. Loaded only when opened, so
// the Markdown renderer stays out of the first page load.

import { baseVersion, isPrerelease, isVersionTag, showVersion } from '../../shared/version.ts';
import { marked } from 'marked';
import type { SelfRelease } from '../../shared/types.ts';
import { Sheet } from './Sheet.tsx';
import { containerMap } from '../lib/services.ts';
import { useStore } from '../lib/store.tsx';
import { SelfUpdate } from './Updater.tsx';
import { t, tx } from '../lib/i18n.ts';
import { purify } from '../lib/purify.ts';
import { locale } from '../lib/region.ts';
import { Mark } from './Mark.tsx';

const RELEASES = 'https://github.com/sourpatchdad/patchboard/releases';
const PULL = <code>docker compose pull &amp;&amp; docker compose up -d</code>;

// A release's own title is the h3, so its groups (### New, ### Fixed) sit a level under it.
const html = (md: string) => purify.sanitize(marked.parse(md.replace(/^(#{1,5}) /gm, '#$1 '), { async: false, gfm: true }) as string);
const day = (at: number) =>
  at
    ? new Date(at).toLocaleDateString(locale(), {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

export default function WhatsNew({
  version,
  releases,
  newer,
  newImage,
  onClose,
}: {
  version: string;
  releases: SelfRelease[];
  newer: SelfRelease[];
  newImage: boolean;
  onClose: () => void;
}) {
  const { snap } = useStore();
  const me = snap!.self!;
  const image = me.container ? containerMap(snap).get(me.container)?.image : undefined;
  const tag = image?.split(':').pop() ?? '';
  // An exact version tag never moves, so the newer release needs a new tag, not a pull.
  // With no newer one listed, a pre-release stays put: latest would be a step back.
  const pinned = isVersionTag(tag) && (newer.length > 0 || !isPrerelease(tag.replace(/-slim$/, '')));
  // Nothing people follow points at a pre-release, so the next one is named outright.
  const next = newer.length && isPrerelease(newer[0].version) ? `${newer[0].version}${tag.endsWith('-slim') ? '-slim' : ''}` : null;
  const canUpdate = !snap!.readOnly && !!me.container && !!snap!.features?.includes('updates');
  // An edge build shows the notes of the release it grew from.
  const shown = newer.length ? newer : releases.filter((r) => r.version === baseVersion(version));
  // Everything older than what's shown above, one line each, opened one at a time.
  const earlier = releases.filter((r) => !shown.includes(r) && !newer.includes(r));
  const title = newer.length ? t('Update to v{version}', { version: newer[0].version }) : newImage ? t('A newer image is out') : t("What's new in v{version}", { version: baseVersion(version) });

  return (
    <Sheet title={title} mark={<Mark />} note={<p className="settings-note">{tag ? t("You're on v{version}, from the {tag} tag.", { version: showVersion(version), tag }) : t("You're on v{version}.", { version: showVersion(version) })}</p>} onClose={onClose} className="whats-new">
      <div className="whats-new-body">
        {shown.map((r) => (
          <section key={r.version} className="whats-new-release">
            <h3>
              v{r.version} <span className="whats-new-date">{day(r.at)}</span>
            </h3>
            <div className="prose" dangerouslySetInnerHTML={{ __html: html(r.notes) }} />
          </section>
        ))}
        {earlier.length > 0 && (
          <section className="whats-new-earlier" aria-label={t('Earlier releases')}>
            <h3>{t('Earlier releases')}</h3>
            {earlier.map((r) => (
              <details key={r.version}>
                <summary>
                  v{r.version} <span className="whats-new-date">{day(r.at)}</span>
                </summary>
                <div className="prose" dangerouslySetInnerHTML={{ __html: html(r.notes) }} />
              </details>
            ))}
          </section>
        )}
        {!shown.length && (
          <p className="settings-note">
            {newImage
              ? t("No release notes for this build yet. It's the newest image on your tag.")
              : t('Patchboard shows release notes once it can reach GitHub.')}
          </p>
        )}
      </div>
      <footer className="whats-new-foot">
        {(newer.length > 0 || newImage) &&
          (pinned ? (
            <p className="settings-note">
              {next
                ? tx('Your compose file pins {tag}, which never moves. Change it to {next}, then run {command}.', { tag: <code>{tag}</code>, next: <code>{next}</code>, command: PULL })
                : tx('Your compose file pins {tag}, which never moves. Change it to {latest} or {one}, then run {command}.', { tag: <code>{tag}</code>, latest: <code>latest</code>, one: <code>1</code>, command: PULL })}
            </p>
          ) : canUpdate ? (
            <SelfUpdate name={me.container!} waiting={newImage} />
          ) : (
            <p className="settings-note">
              {tx("Run {command} where Patchboard's compose file lives.", { command: PULL })}
            </p>
          ))}
        <a className="text-button" href={RELEASES} target="_blank" rel="noreferrer">
          {t('All releases on GitHub')}
        </a>
      </footer>
    </Sheet>
  );
}
