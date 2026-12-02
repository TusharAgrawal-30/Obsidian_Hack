// The manifest records the text each clip says, so a clip is found by its words and a stale one never plays.
export type Manifest = Record<string, string>;

export function findClip(clips: Manifest, lang: string, text: string): string | null {
  return Object.keys(clips).find((path) => path.split('/')[1] === lang && clips[path] === text) ?? null;
}
