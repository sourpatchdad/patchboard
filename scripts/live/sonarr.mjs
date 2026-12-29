// Sonarr for scripts/check-live.mjs: see starr.mjs for what it checks.
import { starr } from './starr.mjs';

export const targets = [
  { name: 'Sonarr 3.0.10', url: 'http://127.0.0.1:38361', service: 'old' },
  { name: 'Sonarr latest', url: 'http://127.0.0.1:38362', service: 'latest' },
];
export const { ready, check } = starr({ id: 'sonarr', name: 'Sonarr', api: 'v3', extra: { queue: [] } });
