// Settings, Connections, Sign-in and keys: how this server is set up, as
// Patchboard can tell (server/posture.ts). Plain rows, one line of
// explanation, and advice only when something is actually wrong.

import { useEffect, useState } from 'react';
import { Section } from './ui.tsx';
import { t as tr, tn } from '../lib/i18n.ts';
import { HELP } from '../lib/docs.ts';

interface Posture {
  signIn: 'none' | 'password' | 'forward' | 'oidc';
  provider?: string;
  signInFromEnv: boolean;
  readOnly: boolean;
  docker: 'socket' | 'address' | 'unreached';
  moreHosts: number;
  root: boolean | null;
  keys: 'file' | 'environment';
  fromEnv: string[];
  openToInternet: boolean;
  proxyUnnamed?: boolean;
  keyNotUsed?: boolean;
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="ledger-row">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function SecuritySummary() {
  const [p, setP] = useState<Posture | null>(null);
  useEffect(() => {
    fetch('/api/security')
      .then((r) => (r.ok ? r.json() : null))
      .then(setP, () => setP(null));
  }, []);
  // Not loaded, or not allowed: the sections below still say what they can.
  if (!p) return null;

  const signIn = { none: tr('Off'), password: tr('Password'), forward: tr('Reverse proxy'), oidc: p.provider ? `OIDC, ${p.provider}` : 'OIDC' }[p.signIn];
  const docker = { socket: tr('Through the Docker socket'), address: tr('Through the address in DOCKER_HOST'), unreached: tr('Not reached right now') }[p.docker];

  return (
    <Section title="Security">
      <dl className="ledger ledger-wrap">
        <Row k={tr('Sign-in')}>{p.signInFromEnv ? tr('{mode}, set in the environment', { mode: signIn }) : signIn}</Row>
        <Row k={tr('Changes')}>{p.readOnly ? tr('Read-only, set in the environment') : tr('Allowed')}</Row>
        <Row k="Docker">{p.moreHosts ? `${docker}, ${tn(p.moreHosts, 'and 1 more host', 'and {n} more hosts')}` : docker}</Row>
        {p.root !== null && <Row k={tr('Runs as')}>{p.root ? 'root' : tr('A user other than root')}</Row>}
        <Row k={tr('Saved secrets')}>{p.keys === 'environment' ? tr('Encrypted with PATCHBOARD_SECRET_KEY') : tr('Encrypted with secret.key in the data folder')}</Row>
        {p.fromEnv.length > 0 && (
          <Row k={tr('From the environment')}>
            <span className="security-env">{p.fromEnv.join(', ')}</span>
          </Row>
        )}
      </dl>
      {p.openToInternet && (
        <p className="crit-text" role="status">
          {tr("Someone reached Patchboard from the internet in the last day, and sign-in is off. Turn on a password below, or put it behind your proxy's sign-in.")}
        </p>
      )}
      {p.proxyUnnamed && (
        <p className="warn-text" role="status">
          {tr("A proxy is passing requests to Patchboard, so failed sign-ins count against everyone who comes through it. Set TRUSTED_PROXIES to the proxy's address so each visitor counts on their own.")}
        </p>
      )}
      {p.keyNotUsed && (
        <p className="warn-text" role="status">
          {tr("PATCHBOARD_SECRET_KEY doesn't open your saved secrets, so Patchboard is still using secret.key. Check the variable for a typo, or set CHANGE_SECRET_KEY=1 for one start to move them to it.")}
        </p>
      )}
      <p className="settings-note">
        {p.docker === 'socket' && `${tr('The Docker socket gives control of the whole server, even mounted read-only.')} `}
        <a href={HELP.install} target="_blank" rel="noreferrer">
          {tr('Choosing an install')}
        </a>
      </p>
    </Section>
  );
}
