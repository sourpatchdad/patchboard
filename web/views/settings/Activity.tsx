import { useEffect, useState } from 'react';
import { getJson } from '../../lib/get-json.ts';
import { INTEGRATIONS } from '../../../shared/integrations.ts';
import { agoLong } from '../../lib/format.ts';
import { msg, t as tr } from '../../lib/i18n.ts';
import { Section } from '../../components/ui.tsx';
import { LoadFailed } from '../../components/LoadFailed.tsx';

interface AuditRow {
  id: number;
  at: number;
  who: string;
  action: string;
  target: string;
  detail?: string;
}

const ACTION_TEXT: Record<string, string> = {
  'container.restart': msg('restarted'),
  'container.stop': msg('stopped'),
  'container.start': msg('started'),
  'container.update': msg('updated'),
  'container.rollback': msg('rolled back an update'),
  'board.save': msg('saved the Home board'),
  'board.reset': msg('reset the Home board'),
  'apps.order': msg('rearranged the apps'),
  'apps.order.reset': msg('put the apps back in catalog order'),
  'secret.set': msg('saved the key'),
  'secret.delete': msg('removed the key'),
  'icon.upload': msg('uploaded an icon'),
  'pages.save': msg('customized a page'),
  'menu.save': msg('changed the menu'),
  'setup.import': msg('restored a setup file'),
  'apps.import-homepage': msg('imported a Homepage setup'),
  'backup.made': msg('made a full backup'),
  'backup.restoring': msg('started restoring a full backup'),
  'backup.restored': msg('restored a full backup'),
  'backup.putting-back': msg('started going back to before the restore'),
  'backup.put-back': msg('went back to before the restore'),
  'backup.previous-deleted': msg('deleted the copy from before the restore'),
  'update.dismiss': msg('dismissed an image update mark for'),
  'trakt.connect': msg('started a Trakt sign-in'),
  'trakt.disconnect': msg('disconnected Trakt'),
  'auth.signin': msg('signed in'),
  'household.add': msg('made a household link'),
  'household.remove': msg('removed a household device'),
  'household.join': msg('opened its household link'),
  'household.names': msg('changed what household devices are told'),
  'household.view': msg('changed what a household device shows'),
  'auth.failed': msg('failed to sign in'),
  'auth.hosts': msg('changed the addresses Patchboard answers on'),
  'auth.off': msg('turned sign-in off'),
  'board.add': msg('added a board'),
  'board.delete': msg('deleted a board'),
  'brand.save': msg('renamed the dashboard'),
  'setup.save': msg('saved the settings for'),
  'setup.find-key': msg('connected with the key from its settings'),
  'digest.save': msg('changed the weekly summary'),
  'update.hold': msg('held the version of'),
  'update.release': msg('released the version hold on'),
  'digest.send': msg('sent the weekly summary'),
  'setup.remove': msg('removed the connection'),
  'setup.test': msg('tested the connection to'),
  'setup.thresholds': msg('changed the alert thresholds'),
  'wake': msg('woke'),
  'downloads.pause': msg('paused every download in'),
  'downloads.resume': msg('resumed every download in'),
  'downloads.altspeed': msg('switched alternative speed limits in'),
  'downloads.item.pause': msg('paused'),
  'downloads.item.resume': msg('resumed'),
  'downloads.item.remove': msg('removed the download'),
  'arr.search': msg('searched again for'),
  'arr.retry': msg('tried another release for'),
  'arr.remove': msg('removed from the queue'),
  'requests.approve': msg('approved'),
  'requests.decline': msg('declined'),
  'ha.toggle': msg('switched'),
  'ha.run': msg('ran'),
  'proxmox.start': msg('started'),
  'proxmox.shutdown': msg('shut down'),
  'proxmox.reboot': msg('rebooted'),
};

/** What an action was done to, in words: a title or name over an id. */
function auditSubject(r: AuditRow): string | undefined {
  if (r.action.startsWith('auth.') || r.action.startsWith('backup.') || r.action === 'apps.import-homepage') return undefined;
  if (r.action.startsWith('requests.')) return r.detail || tr('request {id}', { id: r.target });
  if (r.action.startsWith('setup.') && r.action !== 'setup.thresholds' && r.action !== 'setup.import') return INTEGRATIONS.find((i) => i.id === r.target)?.name ?? r.target;
  return r.detail && (r.action.startsWith('downloads.item.') || r.action.startsWith('arr.')) ? r.detail : r.target;
}

/** Who changed what, newest first: every action, update, board edit and sign-in. */
export function Activity() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const load = () =>
    getJson<AuditRow[]>('/api/audit').then((r) => {
      if ('data' in r && Array.isArray(r.data)) {
        setRows(r.data);
        setLoadErr('');
      } else setLoadErr(('error' in r && r.error) || tr("Can't reach Patchboard."));
    });
  useEffect(() => {
    void load();
  }, []);
  return (
    <Section title="Activity" named count={rows ? tr('{n} recent', { n: rows.length }) : undefined} className="span-all">
      {loadErr ? (
        <LoadFailed text={loadErr} retry={load} />
      ) : !rows ? null : !rows.length ? (
        <p className="settings-note">{tr('Nothing yet. Container actions, updates, board changes and sign-ins show here, with who did each.')}</p>
      ) : (
        <ul className="audit">
          {rows.slice(0, 60).map((r) => (
            <li key={r.id}>
              <span className={`mono audit-who${r.who === 'local' ? ' is-local' : ''}`}>{r.who}</span>
              <span>
                {ACTION_TEXT[r.action] ? tr(ACTION_TEXT[r.action]) : r.action.replace(/[._]/g, ' ')}
                {auditSubject(r) && !['board.save', 'board.reset', 'apps.order', 'apps.order.reset', 'icon.upload', 'pages.save', 'menu.save', 'brand.save', 'trakt.connect', 'trakt.disconnect', 'setup.import', 'setup.thresholds'].includes(r.action) && (
                  <>
                    {' '}
                    <span className={r.action.startsWith('container.') || r.action.startsWith('secret.') || r.action.startsWith('update.') ? 'ident' : undefined}>{auditSubject(r)}</span>
                  </>
                )}
                {r.detail && r.action.startsWith('auth.') ? <span className="ledger-aside"> {tr('from {place}', { place: r.detail })}</span> : null}
              </span>
              <time>{agoLong(r.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
