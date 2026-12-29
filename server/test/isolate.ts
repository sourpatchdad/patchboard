// Imported first by every test that can reach the database or the config, so
// the data folder is a new temporary one before anything opens it. Whatever
// DATA_DIR says is set aside: a test never runs on a folder somebody uses,
// however it was started. isolation.test.ts holds every test file to this.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'pb-test-'));
process.env.DATA_DIR = dir;

process.once('exit', () => {
  // Windows still holds the open database here. The system clears its own temp folder.
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
});
