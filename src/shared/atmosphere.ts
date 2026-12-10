import type { AtmosphereType } from './comicTypes';

/**
 * Reference short edge used by the stage preview (CSS px). Sizes below are
 * multiplied by `shortEdge / REFERENCE_SHORT_EDGE` so the preview and the
 * rendered video show the exact same proportions.
 */
const REFERENCE_SHORT_EDGE = 292;

/** The preview ticks once per animation frame (~60/s); the renderer works in seconds. */
const TICKS_PER_SEC = 1.2;

export const MAX_ATMOSPHERE_INTENSITY = 2.5;
export const MIN_ATMOSPHERE_INTENSITY = 0.1;

export interface AtmosphereStyleMeta {
  id: AtmosphereType;
  label: string;
  category: 'none' | 'alam' | 'dramatis' | 'cahaya' | 'futuristik';
  description: string;
  swatch: string;
  secondarySwatch?: string;
}

export const ATMOSPHERE_STYLE_OPTIONS: AtmosphereStyleMeta[] = [
  {
    id: 'none',
    label: 'Tanpa Partikel',
    category: 'none',
    description: 'Layar bersih tanpa lapisan partikel atmosfer.',
    swatch: '#334155',
  },
  {
    id: 'dust',
    label: 'Debu Cahaya',
    category: 'cahaya',
    description: 'Butiran debu lembut melayang hangat di cahaya sorot.',
    swatch: '#F5EEE0',
    secondarySwatch: '#D97706',
  },
  {
    id: 'pollen',
    label: 'Serbuk Emas',
    category: 'cahaya',
    description: 'Serbuk keemasan berkilau yang mengambang santai.',
    swatch: '#FACC15',
    secondarySwatch: '#FDE047',
  },
  {
    id: 'sunbeams',
    label: 'Sinar Matahari',
    category: 'cahaya',
    description: 'Berkas cahaya diagonal hangat dengan partikel berkilau.',
    swatch: '#FDE047',
    secondarySwatch: '#F59E0B',
  },
  {
    id: 'bokeh',
    label: 'Bokeh Sinematik',
    category: 'cahaya',
    description: 'Lingkaran cahaya lensa lembut beraneka ukuran.',
    swatch: '#FDE68A',
    secondarySwatch: '#FDA4AF',
  },
  {
    id: 'fireflies',
    label: 'Kunang-Kunang',
    category: 'alam',
    description: 'Titik cahaya hijau-kuning berpendar berputar alami di malam hari.',
    swatch: '#BEF264',
    secondarySwatch: '#4ADE80',
  },
  {
    id: 'snow',
    label: 'Salju Turun',
    category: 'alam',
    description: 'Kepingan salju putih sejuk melayang perlahan ke bawah.',
    swatch: '#EBF3FC',
    secondarySwatch: '#93C5FD',
  },
  {
    id: 'rain',
    label: 'Hujan',
    category: 'alam',
    description: 'Garis hujan miring yang turun cepat dan tegas.',
    swatch: '#CBD5E1',
    secondarySwatch: '#64748B',
  },
  {
    id: 'lightning-storm',
    label: 'Badai Petir',
    category: 'dramatis',
    description: 'Hujan deras tertiup angin dengan kilatan petir berkala.',
    swatch: '#93C5FD',
    secondarySwatch: '#6366F1',
  },
  {
    id: 'mist',
    label: 'Kabut Mengalir',
    category: 'alam',
    description: 'Lapisan kabut tipis lembut bergulir di atas adegan.',
    swatch: '#E2E8F0',
    secondarySwatch: '#94A3B8',
  },
  {
    id: 'sakura',
    label: 'Kelopak Sakura',
    category: 'alam',
    description: 'Kelopak bunga merah muda melayang berputar anggun.',
    swatch: '#F9A8D4',
    secondarySwatch: '#F472B6',
  },
  {
    id: 'autumn-leaves',
    label: 'Daun Gugur',
    category: 'alam',
    description: 'Daun musim gugur jingga-merah melayang bergoyang turun.',
    swatch: '#FB923C',
    secondarySwatch: '#DC2626',
  },
  {
    id: 'bubbles',
    label: 'Gelembung Air',
    category: 'alam',
    description: 'Gelembung bening berkilau naik perlahan dengan pantulan cahaya.',
    swatch: '#67E8F9',
    secondarySwatch: '#E0F2FE',
  },
  {
    id: 'embers',
    label: 'Bara Api',
    category: 'dramatis',
    description: 'Percikan bara api menyala naik ke atas dengan pendaran panas.',
    swatch: '#FB923C',
    secondarySwatch: '#EF4444',
  },
  {
    id: 'ash',
    label: 'Abu Vulkanik',
    category: 'dramatis',
    description: 'Serpihan abu gelap dan jelaga melayang suram pasca-tragedi.',
    swatch: '#94A3B8',
    secondarySwatch: '#334155',
  },
  {
    id: 'blood-spores',
    label: 'Spora Misteri',
    category: 'dramatis',
    description: 'Spora merah menyala pelan di tengah aura tegang/horor.',
    swatch: '#F43F5E',
    secondarySwatch: '#9F1239',
  },
  {
    id: 'starfield',
    label: 'Bintang & Kosmos',
    category: 'futuristik',
    description: 'Bintang berkelip & debu galaksi melayang di latar angkasa.',
    swatch: '#E0E7FF',
    secondarySwatch: '#818CF8',
  },
  {
    id: 'confetti',
    label: 'Konfeti Pesta',
    category: 'cahaya',
    description: 'Pita konfeti warna-warni berputar meriah ke bawah.',
    swatch: '#F472B6',
    secondarySwatch: '#38BDF8',
  },
  {
    id: 'neon-sparks',
    label: 'Percikan Neon',
    category: 'futuristik',
    description: 'Percikan energi sian & magenta berkecepatan tinggi.',
    swatch: '#22D3EE',
    secondarySwatch: '#E879F9',
  },
  {
    id: 'matrix',
    label: 'Aliran Kode Digital',
    category: 'futuristik',
    description: 'Jejak bit dan aliran titik hijau digital mengalir turun.',
    swatch: '#22C55E',
    secondarySwatch: '#86EFAC',
  },
];

export const ATMOSPHERE_CATEGORIES: Array<{ id: AtmosphereStyleMeta['category']; label: string }> = [
  { id: 'cahaya', label: 'Cahaya' },
  { id: 'alam', label: 'Alam' },
  { id: 'dramatis', label: 'Dramatis' },
  { id: 'futuristik', label: 'Futuristik' },
];

export function getAtmosphereMeta(atmosphere: AtmosphereType): AtmosphereStyleMeta {
  return ATMOSPHERE_STYLE_OPTIONS.find((item) => item.id === atmosphere) ?? ATMOSPHERE_STYLE_OPTIONS[0];
}

export function normalizeAtmosphereIntensity(value: unknown, fallback = 1): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(MIN_ATMOSPHERE_INTENSITY, Math.min(MAX_ATMOSPHERE_INTENSITY, num));
  return Math.round(clamped * 100) / 100;
}

export interface AtmosphereParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  hueIndex?: number;
  spin?: number;
}

export function baseAtmosphereParticleCount(atmosphere: AtmosphereType): number {
  switch (atmosphere) {
    case 'none':
      return 0;
    case 'lightning-storm':
      return 84;
    case 'snow':
    case 'rain':
    case 'confetti':
      return 60;
    case 'matrix':
    case 'neon-sparks':
      return 52;
    case 'starfield':
      return 64;
    case 'sakura':
    case 'autumn-leaves':
    case 'ash':
      return 42;
    case 'sunbeams':
    case 'fireflies':
    case 'bubbles':
    case 'blood-spores':
      return 36;
    case 'bokeh':
      return 22;
    case 'mist':
      return 14;
    default:
      return 34;
  }
}

export function atmosphereParticleCount(
  atmosphere: AtmosphereType,
  intensity = 1
): number {
  const base = baseAtmosphereParticleCount(atmosphere);
  if (base === 0) return 0;
  const mult = normalizeAtmosphereIntensity(intensity, 1);
  return Math.max(1, Math.round(base * mult));
}

export function createAtmosphereParticles(
  atmosphere: AtmosphereType,
  rng: () => number = Math.random,
  intensity = MAX_ATMOSPHERE_INTENSITY
): AtmosphereParticle[] {
  // Default creates a 2.5x pool so live slider changes scale density smoothly without rebuilding particles.
  const count = atmosphereParticleCount(atmosphere, intensity);
  if (count === 0) return [];

  return Array.from({ length: count }, (_, idx) => {
    const laneX =
      atmosphere === 'matrix'
        ? ((idx % 24) + 0.5) / 24 + (rng() - 0.5) * 0.01
        : rng();

    let vx = (rng() - 0.5) * 0.042;
    let vy = (rng() - 0.5) * 0.03;
    let size = 1 + rng() * 2;
    let alpha = 0.18 + rng() * 0.45;

    switch (atmosphere) {
      case 'pollen':
        vx = 0.03 + rng() * 0.048;
        break;
      case 'snow':
        vy = 0.066 + rng() * 0.108;
        size = 1.5 + rng() * 2.2;
        break;
      case 'rain':
        vx = -0.072;
        vy = 0.66 + rng() * 0.48;
        break;
      case 'lightning-storm':
        vx = -0.18 - rng() * 0.08;
        vy = 0.85 + rng() * 0.55;
        alpha = 0.25 + rng() * 0.5;
        break;
      case 'embers':
      case 'sunbeams':
        vy = -(0.036 + rng() * 0.066);
        break;
      case 'sakura':
        vx = 0.04 + rng() * 0.055;
        vy = 0.065 + rng() * 0.085;
        size = 3.2 + rng() * 3.4;
        alpha = 0.42 + rng() * 0.42;
        break;
      case 'autumn-leaves':
        vx = -0.03 + rng() * 0.065;
        vy = 0.07 + rng() * 0.095;
        size = 3.8 + rng() * 4.2;
        alpha = 0.48 + rng() * 0.4;
        break;
      case 'fireflies':
        vx = (rng() - 0.5) * 0.036;
        vy = -(0.01 + rng() * 0.03);
        size = 1.8 + rng() * 2.4;
        alpha = 0.4 + rng() * 0.55;
        break;
      case 'starfield':
        vx = (rng() - 0.5) * 0.008;
        vy = -(0.004 + rng() * 0.012);
        size = 0.9 + rng() * 2.3;
        alpha = 0.28 + rng() * 0.68;
        break;
      case 'confetti':
        vx = (rng() - 0.5) * 0.06;
        vy = 0.12 + rng() * 0.16;
        size = 3.0 + rng() * 3.2;
        alpha = 0.55 + rng() * 0.38;
        break;
      case 'bokeh':
        vx = (rng() - 0.5) * 0.025;
        vy = -(0.012 + rng() * 0.024);
        size = 10 + rng() * 22;
        alpha = 0.08 + rng() * 0.16;
        break;
      case 'ash':
        vx = 0.02 + (rng() - 0.35) * 0.05;
        vy = -(0.025 + rng() * 0.05);
        size = 1.6 + rng() * 3.0;
        alpha = 0.3 + rng() * 0.45;
        break;
      case 'bubbles':
        vx = (rng() - 0.5) * 0.024;
        vy = -(0.055 + rng() * 0.085);
        size = 3.2 + rng() * 6.5;
        alpha = 0.28 + rng() * 0.42;
        break;
      case 'neon-sparks':
        vx = (rng() - 0.5) * 0.24;
        vy = -(0.18 + rng() * 0.28);
        size = 1.4 + rng() * 2.2;
        alpha = 0.45 + rng() * 0.48;
        break;
      case 'matrix':
        vx = 0;
        vy = 0.22 + rng() * 0.32;
        size = 1.6 + rng() * 1.6;
        alpha = 0.35 + rng() * 0.52;
        break;
      case 'mist':
        vx = 0.018 + rng() * 0.026;
        vy = (rng() - 0.5) * 0.008;
        size = 36 + rng() * 44;
        alpha = 0.07 + rng() * 0.11;
        break;
      case 'blood-spores':
        vx = (rng() - 0.5) * 0.028;
        vy = -(0.015 + rng() * 0.036);
        size = 1.8 + rng() * 3.0;
        alpha = 0.32 + rng() * 0.5;
        break;
      default:
        break;
    }

    return {
      x: laneX,
      y: rng(),
      vx,
      vy,
      size,
      alpha,
      phase: rng() * Math.PI * 2,
      hueIndex: Math.floor(rng() * 6),
      spin: (rng() - 0.5) * 3.2,
    };
  });
}

interface AtmosphereGradient {
  addColorStop(offset: number, color: string): void;
}

interface AtmosphereContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap?: CanvasLineCap;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  ellipse?(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number
  ): void;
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
  /** Intensitas kepadatan & kekuatan efek (0.1..2.5, default 1). */
  intensity?: number;
  opacity?: number;
}

const wrap01 = (value: number) => ((value % 1) + 1) % 1;

const CONFETTI_PALETTE = [
  [244, 114, 182], // pink
  [56, 189, 248],  // sky
  [250, 204, 21],  // gold
  [52, 211, 153],  // emerald
  [167, 139, 250], // violet
  [251, 146, 60],  // orange
] as const;

const AUTUMN_PALETTE = [
  [251, 146, 60],
  [234, 88, 12],
  [220, 38, 38],
  [245, 158, 11],
  [180, 83, 9],
  [217, 119, 6],
] as const;

const BOKEH_PALETTE = [
  [253, 230, 138],
  [253, 164, 175],
  [125, 211, 252],
  [196, 181, 253],
  [254, 215, 170],
  [167, 243, 208],
] as const;

/**
 * Draws the atmospheric field (glow overlay + particles) for one frame.
 * Shared by the stage preview (DOM canvas) and the FFmpeg renderer
 * (@napi-rs/canvas) so both look identical.
 */
export function drawAtmosphere(rawCtx: unknown, options: AtmosphereRenderOptions): void {
  const { atmosphere, timeSec, width, height, particles } = options;
  const opacity = options.opacity ?? 1;
  const intensity = normalizeAtmosphereIntensity(options.intensity, 1);
  if (atmosphere === 'none' || width <= 0 || height <= 0 || opacity <= 0.001) return;

  const ctx = rawCtx as AtmosphereContext;
  const shortEdge = Math.min(width, height);
  const scale = shortEdge / REFERENCE_SHORT_EDGE;
  const tick = timeSec * TICKS_PER_SEC;
  const alphaBoost = Math.min(1.5, 0.45 + 0.55 * intensity);
  const sizeBoost = 0.85 + 0.15 * Math.min(2, intensity);
  const effOpacity = opacity * alphaBoost;

  // Ambient backdrop glows / flashes per atmosphere style
  if (atmosphere === 'embers' || atmosphere === 'dust') {
    const flicker = Math.min(0.35, (0.07 + Math.sin(tick * 2.4) * 0.025) * effOpacity);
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
    const pulse = Math.min(0.4, (0.09 + Math.sin(tick * 1.1) * 0.03) * effOpacity);
    const beam = ctx.createLinearGradient(width, 0, width * 0.2, height * 0.8);
    beam.addColorStop(0, `rgba(253, 224, 71, ${pulse.toFixed(4)})`);
    beam.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 0, width, height);

    // Subtle volumetric sunbeam shafts
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const shift = Math.sin(tick * 0.45 + i * 1.9) * width * 0.04;
      const sx = width * (0.28 + i * 0.28) + shift;
      const shaft = ctx.createLinearGradient(sx, 0, sx - width * 0.25, height);
      const a = Math.min(0.24, (0.045 + i * 0.01) * effOpacity);
      shaft.addColorStop(0, `rgba(254, 240, 138, ${a.toFixed(4)})`);
      shaft.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = shaft;
      ctx.beginPath();
      ctx.moveTo(sx - width * 0.05, 0);
      ctx.lineTo(sx + width * 0.08, 0);
      ctx.lineTo(sx - width * 0.14, height);
      ctx.lineTo(sx - width * 0.34, height);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (atmosphere === 'lightning-storm') {
    // Cool storm wash + periodic lightning flash
    const stormWash = Math.min(0.22, 0.07 * effOpacity);
    ctx.fillStyle = `rgba(15, 23, 42, ${stormWash.toFixed(4)})`;
    ctx.fillRect(0, 0, width, height);

    const cycle = wrap01(timeSec * 0.37);
    const flashRaw =
      cycle < 0.04
        ? Math.sin((cycle / 0.04) * Math.PI)
        : cycle > 0.06 && cycle < 0.09
          ? Math.sin(((cycle - 0.06) / 0.03) * Math.PI) * 0.7
          : 0;
    const flash = Math.min(0.38, flashRaw * 0.22 * effOpacity);
    if (flash > 0.005) {
      const boltGlow = ctx.createRadialGradient(
        width * 0.65,
        height * 0.15,
        0,
        width * 0.65,
        height * 0.15,
        Math.max(width, height) * 0.9
      );
      boltGlow.addColorStop(0, `rgba(224, 231, 255, ${flash.toFixed(4)})`);
      boltGlow.addColorStop(1, 'rgba(99, 102, 241, 0)');
      ctx.fillStyle = boltGlow;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (atmosphere === 'blood-spores') {
    const aura = Math.min(0.3, (0.07 + Math.sin(tick * 1.4) * 0.025) * effOpacity);
    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      shortEdge * 0.18,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    glow.addColorStop(0, 'rgba(159, 18, 57, 0)');
    glow.addColorStop(1, `rgba(159, 18, 57, ${aura.toFixed(4)})`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  } else if (atmosphere === 'starfield') {
    const nebula = Math.min(0.2, 0.06 * effOpacity);
    const glow = ctx.createRadialGradient(
      width * 0.72,
      height * 0.25,
      shortEdge * 0.05,
      width * 0.72,
      height * 0.25,
      Math.max(width, height) * 0.65
    );
    glow.addColorStop(0, `rgba(99, 102, 241, ${nebula.toFixed(4)})`);
    glow.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  } else if (atmosphere === 'ash') {
    const smoke = Math.min(0.24, 0.08 * effOpacity);
    const haze = ctx.createLinearGradient(0, height, 0, height * 0.35);
    haze.addColorStop(0, `rgba(15, 23, 42, ${smoke.toFixed(4)})`);
    haze.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, width, height);
  }

  // Determine active particle count from intensity
  const targetCount = atmosphereParticleCount(atmosphere, intensity);
  const drawCount = Math.min(particles.length, targetCount);

  for (let i = 0; i < drawCount; i++) {
    const p = particles[i];
    const swayAmp =
      atmosphere === 'sakura' || atmosphere === 'autumn-leaves'
        ? 0.028
        : atmosphere === 'fireflies'
          ? 0.036
          : atmosphere === 'matrix' || atmosphere === 'rain' || atmosphere === 'lightning-storm'
            ? 0
            : 0.012;
    const px = wrap01(p.x + p.vx * timeSec + Math.sin(tick * 1.1 + p.phase) * swayAmp) * width;
    const py =
      wrap01(
        p.y +
          p.vy * timeSec +
          (atmosphere === 'fireflies' ? Math.cos(tick * 0.9 + p.phase * 1.3) * 0.025 : 0)
      ) * height;
    const tw = Math.min(
      0.95,
      p.alpha * (0.75 + 0.25 * Math.sin(tick * 2 + p.phase)) * effOpacity
    );
    const rad = p.size * scale * sizeBoost;

    if (atmosphere === 'rain' || atmosphere === 'lightning-storm') {
      const isStorm = atmosphere === 'lightning-storm';
      ctx.beginPath();
      ctx.strokeStyle = isStorm
        ? `rgba(191, 219, 254, ${Math.min(0.9, tw * 0.85).toFixed(4)})`
        : `rgba(203, 213, 225, ${Math.min(0.85, tw * 0.75).toFixed(4)})`;
      ctx.lineWidth = Math.max(1, (isStorm ? 1.5 : 1.2) * scale * sizeBoost);
      ctx.moveTo(px, py);
      ctx.lineTo(px - (isStorm ? 6.5 : 3) * scale, py + (isStorm ? 19 : 12) * scale);
      ctx.stroke();
      continue;
    }

    if (atmosphere === 'sakura') {
      const ang = timeSec * (p.spin ?? 1.4) + p.phase;
      const flap = 0.55 + 0.45 * Math.sin(timeSec * 2.6 + p.phase);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.scale(1, flap);
      ctx.fillStyle = `rgba(249, 168, 212, ${tw.toFixed(4)})`;
      ctx.beginPath();
      ctx.moveTo(0, -rad);
      ctx.quadraticCurveTo(rad * 0.95, -rad * 0.25, 0, rad);
      ctx.quadraticCurveTo(-rad * 0.95, -rad * 0.25, 0, -rad);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (atmosphere === 'autumn-leaves') {
      const col = AUTUMN_PALETTE[(p.hueIndex ?? i) % AUTUMN_PALETTE.length];
      const ang = timeSec * (p.spin ?? 1.1) + p.phase;
      const tilt = 0.6 + 0.4 * Math.cos(timeSec * 2.1 + p.phase);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.scale(1, tilt);
      ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${tw.toFixed(4)})`;
      ctx.beginPath();
      ctx.moveTo(0, -rad * 1.15);
      ctx.bezierCurveTo(rad * 0.9, -rad * 0.4, rad * 0.7, rad * 0.7, 0, rad);
      ctx.bezierCurveTo(-rad * 0.7, rad * 0.7, -rad * 0.9, -rad * 0.4, 0, -rad * 1.15);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (atmosphere === 'confetti') {
      const col = CONFETTI_PALETTE[(p.hueIndex ?? i) % CONFETTI_PALETTE.length];
      const ang = timeSec * (p.spin ?? 2.4) + p.phase;
      const flip = Math.cos(timeSec * 4.5 + p.phase);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.scale(1, Math.abs(flip) * 0.8 + 0.2);
      ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${tw.toFixed(4)})`;
      ctx.fillRect(-rad * 0.8, -rad * 0.45, rad * 1.6, rad * 0.9);
      ctx.restore();
      continue;
    }

    if (atmosphere === 'fireflies') {
      const pulse = 0.45 + 0.55 * Math.max(0, Math.sin(timeSec * 2.5 + p.phase));
      const fa = Math.min(0.95, tw * pulse);
      const halo = ctx.createRadialGradient(px, py, 0, px, py, rad * 4.2);
      halo.addColorStop(0, `rgba(217, 249, 157, ${fa.toFixed(4)})`);
      halo.addColorStop(0.4, `rgba(163, 230, 53, ${(fa * 0.45).toFixed(4)})`);
      halo.addColorStop(1, 'rgba(132, 204, 22, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(px, py, rad * 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(254, 249, 195, ${Math.min(1, fa * 1.15).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1, rad * 0.65), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    if (atmosphere === 'starfield') {
      const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(timeSec * 1.8 + p.phase));
      const sa = Math.min(0.95, tw * twinkle);
      ctx.fillStyle = `rgba(224, 231, 255, ${sa.toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(0.8, rad * 0.65), 0, Math.PI * 2);
      ctx.fill();
      if ((p.hueIndex ?? 0) < 2 && rad > 1.8 * scale) {
        const arm = rad * 2.2;
        ctx.strokeStyle = `rgba(199, 210, 254, ${(sa * 0.7).toFixed(4)})`;
        ctx.lineWidth = Math.max(0.8, 0.8 * scale);
        ctx.beginPath();
        ctx.moveTo(px - arm, py);
        ctx.lineTo(px + arm, py);
        ctx.moveTo(px, py - arm);
        ctx.lineTo(px, py + arm);
        ctx.stroke();
      }
      continue;
    }

    if (atmosphere === 'bokeh') {
      const col = BOKEH_PALETTE[(p.hueIndex ?? i) % BOKEH_PALETTE.length];
      const ba = Math.min(0.45, tw);
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${(ba * 0.45).toFixed(4)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${(ba * 0.85).toFixed(4)})`;
      ctx.lineWidth = Math.max(1, 1.1 * scale);
      ctx.stroke();
      continue;
    }

    if (atmosphere === 'bubbles') {
      const ba = Math.min(0.85, tw);
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(165, 243, 252, ${(ba * 0.14).toFixed(4)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(207, 250, 254, ${(ba * 0.75).toFixed(4)})`;
      ctx.lineWidth = Math.max(1, 1.15 * scale);
      ctx.stroke();

      // Specular crescent dot
      ctx.beginPath();
      ctx.arc(px - rad * 0.34, py - rad * 0.34, Math.max(1, rad * 0.22), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(ba * 0.9).toFixed(4)})`;
      ctx.fill();
      continue;
    }

    if (atmosphere === 'neon-sparks') {
      const isCyan = (p.hueIndex ?? i) % 2 === 0;
      const rgb = isCyan ? '34, 211, 238' : '232, 121, 249';
      const tailX = -p.vx * scale * 28;
      const tailY = -p.vy * scale * 28;
      ctx.strokeStyle = `rgba(${rgb}, ${Math.min(0.95, tw).toFixed(4)})`;
      ctx.lineWidth = Math.max(1.2, rad * 0.85);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + tailX, py + tailY);
      ctx.stroke();

      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, tw).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1, rad * 0.55), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    if (atmosphere === 'matrix') {
      const segLen = (8 + (p.hueIndex ?? 1) * 4) * scale * sizeBoost;
      const grad = ctx.createLinearGradient(px, py - segLen, px, py);
      grad.addColorStop(0, 'rgba(34, 197, 94, 0)');
      grad.addColorStop(0.75, `rgba(34, 197, 94, ${Math.min(0.85, tw * 0.85).toFixed(4)})`);
      grad.addColorStop(1, `rgba(187, 247, 208, ${Math.min(0.98, tw).toFixed(4)})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(1.4, rad * 0.9);
      ctx.beginPath();
      ctx.moveTo(px, py - segLen);
      ctx.lineTo(px, py);
      ctx.stroke();

      ctx.fillStyle = `rgba(220, 252, 231, ${Math.min(0.98, tw).toFixed(4)})`;
      ctx.fillRect(px - rad * 0.5, py - rad * 0.5, Math.max(1.5, rad), Math.max(1.5, rad));
      continue;
    }

    if (atmosphere === 'mist') {
      const ma = Math.min(0.32, tw);
      const mistGrad = ctx.createRadialGradient(px, py, 0, px, py, rad);
      mistGrad.addColorStop(0, `rgba(226, 232, 240, ${ma.toFixed(4)})`);
      mistGrad.addColorStop(1, 'rgba(226, 232, 240, 0)');
      ctx.fillStyle = mistGrad;
      ctx.beginPath();
      if (ctx.ellipse) {
        ctx.ellipse(px, py, rad * 1.9, rad * 0.72, 0, 0, Math.PI * 2);
      } else {
        ctx.arc(px, py, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      continue;
    }

    if (atmosphere === 'ash') {
      const isWarmSoot = (p.hueIndex ?? i) === 0;
      ctx.fillStyle = isWarmSoot
        ? `rgba(251, 146, 60, ${(tw * 0.75).toFixed(4)})`
        : `rgba(148, 163, 184, ${(tw * 0.7).toFixed(4)})`;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(timeSec * (p.spin ?? 1) + p.phase);
      ctx.fillRect(-rad * 0.7, -rad * 0.45, rad * 1.4, rad * 0.9);
      ctx.restore();
      continue;
    }

    if (atmosphere === 'blood-spores') {
      const halo = ctx.createRadialGradient(px, py, 0, px, py, rad * 3.1);
      halo.addColorStop(0, `rgba(251, 113, 133, ${Math.min(0.95, tw).toFixed(4)})`);
      halo.addColorStop(0.5, `rgba(225, 29, 72, ${(tw * 0.45).toFixed(4)})`);
      halo.addColorStop(1, 'rgba(159, 18, 57, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(px, py, rad * 3.1, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    // Default circular glowing motes: snow, embers, pollen, sunbeams, dust
    ctx.beginPath();
    if (atmosphere === 'snow') {
      ctx.fillStyle = `rgba(235, 243, 252, ${tw.toFixed(4)})`;
    } else if (atmosphere === 'embers') {
      ctx.fillStyle = `rgba(251, 146, 60, ${tw.toFixed(4)})`;
    } else if (atmosphere === 'pollen' || atmosphere === 'sunbeams') {
      ctx.fillStyle = `rgba(250, 204, 21, ${Math.min(0.95, tw * 0.85).toFixed(4)})`;
    } else {
      ctx.fillStyle = `rgba(245, 238, 224, ${Math.min(0.95, tw * 0.7).toFixed(4)})`;
    }
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
}
