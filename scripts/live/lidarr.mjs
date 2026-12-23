// Lidarr for scripts/check-live.mjs: see starr.mjs for what it checks.
import { starr } from './starr.mjs';

export const targets = [
  { name: 'Lidarr 2.14.5', url: 'http://127.0.0.1:38227', service: 'old' },
  { name: 'Lidarr latest', url: 'http://127.0.0.1:38228', service: 'latest' },
];
export const { ready, check } = starr({ id: 'lidarr', name: 'Lidarr', api: 'v1' });
