// Runs HunarPass and HunarGo together, each pointed at the other.
//
//   npm run hunar              both apps on this laptop: HunarPass :8787, HunarGo :8790
//   npm run hunar -- --share   the same, plus a public HTTPS link for each (localhost.run over ssh),
//                              so phones can scan the QR codes. Links change on every start.
//
// PASS_PORT and GO_PORT move the ports. Ctrl+C stops everything.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { GO_DIR, GO_PORT, GO_URL, PASS_PORT, PASS_URL, ROOT } from './hunar-config.ts';

const share = process.argv.includes('--share');
const children: ChildProcess[] = [];

function stopAll(code = 0): never {
  for (const c of children) c.kill();
  process.exit(code);
}
process.on('SIGINT', () => stopAll());
process.on('SIGTERM', () => stopAll());

function prefixed(name: string, child: ChildProcess) {
  const write = (chunk: Buffer) => {
    for (const line of chunk.toString().split(/\r?\n/)) if (line.trim()) console.log(`${name} ${line}`);
  };
  child.stdout?.on('data', write);
  child.stderr?.on('data', write);
}

// localhost.run prints the public address once the ssh tunnel is up.
function tunnel(port: number, name: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const ssh = spawn('ssh', ['-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=30', '-R', `80:localhost:${port}`, 'nokey@localhost.run'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(ssh);
    const timer = setTimeout(() => reject(new Error(`No public link for ${name} after 30 s`)), 30_000);
    const look = (chunk: Buffer) => {
      // e.g. https://5223844eb89d75.app.lhr.life (older ones have no ".app").
      const m = /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.lhr\.life/i.exec(chunk.toString());
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    };
    ssh.stdout.on('data', look);
    ssh.stderr.on('data', look);
    ssh.on('exit', () => reject(new Error(`The ${name} tunnel closed`)));
  });
}

for (const [dir, what] of [
  [join(ROOT, 'web', 'dist'), 'HunarPass'],
  [join(GO_DIR, 'web', 'dist'), 'HunarGo'],
] as const) {
  if (!existsSync(dir)) {
    console.error(`${what} has no web build. Run: npm run hunar:build`);
    process.exit(1);
  }
}

let passPublic = PASS_URL;
let goPublic = GO_URL;
if (share) {
  console.log('Opening public links…');
  try {
    [passPublic, goPublic] = await Promise.all([tunnel(PASS_PORT, 'HunarPass'), tunnel(GO_PORT, 'HunarGo')]);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    stopAll(1);
  }
}

// Both apps hash device keys with the same secret, so the monitor counts a phone using both apps once.
const MONITOR_SALT = randomBytes(16).toString('hex');
const node = (cwd: string, env: Record<string, string>) =>
  spawn(process.execPath, ['--env-file-if-exists=.env', 'server/main.ts'], { cwd, env: { ...process.env, MONITOR_SALT, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });

const pass = node(ROOT, {
  PORT: String(PASS_PORT),
  HUNARGO_URL: GO_URL,
  HUNARGO_PUBLIC_URL: goPublic,
  // Card QR codes carry the public address when shared.
  ...(share && { PUBLIC_BASE_URL: passPublic }),
});
const go = node(GO_DIR, { PORT: String(GO_PORT), HUNARPASS_URL: PASS_URL, HUNARPASS_PUBLIC_URL: passPublic });
children.push(pass, go);
prefixed('[pass]', pass);
prefixed('[go]  ', go);
for (const [name, child] of [
  ['HunarPass', pass],
  ['HunarGo', go],
] as const) {
  child.on('exit', (code) => {
    console.error(`${name} stopped (exit ${code}). Stopping the other one too.`);
    stopAll(code ?? 1);
  });
}

setTimeout(() => {
  console.log('');
  console.log(`  HunarGo    ${goPublic}     (start here: the story page)`);
  console.log(`  HunarPass  ${passPublic}`);
  console.log(`  Monitor    ${goPublic}/monitor   (live traffic, errors, response times, devices: both apps)`);
  console.log(`  Logins     .data/hunar-logins.txt   (npm run hunar:seed makes them)`);
  console.log('');
}, 1500);
