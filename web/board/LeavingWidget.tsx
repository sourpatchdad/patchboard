// Leaving soon: what Maintainerr deletes next, soonest first, so there's time
// to save it. Each row names the title (a film with its year, a show with its
// season), its collection and the day, and opens that collection in
// Maintainerr. It stays neutral: Needs attention already speaks up once a
// collection deletes something within 3 days, and this list is for the days
// before that. A line under the rows counts what else is set to delete.

import { leavingSoon } from '../../shared/leaving.ts';
import type { MaintainerrData } from '../../shared/types.ts';
import { Empty, Section } from '../components/ui.tsx';
import { t, tn } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { useSource } from '../lib/store.tsx';
import { useWidget } from './widget-context.ts';

/** The days Needs attention counts as soon: today, tomorrow and the day after. */
const NEAR = 2;

const whenText = (days: number) => (days === 0 ? t('Today') : days === 1 ? t('Tomorrow') : tn(days, 'In {n} day', 'In {n} days'));

export function LeavingWidget({ now }: { now: number }) {
  const { state, data } = useSource<MaintainerrData>('maintainerr');
  const { limit = 5 } = useWidget();
  if (!state || !data) return null;
  const { rows, more } = leavingSoon(data, limit, now);
  const all = `${data.webUrl}/collections`;
  const count = more.toLocaleString(locale());
  return (
    <Section title="Leaving soon" source={state} className="leaving" action={{ label: 'Open Maintainerr', href: all }}>
      {!rows.length && !more ? (
        <Empty>{t('Maintainerr has nothing set to delete.')}</Empty>
      ) : !rows.length ? (
        <Empty>{tn(more, "{n} item is set to delete. Its title didn't load.", "{n} items are set to delete. Their titles didn't load.", { n: count })}</Empty>
      ) : (
        <>
          <ul className="lv-list">
            {rows.map((x, i) => {
              const when = whenText(x.days);
              return (
                <li key={`${x.on}-${x.collection}-${x.title}-${i}`}>
                  <a className="lv" href={x.href} target="_blank" rel="noopener noreferrer" aria-label={`${x.title}${x.year ? ` (${x.year})` : ''}, ${x.collection}, ${when}`}>
                    <span className="lv-text">
                      <span className="lv-title">
                        {x.title}
                        {x.year ? <span className="lv-year"> {x.year}</span> : null}
                      </span>
                      <span className="lv-from">{x.collection}</span>
                    </span>
                    <span className={`lv-when${x.days <= NEAR ? ' is-near' : ''}`}>{when}</span>
                  </a>
                </li>
              );
            })}
          </ul>
          {more > 0 && (
            <a className="lv-more" href={all} target="_blank" rel="noopener noreferrer">
              {t('{n} more in Maintainerr', { n: count })}
            </a>
          )}
        </>
      )}
    </Section>
  );
}
