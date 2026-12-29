// The patch row: every service as a jack on a patch bay, grouped into bays
// with a scribble-strip label under each jack. The LED before the label shows
// container state; clicking a jack opens the service.

import { useId, useRef } from 'react';
import { useEdgeFade } from '../lib/edge-fade.ts';
import { Link } from 'react-router-dom';
import { numberText, useAppNumbers } from '../lib/appstats.ts';
import { useStore } from '../lib/store.tsx';
import { t } from '../lib/i18n.ts';
import { usePhone } from '../lib/phone.ts';
import { phoneCatalog } from '../../shared/order.ts';
import { checkFor, checkText, containerMap, isExternal, idleText, jackState, jackStateText, tapeLabel } from '../lib/services.ts';
import { Roving } from './Roving.tsx';
import { Icon } from './ui.tsx';
import { alertLevelFor } from '../lib/attention.ts';

/** `groups`: only these app groups (a board's own choice); every group when absent. */
export function PatchRow({ names: wantNames = false, groups }: { names?: boolean; groups?: string[] }) {
  // A phone has no room for a name under every icon: they crowd or cut off. The icon says
  // which app it is; an app in trouble still gets its name, as with icons alone.
  const phone = usePhone();
  const names = wantNames && !phone;
  const { snap } = useStore();
  const nums = useAppNumbers();
  const id = useId();
  const nav = useRef<HTMLElement>(null);
  // A row that swipes sideways (a phone) fades at its edge while more waits.
  useEdgeFade(nav, '.bay-jacks');
  if (!snap) return <div className="patchrow patchrow-loading" aria-hidden />;
  const containers = containerMap(snap);
  const shown = (phone ? phoneCatalog(snap.catalog) : snap.catalog).groups.filter((g) => g.services.length && (!groups || groups.includes(g.name)));
  // No apps yet: nothing to draw. The welcome panel says how to add them.
  if (!shown.length) return null;

  return (
    <nav ref={nav} className={`patchrow ${names ? '' : 'icons-only'}`} aria-label={t('Services')}>
      {shown.map((g, i) => {
        // A running app with a problem named on it reads amber or red, as Needs attention has it.
        const states = g.services.map((s) => {
          const base = jackState(s, containers, checkFor(snap, s.name));
          const raised = alertLevelFor(snap.alerts, s);
          return base === 'up' && raised ? (raised === 'crit' ? 'down' : 'warn') : base;
        });
        const trouble = g.services.map((s, n) => ({ name: s.name, state: states[n] })).filter((x) => x.state === 'down' || x.state === 'warn');
        return (
        // A group named by its bay label, so a screen reader says "Acquire" on the way in.
        <div className="bay" key={g.name} role="group" aria-labelledby={`${id}-bay-${i}`}>
          <span className="bay-name" id={`${id}-bay-${i}`}>{g.name}</span>
          <Roving className="bay-jacks">
            {g.services.map((s, n) => {
              const ck = checkFor(snap, s.name);
              const state = states[n];
              const words = state === 'idle' ? idleText(containers.get(s.container!)!) : t(jackStateText[state]);
              const live = numberText(nums[s.name])?.text;
              const label = `${s.name}${live ? `: ${live}` : ''}, ${ck && !ck.ok ? checkText(ck) : words}${ck?.ok ? `, ${checkText(ck)}` : ''}`;
              const inner = (
                <>
                  <span className="jack-socket">
                    <Icon name={s.name} icon={s.icon} size={30} />
                  </span>
                  {/* Trouble is said beside the name, never on top of the icon. */}
                  <span className="jack-label"><span className="jack-led" />{tapeLabel(s)}</span>
                </>
              );
              if (s.href && isExternal(s.href)) {
                return (
                  <a key={s.name} className="jack" data-state={state} data-name={numberText(nums[s.name]) ? `${s.name}: ${numberText(nums[s.name])!.text}` : s.name} href={s.href} target="_blank" rel="noreferrer" title={label} aria-label={label}>
                    {inner}
                  </a>
                );
              }
              if (s.container) {
                return (
                  <Link key={s.name} className="jack" data-state={state} data-name={numberText(nums[s.name]) ? `${s.name}: ${numberText(nums[s.name])!.text}` : s.name} to={`/c/${s.container}`} title={`${label}. ${t('Open details')}`} aria-label={`${label}. ${t('Open details')}`}>
                    {inner}
                  </Link>
                );
              }
              return (
                <span key={s.name} className="jack" data-state={state} data-name={numberText(nums[s.name]) ? `${s.name}: ${numberText(nums[s.name])!.text}` : s.name} title={label}>
                  {inner}
                </span>
              );
            })}
          </Roving>
          {/* No room for a whole name under a phone's icon: the apps in trouble are named once, under their row.
              Each icon's own label already says it to a screen reader. */}
          {phone && trouble.length > 0 && (
            <p className="bay-trouble" aria-hidden>
              {trouble.map((x) => (
                <span key={x.name} data-state={x.state}>
                  <span className="jack-led" />
                  {x.name}
                </span>
              ))}
            </p>
          )}
        </div>
        );
      })}
    </nav>
  );
}
