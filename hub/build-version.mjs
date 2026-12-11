// The page's build stamp, "vYYYY.MM.DD-abc1234": the build's UTC date plus the short commit it
// was built from, worked out at build time so nobody ever bumps a version by hand.
// Railway builds from a context without .git, so its RAILWAY_GIT_COMMIT_SHA comes first; a
// local build asks git. A build with neither still gets its date.
import { execFileSync } from 'node:child_process';

const REPO_URL = 'https://github.com/dommango/basis-for-a-database-site';
const SHA = /^[0-9a-f]{7,40}$/i;

function gitSha(cwd) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export function commitSha(env, cwd) {
  const fromEnv = (env.RAILWAY_GIT_COMMIT_SHA || '').trim();
  const sha = SHA.test(fromEnv) ? fromEnv : gitSha(cwd);
  return SHA.test(sha) ? sha.toLowerCase() : null;
}

export function buildVersion({ now = new Date(), sha = null } = {}) {
  const day = now.toISOString().slice(0, 10).replaceAll('-', '.');
  const short = sha ? sha.slice(0, 7) : null;
  return {
    label: short ? `v${day}-${short}` : `v${day}`,
    url: sha ? `${REPO_URL}/commit/${sha}` : null,
  };
}

// The footer's markup for the stamp: a link to the commit when there is one, plain text when not.
export function versionHtml({ label, url }) {
  const attrs = 'class="link build-version" title="The build this page came from"';
  return url
    ? `<a ${attrs} href="${url}" target="_blank" rel="noopener">${label}</a>`
    : `<span ${attrs}>${label}</span>`;
}
