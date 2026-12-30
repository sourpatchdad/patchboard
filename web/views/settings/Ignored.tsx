import { Link } from 'react-router-dom';
import { IgnoreButtons } from '../../components/Actions.tsx';
import { Section } from '../../components/ui.tsx';
import { t } from '../../lib/i18n.ts';
import { useStore } from '../../lib/store.tsx';

/** Settings, Alerts: every container ignored by hand, with the way back. None ignored, nothing shown. */
export function Ignored() {
  const { snap } = useStore();
  const names = [...(snap?.ignored ?? [])].sort();
  if (!snap || !names.length) return null;
  const always = new Set(snap.ignoredAlways);
  return (
    <Section title="Ignored containers">
      <ul className="settings-ignored">
        {names.map((n) => (
          <li key={n}>
            <Link to={`/c/${encodeURIComponent(n)}`}>{n}</Link>
            <span className="settings-note">{always.has(n) ? t('Always') : t('Until it runs again')}</span>
            {!snap.readOnly && <IgnoreButtons name={n} ignored stopped quiet />}
          </li>
        ))}
      </ul>
    </Section>
  );
}
