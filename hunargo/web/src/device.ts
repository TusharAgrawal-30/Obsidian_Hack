import type { Point } from './api.ts';

// Kothrud, Pune: where the seeded demo neighbourhood is. Used when the browser gives no location.
export const DEMO_CENTER: Point = { lat: 18.5074, lng: 73.8077 };

// Pilot area radius around DEMO_CENTER.
export const SERVICE_KM = 25;

function distanceKm(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// demo: no usable position was found and DEMO_CENTER stands in.
export type Located = { at: Point; demo: boolean };

// ?demo=lat,lng in the address forces a place, so a laptop can stand in for a phone across town.
function forced(): Point | null {
  const v = new URLSearchParams(location.search).get('demo');
  const [lat, lng] = (v ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) && v ? { lat: lat!, lng: lng! } : null;
}

export function locate(timeoutMs = 6000): Promise<Located> {
  const f = forced();
  if (f) return Promise.resolve({ at: f, demo: false });
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ at: DEMO_CENTER, demo: true });
    const done = (r: Located) => resolve(r);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const at = { lat: p.coords.latitude, lng: p.coords.longitude };
        // The pilot runs in one neighbourhood. Outside it, the demo point stands in.
        done(distanceKm(at, DEMO_CENTER) <= SERVICE_KM ? { at, demo: false } : { at: DEMO_CENTER, demo: true });
      },
      () => done({ at: DEMO_CENTER, demo: true }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

// Shrinks a camera photo to at most 1024 px on its long side, as JPEG.
export async function shrink(file: Blob, maxSide = 1024): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('jpeg'))), 'image/jpeg', 0.82));
}

export async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Reads a job out loud and buzzes the phone, so a worker with the phone in a pocket still hears it.
export function announce(text: string, lang: 'hi' | 'en'): void {
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang === 'hi' ? 'hi' : 'en-in'));
  if (voice) u.voice = voice;
  u.rate = 0.95;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
