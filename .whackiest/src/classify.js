import { BRANCH_HINTS, PREFIXES, SUPPORT, TIE_ORDER } from './categories.js';
import { clamp, softOr } from './util.js';
import { globToRegex } from './config.js';

const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|bun\.lockb|\.DS_Store)$/;
const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|Gemfile|composer\.json|pubspec\.yaml)$/;
const CODE_EXT = /\.(js|jsx|mjs|cjs|ts|tsx|py|java|kt|swift|go|rs|rb|php|cs|c|cc|cpp|h|hpp|dart|sol|sh|lua|r|scala|vue|svelte|ino|sql)$/i;
const DOC_EXT = /\.(md|mdx|rst|adoc|txt)$/i;

const PATH_RULES = [
  [/\.(md|mdx|rst|adoc)$/i, 'scribble', 1],
  [/(^|\/)(docs?|documentation|wiki)\//i, 'scribble', 0.9],
  [/(^|\/)(README|CHANGELOG|CONTRIBUTING|LICENSE|CODE_OF_CONDUCT|SECURITY|AUTHORS|NOTICE)(\.[a-z]+)?$/i, 'scribble', 1],
  [/(^|\/)(tests?|__tests__|specs?|e2e|cypress|playwright|__mocks__|fixtures?)\//i, 'checkpoint', 1],
  [/\.(test|spec)\.[cm]?[jt]sx?$/i, 'checkpoint', 1],
  [/(^|\/)test_[^/]+\.py$|_test\.(py|go|rb|rs)$|Tests?\.(java|cs|kt)$|(^|\/)conftest\.py$/, 'checkpoint', 1],
  [/(jest|vitest|karma|playwright|cypress)\.config\.[cm]?[jt]s$|(^|\/)(pytest\.ini|tox\.ini|\.coveragerc)$/i, 'checkpoint', 0.8],
  [/(^|\/)(experiments?|prototypes?|proto|poc|sandbox|playground|scratch|spikes?|drafts?)\//i, 'experiment', 0.95],
  [/(^|\/)[^/]*\b(wip|scratch|experiment|prototype|poc)\b[^/]*$/i, 'experiment', 0.6],
  [/\.ipynb$/i, 'brainwave', 0.6],
  [/\.ipynb$/i, 'experiment', 0.35],
  [/\.(pt|pth|onnx|h5|hdf5|pkl|pickle|joblib|safetensors|ckpt|tflite|pb|gguf|npz)$/i, 'brainwave', 1],
  [/(^|\/)(models?|ml|ai|training|train|inference|datasets?|embeddings?|prompts?|nlp|vision|llm|rag|agents?|classifier|neural)\//i, 'brainwave', 0.8],
  [/(^|\/)[^/]*(train|predict|inference|classif|detector|embedding|llm|prompt|rag|neural|finetune|fine_tune)[^/]*\.(py|js|ts|ipynb|r)$/i, 'brainwave', 0.55],
  [/\.(css|scss|sass|less|styl|pcss)$/i, 'polish', 1],
  [/(tailwind|postcss)\.config\.[cm]?[jt]s$/i, 'polish', 0.8],
  [/(^|\/)(styles?|themes?|assets|icons?|images?|img|fonts?|illustrations?)\//i, 'polish', 0.8],
  [/\.(svg|png|jpe?g|gif|webp|ico|avif|woff2?|ttf|otf)$/i, 'polish', 0.8],
  [/\.(html|vue|svelte|jsx|tsx|erb|hbs|ejs|jinja2?|xaml|axml)$/i, 'polish', 0.3],
  [/(^|\/)(components?|pages?|views?|screens?|layouts?|ui)\//i, 'polish', 0.3],
  [/(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|Makefile|Procfile|\.dockerignore)$/i, 'blueprint', 0.75],
  [/(^|\/)\.github\/(workflows|actions)\//i, 'blueprint', 0.75],
  [/(^|\/)(\.gitlab-ci\.yml|\.circleci\/|Jenkinsfile|azure-pipelines\.yml)/i, 'blueprint', 0.75],
  [/\.(tf|tfvars)$|(^|\/)(k8s|kubernetes|helm|terraform|infra|nginx)\//i, 'blueprint', 0.75],
  [/(^|\/)(tsconfig[^/]*\.json|\.eslintrc[^/]*|eslint\.config\.[cm]?js|\.prettierrc[^/]*|\.editorconfig|webpack\.config\.[cm]?js|vite\.config\.[cm]?[jt]s|rollup\.config\.[cm]?js|babel\.config\.[cm]?js|\.babelrc|next\.config\.[cm]?js|\.gitignore|\.gitattributes|vercel\.json|netlify\.toml)$/i, 'blueprint', 0.6],
  [/(^|\/)(bench(mark)?s?|perf|performance|profil(e|ing))\//i, 'tune', 0.85],
  [/\.(bench|perf)\.[cm]?[jt]sx?$|_bench\.(go|py|rs)$/i, 'tune', 0.9],
];

const ML_LIBS = 'torch|tensorflow|keras|sklearn|scikit-learn|transformers|huggingface|openai|anthropic|langchain|llama[_-]?index|xgboost|lightgbm|catboost|onnx(?:runtime)?|mediapipe|cv2|opencv|spacy|nltk|gensim|sentence[_-]transformers|faiss|chromadb|pinecone|ultralytics|diffusers|mlflow|wandb|jax|flax|elevenlabs|whisper|generative-ai|generativeai|genai|groq|cohere|@anthropic-ai';
const UI_LIBS = /\b(tailwindcss|bootstrap|@mui|chakra-ui|styled-components|framer-motion|sass|antd|@radix-ui|lucide|font-?awesome|emotion|@fontsource)/i;
const TEST_LIBS = /\b(jest|vitest|mocha|chai|pytest|cypress|playwright|supertest|testing-library|sinon|unittest|nose|karma|ava)\b/i;

const CONTENT_RULES = [
  ['unbreak', /\b(fix(e[sd])?|bug(fix)?|hotfix|workaround|regression|crash(es|ed)?|broken|incorrect|wrong|typo|off[- ]by[- ]one|edge case)\b/i, 0.55, 'fix'],
  ['unbreak', /(?:[!=]==?\s*(?:null|undefined)\b|\bis (?:not )?None\b|\?\?|\?\.\w|if\s*\(\s*!\s*[\w.[\]]+\s*\)|typeof \w+ [!=]==? ['"]undefined|\|\|\s*(?:\[\]|\{\}|''|""))/, 0.35, 'null-check'],
  ['unbreak', /\b(?:try\s*[:{]|catch\s*[\s(]|except\b|finally\b|\.catch\(|raise \w+|throw new|rescue\b|onError|errorHandler)/, 0.4, 'error-handling'],
  ['unbreak', /\b(timeout|retry|retries|backoff|race condition|deadlock|mutex|overflow|underflow|memory leak|stale|flaky)\b/i, 0.4, 'timeout'],
  ['polish', /\b(margin|padding|flex|grid|gap|color|background(-color)?|border(-radius)?|font(-size|-weight|-family)?|box-shadow|opacity|z-index|line-height|align-items|justify-content|text-align|transform|cursor)\s*:/i, 0.7, 'style'],
  ['polish', /\bclassName\s*=|\bclass\s*=\s*["']|\bstyle\s*=/, 0.5, 'style'],
  ['polish', /\b(?:sm:|md:|lg:|xl:|dark:|hover:)?(?:text|bg|p[xytblr]?|m[xytblr]?|w|h|gap|rounded|shadow|border|items|justify|space-[xy])-[\w[\]/.%-]+/, 0.5, 'style'],
  ['polish', /@media|\bresponsive\b|\bbreakpoint|min-width|max-width|\b\d+v[wh]\b|clamp\(/i, 0.7, 'responsive'],
  ['polish', /\baria-[\w-]+|\balt\s*=|\brole\s*=|\btabindex|\bsr-only|:focus(-visible)?\b/, 0.6, 'accessibility'],
  ['polish', /@keyframes|\btransition\b|\banimation\b|framer-motion|\banimate-/i, 0.6, 'animation'],
  ['polish', /\b(layout|spacing|alignment|theme|dark mode|tooltip|modal|skeleton|spinner|toast|dropdown|hover|typography|color palette|icon)\b/i, 0.35, 'ui'],
  ['brainwave', new RegExp(`\\b(?:import|from|require)\\b.*(?:${ML_LIBS})`, 'i'), 0.9, 'ml-lib'],
  ['brainwave', /\b(epochs?|batch[_ ]size|learning[_ ]rate|optimizer|backprop|fine[- ]?tun(?:e|ing)|train(?:ing|ed)?\b|inference|predict(?:ion)?|classif(?:y|ier|ication)|embeddings?|tokeniz(?:er|ation)|neural|llm|prompt|completion|rag\b|vector (?:store|db)|dataset|dataloader|accuracy|f1[_ -]?score|precision|recall|confusion matrix|transcri(?:be|ption))\b/i, 0.55, 'ml-term'],
  ['brainwave', /\.(fit|predict|predict_proba|forward|generate)\(/, 0.6, 'ml-call'],
  ['experiment', /\b(experiment(?:al)?|prototype|proof[- ]of[- ]concept|poc|spike|wip|work in progress|scratch|sandbox|try(?:ing)? out|just testing|hacky|temporary|draft)\b/i, 0.5, 'experiment'],
  ['blueprint', /\b(refactor(?:ed|ing)?|restructure|reorganiz(?:e|ation)|decouple|modulari[sz]e|extract(?:ed)? (?:into|to)|abstraction|dependency injection|factory|adapter|repository pattern|singleton|middleware|architecture|separation of concerns|monorepo)\b/i, 0.5, 'refactor'],
  ['blueprint', /^\s*(?:export\s+)?(?:interface|type\s+\w+\s*=|abstract class|protocol|trait)\b/, 0.5, 'types'],
  ['tune', /\b(cache|caching|memo(?:i[sz]e|i[sz]ation)?|lru|debounce|throttle|lazy[- ]?load|prefetch|batch(?:ing)?|bulk|pool(?:ing)?|parallel|concurren(?:t|cy)|Promise\.all|worker threads?|stream(?:ing)?|chunk(?:ed|ing)?|vectori[sz](?:e|ed|ation)|optimi[sz](?:e|ed|ation)|perf(?:ormance)?|faster|speed[- ]?up|latency|throughput|gzip|brotli|compress(?:ion)?|minif(?:y|ied)|tree[- ]shak|code[- ]split|index(?:es)?|n\+1|reduce memory|memory usage)\b/i, 0.6, 'perf'],
  ['tune', /create (?:unique )?index|add_index|@Index|\.createIndex\(/i, 0.7, 'index'],
  ['checkpoint', /\b(?:describe|it|test|expect|assert\w*|should|mock|stub|spy|fixture|beforeEach|afterEach|setUp|tearDown|jest|vitest|supertest|sinon|cy)\s*[.(]|@Test\b|\bt\.Run\(/, 0.5, 'tests'],
];

const TAG_PATTERNS = {
  caching: /\b(cache|caching|memo\w*|lru)\b/i,
  debounce: /\b(debounce|throttle)\b/i,
  batching: /\b(batch\w*|bulk|chunk\w*)\b/i,
  index: /\bindex(es)?\b|create index/i,
  parallel: /\b(parallel|concurren\w+|Promise\.all|worker)\b/i,
  lazy: /\b(lazy|prefetch|code[- ]split)\b/i,
  compress: /\b(gzip|brotli|compress\w*|minif\w+)\b/i,
  training: /\b(train(ing|ed)?|epochs?|fine[- ]?tun\w+|optimizer|loss)\b/i,
  inference: /\b(inference|predict\w*|classif\w+|detect\w*)\b/i,
  llm: /\b(llm|prompt|completion|rag|embeddings?|agent)\b/i,
  speech: /\b(transcri\w+|speech|whisper|scribe|tts|voice)\b/i,
  ci: /\bon:\s*(push|pull_request)|\bruns-on\b|workflow/i,
  docker: /\b(FROM \w|docker)\b/i,
};

const DEF_RES = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/,
  /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/,
  /^\s*class\s+([A-Za-z_]\w*)\s*[(:]/,
  /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/,
  /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/,
];

const ROUTE_RES = [
  /\b(?:app|router|r|server|api|bp|blueprint)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/i,
  /@\w+\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/i,
];

const GENERIC_NAMES = new Set(['main', 'init', 'index', 'app', 'handler', 'test', 'setup', 'run', 'default', 'constructor', 'render', 'App', 'Main', 'it', 'describe', 'before', 'after', 'cb', 'fn', 'callback']);

function isCommentLine(l) {
  const t = l.trim();
  return /^(\/\/|#(?!include|!)|\/\*|\*|\*\/|"""|'''|--\s)/.test(t) && t.length > 0;
}

function isCommentedCode(l) {
  return /^\s*(\/\/|#)\s*([\w.$]+\s*[=(]|(const|let|var|def|function|return|if|for|import|while)\b)/.test(l);
}

function tokenSet(s) {
  return new Set(s.split(/[^\w$]+/).filter((t) => t.length > 1));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

function countMatches(lines, re) {
  let n = 0;
  for (const l of lines) if (re.test(l)) n++;
  return n;
}

function scaled(weight, n) {
  return n === 0 ? 0 : weight * Math.min(1, 0.5 + 0.25 * n);
}

export function extractSymbols(lines) {
  const names = [];
  for (const l of lines) {
    for (const re of DEF_RES) {
      const m = re.exec(l);
      if (m) {
        if (!GENERIC_NAMES.has(m[1])) names.push(m[1]);
        break;
      }
    }
  }
  return names;
}

export function extractRoutes(lines) {
  const out = [];
  for (const l of lines) {
    for (const re of ROUTE_RES) {
      const m = re.exec(l);
      if (m) {
        out.push({ method: m[1].toUpperCase(), path: m[2] });
        break;
      }
    }
  }
  return out;
}

function classifyFile(f, ctx) {
  const votes = {};
  const tags = new Set();
  const add = (cat, w) => {
    if (w <= 0) return;
    (votes[cat] ??= []).push(w);
  };
  const path = f.path;

  if (LOCKFILE.test(path)) return { votes: {}, tags, neutral: true, symbols: [] };

  for (const [re, cat, w] of PATH_RULES) if (re.test(path)) add(cat, w);
  for (const rule of ctx.rules) if (rule.re.test(path)) add(rule.category, rule.weight);
  const pathMax = Math.max(0, ...Object.values(votes).flat());

  const code = CODE_EXT.test(path) || /\.(html|css|scss|less)$/i.test(path);
  const isDoc = DOC_EXT.test(path);
  const changed = f.added.length + f.removed.length;

  if (f.status === 'R') {
    add('blueprint', f.similarity >= 90 ? 1 : 0.8);
    tags.add(f.similarity >= 90 ? 'pure-move' : 'move-edit');
  } else if (f.status === 'D') {
    add('blueprint', ctx.deleted >= 3 ? 0.7 : 0.5);
    tags.add('delete');
  } else if (f.status === 'A' && pathMax < 0.9) {
    if (code && !isDoc) add('whack', 0.8);
    else if (!isDoc) add('whack', 0.3);
  }

  const symbols = f.status === 'D' ? [] : extractSymbols(f.added);
  const removedSymbols = new Set(extractSymbols(f.removed));
  const newSymbols = symbols.filter((s) => !removedSymbols.has(s));
  const routes = extractRoutes(f.added);

  if (f.binary || isDoc || changed === 0) {
    return finish(votes, tags, symbols, newSymbols, routes);
  }

  if (MANIFEST.test(path)) {
    const blob = f.added.join('\n');
    if (new RegExp(`(?:${ML_LIBS})`, 'i').test(blob)) {
      add('brainwave', 0.85);
      tags.add('ml-lib');
    } else if (TEST_LIBS.test(blob)) add('checkpoint', 0.8);
    else if (UI_LIBS.test(blob)) add('polish', 0.6);
    else if (changed <= 2 && /"version"/.test(blob)) add('blueprint', 0.2);
    else if (/"(scripts|bin|main|exports|type)"/.test(blob)) add('blueprint', 0.5);
    else add('whack', 0.5);
    tags.add('dependency');
    return finish(votes, tags, symbols, newSymbols, routes);
  }

  const added = f.added.filter((l) => l.trim());
  const statusFactor = f.status === 'A' ? 0.4 : 1;

  for (const [cat, re, w, tag] of CONTENT_RULES) {
    const n = countMatches(added, re);
    if (!n) continue;
    const factor = cat === 'unbreak' ? statusFactor : 1;
    let weight = w * factor;
    if (cat === 'checkpoint' && !votes.checkpoint?.some((v) => v >= 1)) weight = Math.min(weight, 0.5);
    if (cat === 'polish' && (tag === 'style' || tag === 'ui') && !/\.(html|css|scss|less|jsx|tsx|vue|svelte|erb|hbs|ejs)$/i.test(path) && !votes.polish) weight *= 0.4;
    add(cat, scaled(weight, n));
    tags.add(tag);
  }

  const newDefs = f.status === 'A' ? symbols.length : newSymbols.length;
  if (newDefs && pathMax < 0.9) add('whack', clamp(0.25 * newDefs, 0, 0.8));
  if (routes.length && pathMax < 0.9) add('whack', clamp(0.45 + 0.1 * routes.length, 0, 0.85));

  if (added.length) {
    const commentRatio = added.filter(isCommentLine).length / added.length;
    if (code && commentRatio >= 0.9) {
      add('scribble', 0.85);
      tags.add('comments-only');
    }
    const commentedCode = added.filter(isCommentedCode).length / added.length;
    if (commentedCode >= 0.3 && added.length >= 3) {
      add('experiment', 0.45);
      tags.add('commented-code');
    }
    const debug = countMatches(added, /console\.(log|debug)\(|\bprint\(|\bdebugger\b|System\.out\.println|println!/);
    if (debug >= 3) add('experiment', 0.25);
    const imports = added.filter((l) => /^\s*(export\s+(\*|\{[^}]*\})\s+from|import\s|from\s+\S+\s+import|const .*= require\()/.test(l)).length;
    if (added.length >= 3 && imports / added.length >= 0.6) {
      add('blueprint', 0.6);
      tags.add('imports');
    }
  }

  if (f.status === 'M' && changed) {
    const rem = f.removed.filter((l) => l.trim());
    const addedSample = added.slice(0, 200);
    const remSample = rem.slice(0, 200);
    const addTokens = addedSample.map(tokenSet);
    let pairs = 0;
    for (const r of remSample) {
      const rt = tokenSet(r);
      if (rt.size < 2) continue;
      let best = 0;
      for (let i = 0; i < addTokens.length; i++) best = Math.max(best, jaccard(rt, addTokens[i]));
      if (best >= 0.5 && best < 1) pairs++;
    }
    const denom = Math.max(added.length, rem.length, 1);
    if (pairs >= 1 && pairs / denom >= 0.4) {
      add('unbreak', 0.45);
      tags.add('edit');
    }
    if (!Object.keys(votes).some((c) => c === 'unbreak' || c === 'whack')) {
      const ratio = added.length / Math.max(1, rem.length);
      if (ratio >= 3 && added.length >= 15) add('whack', 0.5);
      else if (changed <= 12) add('unbreak', 0.4);
      else if (ratio >= 0.5 && ratio <= 2 && changed >= 20) add('blueprint', 0.4);
      else {
        add('unbreak', 0.25);
        add('whack', 0.25);
      }
    } else if (!votes.whack && !votes.unbreak) {
      add('unbreak', 0.25);
    }
  }

  const blob = added.join('\n');
  for (const [tag, re] of Object.entries(TAG_PATTERNS)) if (re.test(blob)) tags.add(tag);

  return finish(votes, tags, symbols, newSymbols, routes);
}

function finish(votes, tags, symbols, newSymbols, routes) {
  const merged = {};
  for (const [cat, arr] of Object.entries(votes)) merged[cat] = softOr(arr);
  const specific = ['polish', 'brainwave', 'tune', 'checkpoint', 'experiment', 'scribble', 'blueprint'];
  if (merged.whack && specific.some((c) => (merged[c] ?? 0) >= 0.7)) merged.whack *= 0.35;
  return { votes: merged, tags, symbols, newSymbols, routes, neutral: false };
}

function moveDetection(files, results) {
  const removedAll = new Set();
  const addedAll = new Set();
  for (const f of files) {
    for (const l of f.removed) if (l.trim().length >= 12) removedAll.add(l.trim());
    for (const l of f.added) if (l.trim().length >= 12) addedAll.add(l.trim());
  }
  files.forEach((f, i) => {
    if (f.status === 'R' || f.binary) return;
    const a = f.added.filter((l) => l.trim().length >= 12);
    const r = f.removed.filter((l) => l.trim().length >= 12);
    const movedIn = a.length >= 4 ? a.filter((l) => removedAll.has(l.trim())).length / a.length : 0;
    const movedOut = r.length >= 4 ? r.filter((l) => addedAll.has(l.trim())).length / r.length : 0;
    const best = Math.max(movedIn, movedOut);
    if (best >= 0.5 && files.length >= 2) {
      const prev = results[i].votes.blueprint ?? 0;
      results[i].votes.blueprint = softOr([prev, 0.85]);
      results[i].tags.add('moved-code');
    }
  });
}

function branchVote(branch) {
  if (!branch) return null;
  for (const [re, cat] of BRANCH_HINTS) if (re.test(branch)) return cat;
  return null;
}

function argmax(votes) {
  let best = null;
  let bv = 0;
  for (const cat of TIE_ORDER) {
    const v = votes[cat] ?? 0;
    if (v > bv + 1e-9) {
      best = cat;
      bv = v;
    }
  }
  return best;
}

export function analyze(files, { branch = '', config = {}, subject = '' } = {}) {
  const ignore = ['.whackiest/**', '.whackiest.json', ...(config.ignore ?? [])].map(globToRegex);
  const rules = (config.rules ?? []).flatMap((r) => {
    try {
      return [{ re: new RegExp(r.pattern, 'i'), category: r.category, weight: r.weight ?? 0.8 }];
    } catch {
      return [];
    }
  });
  const kept = files.filter((f) => !ignore.some((re) => re.test(f.path)));
  const ctx = { rules, deleted: kept.filter((f) => f.status === 'D').length };
  const results = kept.map((f) => classifyFile(f, ctx));
  moveDetection(kept, results);

  const out = kept.map((f, i) => {
    const r = results[i];
    const changed = f.added.length + f.removed.length;
    const weight = r.neutral ? 0 : 1 + Math.log2(1 + changed / 10);
    const group = argmax(r.votes);
    const strength = group ? r.votes[group] : 0;
    return { ...f, votes: r.votes, tags: r.tags, symbols: r.symbols ?? [], newSymbols: r.newSymbols ?? [], routes: r.routes ?? [], weight, group, strength, neutral: r.neutral };
  });

  const scores = Object.fromEntries(PREFIXES.map((p) => [p, 0]));
  let evidenceNum = 0;
  let evidenceDen = 0;
  for (const f of out) {
    if (f.neutral || !f.weight) continue;
    const total = Object.values(f.votes).reduce((a, b) => a + b, 0);
    if (!total) continue;
    for (const [cat, v] of Object.entries(f.votes)) scores[cat] += (f.weight * v * v) / total + f.weight * v * 0.0;
    evidenceNum += f.weight * f.strength;
    evidenceDen += f.weight;
  }

  const hint = branchVote(branch);
  if (hint && evidenceDen > 0) {
    scores[hint] += 0.35 * (evidenceDen / out.filter((f) => !f.neutral).length || 1);
  }

  const sum = Object.values(scores).reduce((a, b) => a + b, 0);
  const ranking = PREFIXES.map((category) => ({ category, score: scores[category], share: sum ? scores[category] / sum : 0 }))
    .sort((a, b) => b.share - a.share || TIE_ORDER.indexOf(a.category) - TIE_ORDER.indexOf(b.category))
    .filter((r) => r.score > 0);

  const th = { confident: 0.55, margin: 0.12, multi: 0.3, ...(config.thresholds ?? {}) };
  const allowed = new Set(config.prefixes ?? PREFIXES);
  const usable = ranking.filter((r) => allowed.has(r.category));
  const evidence = evidenceDen ? evidenceNum / evidenceDen : 0;

  let primary = usable[0]?.category ?? null;
  let promotedFrom = null;
  if (primary && SUPPORT.has(primary)) {
    const alt = usable.find((r) => !SUPPORT.has(r.category) && r.share >= 0.25);
    const hasSource = out.some((f) => !f.neutral && CODE_EXT.test(f.path) && f.group && !SUPPORT.has(f.group));
    if (alt && hasSource) {
      promotedFrom = primary;
      primary = alt.category;
    }
  }

  const top = usable.find((r) => r.category === primary);
  const second = usable.find((r) => r.category !== primary && !(promotedFrom && r.category === promotedFrom));
  const share1 = top?.share ?? 0;
  const margin = share1 - (second?.share ?? 0);
  let primaryNum = 0;
  let primaryDen = 0;
  for (const f of out) {
    if (f.neutral) continue;
    primaryNum += f.weight * (f.votes[primary] ?? 0);
    primaryDen += f.weight;
  }
  const primaryEvidence = primaryDen ? primaryNum / primaryDen : 0;
  let confidence = clamp(0.5 * primaryEvidence + 0.5 * clamp(margin / 0.3));
  if (promotedFrom) confidence = clamp(confidence + 0.1);
  if (usable.length === 1) confidence = clamp(0.55 + 0.4 * primaryEvidence);

  const groupWeight = {};
  let groupTotal = 0;
  for (const f of out) {
    if (f.neutral || !f.group || !allowed.has(f.group)) continue;
    groupWeight[f.group] = (groupWeight[f.group] ?? 0) + f.weight;
    groupTotal += f.weight;
  }
  const strong = Object.entries(groupWeight)
    .filter(([, w]) => groupTotal && w / groupTotal >= th.multi)
    .map(([c]) => c);
  const substantive = strong.filter((c) => !SUPPORT.has(c));
  const multi = substantive.length >= 2 || (substantive.length === 0 && strong.length >= 2);
  const ambiguous = !primary || confidence < th.confident || (margin < th.margin && !promotedFrom && !multi);

  const groups = {};
  for (const f of out) {
    if (f.neutral || !f.group) continue;
    (groups[f.group] ??= []).push(f);
  }

  const tags = new Set();
  for (const f of out) for (const t of f.tags) tags.add(t);

  return {
    files: out,
    ranking: usable,
    primary,
    promotedFrom,
    confidence,
    ambiguous,
    multi,
    strong,
    groups,
    tags,
    branchHint: hint,
    evidence,
    totals: {
      files: out.length,
      added: out.reduce((a, f) => a + f.added.length, 0),
      removed: out.reduce((a, f) => a + f.removed.length, 0),
    },
    subject,
  };
}
