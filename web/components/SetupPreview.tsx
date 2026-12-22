// Settings, Connections, Backup: what a setup file would put in place, before
// the hold that replaces anything. The server reads and checks the file the
// same way Replace does (POST /api/setup/preview, server/restore.ts), so a
// file it previews is a file it will take.

import { t as tr, tn, tx } from '../lib/i18n.ts';
import { agoLong, clock, shortDate } from '../lib/format.ts';

export interface SetupPreviewData {
  exportedAt: string | null;
  name: string;
  boards: number;
  widgets: number;
  apps: number;
  groups: number;
  pages: number;
  notes: number | null;
  thresholds: number | null;
  missingSecrets: number;
  missingIcons: number;
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="ledger-row">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function SetupPreview({ file, p }: { file: string; p: SetupPreviewData }) {
  const at = p.exportedAt ? Date.parse(p.exportedAt) : NaN;
  const stays = tr('Not in the file, so yours stay');
  return (
    <div className="setup-preview" role="group" aria-label={tr('What this file brings')}>
      <p className="setup-preview-file">
        <span className="mono">{file}</span>
        {!Number.isNaN(at) && <span className="setup-preview-when"> {tr('saved {when}, {date} {time}', { when: agoLong(at), date: shortDate(at), time: clock(at) })}</span>}
      </p>
      <dl className="ledger ledger-wrap">
        <Row k={tr('Boards')}>{tn(p.boards, '1 board', '{n} boards')}, {tn(p.widgets, '1 widget', '{n} widgets')}</Row>
        <Row k={tr('Apps')}>{tn(p.apps, '1 app', '{n} apps')}, {tn(p.groups, '1 group', '{n} groups')}</Row>
        <Row k={tr('Page settings')}>{p.pages ? tn(p.pages, '1 page', '{n} pages') : tr('None')}</Row>
        <Row k={tr('Notes')}>{p.notes === null ? stays : p.notes}</Row>
        <Row k={tr('Alert thresholds')}>{p.thresholds === null ? stays : p.thresholds ? tn(p.thresholds, '1 changed from the default', '{n} changed from the default') : tr('All at the default')}</Row>
        <Row k={tr('Name')}>{p.name || tr('None')}</Row>
      </dl>
      <p className="settings-note">
        {tr('Replace puts these in place of the ones here. Connections, saved secrets, sign-in, the look, household devices and history stay as they are.')}
      </p>
      {(p.missingSecrets > 0 || p.missingIcons > 0) && (
        <ul className="setup-preview-after">
          {p.missingSecrets > 0 && (
            <li>{tn(p.missingSecrets, "1 saved secret its widgets use isn't on this server. Add it under Saved secrets after the restore.", "{n} saved secrets its widgets use aren't on this server. Add them under Saved secrets after the restore.")}</li>
          )}
          {p.missingIcons > 0 && <li>{tn(p.missingIcons, "1 uploaded icon isn't on this server, so that app shows its letter until you upload it again.", "{n} uploaded icons aren't on this server, so those apps show their letter until you upload them again.")}</li>}
        </ul>
      )}
      <p className="settings-note">{tx('Replace with {file}?', { file: <span className="mono">{file}</span> })}</p>
    </div>
  );
}
