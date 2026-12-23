// Radarr for scripts/check-live.mjs: see starr.mjs for what it checks.
import { starr } from './starr.mjs';

export const targets = [
  { name: 'Radarr 4.7.5', url: 'http://127.0.0.1:38371', service: 'old' },
  { name: 'Radarr latest', url: 'http://127.0.0.1:38372', service: 'latest' },
];
export const { ready, check } = starr({ id: 'radarr', name: 'Radarr', api: 'v3', extra: { queue: [] } });
