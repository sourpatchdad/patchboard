// Grafana for scripts/check-live.mjs. The check adds three rules that always
// fire, silences one, and reads them back through the adapter with a Viewer
// service account token, as the setup text tells a user to make.
import assert from 'node:assert/strict';

export const targets = [
  { name: 'Grafana 9.5.21', url: 'http://127.0.0.1:38281' },
  { name: 'Grafana latest', url: 'http://127.0.0.1:38282' },
];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38289';
// A throwaway, set in grafana.yml.
const ADMIN = `Basic ${Buffer.from('admin:patchboard-live-check').toString('base64')}`;

export async function ready(target) {
  const res = await fetch(`${target.url}/api/health`, { signal: AbortSignal.timeout(4000) });
  return res.ok && (await res.json()).database === 'ok';
}

export async function check(target, { until, withSettings }) {
  const { grafanaAdapter } = await import('../../server/adapters/monitoring.ts');
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(`${target.url}${path}`, { method, headers: { Authorization: ADMIN, Accept: 'application/json', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    assert(res.ok, `${method} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
  };
  const read = (key, url = `${target.url}/`) => withSettings({ GRAFANA_URL: url, GRAFANA_TOKEN: key }, () => grafanaAdapter().fetch());

  // A run leaves its rules behind when --keep holds the server up: start clean.
  const stamp = Date.now();
  for (const r of await api('/api/v1/provisioning/alert-rules')) await api(`/api/v1/provisioning/alert-rules/${r.uid}`, undefined, 'DELETE');
  const account = await api('/api/serviceaccounts', { name: `patchboard-${stamp}`, role: 'Viewer' });
  // Grafana wants a token's name unique across the server, not only within its account.
  const { key } = await api(`/api/serviceaccounts/${account.id}/tokens`, { name: `read-${stamp}` });
  const folder = await api('/api/folders', { title: `Live check ${stamp}` });
  const rule = (title, severity) => ({
    title,
    ruleGroup: 'live-check',
    folderUID: folder.uid,
    orgID: 1,
    noDataState: 'OK',
    execErrState: 'Alerting',
    for: '0s',
    condition: 'A',
    labels: { severity },
    annotations: { summary: `${title} summary`, description: 'Raised on purpose by the Patchboard live check' },
    // No data source: a math expression that is always true.
    data: [{ refId: 'A', relativeTimeRange: { from: 0, to: 0 }, datasourceUid: '__expr__', model: { refId: 'A', type: 'math', expression: '1 > 0' } }],
  });
  for (const [title, severity] of [['Disk nearly full', 'critical'], ['Backup is late', 'warning'], ['Quiet on purpose', 'critical']]) await api('/api/v1/provisioning/alert-rules', rule(title, severity));
  await api('/api/v1/provisioning/folder/' + folder.uid + '/rule-groups/live-check', { title: 'live-check', folderUid: folder.uid, interval: 10, rules: (await api('/api/v1/provisioning/alert-rules')).filter((r) => r.folderUID === folder.uid) }, 'PUT');
  // A silence for the third: Grafana still holds the alert, as suppressed, and it has to stay out.
  await api('/api/alertmanager/grafana/api/v2/silences', { matchers: [{ name: 'alertname', value: 'Quiet on purpose', isRegex: false, isEqual: true }], startsAt: new Date(stamp - 60_000).toISOString(), endsAt: new Date(stamp + 3_600_000).toISOString(), createdBy: 'live check', comment: 'The adapter must leave a silenced alert out' });

  await until(async () => (await read(key)).alerts.length === 2, 'two firing alerts', 120);
  // The silenced one is firing too by now: give Grafana one more round to prove it stays out.
  await new Promise((r) => setTimeout(r, 15_000));
  const data = await read(key);
  const now = Date.now();
  assert.equal(data.webUrl, `${target.url}/alerting/list?view=state`);
  assert.deepEqual(
    [...data.alerts].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, since, ...rest }) => rest),
    [
      { name: 'Backup is late summary', severity: 'warn', detail: 'Raised on purpose by the Patchboard live check', instance: undefined },
      { name: 'Disk nearly full summary', severity: 'critical', detail: 'Raised on purpose by the Patchboard live check', instance: undefined },
    ],
  );
  assert.equal(new Set(data.alerts.map((a) => a.id)).size, 2, 'each alert has its own id');
  for (const a of data.alerts) assert(a.since > now - 10 * 60_000 && a.since <= now + 5000, `${a.name} raised at ${a.since}, not in the last ten minutes`);
  const all = await api('/api/alertmanager/grafana/api/v2/alerts');
  assert.deepEqual(all.map((a) => `${a.labels.alertname} ${a.status.state}`).sort(), ['Backup is late active', 'Disk nearly full active', 'Quiet on purpose suppressed']);

  // A wrong token and a wrong address each say what is wrong, without the address.
  const denied = await read('glsa_wrong').then(() => null, (err) => err);
  assert(denied && /401|Unauthorized|key|token/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a wrong token answered: ${denied?.message}`);
  const dead = await read(key, DEAD).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  const { version } = await api('/api/health');
  return `2 firing alerts read exactly with a Viewer token, the silenced one left out (it reports ${version})`;
}
