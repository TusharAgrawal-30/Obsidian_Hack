export type Point = { lat: number; lng: number };

const EARTH_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

// Straight-line distance; good enough for picking who is near within a few kilometres.
export function km(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function validPoint(p: unknown): p is Point {
  const q = p as Point;
  return !!q && Number.isFinite(q.lat) && Number.isFinite(q.lng) && Math.abs(q.lat) <= 90 && Math.abs(q.lng) <= 180;
}

// Rounded to about 1 km, so a public page can say where someone works without giving their door.
export function coarse(p: Point): Point {
  return { lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 };
}
