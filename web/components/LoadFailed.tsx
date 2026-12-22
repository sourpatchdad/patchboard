import { useState } from 'react';
import { t } from '../lib/i18n.ts';

/**
 * A Settings section that couldn't load: why, and a way to ask again. The
 * section keeps what it last showed around this line.
 */
export function LoadFailed({ text, retry }: { text: string; retry: () => unknown }) {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    setBusy(true);
    try {
      await retry();
    } finally {
      setBusy(false);
    }
  };
  return (
    <p className="crit-text load-failed" role="alert">
      <span>{text}</span>
      <button type="button" className="text-button" disabled={busy} onClick={() => void again()}>
        {t('Try again')}
      </button>
    </p>
  );
}
