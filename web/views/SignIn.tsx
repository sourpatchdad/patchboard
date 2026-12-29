// Shown when the server asks for sign-in. Password mode gets a form; OIDC a
// button to the provider; forward mode means the reverse proxy should have
// signed you in, so it says so.

import { send } from '../lib/send.ts';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button.tsx';
import { Mark } from '../components/Mark.tsx';
import { markLang, t } from '../lib/i18n.ts';

export function SignIn({ mode }: { mode: 'password' | 'forward' | 'oidc' | 'removed' }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => new URLSearchParams(location.search).get('signin_error') ?? '');
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => markLang());
  useEffect(() => {
    if (mode !== 'oidc') return;
    void (async () => {
      const s = (await (await fetch('/api/session')).json()) as { provider?: string };
      if (s.provider) setProvider(s.provider);
    })();
  }, [mode]);

  // Every place the page is one of: the mark and the name, then what to do here.
  const head = (
    <h1 className="signin-name">
      <Mark />
      Patchboard
    </h1>
  );

  if (mode === 'oidc') {
    return (
      <div className="signin">
        {head}
        <p className="page-lede">{t('Sign in to see your server.')}</p>
        <a className="button board-save" href="/api/oidc/login">
          {provider ? t('Sign in with {provider}', { provider }) : t('Sign in')}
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
        <h1 className="page-title">{t('Sign in through your proxy')}</h1>
        <p className="page-lede">
          {t("Patchboard expects your reverse proxy (Authelia, Authentik, Cloudflare Access or similar) to sign you in and pass your name along. This request arrived without it. Open Patchboard through the proxy's address.")}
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
        const sent = await send('/api/login', { body: { password }, act: true, ms: 30_000 });
        setBusy(false);
        if (sent.ok) return location.reload();
        setError(sent.error);
        // A wrong password gets one short shake of the field, as a lock refuses a key; not on paper, and not where motion is turned down.
        if (!document.documentElement.hasAttribute('data-eink') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          field.current?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 320, easing: 'ease-out' });
        }
        // The button was disabled mid-request, which drops focus: put it back on the password, selected for retyping.
        requestAnimationFrame(() => field.current?.select());
      }}
    >
      {head}
      <p className="page-lede">{t('Sign in to see your server.')}</p>
      <label className="signin-field">
        <span>{t('Password')}</span>
        <input ref={field} className="field" type="password" aria-invalid={!!error || undefined} aria-describedby={error ? 'signin-error' : undefined} autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <Button kind="solid" type="submit" disabled={!password} busy={busy} working={t('Signing in...')}>
        {t('Sign in')}
      </Button>
      {error && (
        <p id="signin-error" className="crit-text" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
