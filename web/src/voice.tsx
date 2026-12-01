import { useEffect, useState } from 'react';
import type { Lang } from './i18n.ts';

// Spoken step clips, made once by scripts/make-voice.ts. The manifest records the text each clip says,
// so a clip is offered only while it still matches the step's current wording.
type Manifest = Record<string, string>;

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

let playing: HTMLAudioElement | null = null;

export function Listen({ path, text, clips, label, children }: { path: string; text: string; clips: Manifest; label: string; children: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || clips[path] !== text) return null;

  function play() {
    playing?.pause();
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
