// Shown when the server asks for sign-in. Password mode gets a form; OIDC a
// button to the provider; forward mode means the reverse proxy should have
// signed you in, so it says so.

import { useEffect, useRef, useState } from 'react';
import { Busy } from '../components/Busy.tsx';
import { t } from '../lib/i18n.ts';

export function SignIn({ mode }: { mode: 'password' | 'forward' | 'oidc' | 'removed' }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => new URLSearchParams(location.search).get('signin_error') ?? '');
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState('your identity provider');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mode !== 'oidc') return;
    void (async () => {
      const s = (await (await fetch('/api/session')).json()) as { provider?: string };
      if (s.provider) setProvider(s.provider);
    })();
  }, [mode]);

  if (mode === 'oidc') {
    return (
      <div className="signin">
        <h1 className="page-title">Patchboard</h1>
        <p className="page-lede">Sign in to see your server.</p>
        <a className="button board-save" href="/api/oidc/login">
          Sign in with {provider}
        </a>
        {error && (
          <p className="crit-text" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (mode === 'removed') {
    return (
      <div className="signin">
        <h1 className="page-title">{t('This device was removed')}</h1>
        <p className="page-lede">{t('Its link to Patchboard no longer works. A new link from Settings, Devices brings it back.')}</p>
      </div>
    );
  }

  if (mode === 'forward') {
    return (
      <div className="signin">
        <h1 className="page-title">Sign in through your proxy</h1>
        <p className="page-lede">
          Patchboard expects your reverse proxy (Authelia, Authentik, Cloudflare Access or similar) to sign you in and pass your name along. This request
          arrived without it. Open Patchboard through the proxy's address.
        </p>
      </div>
    );
  }

  return (
    <form
      className="signin"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ password }) });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setBusy(false);
        if (res.ok) return location.reload();
        setError(body.error ?? 'Sign-in failed.');
        // A wrong password gets one short shake of the field, as a lock refuses a key; not on paper, and not where motion is turned down.
        if (!document.documentElement.hasAttribute('data-eink') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          field.current?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 320, easing: 'ease-out' });
        }
        // The button was disabled mid-request, which drops focus: put it back on the password, selected for retyping.
        requestAnimationFrame(() => field.current?.select());
      }}
    >
      <h1 className="page-title">Patchboard</h1>
      <p className="page-lede">Sign in to see your server.</p>
      <label className="signin-field">
        <span>Password</span>
        <input ref={field} className="field" type="password" aria-invalid={!!error || undefined} aria-describedby={error ? 'signin-error' : undefined} autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button type="submit" className="button board-save" disabled={busy || !password}>
        <Busy on={!!(busy)} word={'Signing in...'}>Sign in</Busy>
      </button>
      {error && (
        <p id="signin-error" className="crit-text" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
