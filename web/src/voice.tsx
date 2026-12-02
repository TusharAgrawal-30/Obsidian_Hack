import { useEffect, useState } from 'react';
import { findClip, type Manifest } from './clips.ts';
import type { Lang } from './i18n.ts';

// Spoken clips, made once by scripts/make-voice.ts.
let manifest: Promise<Manifest> | null = null;

function loadManifest(): Promise<Manifest> {
  manifest ??= fetch('/voice/manifest.json')
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : {}))
    .catch(() => ({}));
  return manifest;
}

export function clipPath(rubricId: string, lang: Lang, stepId: string): string {
  return `${rubricId}/${lang}/${stepId}.mp3`;
}

export function useClips(): Manifest {
  const [clips, setClips] = useState<Manifest>({});
  useEffect(() => {
    loadManifest().then(setClips);
  }, []);
  return clips;
}

// One voice at a time: starting a new line, or stopping, silences whatever came before.
let playing: HTMLAudioElement | null = null;
let turn = 0;

export function hush(): void {
  turn++;
  playing?.pause();
  playing = null;
}

// Reads the lines in order. onLine names the line being read, then null when the voice stops.
export async function speak(clips: Manifest, lang: Lang, lines: string[], onLine: (index: number | null) => void = () => {}): Promise<void> {
  hush();
  const mine = turn;
  for (const [index, text] of lines.entries()) {
    const path = findClip(clips, lang, text);
    if (!path) continue;
    if (mine !== turn) break;
    const audio = new Audio(`/voice/${path}`);
    playing = audio;
    onLine(index);
    const finished = await new Promise<boolean>((resolve) => {
      audio.onended = () => resolve(true);
      // A clip that reaches its end also fires pause, just before ended; only an early pause is a stop.
      audio.onpause = () => {
        if (!audio.ended) resolve(false);
      };
      audio.onerror = () => resolve(false);
      audio.play().catch(() => resolve(false));
    });
    if (!finished) break;
  }
  onLine(null);
}

const MUTE_KEY = 'hp_mute';

function storedMute(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function useMute(): [boolean, () => void] {
  const [muted, setMuted] = useState(storedMute);
  function toggle() {
    const next = !muted;
    if (next) hush();
    try {
      localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // The choice then lasts only for this visit.
    }
    setMuted(next);
  }
  return [muted, toggle];
}

export function Listen({ path, text, clips, label, children }: { path: string; text: string; clips: Manifest; label: string; children: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || clips[path] !== text) return null;

  function play() {
    hush();
    const audio = new Audio(`/voice/${path}`);
    playing = audio;
    audio.play().catch(() => setFailed(true));
  }

  return (
    <button type="button" className="listen" onClick={play} aria-label={label}>
      {children}
    </button>
  );
}
