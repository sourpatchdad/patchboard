// Loaded with --import by route-guards.test.ts: routes every `import 'hono'`
// in the server through hono.mjs, which writes the app's route table to the
// file named in ROUTE_TABLE_OUT. Test-only; the server never loads it itself.
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
