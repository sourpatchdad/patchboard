// A certificate trusted on first use, as an app's page shows it: which one is
// trusted, and, when the address starts showing a different one, the way to
// trust it instead. Only you know whether you replaced it, so it waits for you.

import { useState } from 'react';
import { checkFor } from '../lib/services.ts';
import { t } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';
import { HoldButton } from './Hold.tsx';

export function CertChanged({ name }: { name: string }) {
  const { snap } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ck = checkFor(snap, name);
  if (!ck?.certChanged) return null;
  async function trust() {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/checks/trust', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ name }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cert-changed" role="status">
      <p>{t('{target} shows a different certificate from the one Patchboard trusted there. If you replaced it, trust the new one; if you didn’t, find out why first.', { target: ck.target })}</p>
      {!snap?.readOnly && (
        <HoldButton className="text-button" disabled={busy} hint={t('Hold to trust the certificate it shows now.')} onConfirm={() => void trust()}>
          {t('Trust the new certificate')}
        </HoldButton>
      )}
      {err && <p className="crit-text" role="alert">{err}</p>}
    </div>
  );
}
