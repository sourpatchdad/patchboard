// Settings, Connections, Backup: what a setup file would put in place, before
// the hold that replaces anything. The server reads and checks the file the
// same way Replace does (POST /api/setup/preview, server/restore.ts), so a
// file it previews is a file it will take.

import { t as tr, tn, tx } from '../lib/i18n.ts';
import { clock, shortDate } from '../lib/format.ts';

export interface SetupPreviewData {
  exportedAt: string | null;
  name: string;
  boards: number;
  widgets: number;
  apps: number;
  groups: number;
  pages: number;
  menu: boolean | null;
  notes: number | null;
  thresholds: number | null;
  missingSecrets: number;
  missingIcons: number;
  unknownWidgets?: number;
  unreadBoards?: number;
  unknownParts?: string[];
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
  const stays = tr('Not in the file, so nothing changes');
  return (
    <div className="setup-preview" role="group" aria-label={tr('What this file brings')}>
      <p className="setup-preview-file">
        <span className="mono">{file}</span>
        {!Number.isNaN(at) && <span className="setup-preview-when"> {tr('saved {date}, {time}', { date: shortDate(at), time: clock(at) })}</span>}
      </p>
      <dl className="ledger ledger-wrap">
        <Row k={tr('Boards')}>{tn(p.widgets, '{boards}, with 1 widget', '{boards}, with {n} widgets', { boards: p.boards })}</Row>
        <Row k={tr('Apps')}>{tn(p.groups, '{apps}, in 1 group', '{apps}, in {n} groups', { apps: p.apps })}</Row>
        <Row k={tr('Page settings')}>{p.pages || tr('None, so every page goes back to its default')}</Row>
        <Row k={tr('Menu')}>{p.menu === null ? stays : p.menu ? tr('Its own order') : tr('The usual one')}</Row>
        <Row k={tr('Notes')}>{p.notes === null ? stays : p.notes}</Row>
        <Row k={tr('Alert thresholds')}>{p.thresholds === null ? stays : p.thresholds ? tn(p.thresholds, '1 changed from the default', '{n} changed from the default') : tr('All at the default')}</Row>
        <Row k={tr('Name')}>{p.name || tr('None, so the name goes back to Patchboard')}</Row>
      </dl>
      <p className="settings-note">
        {tr('Replace swaps these in for the ones on this server. Connections, saved secrets, sign-in, the look, household devices and history stay as they are.')}
      </p>
      {(p.missingSecrets > 0 || p.missingIcons > 0 || !!p.unknownWidgets || !!p.unreadBoards || !!p.unknownParts?.length) && (
        <ul className="setup-preview-after">
          {p.missingSecrets > 0 && (
            <li>{tn(p.missingSecrets, "1 saved secret the file's widgets use isn't on this server. Add it under Saved secrets after restoring.", "{n} saved secrets the file's widgets use aren't on this server. Add them under Saved secrets after restoring.")}</li>
          )}
          {p.missingIcons > 0 && <li>{tn(p.missingIcons, "1 uploaded icon isn't on this server, so that app shows its letter until you upload it again.", "{n} uploaded icons aren't on this server, so those apps show their letter until you upload them again.")}</li>}
          {!!p.unknownWidgets && <li>{tn(p.unknownWidgets, '1 widget needs a newer Patchboard. It stays on its board with its settings.', '{n} widgets need a newer Patchboard. They stay on their boards with their settings.')}</li>}
          {!!p.unreadBoards && <li>{tn(p.unreadBoards, "1 board can't be read by this Patchboard. It's kept as it is.", "{n} boards can't be read by this Patchboard. They're kept as they are.")}</li>}
          {!!p.unknownParts?.length && <li>{tx("This Patchboard doesn't know these parts of the file, so they're left out: {parts}", { parts: <span className="mono">{p.unknownParts.join(', ')}</span> })}</li>}
        </ul>
      )}
      <p className="settings-note">{tx("Replace this server's setup with {file}?", { file: <span className="mono">{file}</span> })}</p>
    </div>
  );
}
