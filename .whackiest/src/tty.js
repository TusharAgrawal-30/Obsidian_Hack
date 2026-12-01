import { closeSync, openSync, readSync, writeSync } from 'node:fs';

let fd;

export function openTty() {
  if (fd !== undefined) return fd;
  if (process.env.WHACK_NO_TTY === '1') return (fd = null);
  for (const path of ['/dev/tty', process.platform === 'win32' ? 'CON' : null]) {
    if (!path) continue;
    try {
      fd = openSync(path, 'r+');
      return fd;
    } catch {
      /* try next */
    }
  }
  return (fd = null);
}

export function hasTty() {
  return openTty() !== null;
}

export function closeTty() {
  if (typeof fd === 'number') {
    try {
      closeSync(fd);
    } catch {
      /* ignore */
    }
  }
  fd = undefined;
}

export function say(text) {
  const h = openTty();
  if (h === null) process.stderr.write(text);
  else writeSync(h, text);
}

export function ask(prompt) {
  const h = openTty();
  if (h === null) return null;
  writeSync(h, prompt);
  const buf = Buffer.alloc(1);
  let line = '';
  for (;;) {
    let n;
    try {
      n = readSync(h, buf, 0, 1, null);
    } catch (err) {
      if (err.code === 'EAGAIN') continue;
      if (err.code === 'EOF') break;
      return null;
    }
    if (n === 0) break;
    const ch = buf.toString('utf8');
    if (ch === '\n') break;
    if (ch !== '\r') line += ch;
  }
  return line.trim();
}
