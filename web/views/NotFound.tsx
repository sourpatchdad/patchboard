// An unknown address with direct links back to the dashboard.

import { useEffect } from 'react';
import { setPageName } from '../lib/appearance.ts';
import { t, tx } from '../lib/i18n.ts';
import { Link, useLocation } from 'react-router-dom';

export function NotFound() {
  const { pathname } = useLocation();
  useEffect(() => {
    setPageName(t('Not found'));
    return () => setPageName('');
  }, []);
  return (
    <div className="page not-found">
      <h1 className="page-title">{t('Nothing here.')}</h1>
      <p>
        {tx('Patchboard has no page at {address}. A link may be old, or the address has a typo.', { address: <code>{pathname}</code> })}
      </p>
      <p className="not-found-links">
        <Link to="/">{t('Home')}</Link>
        <Link to="/stacks">{t('Stacks')}</Link>
        <Link to="/apps">{t('Apps')}</Link>
        <Link to="/settings">{t('Settings')}</Link>
      </p>
    </div>
  );
}
