// What every route module is given when index.ts registers it.

import type { Hub } from '../hub.ts';

export interface RouteDeps {
  /** The hub, made at startup before any route is registered. */
  hub: Hub;
}
