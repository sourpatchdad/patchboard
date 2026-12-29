// Patchboard's version at the foot of Home. Quiet when current; "Update to
// v1.2.0" when a newer release is out; "What's new in v1.2.0" once after an
// update. Either opens a sheet with what each release changed and, where
// Patchboard can update itself, the button that does it.

import { lazy, Suspense, useEffect, useState } from 'react';
import type { SelfRelease } from '../../shared/types.ts';
import { compareVersions, showVersion } from '../../shared/version.ts';
import { useJson } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';

const SEEN = 'pb-seen-version';
const WhatsNew = lazy(() => import('./WhatsNewSheet.tsx'));

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN);
  } catch {
    return null;
  }
}

function markSeen(version: string): void {
  try {
    localStorage.setItem(SEEN, version);
  } catch {
    // Private mode: the "what's new" note just shows again next time.
  }
}

/** `newsOnly`: say nothing while this version is current and already seen (the board's foot). */
export function VersionLine({ newsOnly = false }: { newsOnly?: boolean } = {}) {
  const { snap } = useStore();
  const { data } = useJson<{ version: string; releases: SelfRelease[] }>('/api/self/releases');
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  const me = snap?.self;
  const version = me?.version ?? '';

  // A first visit has nothing new to announce: remember this version quietly.
  useEffect(() => {
    if (version && seen === null) {
      markSeen(version);
      setSeen(version);
    }
  }, [version, seen]);

  // A household device has nothing to update.
  if (!me || snap.household) return null;
  const releases = data?.releases ?? [];
  const newer = releases.filter((r) => compareVersions(r.version, version) > 0);
  const newImage = !!(me.container && snap.updates[me.container]);
  const fresh = !!seen && compareVersions(version, seen) > 0;
  if (newsOnly && !newer.length && !newImage && !fresh) return null;
  const label = newer.length ? t('Update to v{version}', { version: newer[0].version }) : newImage ? t('A newer image is out') : fresh ? t("What's new in v{version}", { version: showVersion(version) }) : `Patchboard v${showVersion(version)}`;

  return (
    <>
      <button type="button" className={`text-button version-line ${newer.length || newImage || fresh ? 'is-news' : ''}`} aria-haspopup="dialog" aria-label={t("{label}: what's new", { label: newer.length || newImage ? label : `Patchboard v${showVersion(version)}` })} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <Suspense fallback={null}>
          <WhatsNew
            version={version}
            releases={releases}
            newer={newer}
            newImage={newImage}
            onClose={() => {
              setOpen(false);
              markSeen(version);
              setSeen(version);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
