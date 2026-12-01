import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { sh } from './util.js';

const DIFF_FLAGS = ['-c', 'core.quotepath=false', '-c', 'diff.renames=true'];
const COMMON = ['-M', '-U0', '--no-color', '--no-ext-diff'];

export function parseDiff(text) {
  const files = [];
  let f = null;
  let inHunk = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      f = { path: '', oldPath: null, status: 'M', added: [], removed: [], contexts: [], binary: false, similarity: null };
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (m) {
        f.oldPath = m[1];
        f.path = m[2];
      }
      files.push(f);
      inHunk = false;
      continue;
    }
    if (!f) continue;
    if (inHunk && !line.startsWith('@@')) {
      if (line.startsWith('+')) f.added.push(line.slice(1));
      else if (line.startsWith('-')) f.removed.push(line.slice(1));
      continue;
    }
    if (line.startsWith('@@')) {
      inHunk = true;
      const m = /^@@ [^@]+ @@ ?(.*)$/.exec(line);
      if (m && m[1]) f.contexts.push(m[1]);
    } else if (line.startsWith('new file mode')) f.status = 'A';
    else if (line.startsWith('deleted file mode')) f.status = 'D';
    else if (line.startsWith('rename from ')) {
      f.status = 'R';
      f.oldPath = line.slice(12);
    } else if (line.startsWith('rename to ')) f.path = line.slice(10);
    else if (line.startsWith('similarity index ')) f.similarity = parseInt(line.slice(17), 10);
    else if (line.startsWith('Binary files') || line.startsWith('GIT binary patch')) f.binary = true;
    else if (line.startsWith('--- a/')) f.oldPath = line.slice(6);
    else if (line.startsWith('+++ b/')) f.path = line.slice(6);
    else if (line === '+++ /dev/null' && f.oldPath) f.path = f.oldPath;
  }
  return files;
}

export function stagedDiffText(cwd) {
  return sh('git', [...DIFF_FLAGS, 'diff', '--cached', ...COMMON], { cwd });
}

export function commitDiffText(sha, cwd) {
  return sh('git', [...DIFF_FLAGS, 'show', '--format=', ...COMMON, sha], { cwd });
}

export function workingDiffText(cwd) {
  return sh('git', [...DIFF_FLAGS, 'diff', 'HEAD', ...COMMON], { cwd, allowFail: true });
}

export function stagedFiles(cwd) {
  return parseDiff(stagedDiffText(cwd));
}

export function repoRoot(cwd = process.cwd()) {
  return sh('git', ['rev-parse', '--show-toplevel'], { cwd }).trim();
}

export function gitDir(cwd = process.cwd()) {
  const d = sh('git', ['rev-parse', '--git-dir'], { cwd }).trim();
  return isAbsolute(d) ? d : resolve(cwd, d);
}

export function currentBranch(cwd) {
  return sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, allowFail: true }).trim().replace(/^HEAD$/, '');
}

export function hooksDirFor(cwd) {
  const custom = sh('git', ['config', '--get', 'core.hooksPath'], { cwd, allowFail: true }).trim();
  if (custom) return isAbsolute(custom) ? custom : join(repoRoot(cwd), custom);
  return join(gitDir(cwd), 'hooks');
}

export function isGitRepo(cwd) {
  try {
    sh('git', ['rev-parse', '--git-dir'], { cwd });
    return true;
  } catch {
    return false;
  }
}

export function gitEditor(cwd) {
  return sh('git', ['var', 'GIT_EDITOR'], { cwd, allowFail: true }).trim() || process.env.EDITOR || 'vi';
}

export const exists = existsSync;
