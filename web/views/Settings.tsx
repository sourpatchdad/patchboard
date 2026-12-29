// Settings: the tabs, the parts of Connections, and which section each shows.
// Each section is a file in ./settings and loads its own data when it shows.
// Connections and the catalog live on the server and are shared by every
// device; everything else is a per-device preference (appearance.ts).

import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useUrlChoice } from '../lib/url.ts';
import { useLanding } from '../lib/landing.ts';
import { useStore } from '../lib/store.tsx';
import { msg, t as tr } from '../lib/i18n.ts';
import { tabKeys } from '../lib/tabs.ts';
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
const PARTS: [Part, string][] = [
  ['integrations', msg('All connections')],
  ['access', msg('Sign-in and keys')],
  ['apps', msg('App catalog')],
  ['backup', msg('Backup')],
];
const TABS: [Tab, string, string][] = [
  ['look', msg('Look'), msg('This browser only. A new browser starts from the last look you saved.')],
  ['home', msg('Home'), msg("This browser only. A board's widgets are shared.")],
  ['devices', msg('Devices'), msg('Wall tablets, e-ink panels and family phones, set up from here.')],
  ['alerts', msg('Alerts'), msg('What counts as trouble, and where you hear about it. Shared by every device.')],
  ['connections', msg('Connections'), msg('Shared by every device.')],
  ['activity', msg('Activity'), msg('Who changed what, newest first.')],
];

export function Settings() {
  // ?setup= and ?import= open one thing, once: choosing another tab or part lets it go.
  const [tab, setTab] = useUrlChoice<Tab>('tab', ['look', 'home', 'devices', 'alerts', 'connections', 'activity'], 'look', true, ['part', 'device', 'setup', 'import']);
  // Connections is four pages in one: each part on its own, so none is a long scroll away.
  const [part, setPart] = useUrlChoice<Part>('part', ['integrations', 'access', 'apps', 'backup'], 'integrations', true, ['setup', 'import']);
  const { hash, search } = useLocation();
  const [params, setParams] = useSearchParams();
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

  return (
    <div className="page settings">
      <div className="page-head">
        <h1 className="page-title">{tr('Settings')}</h1>
      </div>
      <FinishSetup />
      <div className="seg settings-tabs" role="tablist" aria-label={tr('Settings')} onKeyDown={tabKeys}>
        {TABS.map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-controls="settings-panel" tabIndex={tab === v ? 0 : -1} aria-selected={tab === v} onClick={() => setTab(v)}>
            {tr(label)}
          </button>
        ))}
      </div>
      <p className="page-lede">{tr(TABS.find((t) => t[0] === tab)![2])}</p>

      <div className="settings-grid" id="settings-panel" role="tabpanel" aria-label={tr(TABS.find((t) => t[0] === tab)![1])}>
      {tab === 'look' && <LookTab />}
      {tab === 'home' && <HomeTab />}
      {tab === 'connections' && (
        <>
          <div className="seg settings-tabs settings-parts span-all" role="tablist" aria-label={tr('Connections')} onKeyDown={tabKeys}>
            {PARTS.map(([v, label]) => (
              <button key={v} type="button" role="tab" aria-controls="settings-panel" tabIndex={part === v ? 0 : -1} aria-selected={part === v} onClick={() => setPart(v)}>
                {tr(label)}
              </button>
            ))}
          </div>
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
      <AppVersion />
    </div>
  );
}
