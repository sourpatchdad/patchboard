import { loopbackHost } from '../../shared/loopback.ts';
import { t } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';

/** Under an address: localhost is this computer to a browser, and Patchboard itself to Patchboard's own container. Nothing for any other address. */
export function LocalhostNote({ address, link, beside }: { address: string | undefined; /** Opened by a click, not read by Patchboard. */ link?: boolean; /** The field stands beside its label. */ beside?: boolean }) {
  const own = useStore().snap?.self?.ownNetwork;
  const host = own ? loopbackHost(address) : null;
  if (!host) return null;
  return (
    <small className={beside ? 'setup-found' : 'localhost-note'} role="status">
      {link
        ? t("{host} opens only on the computer you're using, and Patchboard can't check it. Use your server's address instead.", { host })
        : t("From Patchboard's container, {host} is Patchboard itself. Use your server's address instead.", { host })}
    </small>
  );
}
