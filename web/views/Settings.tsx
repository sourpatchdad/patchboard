// Settings: the list of sections, and which one shows. A wide screen keeps the
// list beside the section; a phone opens on the list, and a section opens from it.
// Each section is a file in ./settings and loads its own data when it shows.
// Connections and the catalog live on the server and are shared by every
// device; everything else is a per-device preference (appearance.ts).

import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLanding } from '../lib/landing.ts';
import { useStore } from '../lib/store.tsx';
import { msg, t as tr } from '../lib/i18n.ts';
import { useJson } from '../lib/api.ts';
import { usePhone } from '../lib/phone.ts';
import { sendOr } from '../lib/send.ts';
import { Button } from '../components/Button.tsx';
import { SignIn } from '../components/SignIn.tsx';
import { SecuritySummary } from '../components/SecuritySummary.tsx';
import { ApiKeys } from '../components/ApiKeys.tsx';
import { Devices } from '../components/Devices.tsx';
import { FinishSetup } from './settings/FinishSetup.tsx';
import { AppVersion } from './settings/AppVersion.tsx';
import { LookTab } from './settings/LookTab.tsx';
import { HomeTab } from './settings/HomeTab.tsx';
import { Integrations, NOTIFY } from './settings/Integrations.tsx';
import { SignedInAccounts } from './settings/SignedInAccounts.tsx';
import { SavedSecrets } from './settings/SavedSecrets.tsx';
import { CatalogCheck } from './settings/CatalogCheck.tsx';
import { SetupFile } from './settings/SetupFile.tsx';
import { FullBackup } from '../components/FullBackup.tsx';
import { Digest } from './settings/Digest.tsx';
import { Ignored } from './settings/Ignored.tsx';
import { Thresholds } from './settings/Thresholds.tsx';
import { Activity } from './settings/Activity.tsx';

type Tab = 'look' | 'home' | 'devices' | 'alerts' | 'connections' | 'activity';
type Part = 'integrations' | 'access' | 'apps' | 'backup';

/** One page of Settings. Its address is ?tab=, and ?part= inside Connections. */
interface Place { tab: Tab; part?: Part; label: string; about?: string }

const GROUPS: [string, Place[]][] = [
  [msg('This browser'), [
    { tab: 'look', label: msg('Look'), about: msg('This browser only. A new browser starts from the last look you saved.') },
    { tab: 'home', label: msg('Home'), about: msg("This browser only. A board's widgets are shared.") },
  ]],
  [msg('Shared'), [
    { tab: 'devices', label: msg('Devices'), about: msg('Wall tablets, e-ink panels and family phones, set up from here.') },
    { tab: 'alerts', label: msg('Alerts'), about: msg('What counts as trouble, and where you hear about it. Shared by every device.') },
    { tab: 'activity', label: msg('Activity'), about: msg('Who changed what, newest first.') },
  ]],
  [msg('Connections'), [
    { tab: 'connections', part: 'integrations', label: msg('All connections'), about: msg('Shared by every device.') },
    { tab: 'connections', part: 'access', label: msg('Sign-in and keys') },
    { tab: 'connections', part: 'apps', label: msg('App catalog') },
    { tab: 'connections', part: 'backup', label: msg('Backup') },
  ]],
];
const PLACES = GROUPS.flatMap(([, places]) => places);

const hrefOf = (p: Place) => `/settings?tab=${p.tab}${p.part && p.part !== 'integrations' ? `&part=${p.part}` : ''}`;

/** Signs this browser out, when there is a sign-in to leave. */
function SignOut() {
  const { data } = useJson<{ mode: string }>('/api/auth/settings');
  const [err, setErr] = useState('');
  if (data?.mode !== 'password' && data?.mode !== 'oidc') return null;
  const out = async () => {
    setErr('');
    const failed = await sendOr('/api/logout', { act: true });
    if (failed) return setErr(failed);
    location.assign('/');
  };
  return (
    <div className="settings-out">
      <Button kind="word" onClick={() => void out()}>{tr('Sign out')}</Button>
      {err && <span className="crit-text" role="alert">{err}</span>}
    </div>
  );
}

export function Settings() {
  const { hash, search, state } = useLocation();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const phone = usePhone();
  // A choice in the list drops ?setup=, ?import= and ?device=, which open one thing, once.
  const named = PLACES.find((p) => p.tab === params.get('tab') && (!p.part || p.part === (params.get('part') ?? 'integrations')))
    ?? PLACES.find((p) => p.tab === params.get('tab'));
  // Nothing chosen: a phone shows the list, a wide screen Look beside it.
  const place = named ?? (phone ? undefined : PLACES[0]);
  const { tab, part } = place ?? {};
  // The redirects below replace the address rather than add one, so Back
  // leaves Settings instead of landing on the redirect again.
  // The catalog, from an older #catalog link or the Homepage import link.
  useEffect(() => {
    if (hash !== '#catalog' && params.get('import') !== 'homepage') return;
    if (tab === 'connections' && part === 'apps') return;
    const next = new URLSearchParams(params);
    next.set('tab', 'connections');
    next.set('part', 'apps');
    next.delete('setup');
    next.delete('device');
    setParams(next, { replace: true });
  }, [hash, search]);
  // A way to be told about trouble lives under Alerts: a link to one in Connections lands there.
  useEffect(() => {
    const setup = params.get('setup');
    if (!setup || !NOTIFY.has(setup) || tab === 'alerts') return;
    const next = new URLSearchParams(params);
    next.set('tab', 'alerts');
    next.delete('part');
    next.delete('device');
    setParams(next, { replace: true });
  }, [search]);
  useLanding(!!useStore().snap && (tab === 'connections' || tab === 'home'));

  // Another section starts at its top. On a phone the focus goes with it: the link that was pressed is gone.
  const head = useRef<HTMLHeadingElement>(null);
  const key = place ? hrefOf(place) : '';
  const was = useRef(key);
  useEffect(() => {
    if (was.current === key) return;
    const from = was.current;
    was.current = key;
    if (!hash) window.scrollTo(0, 0);
    if (!phone) return;
    const back = !key && document.querySelector<HTMLElement>(`.settings-list a[href="${from}"]`);
    (back || head.current)?.focus({ preventScroll: !back });
  }, [key]);

  const list = (
    <nav className="settings-list" aria-label={tr('Settings')}>
      {GROUPS.map(([group, places]) => (
        <section key={group} aria-label={tr(group)}>
          <h2>{tr(group)}</h2>
          <ul>
            {places.map((p) => (
              <li key={hrefOf(p)}>
                <Link to={hrefOf(p)} state={{ list: phone }} aria-current={p === place ? 'page' : undefined}>{tr(p.label)}</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <SignOut />
    </nav>
  );

  if (!place) {
    return (
      <div className="page settings">
        <div className="page-head">
          <h1 className="page-title" ref={head} tabIndex={-1}>{tr('Settings')}</h1>
        </div>
        <FinishSetup />
        {list}
        <AppVersion />
      </div>
    );
  }

  return (
    <div className="page settings">
      {phone ? (
        <div className="page-head settings-head">
          {/* Back to the list it came from, or to the list for somebody who followed a link here. */}
          <Link
            to="/settings"
            className="settings-back"
            onClick={(e) => {
              if (!(state as { list?: boolean } | null)?.list) return;
              e.preventDefault();
              navigate(-1);
            }}
          >
            {tr('Settings')}
          </Link>
          <h1 className="page-title" ref={head} tabIndex={-1}>{tr(place.label)}</h1>
        </div>
      ) : (
        <>
          <div className="page-head">
            <h1 className="page-title">{tr('Settings')}</h1>
          </div>
          <FinishSetup />
        </>
      )}
      <div className="settings-body">
      {!phone && list}
      <div className="settings-main">
      {!phone && <h2 className="settings-title">{tr(place.label)}</h2>}
      {place.about && <p className="page-lede">{tr(place.about)}</p>}
      <div className="settings-grid" data-part={part}>
      {tab === 'look' && <LookTab />}
      {tab === 'home' && <HomeTab />}
      {tab === 'connections' && (
        <>
          {part === 'integrations' && (
            <>
              <Integrations />
              <SignedInAccounts />
            </>
          )}
          {part === 'access' && (
            <>
              <SecuritySummary />
              <SignIn />
              <SavedSecrets />
              <ApiKeys />
            </>
          )}
          {part === 'apps' && <CatalogCheck />}
          {part === 'backup' && (
            <>
              <FullBackup />
              <SetupFile />
            </>
          )}
        </>
      )}
      {tab === 'devices' && <Devices />}
      {tab === 'alerts' && (
        <>
          {/* Where you hear about trouble, and the weekly note sent there, side by side. */}
          <div className="alerts-top span-all">
            <Integrations which="notify" />
            <Digest />
          </div>
          <Thresholds />
          <Ignored />
        </>
      )}
      {tab === 'activity' && <Activity />}
      </div>
      </div>
      </div>
      {!phone && <AppVersion />}
    </div>
  );
}
