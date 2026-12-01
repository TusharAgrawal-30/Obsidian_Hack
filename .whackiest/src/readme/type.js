import { DOMAIN_WORDS, ML_ARCHS, ML_METRICS } from './detect.js';
import { clamp } from '../util.js';

export const TYPE_LABELS = {
  'ai-ml': 'AI / Machine Learning project',
  fintech: 'FinTech application',
  'web-app': 'Web application',
  api: 'Backend API service',
  cli: 'Developer tool / CLI',
  library: 'Library / package',
  mobile: 'Mobile app',
  blockchain: 'Blockchain / Web3 project',
  iot: 'IoT / embedded project',
  game: 'Game',
  data: 'Data analysis project',
  generic: 'Software project',
};

function count(re, text) {
  const m = text.match(re);
  return m ? m.length : 0;
}

export const TYPE_NOUN = {
  'ai-ml': 'AI and machine-learning project',
  fintech: 'fintech application',
  'web-app': 'web application',
  api: 'backend API service',
  cli: 'developer tool for the command line',
  library: 'reusable library',
  mobile: 'mobile app',
  blockchain: 'blockchain project',
  iot: 'IoT and embedded project',
  game: 'game',
  data: 'data analysis project',
  generic: 'software project',
};

export function classifyProject(p, problem = '', override = '') {
  if (override && TYPE_LABELS[override]) return { type: override, confidence: 1, scores: { [override]: 1 }, secondary: [], reasons: ['set manually'] };

  const corpus = `${p.name} ${p.description} ${p.readmeText} ${p.docsText} ${problem}`.toLowerCase();
  const groups = {};
  for (const t of p.techs) groups[t.group] = (groups[t.group] ?? 0) + 1;
  const g = (k) => groups[k] ?? 0;
  const reasons = {};
  const score = {};
  const add = (type, n, why) => {
    score[type] = (score[type] ?? 0) + n;
    if (n > 0.2) (reasons[type] ??= []).push(why);
  };

  add('ai-ml', Math.min(g('ml'), 3) * 1.1, 'ML libraries');
  if (g('ml') >= 1 && g('ai-api') >= 1) add('ai-ml', 0.5, 'LLM or ML tooling');
  add('ai-ml', Math.min(g('ai-api'), 2) * 0.6, 'AI APIs');
  if (p.hasNotebook) add('ai-ml', 0.8, 'notebooks');
  if (p.modelFiles.length) add('ai-ml', 1, 'model files');
  if (p.datasetFiles.length && (g('ml') || p.hasNotebook)) add('ai-ml', 0.5, 'datasets');
  const src = p.allSource.toLowerCase();
  const mlEvidence = g('ml') > 0 || p.hasNotebook || p.modelFiles.length > 0;
  if (mlEvidence) {
    add('ai-ml', Math.min(count(/\b(model\.fit|\.predict\(|train_test_split|nn\.module|epochs?|dataloader|embeddings?|fine[- ]?tun\w+|inference)\b/g, src), 12) * 0.15, 'training or inference code');
    add('ai-ml', Math.min(count(DOMAIN_WORDS.ai, corpus), 6) * 0.2, 'ML language in docs');
  }

  const finHits = count(DOMAIN_WORDS.fintech, corpus);
  add('fintech', Math.min(g('payments'), 2) * 1.6, 'payment SDKs');
  add('fintech', Math.min(finHits, 12) * 0.25, 'financial vocabulary');
  if (g('payments') || p.routes.some(([, r]) => /pay|wallet|ledger|txn|transaction|invoice/i.test(r))) add('fintech', Math.min(count(/\b(ledger|wallet|invoice|kyc|upi|payout|settlement|transaction|balance)\b/g, src), 12) * 0.18, 'ledger and payment code');
  if (g('payments') && p.securityControls.length) add('fintech', 0.4, 'security controls around payments');

  add('web-app', Math.min(g('frontend'), 2) * 1.1, 'frontend framework');
  add('web-app', Math.min(g('styling'), 2) * 0.35, 'styling libraries');
  if (p.hasFrontendDir) add('web-app', 0.6, 'frontend folder');
  if (p.files.some((f) => /(^|\/)(index\.html|pages\/|app\/page\.|src\/App\.)/.test(f))) add('web-app', 0.8, 'pages or index.html');
  if (p.files.some((f) => /\.(html|css)$/.test(f))) add('web-app', 0.4, 'HTML and CSS');

  add('api', Math.min(g('backend'), 2) * 0.9, 'server framework');
  add('api', Math.min(p.routes.length, 6) * 0.2, 'HTTP routes');
  if (p.hasBackendDir) add('api', 0.5, 'server folder');
  if (g('database')) add('api', 0.3, 'database layer');
  if (g('frontend') && g('backend')) add('web-app', 0.6, 'full stack');

  const hasBin = !!p.bin || /(^|\/)bin\//.test(p.files.join(' '));
  if (hasBin) add('cli', 1.6, 'bin entry');
  add('cli', Math.min(g('cli'), 2) * 0.9, 'CLI parser');
  add('cli', Math.min(count(DOMAIN_WORDS.cli, corpus), 8) * 0.22, 'developer-tool vocabulary');
  if (p.files.some((f) => /^action\.ya?ml$|\.pre-commit-hooks\.ya?ml$|(^|\/)hooks\//.test(f))) add('cli', 1, 'hooks or action definitions');
  if (p.files.some((f) => /(^|\/)(githooks|\.githooks)\//.test(f))) add('cli', 0.6, 'git hooks');

  if (p.manifests.node || p.manifests.python || p.manifests.rust || p.manifests.go) {
    if (!hasBin && !p.hasFrontendDir && !p.routes.length && !g('backend') && !g('frontend')) add('library', 1.2, 'package without app entry');
    if (/"(main|exports|module|types)"/.test('')) add('library', 0.4, 'exports');
  }
  if (p.manifests.python && p.files.some((f) => /(^|\/)setup\.py$|pyproject\.toml$/.test(f)) && !g('backend') && !g('frontend')) add('library', 0.5, 'installable package');

  add('mobile', Math.min(g('mobile'), 2) * 1.8, 'mobile framework');
  if (p.manifests.dart) add('mobile', 1.2, 'Dart / Flutter');
  if (p.files.some((f) => /(^|\/)(android|ios)\//.test(f))) add('mobile', 1, 'native folders');

  add('blockchain', Math.min(g('blockchain'), 2) * 1.8, 'blockchain tooling');
  if (p.files.some((f) => /\.sol$/.test(f))) add('blockchain', 1.8, 'Solidity contracts');
  add('blockchain', Math.min(count(/\b(smart contract|solidity|ethereum|web3|erc-?20|erc-?721|dapp)\b/g, corpus), 5) * 0.25, 'blockchain vocabulary');

  add('iot', Math.min(g('iot'), 2) * 1.8, 'IoT tooling');
  if (p.files.some((f) => /\.ino$|platformio\.ini$/.test(f))) add('iot', 1.8, 'firmware files');
  add('iot', Math.min(count(/\b(arduino|esp32|raspberry pi|sensor|firmware|mqtt|gpio)\b/g, corpus + src), 8) * 0.2, 'hardware vocabulary');

  add('game', Math.min(g('game'), 2) * 1.8, 'game engine');
  if (p.files.some((f) => /project\.godot$|\.unity$|Assets\//.test(f))) add('game', 1.8, 'engine project files');
  add('game', Math.min(count(/\b(gameplay|sprite|player controller|game loop|level design|hitbox)\b/g, corpus + src), 6) * 0.2, 'game vocabulary');

  if ((p.hasNotebook || p.datasetFiles.length) && !g('backend') && !g('frontend') && g('ml') === 0) add('data', 1.4, 'notebooks and datasets');
  if (g('data') && !g('backend') && !g('frontend')) add('data', 0.8, 'pandas / numpy workflow');

  add('generic', 0.35, 'fallback');

  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  const [top, topScore] = ranked[0];
  const second = ranked[1] ?? ['generic', 0];
  let type = top;
  // a tool whose domain vocabulary mentions AI or finance is still a tool unless its code does the domain work
  if (type === 'ai-ml' && score.cli >= topScore * 0.9 && hasBin && g('ml') === 0 && !p.hasNotebook) type = 'cli';
  if (type === 'fintech' && g('payments') === 0 && (score.api ?? 0) + (score['web-app'] ?? 0) > topScore * 1.2) type = score.api > score['web-app'] ? 'api' : 'web-app';
  const confidence = clamp(0.35 + (score[type] / (score[type] + second[1] + 0.8)) * 0.5 + Math.min(score[type], 5) * 0.03);
  const secondary = ranked.filter(([t, s]) => t !== type && t !== 'generic' && s >= 1.0 && s >= score[type] * 0.45).map(([t]) => t).slice(0, 2);
  return { type, confidence, scores: score, secondary, reasons: reasons[type] ?? [] };
}

export function mlFacts(p, problem = '') {
  const text = `${p.readmeText} ${p.docsText} ${p.allSource} ${problem}`;
  const archs = ML_ARCHS.filter((a) => new RegExp(`\\b${a.replace(/[-.]/g, "\\$&")}\\d*\\b`, "i").test(text)).slice(0, 8);
  const metrics = ML_METRICS.filter((m) => new RegExp(`\\b${m}\\b`, 'i').test(`${p.readmeText} ${p.docsText} ${p.allSource}`)).slice(0, 8);
  const numbers = [...`${p.readmeText} ${p.docsText}`.matchAll(/\b(accuracy|f1(?:-score)?|precision|recall|auc|rmse|mae)\b[^.\n|]{0,24}?(\d{1,3}(?:\.\d+)?\s?%?)/gi)].map((m) => `${m[1]} ${m[2].trim()}`).slice(0, 5);
  return { archs, metrics, numbers };
}
