import type { CameraRig } from './comicTypes';

/** Cadangan kecil agar tidak ada celah 1 px akibat pembulatan subpiksel. */
const SAFE_EPSILON = 0.002;

/**
 * Kamera virtual menggeser seluruh isi adegan. Bila zoom tidak cukup besar,
 * geseran itu membuka celah di tepi kanvas sehingga latar (#0F172A) tampak
 * sebagai garis/strip. Fungsi ini menaikkan zoom seminimal mungkin agar frame
 * selalu tertutup penuh, tanpa mengubah arah geseran.
 *
 * Zoom di bawah 1 dianggap disengaja (ingin memperlihatkan latar), jadi
 * dibiarkan apa adanya.
 */
export function resolveFrameCamera(
  camera: CameraRig | undefined,
  frameWidth: number,
  frameHeight: number
): CameraRig {
  const cam = camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
  const panX = Number.isFinite(cam.panX) ? cam.panX : 0;
  const panY = Number.isFinite(cam.panY) ? cam.panY : 0;
  const zoom = Number.isFinite(cam.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  const tilt = Number.isFinite(cam.tilt) ? cam.tilt : 0;

  if (zoom < 1) return { panX, panY, zoom, tilt };

  const width = Math.max(1, frameWidth);
  const height = Math.max(1, frameHeight);
  const rad = (Math.abs(tilt) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const required = Math.max(
    1,
    1 + (2 * Math.abs(panX)) / 100,
    1 + (2 * Math.abs(panY)) / 100,
    cos + (height / width) * sin,
    cos + (width / height) * sin
  );

  return { panX, panY, zoom: Math.max(zoom, required) + SAFE_EPSILON, tilt };
}

/**
 * Layer dengan mode "cover" berukuran penuh frame, tetapi posisinya bisa
 * bergeser dari tengah (keyframe x/y) sehingga tepi kanvas ikut terbuka.
 * Skala pembesaran ini memastikan layer tetap menutup frame di posisi mana pun,
 * sama seperti perilaku "pan di dalam gambar" pada kamera.
 */
export function coverLayerOverscan(
  xPct: number | undefined,
  yPct: number | undefined,
  scale: number | undefined
): number {
  const x = Number.isFinite(xPct) ? (xPct as number) : 50;
  const y = Number.isFinite(yPct) ? (yPct as number) : 50;
  const s = Number.isFinite(scale) && (scale as number) > 0.01 ? (scale as number) : 1;
  // Jarak tepi terjauh dari titik tengah frame, dalam persen (minimal 50).
  const farthest = Math.max(50, x, 100 - x, y, 100 - y);
  return Math.max(1, (2 * farthest) / 100 / s);
}
