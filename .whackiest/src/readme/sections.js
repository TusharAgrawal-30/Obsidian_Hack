import { TYPE_LABELS, TYPE_NOUN, mlFacts } from './type.js';
import { FIN_FLOW } from './detect.js';
import { unique, joinList } from '../util.js';

const DIR_NOTES = {
  src: 'application source code', lib: 'library source code', app: 'application code', server: 'backend server code',
  api: 'API handlers', backend: 'backend services', client: 'client application', web: 'web frontend', frontend: 'frontend application',
  ui: 'user interface', components: 'reusable UI components', pages: 'page-level views and routes', public: 'static assets', assets: 'images and static assets',
  tests: 'automated tests', test: 'automated tests', __tests__: 'automated tests', docs: 'documentation', scripts: 'helper scripts', config: 'configuration',
  data: 'datasets and fixtures', datasets: 'datasets', models: 'trained models or model definitions', notebooks: 'exploratory notebooks',
  rubrics: 'scoring rubrics', db: 'database files and migrations', migrations: 'database migrations', prisma: 'database schema', bin: 'command-line entry points',
  hooks: 'git hook scripts', examples: 'worked examples', example: 'worked example', contracts: 'smart contracts', firmware: 'device firmware',
  android: 'Android project', ios: 'iOS project', utils: 'shared helpers', helpers: 'shared helpers', services: 'service layer', routes: 'route definitions',
  controllers: 'request handlers', middleware: 'request middleware', styles: 'stylesheets', fixtures: 'test fixtures', '.github': 'GitHub workflows and templates',
};

export const SECTION_ALIASES = {
  overview: ['overview', 'about', 'introduction', 'description', 'what is'],
  problem: ['problem', 'challenge', 'motivation', 'background', 'why'],
  features: ['features', 'highlights', 'capabilities', 'what it does', 'key features'],
  how: ['how it works', 'architecture', 'design', 'workflow', 'working', 'approach', 'methodology', 'flow'],
  stack: ['tech stack', 'built with', 'technologies', 'stack', 'tools used'],
  start: ['getting started', 'installation', 'install', 'setup', 'quick start', 'quickstart', 'run locally', 'running', 'prerequisites'],
  usage: ['usage', 'how to use', 'commands', 'cli', 'examples'],
  api: ['api', 'endpoints', 'routes', 'api reference'],
  model: ['model', 'dataset', 'training', 'evaluation', 'results', 'performance', 'metrics'],
  security: ['security', 'privacy', 'compliance', 'trust', 'safety'],
  structure: ['project structure', 'structure', 'folder structure', 'directory', 'layout'],
  tests: ['testing', 'tests', 'test'],
  contributing: ['contributing', 'contribute', 'development'],
  license: ['license', 'licence'],
  team: ['team', 'authors', 'credits', 'contributors', 'acknowledg'],
};

const esc = (s) => String(s).replace(/[|\\]/g, '\\$&');
const code = (s) => '`' + s + '`';
const sentence = (s) => (s ? s.trim().replace(/\s+/g, ' ').replace(/([^.!?])$/, '$1.') : '');

function badgeUrl(label, message, color) {
  const enc = (t) => encodeURIComponent(String(t).replace(/-/g, '--').replace(/_/g, '__'));
  return `https://img.shields.io/badge/${enc(label)}-${enc(message)}-${color}`;
}

export function installCommands(p) {
  const lines = [];
  if (p.manifests.node) {
    const mgr = p.files.includes('pnpm-lock.yaml') ? 'pnpm' : p.files.includes('yarn.lock') ? 'yarn' : 'npm';
    if (p.files.some((f) => /^(web|client|frontend|server|api)\/package\.json$/.test(f)) && !p.files.includes('package.json')) {
      for (const f of p.files.filter((f) => /^(web|client|frontend|server|api)\/package\.json$/.test(f))) lines.push(`cd ${f.split('/')[0]} && ${mgr} install && cd ..`);
    } else lines.push(`${mgr} install`);
  }
  if (p.manifests.python) {
    const req = p.files.find((f) => /(^|\/)requirements\.txt$/.test(f));
    lines.push('python -m venv .venv && source .venv/bin/activate');
    lines.push(req ? `pip install -r ${req}` : 'pip install -e .');
  }
  if (p.manifests.go) lines.push('go mod download');
  if (p.manifests.rust) lines.push('cargo build');
  if (p.manifests.dart) lines.push('flutter pub get');
  if (p.manifests.php) lines.push('composer install');
  if (p.manifests.ruby) lines.push('bundle install');
  return lines;
}

export function runCommands(p) {
  const s = p.scripts ?? {};
  const mgr = p.files.includes('pnpm-lock.yaml') ? 'pnpm' : p.files.includes('yarn.lock') ? 'yarn' : 'npm run';
  const out = [];
  for (const k of ['dev', 'start', 'serve', 'demo']) if (s[k]) out.push([k, `${mgr} ${k}`.replace('npm run start', 'npm start')]);
  if (!out.length && p.manifests.python) {
    const main = p.files.find((f) => /^(app|main|server|manage)\.py$/.test(f));
    if (main) out.push(['run', main === 'manage.py' ? 'python manage.py runserver' : `python ${main}`]);
  }
  if (!out.length && p.manifests.go) out.push(['run', 'go run .']);
  if (!out.length && p.manifests.rust) out.push(['run', 'cargo run']);
  return out;
}

export function testCommand(p) {
  const s = p.scripts ?? {};
  if (s.test && !/no test specified/.test(s.test)) return /^(yarn|pnpm)/.test(p.files.includes('yarn.lock') ? 'yarn' : '') ? 'yarn test' : 'npm test';
  if (p.manifests.python && p.testFiles.length) return 'pytest';
  if (p.manifests.go && p.testFiles.length) return 'go test ./...';
  if (p.manifests.rust) return 'cargo test';
  return '';
}

function tableOf(headers, rows) {
  if (!rows.length) return '';
  return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`)].join('\n');
}

function techGroups(p) {
  const labels = { frontend: 'Frontend', styling: 'Styling', backend: 'Backend', database: 'Data', ml: 'AI / ML', 'ai-api': 'AI services', data: 'Data science', payments: 'Payments', auth: 'Auth', security: 'Security', cli: 'CLI', tooling: 'Tooling', testing: 'Testing', infra: 'Infrastructure & deploy', mobile: 'Mobile', blockchain: 'Blockchain', iot: 'Hardware', game: 'Game', realtime: 'Realtime' };
  const by = {};
  for (const t of p.techs) (by[t.group] ??= []).push(t.name);
  const rows = [];
  const langs = p.languages.filter((l) => !['HTML', 'CSS', 'SCSS', 'Shell'].includes(l.name)).slice(0, 3).map((l) => l.name);
  if (langs.length) rows.push(['Languages', joinList(langs)]);
  for (const k of Object.keys(labels)) if (by[k]) rows.push([labels[k], unique(by[k]).join(', ')]);
  return rows;
}

function structureTree(p) {
  const lines = [`${p.name}/`];
  const dirs = p.topDirs.filter((d) => !/^(\.github)$/.test(d) || true);
  const topFiles = p.topFiles.filter((f) => /^(package\.json|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|Dockerfile|docker-compose\.ya?ml|action\.ya?ml|\.env\.example|tsconfig\.json|vite\.config\.\w+|next\.config\.\w+|Makefile|LICENSE)$/.test(f));
  const entries = [...dirs.map((d) => ({ name: d, dir: true })), ...topFiles.map((f) => ({ name: f, dir: false }))];
  entries.forEach((e, i) => {
    const last = i === entries.length - 1;
    const note = e.dir ? DIR_NOTES[e.name.replace(/^\./, '.')] : fileNote(e.name);
    lines.push(`${last ? '└──' : '├──'} ${e.name}${e.dir ? '/' : ''}${note ? `   # ${note}` : ''}`);
    if (e.dir) {
      const kids = p.files.filter((f) => f.startsWith(e.name + '/')).map((f) => f.slice(e.name.length + 1).split('/')[0]);
      const seen = unique(kids).slice(0, 5);
      seen.forEach((k, j) => {
        const isDir = p.files.some((f) => f.startsWith(`${e.name}/${k}/`));
        const lastKid = j === seen.length - 1 && unique(kids).length <= 5;
        lines.push(`${last ? '    ' : '│   '}${lastKid ? '└──' : '├──'} ${k}${isDir ? '/' : ''}`);
      });
      if (unique(kids).length > 5) lines.push(`${last ? '    ' : '│   '}└── … ${unique(kids).length - 5} more`);
    }
  });
  return lines.join('\n');
}

function fileNote(n) {
  if (/^package\.json$/.test(n)) return 'dependencies and scripts';
  if (/^requirements\.txt$|^pyproject\.toml$/.test(n)) return 'Python dependencies';
  if (/^Dockerfile$/.test(n)) return 'container image';
  if (/^docker-compose/.test(n)) return 'multi-container setup';
  if (/^action\.ya?ml$/.test(n)) return 'GitHub Action definition';
  if (/^\.env\.example$/.test(n)) return 'environment variable template';
  return '';
}

function routeTable(p) {
  const rows = p.routes.slice(0, 20).map(([m, path]) => [code(m), code(path), routeHint(m, path)]);
  return tableOf(['Method', 'Path', 'Purpose'], rows);
}

function routeHint(method, path) {
  const segs = path.split('/').filter((x) => x && !/^(api|v\d+)$/i.test(x));
  const named = segs.filter((x) => !x.startsWith(':') && !x.startsWith('{'));
  const noun = (named[named.length - 1] ?? '').replace(/[-_]/g, ' ');
  if (!noun) return 'Service root';
  const one = noun.replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
  const byId = segs.some((x) => x.startsWith(':') || x.startsWith('{'));
  if (method === 'GET') return byId ? `Fetch one ${one}` : `List ${noun}`;
  if (method === 'POST') return `Create ${one}`;
  if (method === 'PUT' || method === 'PATCH') return `Update ${one}`;
  if (method === 'DELETE') return `Delete ${one}`;
  return noun;
}

function envTable(p) {
  const rows = p.env.slice(0, 20).map((e) => [code(e.name), e.hint]);
  return tableOf(['Variable', 'Purpose'], rows);
}

export function deriveFeatures(p, cls, problem) {
  const f = [];
  const t = cls.type;
  const names = p.techs.map((x) => x.name);
  if (t === 'ai-ml') {
    const m = mlFacts(p, problem);
    if (m.archs.length) f.push(`Model approach built on ${joinList(m.archs.slice(0, 4))}`);
    if (p.techs.some((x) => x.group === 'ml')) f.push(`ML pipeline using ${joinList(p.techs.filter((x) => x.group === 'ml').map((x) => x.name).slice(0, 4))}`);
    if (p.techs.some((x) => x.group === 'ai-api')) f.push(`Integrates ${joinList(p.techs.filter((x) => x.group === 'ai-api').map((x) => x.name))}`);
    if (p.hasNotebook) f.push('Reproducible exploration in Jupyter notebooks');
    if (m.metrics.length) f.push(`Evaluated with ${joinList(m.metrics.slice(0, 4))}`);
    if (p.routes.length) f.push('Inference exposed over an HTTP API');
  }
  if (t === 'fintech') {
    const pay = p.techs.filter((x) => x.group === 'payments').map((x) => x.name);
    if (pay.length) f.push(`Payments through ${joinList(pay)}`);
    for (const c of p.securityControls.slice(0, 4)) f.push(c);
    const flow = FIN_FLOW.filter(([, re]) => re.test(p.files.join(' ') + ' ' + p.identifiers.join(' '))).map(([l]) => l);
    if (flow.length >= 3) f.push(`End-to-end flow: ${flow.slice(0, 4).join(' → ').toLowerCase()}`);
  }
  if (t === 'cli') {
    if (p.bin) f.push(`Installs the ${joinList(Object.keys(p.bin).map(code))} command`);
    if (p.files.some((f2) => /^action\.ya?ml$/.test(f2))) f.push('Ships as a reusable GitHub Action');
    if (p.files.some((f2) => /(^|\/)(hooks|githooks)\//.test(f2)) || /pre-commit|prepare-commit-msg/.test(p.allSource)) f.push('Works as a git hook, so it runs where developers already work');
    if (p.files.some((f2) => /pre-commit-hooks\.ya?ml$/.test(f2))) f.push('Compatible with the pre-commit framework');
  }
  if (t === 'web-app' || t === 'api') {
    if (p.techs.some((x) => x.group === 'frontend')) f.push(`Interface built with ${joinList(p.techs.filter((x) => x.group === 'frontend').map((x) => x.name).slice(0, 3))}`);
    if (p.techs.some((x) => x.group === 'backend')) f.push(`Server built with ${joinList(p.techs.filter((x) => x.group === 'backend').map((x) => x.name).slice(0, 2))}`);
    if (p.techs.some((x) => x.group === 'database')) f.push(`Persistent storage in ${joinList(p.techs.filter((x) => x.group === 'database').map((x) => x.name).slice(0, 3))}`);
    for (const c of p.securityControls.slice(0, 3)) f.push(c);
    if (p.routes.length) f.push(`${p.routes.length} HTTP endpoint${p.routes.length > 1 ? 's' : ''}`);
  }
  if (t === 'blockchain') f.push('Smart-contract logic with on-chain verification');
  if (t === 'iot') f.push('Sensor-driven firmware with device-to-service communication');
  if (t === 'game') f.push('Playable game loop with level progression');
  if (p.testFiles.length) f.push(`Automated tests (${p.testFiles.length} test file${p.testFiles.length > 1 ? 's' : ''})`);
  if (p.hasDocker) f.push('Containerised with Docker');
  if (p.hasCI) f.push('Continuous integration through GitHub Actions');
  const fromReadme = (p.readmeText.match(/^#{2,3}\s*(?:key\s+)?features[\s\S]*?(?=\n#{1,3}\s|$)/im) || [''])[0]
    .split('\n').filter((l) => /^\s*[-*]\s+/.test(l)).map((l) => l.replace(/^\s*[-*]\s+/, '').trim());
  void names;
  return unique([...fromReadme, ...f]).slice(0, 10);
}

function problemSolutionBlock(problem) {
  if (!problem) return '';
  const clean = problem.trim().replace(/\r/g, '');
  return clean.split(/\n{2,}/).map((para) => para.trim()).join('\n\n');
}

function howItWorks(p, cls, problem) {
  const t = cls.type;
  const parts = [];
  const stack = p.techs.map((x) => x.name);
  if (t === 'fintech') {
    const flow = FIN_FLOW.filter(([, re]) => re.test(p.files.join(' ') + ' ' + p.identifiers.join(' '))).map(([l]) => l);
    if (flow.length >= 3) parts.push('The money path through the codebase, as detected from its modules:\n\n' + flow.map((l, i) => `${i + 1}. ${l}`).join('\n'));
  }
  if ((t === 'fintech' || t === 'api' || t === 'web-app') && p.routes.length) {
    const groups = unique(p.routes.map(([, r]) => r.split('/').filter((x) => x && !/^(api|v\d+)$/i.test(x) && !x.startsWith(':'))[0]).filter(Boolean)).slice(0, 6);
    if (groups.length) parts.push(`The service exposes HTTP endpoints for ${joinList(groups.map(code))}. Each request is validated, handled by the matching module, and answered as JSON.`);
  }
  if (t === 'ai-ml') {
    const steps = [];
    if (p.datasetFiles.length || p.hasNotebook) steps.push('Collect and prepare data');
    if (p.techs.some((x) => x.group === 'ml')) steps.push(`Train or load a model with ${joinList(p.techs.filter((x) => x.group === 'ml').map((x) => x.name).slice(0, 3))}`);
    if (/\b(evaluate|accuracy|f1|metrics)\b/i.test(p.allSource)) steps.push('Evaluate against held-out data');
    if (p.routes.length || /\b(predict|inference|infer)\b/i.test(p.allSource)) steps.push('Serve predictions to the application');
    if (steps.length >= 2) parts.push(steps.map((s, i) => `${i + 1}. ${s}`).join('\n'));
  }
  if (t === 'cli') {
    const hooks = ['pre-commit', 'prepare-commit-msg', 'commit-msg'].filter((h) => p.allSource.includes(h));
    if (hooks.length) parts.push(`The tool plugs into git through ${joinList(hooks.map(code))} and acts on the staged changes at commit time.`);
  }
  if ((t === 'web-app' || t === 'api') && p.hasFrontendDir && p.hasBackendDir) parts.push('A browser client talks to a backend service over HTTP; the backend owns validation, storage and any secrets.');
  const dirs = p.topDirs.filter((d) => DIR_NOTES[d] && !['docs', 'tests', 'test', 'scripts', 'public', 'assets', '.github', 'config'].includes(d));
  if (dirs.length >= 2) parts.push('Main building blocks:\n\n' + dirs.slice(0, 6).map((d) => `- ${code(d + '/')} — ${DIR_NOTES[d]}`).join('\n'));
  void stack;
  void problem;
  return parts.join('\n\n');
}

function securitySection(p) {
  if (!p.securityControls.length) return '';
  const lines = p.securityControls.map((c) => `- ${c}`);
  let extra = '';
  if (p.env.length) extra = '\n\nSecrets are read from environment variables. Copy the example file and never commit real values.';
  return `Controls found in the code:\n\n${lines.join('\n')}${extra}`;
}

function modelSection(p, problem) {
  const m = mlFacts(p, problem);
  const out = [];
  if (m.archs.length) out.push(`**Approach:** ${joinList(m.archs.slice(0, 5))}.`);
  if (p.datasetFiles.length) out.push(`**Data:** ${joinList(p.datasetFiles.slice(0, 3).map(code))}${p.datasetFiles.length > 3 ? ' and more' : ''}.`);
  if (p.modelFiles.length) out.push(`**Artifacts:** ${joinList(p.modelFiles.slice(0, 3).map(code))}.`);
  if (p.hasNotebook) out.push(`**Notebooks:** ${joinList(p.notebooks.slice(0, 3).map(code))}.`);
  if (m.numbers.length) out.push(`**Reported results:** ${m.numbers.join('; ')}.`);
  else if (m.metrics.length) out.push(`**Metrics tracked:** ${joinList(m.metrics.slice(0, 5))}. Add your measured numbers here once evaluation is run.`);
  return out.join('\n\n');
}

function usageSection(p, cls) {
  const out = [];
  if (cls.type === 'cli' && p.bin) {
    const first = Object.keys(p.bin)[0];
    out.push('```bash\n' + `${first} --help\n` + '```');
    const cmds = [...p.allSource.matchAll(/case\s+'([a-z][a-z-]+)'\s*:/g)].map((m) => m[1]).filter((c) => !['help'].includes(c));
    if (cmds.length) out.push(tableOf(['Command', 'What it does'], unique(cmds).slice(0, 12).map((c) => [code(`${first} ${c}`), commandHint(c)])));
  }
  if (cls.type === 'library' && p.manifests.node) out.push('```js\n' + `import * as lib from '${p.name}';\n` + '```');
  if (cls.type === 'library' && p.manifests.python) out.push('```python\n' + `import ${p.name.replace(/-/g, '_')}\n` + '```');
  return out.join('\n\n');
}

function commandHint(c) {
  const map = { install: 'Set the tool up in this repository', uninstall: 'Remove what install added', suggest: 'Preview the suggestion without committing', check: 'Validate input against the rules', types: 'List the available types', readme: 'Generate or update the README', workflow: 'Print the CI workflow', hook: 'Internal entry used by git hooks' };
  return map[c] ?? `Run the ${c} step`;
}

export function buildSections(p, cls, { problem = '', extra = {} } = {}) {
  const t = cls.type;
  const label = TYPE_LABELS[t];
  const s = [];
  const push = (id, title, body, key = id) => {
    if (body && String(body).trim()) s.push({ id, title, body: String(body).trim(), key });
  };

  const overviewText = extra.overview || (p.description ? sentence(p.description) : '');
  const overview = [overviewText, extra.overview ? '' : `This is ${/^[aeiou]/i.test(TYPE_NOUN[t]) ? 'an' : 'a'} ${TYPE_NOUN[t]}${p.languages[0] ? ` written mainly in ${p.languages[0].name}` : ''}${p.techs.length ? `, using ${joinList(p.techs.slice(0, 4).map((x) => x.name))}` : ''}.`].filter(Boolean).join('\n\n');
  push('overview', 'Overview', overview, 'overview');

  push('problem', 'The problem', problemSolutionBlock(problem), 'problem');

  const features = extra.features?.length ? extra.features : deriveFeatures(p, cls, problem);
  push('features', 'Features', features.map((x) => `- ${x}`).join('\n'), 'features');

  push('how', 'How it works', howItWorks(p, cls, problem), 'how');

  if (t === 'ai-ml' || t === 'data') push('model', t === 'ai-ml' ? 'Model and data' : 'Data and analysis', modelSection(p, problem), 'model');

  push('stack', 'Tech stack', tableOf(['Layer', 'Technologies'], techGroups(p)), 'stack');

  if (t === 'fintech' || p.securityControls.length >= 3) push('security', t === 'fintech' ? 'Security and compliance' : 'Security', securitySection(p), 'security');

  const start = [];
  const prereq = [];
  if (p.manifests.node) prereq.push(`Node.js ${p.engines.node ? code(p.engines.node) : '18 or newer'}`);
  if (p.manifests.python) prereq.push('Python 3.9 or newer');
  if (p.manifests.go) prereq.push('Go toolchain');
  if (p.manifests.rust) prereq.push('Rust toolchain');
  if (p.manifests.dart) prereq.push('Flutter SDK');
  if (prereq.length) start.push(`**Prerequisites:** ${joinList(prereq)}.`);
  const inst = installCommands(p);
  if (inst.length) start.push('```bash\n' + (p.repoUrl ? `git clone ${p.repoUrl}\ncd ${p.name}\n` : `cd ${p.name}\n`) + inst.join('\n') + '\n```');
  if (p.env.length) start.push('**Configure environment variables** (copy `.env.example` to `.env` if present):\n\n' + envTable(p));
  const run = runCommands(p);
  if (run.length) start.push('**Run it:**\n\n```bash\n' + run.map(([, c]) => c).join('\n') + '\n```');
  if (cls.type === 'cli' && p.bin) {
    start.push('**Use it inside a project:**\n\n```bash\n' + `npm install --save-dev ${p.name}\nnpx ${Object.keys(p.bin)[0]} install\n` + '```');
  }
  push('start', 'Getting started', start.join('\n\n'), 'start');

  push('usage', 'Usage', usageSection(p, cls), 'usage');

  if ((t === 'api' || t === 'fintech' || t === 'web-app' || t === 'ai-ml') && p.routes.length) push('api', 'API endpoints', routeTable(p), 'api');

  push('structure', 'Project structure', '```text\n' + structureTree(p) + '\n```', 'structure');

  const tc = testCommand(p);
  if (tc) push('tests', 'Testing', '```bash\n' + tc + '\n```', 'tests');

  const usesWhack = p.files.includes('.whackiest.json') || p.files.some((f) => /^\.githooks\//.test(f));
  push('contributing', 'Contributing', 'Contributions are welcome. Fork the repository, create a branch, and open a pull request.' + (usesWhack ? ' Commit messages follow the wHACKiest convention (`whack: …`, `unbreak: …`, `polish: …`); the installed git hook suggests the right prefix for you.' : ''), 'contributing');

  push('license', 'License', p.license ? `Released under the ${p.license} license.` : '', 'license');

  return s;
}

export function buildHeader(p, cls, extra = {}) {
  const label = TYPE_LABELS[cls.type];
  const badges = [];
  if (p.license) badges.push(`![License](${badgeUrl('license', p.license, 'blue')})`);
  if (p.languages[0]) badges.push(`![${p.languages[0].name}](${badgeUrl('language', p.languages[0].name, 'informational')})`);
  badges.push(`![Type](${badgeUrl('type', label.split(' /')[0], 'blueviolet')})`);
  if (p.hasCI) badges.push(`![CI](${badgeUrl('CI', 'GitHub Actions', '2088FF')})`);
  const tagline = extra.tagline || (p.description ? sentence(p.description) : `${/^[aeiou]/i.test(TYPE_NOUN[cls.type]) ? 'An' : 'A'} ${TYPE_NOUN[cls.type]}.`);
  return `# ${p.displayName}\n\n${tagline}\n\n${badges.join(' ')}`;
}
