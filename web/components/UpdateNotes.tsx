// What an update brings, under a container's "Update available": the
// releases of its project since the version it runs, read from the image's
// own source label. Marks a security fix or a breaking change up front, the
// two things worth knowing before pressing Update. Loaded only when a
// container has an update waiting, so the Markdown renderer stays out of the
// first page load.

import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { type ReactNode, useEffect, useState } from 'react';
import type { ReleaseNote } from '../../shared/types.ts';
import { t as tr } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';

// Text and links only: someone else writes these notes, so no pictures that
// call home or reach into the LAN, no styling that could cover the page, no
// forms. Links open in a new tab and send no referrer.
const purify = DOMPurify();
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});
const html = (md: string) =>
  purify.sanitize(marked.parse(md, { async: false, gfm: true }) as string, {
    FORBID_TAGS: ['img', 'picture', 'source', 'video', 'audio', 'iframe', 'style', 'form', 'input', 'button', 'svg', 'math'],
    FORBID_ATTR: ['style', 'srcset'],
  });

/** Words a release uses when it fixes a hole or breaks something you rely on. */
const SECURITY = /\b(security|vulnerabilit(y|ies)|CVE-\d{4}-\d+|GHSA-[\w-]+)\b/i;
const BREAKING = /\b(breaking( change)?s?|BREAKING|migration required|no longer supported)\b/i;

type Notes = { repo: string | null; running: string | null; releases: ReleaseNote[] | null };

/** `line`: one line in this place, so what's under it stays put whatever the answer is. */
export default function UpdateNotes({ name, line }: { name: string; line: (text: string) => ReactNode }) {
  const [data, setData] = useState<Notes | 'none' | null>(null);
  useEffect(() => {
    let gone = false;
    fetch(`/api/containers/${encodeURIComponent(name)}/notes`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Notes | null) => !gone && setData(d?.repo && d.releases?.length ? d : 'none'))
      .catch(() => !gone && setData('none'));
    return () => {
      gone = true;
    };
  }, [name]);
  if (!data) return line(tr('Looking for release notes...'));
  if (data === 'none') return line(tr('No release notes found for this image.'));
  const releases = data.releases ?? [];
  const all = releases.map((r) => `${r.name ?? ''}\n${r.body}`).join('\n');
  const security = SECURITY.test(all);
  const breaking = BREAKING.test(all);
  const day = (at: number) => (at ? new Date(at).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : '');
  return (
    <details className="update-notes">
      <summary>
        {data.running ? tr("What's new since {version}", { version: data.running }) : tr("What's new")}
        {security && <span className="quiet-tag">{tr('Security fix')}</span>}
        {breaking && <span className="quiet-tag warn-text">{tr('Breaking change')}</span>}
      </summary>
      {releases.map((r) => (
        <section key={r.version} className="update-note">
          <h4>
            <a href={r.url} target="_blank" rel="noreferrer">
              {r.version}
            </a>{' '}
            <span className="update-note-day">{day(r.at)}</span>
            {r.prerelease && <span className="quiet-tag">{tr('Pre-release')}</span>}
          </h4>
          {r.body.trim() ? <div className="prose" dangerouslySetInnerHTML={{ __html: html(r.body) }} /> : <p className="settings-note">{tr('No notes for this release.')}</p>}
        </section>
      ))}
    </details>
  );
}
