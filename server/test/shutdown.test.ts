import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { startServer } from '../../scripts/start-server.ts';

// Docker stops a container with SIGTERM and kills it 10 seconds later.
// Patchboard has to leave on its own, at once and cleanly.
test('SIGTERM stops Patchboard cleanly, well inside Docker’s 10 seconds', { skip: process.platform === 'win32' && 'Windows has no SIGTERM to send' }, async () => {
  const server = await startServer({ vars: { DEMO: '1' } });
  const child = server.child;
  const started = Date.now();
  const exited = new Promise<number | null>((r) => child.once('exit', (code) => r(code)));
  child.kill('SIGTERM');
  const code = await Promise.race([exited, new Promise<'hung'>((r) => setTimeout(() => r('hung'), 3000).unref())]);
  const took = Date.now() - started;
  if (code === 'hung') child.kill('SIGKILL');
  await server.stop();
  assert.equal(code, 0, server.log());
  assert.ok(took < 3000, `took ${took} ms`);
});
