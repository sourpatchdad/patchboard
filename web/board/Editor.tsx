// A widget's settings, beside the card they change. The card on the board is
// the preview: it follows every change with your own data.
//
// One editor for a new widget, one being arranged, and one opened from a board
// at rest (`alone`), which saves by itself.

import { type Widget, widgetInfo } from '../../shared/board.ts';
import { Button } from '../components/Button.tsx';
import { ConnectOne, providersFor } from '../components/ConnectOne.tsx';
import { Panel } from '../components/Panel.tsx';
import { ask } from '../lib/ask.ts';
import { t } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';
import { appsFor, waitsForApp, widgetReads } from './Gallery.tsx';
import { type SizeHere, WidgetOptions } from './WidgetOptions.tsx';

export function Editor({ w, alone, fresh, phone, columns, size, fitShows, changed, error, note, busy, onWidget, onClose, onSave }: {
  w: Widget;
  /** Opened from the board at rest: Save keeps this change and Cancel drops it. */
  alone: boolean;
  /** Just added: says what the widget is for. */
  fresh: boolean;
  phone: boolean;
  columns: number;
  size: SizeHere;
  fitShows?: number;
  /** Something here isn't saved. */
  changed: boolean;
  error: string;
  /** Something to know about the last save. */
  note?: string;
  busy: boolean;
  onWidget: (w: Widget) => void;
  onClose: () => void;
  /** Save the board. Without it the bar under the board has Save. */
  onSave?: () => void;
}) {
  const { snap } = useStore();
  const info = widgetInfo(w.type);
  const name = w.config?.title || t(info.name);
  const reads = widgetReads(w.type);
  const leave = async () => {
    if (alone && changed && !(await ask({ title: t('Leave without saving?'), about: t("Your changes to {name} aren't saved.", { name }), no: t('Keep editing'), yes: t('Leave without saving') }))) return;
    onClose();
  };
  return (
    <Panel
      title={name}
      name={t('Edit {name}', { name })}
      close={alone ? t('Cancel') : t('Done')}
      onClose={onClose}
      onEscape={() => void leave()}
      beside={`w-${w.id}`}
      revealOn={size.span}
      // A new card is where the work goes on, not the button that added it.
      onward={fresh}
      back={[...['.cell-settings', '.cell-edit'].map((at) => `#w-${CSS.escape(w.id)} ${at}`), '.arr-open', '.board-acts button', '.board-foot button'].map((at) => () => document.querySelector(at))}
      foot={onSave && (
        <>
          {error && <p className="crit-text" role="alert">{error}</p>}
          {note && !error && <p className="settings-note" role="status">{note}</p>}
          <Button kind="solid" busy={busy} working={busy ? t('Saving...') : undefined} onClick={onSave}>{alone ? t('Save') : t('Save board')}</Button>
        </>
      )}
    >
      {fresh && <p className="settings-note">{t(info.about)}</p>}
      {waitsForApp(w.type, snap) && (
        <p className="ws-needs">
          {providersFor(reads, snap).list.length > 3 ? t('Connect an app and this shows your own.') : t('Needs {name}. Connect it and this shows your own.', { name: appsFor(reads, snap) })} <ConnectOne sources={reads} label={t('Connect')} />
        </p>
      )}
      <WidgetOptions w={w} columns={columns} size={size} phone={phone} fitShows={fitShows} onChange={onWidget} />
    </Panel>
  );
}
