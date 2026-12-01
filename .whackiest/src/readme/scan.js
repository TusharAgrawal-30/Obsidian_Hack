import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, basename, relative } from 'node:path';
import { TECHS, URL_TECHS, FILE_TECHS, SECURITY_CONTROLS } from './detect.js';
import { unique } from '../util.js';
import { stripGenerated } from './merge.js';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', 'out', 'coverage', '__pycache__', '.venv', 'venv', 'env', '.idea', '.vscode', 'target', 'vendor', '.whackiest', '.cache', '.turbo', '.svelte-kit', 'bower_components', '.pytest_cache', '.mypy_cache', 'site-packages']);
const SKIP_FILES = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock|go\.sum|\.DS_Store)$/;
const BINARY = /\.(png|jpe?g|gif|webp|ico|svg|pdf|zip|gz|tar|mp[34]|wav|mov|woff2?|ttf|eot|pt|pth|onnx|h5|pkl|bin|db|sqlite3?|npy|npz|csv|parquet|ipynb)$/i;
const SOURCE = /\.(js|jsx|mjs|cjs|ts|tsx|py|go|rs|java|kt|rb|php|cs|c|cc|cpp|h|hpp|swift|dart|vue|svelte|ino|sol|sh|lua|gd)$/i;

const LANG_BY_EXT = {
  '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.py': 'Python', '.go': 'Go', '.rs': 'Rust',
  '.java': 'Java', '.kt': 'Kotlin', '.rb': 'Ruby', '.php': 'PHP', '.cs': 'C#', '.c': 'C',
  '.cc': 'C++', '.cpp': 'C++', '.h': 'C', '.hpp': 'C++', '.swift': 'Swift', '.dart': 'Dart',
  '.vue': 'Vue', '.svelte': 'Svelte', '.ino': 'Arduino C++', '.sol': 'Solidity', '.sh': 'Shell',
  '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.lua': 'Lua', '.gd': 'GDScript',
};

function read(path, max = 200_000) {
  try {
    const s = readFileSync(path, 'utf8');
    return s.length > max ? s.slice(0, max) : s;
  } catch {
    return '';
  }
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function walk(root, { maxFiles = 4000, maxDepth = 8 } = {}) {
  const out = [];
  const dirs = [];
  const visit = (dir, depth) => {
    if (out.length >= maxFiles || depth > maxDepth) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= maxFiles) return;
      const full = join(dir, e.name);
      const rel = relative(root, full).split('\\').join('/');
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || (e.name.startsWith('.') && !['.github', '.circleci'].includes(e.name))) continue;
        dirs.push(rel);
        visit(full, depth + 1);
      } else if (e.isFile() && !SKIP_FILES.test(rel)) out.push(rel);
    }
  };
  visit(root, 0);
  return { files: out, dirs };
}

function parseRequirements(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*/, '').trim())
    .filter((l) => l && !l.startsWith('-'))
    .map((l) => l.split(/[<>=!~;\[ ]/)[0].toLowerCase().replace(/_/g, '-'))
    .filter(Boolean);
}

function parsePyproject(text) {
  const names = [];
  const dep = text.match(/dependencies\s*=\s*\[([\s\S]*?)\]/);
  if (dep) for (const m of dep[1].matchAll(/["']([A-Za-z0-9_.\-]+)/g)) names.push(m[1].toLowerCase().replace(/_/g, '-'));
  for (const m of text.matchAll(/^([A-Za-z0-9_.\-]+)\s*=\s*["{]/gm)) names.push(m[1].toLowerCase().replace(/_/g, '-'));
  return names;
}

function parseGoMod(text) {
  return [...text.matchAll(/^\s*(?:require\s+)?([a-z0-9.\-]+\.[a-z]+\/[^\s]+)\s+v/gm)].map((m) => m[1].toLowerCase());
}

function parseCargo(text) {
  const sec = text.match(/\[dependencies\]([\s\S]*?)(\n\[|$)/);
  return sec ? [...sec[1].matchAll(/^([A-Za-z0-9_\-]+)\s*=/gm)].map((m) => m[1].toLowerCase()) : [];
}

const ENV_IGNORE = /^(NODE_ENV|PATH|HOME|PWD|CI|DEBUG|EDITOR|VISUAL|SHELL|USER|TERM|LANG|TMPDIR|NO_COLOR|FORCE_COLOR|GITHUB_\w+|RUNNER_\w+|npm_\w+)$/;

function envHint(name) {
  if (/API_KEY$|_KEY$/.test(name)) return 'API key, keep it secret';
  if (/SECRET|TOKEN|PASSWORD/.test(name)) return 'Secret value, never commit it';
  if (/(^|_)URL$|_URI$|ENDPOINT/.test(name)) return 'Service URL';
  if (/PORT$/.test(name)) return 'Port to listen on';
  if (/MODEL/.test(name)) return 'Model name to use';
  if (/DB|DATABASE/.test(name)) return 'Database connection setting';
  return 'Optional setting';
}

function envVars(files, root, texts) {
  const vars = new Map();
  for (const f of files.filter((f) => /(^|\/)\.env\.(example|sample|template)$|(^|\/)env\.example$/.test(f))) {
    for (const line of read(join(root, f), 20000).split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z][A-Z0-9_]{2,})\s*=\s*(.*)$/);
      if (m && !vars.has(m[1])) vars.set(m[1], { example: true, hint: (line.match(/#\s*(.+)$/) || [])[1] || envHint(m[1]) });
    }
  }
  for (const text of texts) {
    for (const m of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]{2,})|import\.meta\.env\.([A-Z][A-Z0-9_]{2,})|os\.environ(?:\.get)?\(?\[?["']([A-Z][A-Z0-9_]{2,})["']|os\.getenv\(["']([A-Z][A-Z0-9_]{2,})["']/g)) {
      const name = m[1] || m[2] || m[3] || m[4];
      if (name && !ENV_IGNORE.test(name) && !vars.has(name)) vars.set(name, { example: false, hint: envHint(name) });
    }
  }
  return [...vars.entries()].map(([name, v]) => ({ name, ...v }));
}

function routes(texts) {
  const found = [];
  for (const text of texts) {
    for (const m of text.matchAll(/\b(?:app|router|server|api|fastify|r)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g)) found.push([m[1].toUpperCase(), m[2]]);
    for (const m of text.matchAll(/@(?:app|router|bp|api)\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/g)) found.push([m[1].toUpperCase(), m[2]]);
    for (const m of text.matchAll(/@(?:app|bp)\.route\(\s*["']([^"']+)["'](?:[^)]*methods\s*=\s*\[\s*["'](\w+))?/g)) found.push([(m[2] || 'GET').toUpperCase(), m[1]]);
  }
  const seen = new Set();
  return found.filter(([m, p]) => p.startsWith('/') && !p.includes('*') && !seen.has(m + p) && seen.add(m + p)).slice(0, 40);
}

function firstParagraph(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  for (const l of lines) {
    if (/^\s*(#|!\[|\[!\[|<|---|```|\|)/.test(l)) {
      if (out.length) break;
      continue;
    }
    if (!l.trim()) {
      if (out.length) break;
      continue;
    }
    out.push(l.trim());
  }
  return out.join(' ');
}

export function scanProject(root) {
  const { files, dirs } = walk(root);
  const has = (re) => files.some((f) => re.test(f));
  const manifests = {};
  const deps = new Set();
  const devDeps = new Set();
  let pkg = readJson(join(root, 'package.json'));
  const nestedPkgs = files.filter((f) => /(^|\/)package\.json$/.test(f) && f !== 'package.json').slice(0, 8);
  const allPkgs = [];
  if (pkg) allPkgs.push(['', pkg]);
  for (const f of nestedPkgs) {
    const p = readJson(join(root, f));
    if (p) allPkgs.push([f.replace(/package\.json$/, ''), p]);
  }
  for (const [, p] of allPkgs) {
    for (const d of Object.keys(p.dependencies ?? {})) deps.add(d.toLowerCase());
    for (const d of Object.keys(p.peerDependencies ?? {})) deps.add(d.toLowerCase());
    for (const d of Object.keys(p.devDependencies ?? {})) devDeps.add(d.toLowerCase());
  }
  if (allPkgs.length) manifests.node = true;
  if (!pkg && allPkgs.length) pkg = allPkgs[0][1];

  for (const f of files.filter((f) => /(^|\/)requirements[^/]*\.txt$/.test(f)).slice(0, 5)) {
    manifests.python = true;
    for (const d of parseRequirements(read(join(root, f)))) deps.add(d);
  }
  const pyproject = files.find((f) => /(^|\/)pyproject\.toml$/.test(f));
  let pyText = '';
  if (pyproject) {
    manifests.python = true;
    pyText = read(join(root, pyproject));
    for (const d of parsePyproject(pyText)) deps.add(d);
  }
  const gomod = files.find((f) => /(^|\/)go\.mod$/.test(f));
  if (gomod) {
    manifests.go = true;
    for (const d of parseGoMod(read(join(root, gomod)))) deps.add(d);
  }
  const cargo = files.find((f) => /(^|\/)Cargo\.toml$/.test(f));
  if (cargo) {
    manifests.rust = true;
    for (const d of parseCargo(read(join(root, cargo)))) deps.add(d);
  }
  if (has(/(^|\/)pom\.xml$|build\.gradle(\.kts)?$/)) manifests.java = true;
  if (has(/(^|\/)pubspec\.yaml$/)) manifests.dart = true;
  if (has(/(^|\/)composer\.json$/)) manifests.php = true;
  if (has(/(^|\/)Gemfile$/)) manifests.ruby = true;

  const sourceFiles = files.filter((f) => SOURCE.test(f));
  const texts = [];
  let budget = 600_000;
  const NOISE = /(^|\/)(test|tests|__tests__|spec|fixtures?|examples?|samples?|docs?)\/|\.(test|spec)\.[jt]sx?$|(^|\/)test_[^/]+\.py$/;
  for (const f of sourceFiles.filter((f) => !NOISE.test(f)).slice(0, 400)) {
    if (budget <= 0) break;
    const t = read(join(root, f), 30_000);
    budget -= t.length;
    texts.push(t);
  }
  const allSource = texts.join('\n');
  const importedNames = new Set();
  for (const m of allSource.matchAll(/(?:from|import)\s+["']?([A-Za-z0-9_@./\-]+)["']?|require\(\s*["']([^"']+)["']\s*\)|^\s*import\s+([A-Za-z0-9_.]+)/gm)) {
    const raw = (m[1] || m[2] || m[3] || '').toLowerCase();
    if (!raw || raw.startsWith('.')) continue;
    const top = raw.startsWith('@') ? raw.split('/').slice(0, 2).join('/') : raw.split(/[/.]/)[0];
    importedNames.add(top);
    importedNames.add(raw);
  }

  const techs = new Map();
  const addTech = (name, group, evidence) => {
    if (!techs.has(name)) techs.set(name, { name, group, evidence });
  };
  const known = new Set([...deps, ...devDeps, ...importedNames]);
  for (const [name, group, keys] of TECHS) {
    for (const k of keys) {
      if (known.has(k.toLowerCase().replace(/_/g, '-')) || known.has(k.toLowerCase())) {
        addTech(name, group, k);
        break;
      }
    }
  }
  for (const [re, name, group] of URL_TECHS) if (re.test(allSource)) addTech(name, group, 'api url');
  for (const f of files) for (const [re, name, group] of FILE_TECHS) if (re.test(f)) addTech(name, group, f);

  const langCount = {};
  for (const f of files) {
    const l = LANG_BY_EXT[extname(f).toLowerCase()];
    if (l) langCount[l] = (langCount[l] ?? 0) + 1;
  }
  const languages = Object.entries(langCount).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  const notebooks = files.filter((f) => f.endsWith('.ipynb'));

  const readmeFile = files.find((f) => /^readme(\.md|\.markdown|\.rst|\.txt)?$/i.test(f));
  const readmeText = readmeFile ? stripGenerated(read(join(root, readmeFile))) : '';
  const license = has(/^LICENSE(\.md|\.txt)?$/i) ? licenseName(read(join(root, files.find((f) => /^LICENSE(\.md|\.txt)?$/i.test(f))), 3000)) : pkg?.license || '';

  const docFiles = files.filter((f) => /\.(md|markdown|rst)$/i.test(f) && !/^readme/i.test(f) && !/(^|\/)(CHANGELOG|LICENSE|CODE_OF_CONDUCT|CONTRIBUTING)/i.test(f)).slice(0, 12);
  const docsText = docFiles.map((f) => read(join(root, f), 4000)).join('\n');

  const testFiles = files.filter((f) => /(^|\/)(test|tests|__tests__|spec)(\/|$)|\.(test|spec)\.[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.go$/.test(f));
  const pkgNames = [...deps, ...importedNames];
  const securityControls = SECURITY_CONTROLS.filter((c) => (c.pkg && pkgNames.some((d) => c.pkg.test(d))) || (c.call && c.call.test(allSource))).map((c) => c.label);

  const scripts = pkg?.scripts ?? {};
  const entry = pkg?.main || pkg?.module || files.find((f) => /^(src\/)?(index|main|app|server)\.(js|ts|mjs|py|go)$|^(main|app|server|manage)\.py$/.test(f)) || '';
  const topDirs = dirs.filter((d) => !d.includes('/')).slice(0, 14);
  const topFiles = files.filter((f) => !f.includes('/')).slice(0, 20);

  const fallbackName = basename(root) || 'project';
  const name = pkg?.name || nameFromPyproject(pyText) || fallbackName;
  const description = pkg?.description || descFromPyproject(pyText) || firstParagraph(readmeText) || '';

  return {
    root,
    name: String(name).replace(/^@[^/]+\//, ''),
    displayName: nameFromHeading(readmeText) || prettify(String(name).replace(/^@[^/]+\//, '')),
    description,
    version: pkg?.version || '',
    license,
    repoUrl: normalizeRepo(pkg?.repository),
    bin: pkg?.bin ? (typeof pkg.bin === 'string' ? { [pkg.name]: pkg.bin } : pkg.bin) : null,
    scripts,
    engines: pkg?.engines ?? {},
    manifests,
    deps: [...deps],
    devDeps: [...devDeps],
    techs: [...techs.values()],
    languages,
    files,
    dirs,
    topDirs,
    topFiles,
    sourceCount: sourceFiles.length,
    testFiles,
    hasDocker: has(/(^|\/)Dockerfile/),
    hasCI: has(/(^|\/)\.github\/workflows\//) || has(/(^|\/)\.circleci\//),
    hasNotebook: notebooks.length > 0,
    notebooks,
    entry,
    env: envVars(files, root, texts),
    routes: routes(texts),
    securityControls,
    hasFrontendDir: dirs.some((d) => /(^|\/)(web|client|frontend|ui|app)$/.test(d)),
    hasBackendDir: dirs.some((d) => /(^|\/)(server|api|backend|services)$/.test(d)),
    datasetFiles: files.filter((f) => /\.(csv|parquet|jsonl)$/.test(f) || /(^|\/)(data|datasets)\//.test(f)).slice(0, 10),
    modelFiles: files.filter((f) => /\.(pt|pth|onnx|h5|pkl|joblib|safetensors)$/.test(f)).slice(0, 10),
    docFiles,
    docsText,
    readmeFile,
    readmeText,
    allSource: allSource.slice(0, 400_000),
    sourceTexts: texts,
    identifiers: unique([...allSource.matchAll(/\b(?:function|def|class|const|export (?:async )?function)\s+([A-Za-z_][A-Za-z0-9_]{3,})/g)].map((m) => m[1])).slice(0, 200),
  };
}

function prettify(n) {
  return n
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .trim();
}

function nameFromHeading(md) {
  const m = md.match(/^#\s+(.+)$/m);
  if (!m) return '';
  const t = m[1].replace(/[`*_]/g, '').replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
  return t.length > 0 && t.length < 60 ? t.replace(/^[^\w]+/, '') : '';
}

function nameFromPyproject(t) {
  return (t.match(/^\s*name\s*=\s*["']([^"']+)["']/m) || [])[1] || '';
}

function descFromPyproject(t) {
  return (t.match(/^\s*description\s*=\s*["']([^"']+)["']/m) || [])[1] || '';
}

function normalizeRepo(r) {
  const url = typeof r === 'string' ? r : r?.url;
  if (!url) return '';
  return url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^github:/, 'https://github.com/');
}

function licenseName(text) {
  if (/MIT License/i.test(text)) return 'MIT';
  if (/Apache License/i.test(text)) return 'Apache-2.0';
  if (/GNU GENERAL PUBLIC LICENSE/i.test(text)) return /Version 3/.test(text) ? 'GPL-3.0' : 'GPL-2.0';
  if (/BSD 3-Clause|Redistribution and use/i.test(text)) return 'BSD-3-Clause';
  if (/ISC License/i.test(text)) return 'ISC';
  if (/Mozilla Public License/i.test(text)) return 'MPL-2.0';
  if (/Unlicense|public domain/i.test(text)) return 'Unlicense';
  return 'See LICENSE';
}
