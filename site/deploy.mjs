// Cloudflare's deploy command for patchboard.run, after `npm run site`. It asks
// again whether this checkout may be the site, so a build that lost the
// question still can't publish. While main is ahead of the latest stable
// release it deploys nothing, and that is no failure.
//
//   npm run site:deploy            deploy site/dist, when it may
//   npm run site:deploy -- --ask   only say, for .github/workflows/site.yml
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { env } from 'node:process';
import { askToPublish, cloudflareBuild } from './releases.ts';

const ASK = process.argv.includes('--ask');
const stop = (why, code) => { console.log(why); process.exit(code); };

if (!ASK && cloudflareBuild(env) !== 'production') stop("Only Cloudflare's build of main deploys patchboard.run.", 1);
const { state, why } = await askToPublish();
console.log(why);
if (state === 'unknown') stop('patchboard.run stays as it is.', 1);
if (ASK) {
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `state=${state}\n`);
  process.exit(0);
}
if (state === 'held') stop('Nothing to deploy until its release is out. patchboard.run stays as it is.', 0);
if (!existsSync('site/dist/index.html')) stop('There is no built site to deploy.', 1);
process.exit(spawnSync('npx', ['wrangler', 'deploy'], { stdio: 'inherit' }).status ?? 1);
