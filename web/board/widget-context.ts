// What a widget's own settings ask of the components inside it: a header
// name, how many items, a style. Section reads the title, so every widget
// can be renamed without each one threading a prop through.

import { createContext, useContext } from 'react';

export interface WidgetSettings {
  title?: string;
  limit?: number;
  /** Fit the window has shortened this widget to keep the board on one screen. */
  fitted?: boolean;
  style?: string;
  /** Compact or one number; empty shows the whole widget. */
  view?: string;
  /** Which number, for one number. */
  number?: string;
  days?: number;
  /** Arranging the board: a widget that hides when quiet shows anyway, so it can be moved. */
  editing?: boolean;
  /** Its settings are open beside it: the card follows what is typed, as it is typed. */
  setting?: boolean;
  /** Opens this widget's settings straight from the board; closing them saves. */
  configure?: () => void;
  /** Drawn in the widget gallery or a settings sheet: a picture of the widget, so setup hints stay out and empty ones show sample content. */
  preview?: boolean;
}

export const WidgetCtx = createContext<WidgetSettings | null>(null);

export function useWidget(): WidgetSettings {
  return useContext(WidgetCtx) ?? {};
}
