import type { FaceResult, Human } from '@vladmandic/human';
import type { FaceScores } from './api.ts';
import { cosine } from '../../server/domain/face.ts';

const MODELS = ['blazeface', 'facemesh', 'faceres'];

// Faces are compared on the assessor's device, so the models and the photos never go to a third party.
let loading: Promise<Human> | null = null;

function human(): Promise<Human> {
  loading ??= import('@vladmandic/human').then(async ({ Human }) => {
    const h = new Human({
      modelBasePath: '/models/',
      cacheSensitivity: 0,
      filter: { enabled: false },
      face: {
        enabled: true,
        detector: { rotation: true, maxDetected: 6, minConfidence: 0.2 },
        mesh: { enabled: true },
        attention: { enabled: false },
        iris: { enabled: false },
        description: { enabled: true },
        emotion: { enabled: false },
        antispoof: { enabled: false },
        liveness: { enabled: false },
        gear: { enabled: false },
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      gesture: { enabled: false },
      segmentation: { enabled: false },
    });
    await h.load();
    // The library only logs a model that failed to download, and would then find no faces and blur nothing.
    const missing = MODELS.filter((model) => !h.models.loaded().includes(model));
    if (missing.length) throw new Error(`Face models did not load: ${missing.join(', ')}`);
    return h;
  });
  // A failed download must not be remembered, so the next attempt tries again.
  loading.catch(() => (loading = null));
  return loading;
}

async function image(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  return img;
}

async function faces(src: string): Promise<{ img: HTMLImageElement; found: FaceResult[] }> {
  const [h, img] = await Promise.all([human(), image(src)]);
  const result = await h.detect(img);
  if (result.error) throw new Error(result.error);
  return { img, found: result.face };
}

async function embedding(src: string): Promise<number[] | null> {
  const { found } = await faces(src);
  const biggest = found.toSorted((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0];
  return biggest?.embedding?.length ? Array.from(biggest.embedding) : null;
}

// The best pair counts: the worker looks away in some frames, and one clear frame is enough.
function best(left: (number[] | null)[], right: (number[] | null)[]): number | null {
  let top: number | null = null;
  for (const l of left) for (const r of right) if (l && r) top = Math.max(top ?? -1, cosine(l, r));
  return top === null ? null : Math.round(top * 1000) / 1000;
}

export async function compareFaces(photo: string, start: string[], end: string[]): Promise<{ scores: FaceScores; embedding: number[] | null }> {
  const ref = await embedding(photo);
  const startE: (number[] | null)[] = [];
  for (const s of start) startE.push(await embedding(s));
  const endE: (number[] | null)[] = [];
  for (const e of end) endE.push(await embedding(e));
  return {
    scores: { startVsPhoto: best([ref], startE), endVsPhoto: best([ref], endE), startVsEnd: best(startE, endE) },
    embedding: ref,
  };
}

// Pixelates a region in place. Coarse blocks, so a face cannot be recovered by sharpening.
export function pixelate(canvas: HTMLCanvasElement, left: number, top: number, width: number, height: number): void {
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  const w = Math.min(canvas.width - x, width - (x - left));
  const h = Math.min(canvas.height - y, height - (y - top));
  if (w <= 0 || h <= 0) return;
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(w / 14));
  small.height = Math.max(1, Math.round(h / 14));
  small.getContext('2d')!.drawImage(canvas, x, y, w, h, 0, 0, small.width, small.height);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, small.width, small.height, x, y, w, h);
}

// Pixelates every face the model finds, with a margin. The model misses covered and cut-off faces,
// so the assessor checks every result before it is published.
export async function blurFaces(src: string): Promise<HTMLCanvasElement> {
  const { img, found } = await faces(src);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  for (const f of found) {
    const [x, y, w, h] = f.box;
    pixelate(canvas, x - w * 0.35, y - h * 0.45, w * 1.7, h * 1.8);
  }
  return canvas;
}

export function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('jpeg'))), 'image/jpeg', 0.85));
}
