import type { AtmosphereType } from './comicTypes';

/**
 * Reference short edge used by the stage preview (CSS px). Sizes below are
 * multiplied by `shortEdge / REFERENCE_SHORT_EDGE` so the preview and the
 * rendered video show the exact same proportions.
 */
const REFERENCE_SHORT_EDGE = 292;

/** The preview ticks once per animation frame (~60/s); the renderer works in seconds. */
const TICKS_PER_SEC = 1.2;

export interface AtmosphereParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

export function atmosphereParticleCount(atmosphere: AtmosphereType): number {
  switch (atmosphere) {
    case 'none':
      return 0;
    case 'snow':
    case 'rain':
      return 60;
    case 'sunbeams':
      return 36;
    default:
      return 34;
  }
}

export function createAtmosphereParticles(
  atmosphere: AtmosphereType,
  rng: () => number = Math.random
): AtmosphereParticle[] {
  const count = atmosphereParticleCount(atmosphere);
  if (count === 0) return [];

  return Array.from({ length: count }, () => ({
    x: rng(),
    y: rng(),
    vx:
      atmosphere === 'pollen'
        ? 0.03 + rng() * 0.048
        : atmosphere === 'rain'
          ? -0.072
          : (rng() - 0.5) * 0.042,
    vy:
      atmosphere === 'snow'
        ? 0.066 + rng() * 0.108
        : atmosphere === 'rain'
          ? 0.66 + rng() * 0.48
          : atmosphere === 'embers' || atmosphere === 'sunbeams'
            ? -(0.036 + rng() * 0.066)
            : (rng() - 0.5) * 0.03,
    size: atmosphere === 'snow' ? 1.5 + rng() * 2.2 : 1 + rng() * 2,
    alpha: 0.18 + rng() * 0.45,
    phase: rng() * Math.PI * 2,
  }));
}

interface AtmosphereGradient {
  addColorStop(offset: number, color: string): void;
}

interface AtmosphereContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): AtmosphereGradient;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): AtmosphereGradient;
}

export interface AtmosphereRenderOptions {
  atmosphere: AtmosphereType;
  timeSec: number;
  width: number;
  height: number;
  particles: AtmosphereParticle[];
  opacity?: number;
}

const wrap01 = (value: number) => ((value % 1) + 1) % 1;

/**
 * Draws the atmospheric field (glow overlay + particles) for one frame.
 * Shared by the stage preview (DOM canvas) and the FFmpeg renderer
 * (@napi-rs/canvas) so both look identical.
 */
export function drawAtmosphere(rawCtx: unknown, options: AtmosphereRenderOptions): void {
  const { atmosphere, timeSec, width, height, particles } = options;
  const opacity = options.opacity ?? 1;
  if (atmosphere === 'none' || width <= 0 || height <= 0 || opacity <= 0.001) return;

  const ctx = rawCtx as AtmosphereContext;
  const shortEdge = Math.min(width, height);
  const scale = shortEdge / REFERENCE_SHORT_EDGE;
  const tick = timeSec * TICKS_PER_SEC;

  if (atmosphere === 'embers' || atmosphere === 'dust') {
    const flicker = (0.07 + Math.sin(tick * 2.4) * 0.025) * opacity;
    const glow = ctx.createRadialGradient(
      width * 0.25,
      height * 0.72,
      shortEdge * 0.034,
      width * 0.25,
      height * 0.72,
      width * 0.65
    );
    glow.addColorStop(0, `rgba(217, 119, 6, ${flicker.toFixed(4)})`);
    glow.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  } else if (atmosphere === 'sunbeams') {
    const pulse = (0.09 + Math.sin(tick * 1.1) * 0.03) * opacity;
    const beam = ctx.createLinearGradient(width, 0, width * 0.2, height * 0.8);
    beam.addColorStop(0, `rgba(253, 224, 71, ${pulse.toFixed(4)})`);
    beam.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 0, width, height);
  }

  for (const p of particles) {
    const px = wrap01(p.x + p.vx * timeSec + Math.sin(tick * 1.1 + p.phase) * 0.012) * width;
    const py = wrap01(p.y + p.vy * timeSec) * height;
    const tw = p.alpha * (0.75 + 0.25 * Math.sin(tick * 2 + p.phase)) * opacity;

    if (atmosphere === 'rain') {
      ctx.beginPath();
      ctx.strokeStyle = `rgba(203, 213, 225, ${(tw * 0.75).toFixed(4)})`;
      ctx.lineWidth = Math.max(1, 1.2 * scale);
      ctx.moveTo(px, py);
      ctx.lineTo(px - 3 * scale, py + 12 * scale);
      ctx.stroke();
      continue;
    }

    ctx.beginPath();
    if (atmosphere === 'snow') {
      ctx.fillStyle = `rgba(235, 243, 252, ${tw.toFixed(4)})`;
    } else if (atmosphere === 'embers') {
      ctx.fillStyle = `rgba(251, 146, 60, ${tw.toFixed(4)})`;
    } else if (atmosphere === 'pollen' || atmosphere === 'sunbeams') {
      ctx.fillStyle = `rgba(250, 204, 21, ${(tw * 0.85).toFixed(4)})`;
    } else {
      ctx.fillStyle = `rgba(245, 238, 224, ${(tw * 0.7).toFixed(4)})`;
    }
    ctx.arc(px, py, p.size * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}
