// Helpers the route modules share.

import { currentUser } from '../security.ts';

export const who = (c: Parameters<typeof currentUser>[0]) => currentUser(c) ?? '?';

// A container, or one on another Docker host: pihole@pi.
export const NAME = /^[\w.-]{1,128}(@[a-z0-9][a-z0-9-]{0,29})?$/;
