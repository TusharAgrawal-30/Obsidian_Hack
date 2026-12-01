import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hooksDirFor, repoRoot } from './git.js';
import { sh } from './util.js';

const KIT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS = ['pre-commit', 'prepare-commit-msg', 'commit-msg'];
const MARK = '# whackiest-kit managed hook';

function hookScript(name, shared) {
  return `#!/bin/sh
${MARK}
ROOT="$(git rev-parse --show-toplevel)"
${shared ? '' : `[ -x "$0.pre-whack" ] && { "$0.pre-whack" "$@" || exit $?; }\n`}if [ -f "$ROOT/.whackiest/bin/whack.js" ]; then
  exec node "$ROOT/.whackiest/bin/whack.js" hook ${name} "$@"
elif command -v whack >/dev/null 2>&1; then
  exec whack hook ${name} "$@"
else
  echo "wHACKiest: not installed here; run: node <path>/whackiest-kit/bin/whack.js install" >&2
  exit 0
fi
`;
}

export function vendorInto(root) {
  const dest = join(root, '.whackiest');
  mkdirSync(dest, { recursive: true });
  // The vendored copy installs its own hooks; cpSync refuses to copy a folder onto itself.
  if (realpathSync.native(KIT_ROOT) === realpathSync.native(dest)) return dest;
  cpSync(join(KIT_ROOT, 'bin'), join(dest, 'bin'), { recursive: true });
  cpSync(join(KIT_ROOT, 'src'), join(dest, 'src'), { recursive: true });
  writeFileSync(join(dest, 'package.json'), JSON.stringify({ type: 'module', private: true }, null, 2) + '\n');
  return dest;
}

export function install(cwd, { shared = false, force = false, workflow = false, vendor = true } = {}) {
  const root = repoRoot(cwd);
  const log = [];
  if (vendor) log.push(`copied the tool into ${relative(root, vendorInto(root)) || '.whackiest'}/ (works without npm)`);

  let dir;
  if (shared) {
    dir = join(root, '.githooks');
    mkdirSync(dir, { recursive: true });
    sh('git', ['config', 'core.hooksPath', '.githooks'], { cwd: root });
    log.push('set core.hooksPath to .githooks (commit that folder so the whole team gets the hooks)');
  } else {
    dir = hooksDirFor(root);
    mkdirSync(dir, { recursive: true });
  }

  for (const name of HOOKS) {
    const target = join(dir, name);
    if (existsSync(target)) {
      const current = readFileSync(target, 'utf8');
      if (!current.includes(MARK)) {
        if (!force) {
          log.push(`skipped ${name}: a different hook already exists (use --force to keep it and chain ours after it)`);
          continue;
        }
        renameSync(target, `${target}.pre-whack`);
        log.push(`kept your existing ${name} as ${name}.pre-whack and chained it`);
      }
    }
    writeFileSync(target, hookScript(name, shared));
    chmodSync(target, 0o755);
    log.push(`installed ${name}`);
  }

  const cfg = join(root, '.whackiest.json');
  if (!existsSync(cfg)) {
    writeFileSync(cfg, JSON.stringify({ enforce: 'error', autofix: true, prompt: true, body: false, llm: 'auto' }, null, 2) + '\n');
    log.push('wrote .whackiest.json');
  }

  if (workflow) {
    const wf = join(root, '.github', 'workflows', 'whack-readme.yml');
    mkdirSync(dirname(wf), { recursive: true });
    writeFileSync(wf, readmeWorkflow('vendored'));
    log.push('wrote .github/workflows/whack-readme.yml');
  }
  return log;
}

export function uninstall(cwd) {
  const root = repoRoot(cwd);
  const log = [];
  for (const dir of [hooksDirFor(root), join(root, '.githooks')]) {
    for (const name of HOOKS) {
      const target = join(dir, name);
      if (!existsSync(target)) continue;
      if (!readFileSync(target, 'utf8').includes(MARK)) continue;
      rmSync(target);
      if (existsSync(`${target}.pre-whack`)) renameSync(`${target}.pre-whack`, target);
      log.push(`removed ${name}`);
    }
  }
  return log;
}

export function readmeWorkflow(mode = 'action', ref = 'OWNER/whackiest-kit@v1') {
  const run =
    mode === 'vendored'
      ? `      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Generate README
        run: node .whackiest/bin/whack.js readme --ci
        env:
          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY }}
      - name: Commit README
        run: |
          git config user.name "whackiest-bot"
          git config user.email "whackiest-bot@users.noreply.github.com"
          git add README.md
          git diff --cached --quiet || (git commit -m "scribble: refresh README from project contents [skip ci]" && git push)`
      : `      - uses: ${ref}
        with:
          anthropic-api-key: \${{ secrets.ANTHROPIC_API_KEY }}`;
  return `name: wHACKiest README

on:
  push:
    branches: [main]
    paths-ignore:
      - README.md
  workflow_dispatch:

permissions:
  contents: write

concurrency:
  group: whack-readme
  cancel-in-progress: true

jobs:
  readme:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
${run}
`;
}
