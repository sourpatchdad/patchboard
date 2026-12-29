// Module resolve hook: hono, imported by the server, resolves to hono.mjs here;
// hono imported by hono.mjs resolves as the server would resolve it.
import { pathToFileURL } from 'node:url';

const HERE = new URL('./hono.mjs', import.meta.url).href;
const SERVER = pathToFileURL(`${process.cwd()}/server/index.ts`).href;

export async function resolve(specifier, context, next) {
  if (specifier !== 'hono' || !context.parentURL) return next(specifier, context);
  if (context.parentURL === HERE) return next(specifier, { ...context, parentURL: SERVER });
  return { url: HERE, shortCircuit: true };
}
