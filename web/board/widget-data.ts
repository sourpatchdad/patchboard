// A widget's own data from the server, by board and widget id.

import { useEffect, useState } from 'react';

/**
 * A widget's server-side data, refetched every few minutes, and at once when
 * `settings` changes: the server reads what the board saved, so a widget just
 * set up asks again as soon as its board is saved.
 */
export function useWidgetData<T>(path: string, ms: number, settings = ''): { data: T | null; failed: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // No path: the widget has nothing to ask for now.
    if (!path) return setData(null);
    let gone = false;
    const load = () =>
      fetch(path)
        .then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject()))
        .then((d) => !gone && (setData(d), setFailed(false)))
        .catch(() => !gone && setFailed(true));
    void load();
    const t = setInterval(load, ms);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [path, ms, settings]);
  return { data, failed };
}
