// Netdata, Prometheus and Grafana: their firing alerts join Needs attention, beside
// everything else. Patchboard doesn't redraw their charts; you keep those
// where they are, and a raised alarm shows up here with a link back.
// Netdata: /api/v1/alarms (raised alarms only).
// Prometheus: /api/v1/alerts; Alertmanager: /api/v2/alerts. Either address works.
// Grafana: its built-in Alertmanager, /api/alertmanager/grafana/api/v2/alerts,
// with a service account token (Viewer is enough).

import type { MonitorAlert, MonitorData } from '../../shared/types.ts';
import { config } from '../config.ts';
import { expectKeyed, expectList, getJson } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';

export interface NetdataAlarms {
  hostname?: string;
  alarms?: Record<string, { name?: string; chart?: string; status?: string; summary?: string; info?: string; value_string?: string; last_status_change?: number }>;
}

export function fromNetdata(r: NetdataAlarms): MonitorAlert[] {
  return Object.entries(expectKeyed(r.alarms, "Netdata didn't list its alarms"))
    .filter(([, a]) => a.status === 'WARNING' || a.status === 'CRITICAL')
    .map(([key, a]) => ({
      id: key,
      name: (a.summary || a.name || key).replace(/_/g, ' '),
      severity: a.status === 'CRITICAL' ? ('critical' as const) : ('warn' as const),
      detail: [a.value_string, a.chart].filter(Boolean).join(' on ') || a.info,
      instance: r.hostname,
      since: a.last_status_change ? a.last_status_change * 1000 : undefined,
    }));
}

type PromAlert = { labels?: Record<string, string>; annotations?: Record<string, string>; state?: string; activeAt?: string; startsAt?: string; status?: { state?: string }; fingerprint?: string };

/** Prometheus (state: firing) or Alertmanager (status.state: active). Pending and silenced alerts stay out. */
export function fromPrometheus(list: PromAlert[]): MonitorAlert[] {
  return list
    .filter((a) => a.state === 'firing' || a.status?.state === 'active')
    .map((a) => {
      const l = a.labels ?? {};
      const sev = (l.severity ?? '').toLowerCase();
      return {
        id: [l.alertname, l.instance, l.job].filter(Boolean).join('|'),
        name: a.annotations?.summary || l.alertname || 'Alert',
        severity: /crit|page|emerg|error|high/.test(sev) ? ('critical' as const) : ('warn' as const),
        detail: a.annotations?.description,
        instance: l.instance,
        since: Date.parse(a.activeAt ?? a.startsAt ?? '') || undefined,
      };
    });
}

/**
 * Grafana-managed alerts, in Alertmanager's shape. Two alerts from one rule
 * share its name, so the fingerprint tells them apart.
 */
export function fromGrafana(list: PromAlert[]): MonitorAlert[] {
  return list.flatMap((raw) => fromPrometheus([raw]).map((a) => ({ ...a, id: raw.fingerprint || a.id })));
}

export function netdataAdapter(): Adapter<MonitorData> {
  const { url } = config.netdata!;
  return {
    id: 'netdata',
    label: 'Netdata',
    intervalMs: 30 * SECOND,
    async fetch() {
      return { alerts: fromNetdata(await getJson<NetdataAlarms>(`${url}/api/v1/alarms`)), webUrl: url };
    },
  };
}

export function prometheusAdapter(): Adapter<MonitorData> {
  const { url, key } = config.prometheus!;
  const headers = key ? { Authorization: `Bearer ${key}` } : undefined;
  return {
    id: 'prometheus',
    label: 'Prometheus',
    intervalMs: 30 * SECOND,
    async fetch() {
      try {
        const r = await getJson<{ data?: { alerts?: PromAlert[] } }>(`${url}/api/v1/alerts`, { headers });
        if (r.data?.alerts) return { alerts: fromPrometheus(r.data.alerts), webUrl: url };
      } catch {
        // Not Prometheus: try Alertmanager below.
      }
      return { alerts: fromPrometheus(expectList(await getJson<PromAlert[]>(`${url}/api/v2/alerts`, { headers }), "That address didn't list any alerts, as Prometheus or as Alertmanager")), webUrl: url };
    },
  };
}

export function grafanaAdapter(): Adapter<MonitorData> {
  const { url, key } = config.grafana!;
  return {
    id: 'grafana',
    label: 'Grafana',
    intervalMs: 30 * SECOND,
    async fetch() {
      const list = await getJson<PromAlert[]>(`${url}/api/alertmanager/grafana/api/v2/alerts?active=true&silenced=false&inhibited=false`, { headers: { Authorization: `Bearer ${key}` } });
      return { alerts: fromGrafana(expectList(list, "Grafana didn't list its alerts")), webUrl: `${url}/alerting/list?view=state` };
    },
  };
}
