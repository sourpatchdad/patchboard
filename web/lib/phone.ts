import { useEffect, useState } from 'react';

/** The phone layout's width, kept in step with the 760px breakpoint in styles.css. */
export const PHONE = '(max-width: 760px)';

/** Where a detail page drops to one column, kept in step with .detail-grid in styles.css. */
export const ONE_COLUMN = '(max-width: 1080px)';

/** Whether a media query matches now, following rotation and resizing. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const change = () => setOn(m.matches);
    change();
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return on;
}

/** Whether the screen is phone-sized now. */
export const usePhone = (): boolean => useMedia(PHONE);
