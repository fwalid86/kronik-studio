import type { CameraRig } from './comicTypes';

/**
 * Menormalkan parameter kamera virtual tanpa mengubah nilai zoom yang dipilih
 * pengguna, sehingga menggeser Pan X/Y atau Tilt tidak ikut men-zoom gambar.
 */
export function resolveFrameCamera(
  camera: CameraRig | undefined,
  _frameWidth: number,
  _frameHeight: number
): CameraRig {
  const cam = camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
  const panX = Number.isFinite(cam.panX) ? cam.panX : 0;
  const panY = Number.isFinite(cam.panY) ? cam.panY : 0;
  const zoom = Number.isFinite(cam.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  const tilt = Number.isFinite(cam.tilt) ? cam.tilt : 0;

  return { panX, panY, zoom, tilt };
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
  if (Number.isFinite(scale) && (scale as number) <= 0.0005) return 0;
  const s = Number.isFinite(scale) ? Math.max(0.01, scale as number) : 1;
  // Jarak tepi terjauh dari titik tengah frame, dalam persen (minimal 50).
  const farthest = Math.max(50, x, 100 - x, y, 100 - y);
  return Math.max(1, (2 * farthest) / 100 / s);
}
