import { useEffect, useState } from 'react';
import { getJson } from '../../lib/get-json.ts';
import { Link, useLocation } from 'react-router-dom';
import type { CatalogAudit } from '../../../shared/types.ts';
import { useStore } from '../../lib/store.tsx';
import { t as tr, tn, tx } from '../../lib/i18n.ts';
import { copyText } from '../../lib/copy.ts';
import { HomepageImport } from '../../components/HomepageImport.tsx';
import { LoadFailed } from '../../components/LoadFailed.tsx';

/** Catalog vs. Docker: entries pointing at nothing, and apps not listed yet. */
export function CatalogCheck() {
  const [copied, setCopied] = useState(false);
  const readOnly = !!useStore().snap?.readOnly;
  const [adoptState, setAdoptState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [adoptErr, setAdoptErr] = useState('');
  // First run links here with ?import=homepage to open the import straight away.
  const { search } = useLocation();
  const [importing, setImporting] = useState(() => new URLSearchParams(search).get('import') === 'homepage');
  const adoptYaml = async () => {
    setAdoptState('busy');
    setAdoptErr('');
    try {
      const res = await fetch('/api/catalog/adopt', { method: 'POST', headers: { 'x-patchboard': 'action' } });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setAdoptState('done');
    } catch (e) {
      // Inline, as every other refusal is.
      setAdoptErr((e as Error).message);
      setAdoptState('idle');
    }
  };
  const [audit, setAudit] = useState<CatalogAudit | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const load = () =>
    getJson<CatalogAudit>('/api/catalog/audit').then((r) =>
      'data' in r && Array.isArray(r.data.missing) && Array.isArray(r.data.discovered) ? setAudit(r.data) : setLoadErr(('error' in r && r.error) || tr("Can't reach Patchboard.")),
    );
  useEffect(() => {
    void load();
  }, []);
  if (!audit)
    return loadErr ? (
      <section className="section span-all" id="catalog">
        <header className="section-head">
          <h2>{tr('Catalog')}</h2>
        </header>
        <LoadFailed text={loadErr} retry={load} />
      </section>
    ) : null;
  const clean = !audit.missing.length && !audit.discovered.length;
  const discoveredParts = { link: <Link to="/apps?arrange=1">{tr('Apps, Edit apps')}</Link>, services: <code>services:</code> };
  return (
    <section className="section span-all" id="catalog">
      <header className="section-head">
        <h2>{tr('Catalog')}</h2>
        <span className="section-count">{(audit.yamlApps ?? 0) > 0 ? 'config/services.yaml' : 'apps saved in Patchboard'}</span>
      </header>
      <p className="settings-note">
        {tx('Keep your catalog in git? {download} writes the apps as you arranged them here, with groups, order, icons and apps you added. Hidden apps and live numbers stay in Patchboard.', {
          download: (
            <a href="/api/catalog/yaml" download>
              {tr('Download services.yaml')}
            </a>
          ),
        })}
      </p>
      {(audit.yamlApps ?? 0) > 0 && !readOnly && (
        <div className="adopt">
          <p>
            <strong>
              {audit.yamlLinks
                ? tr('services.yaml lists {apps} and {links}.', { apps: tn(audit.yamlApps ?? 0, '{n} app', '{n} apps'), links: tn(audit.yamlLinks, '{n} link', '{n} links') })
                : tn(audit.yamlApps ?? 0, 'services.yaml lists {n} app.', 'services.yaml lists {n} apps.')}
            </strong>{' '}
            {tr('Copy them into Patchboard with their groups, order, icons and checks, then delete the file yourself. Patchboard never edits it.')}
          </p>
          <button type="button" className="button" disabled={adoptState === 'busy'} onClick={() => void adoptYaml()}>
            {adoptState === 'busy' ? tr('Copying...') : adoptState === 'done' ? tr('Copied. Safe to delete services.yaml') : tr('Copy into Patchboard')}
          </button>
          {adoptErr && <p className="crit-text" role="alert">{adoptErr}</p>}
        </div>
      )}
      {!readOnly && (
        <div className="adopt">
          <p>
            <strong>{tr('Coming from Homepage?')}</strong>{' '}{tr('Paste its services.yaml and bookmarks.yaml, and the apps, groups, icons and links come over beside what you have.')}
          </p>
          <button type="button" className="button button-quiet" onClick={() => setImporting(true)}>
            {tr('Import from Homepage')}
          </button>
        </div>
      )}
      {importing && <HomepageImport onClose={() => setImporting(false)} />}
      {clean && <p className="settings-note">{tr('Every catalog entry matches a container, and every running app is listed.')}</p>}
      {audit.missing.length > 0 && (
        <dl className="ledger">
          {audit.missing.map((m) => (
            <div className="ledger-row" key={m.service}>
              <dt>{m.service}</dt>
              <dd>
                <span className="warn-text">
                  {tx('No container named {name}', { name: <span className="mono">{m.container}</span> })}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {audit.discovered.length > 0 && (
        <>
          <p className="settings-note">
            {audit.discovered.length === 1
              ? tx("One running app isn't listed. Add it in one click from {link}, or paste this entry under a group's {services} in services.yaml.", discoveredParts)
              : tx("{n} running apps aren't listed. Add them in one click from {link}, or paste these entries under a group's {services} in services.yaml.", { ...discoveredParts, n: audit.discovered.length })}
          </p>
          <div className="rb-body">
            <pre>
              <code>{audit.yaml}</code>
              <button
                type="button"
                className="copy"
                onClick={async () => {
                  if (!(await copyText(audit.yaml ?? ''))) return;
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                }}
              >
                {copied ? tr('Copied') : tr('Copy')}
              </button>
            </pre>
          </div>
        </>
      )}
    </section>
  );
}
