import geography from '../data/geography.json';
import type { LonLat } from '../types/world';

export const PROJ = geography.projection;
export const PX_PER_KM = PROJ.sc / 110.57;

export function lonLatToXY(lon: number, lat: number): [number, number] {
  return [(lon - PROJ.lon0) * PROJ.kx * PROJ.sc, (PROJ.lat1 - lat) * PROJ.sc];
}

export function xyToLonLat(x: number, y: number): LonLat {
  return [PROJ.lon0 + x / (PROJ.kx * PROJ.sc), PROJ.lat1 - y / PROJ.sc];
}

export function haversineKm(a: LonLat, b: LonLat): number {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function polylineKm(pts: LonLat[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += haversineKm(pts[i - 1], pts[i]);
  }
  return total;
}

export function formatCoord(lon: number, lat: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns} · ${Math.abs(lon).toFixed(2)}°${ew}`;
}

export function computeTravelEstimates(km: number) {
  return {
    marchDays: km / 25, // 25 km/day forced infantry march
    motorHours: km / 38, // 38 km/h mixed column
    railHours: km / 45, // 45 km/h military rail
    convoyHours: km / 22, // ~12 knots naval convoy (~22 km/h)
    airMinutes: (km / 340) * 60, // 340 km/h propeller sortie cruise
  };
}

export function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) ** 2 + (py - y1) ** 2;
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

export function pointInPolygon(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function polygonCentroid(poly: LonLat[]): LonLat {
  if (!poly.length) return [0, 0];
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [x / poly.length, y / poly.length];
}

export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 7)}-${Date.now().toString(36).slice(-4)}`;
}
