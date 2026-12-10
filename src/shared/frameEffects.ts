import type { ObjectFrameEffectConfig, ObjectFrameEffectPreset } from './comicTypes.ts';

export interface FrameEffectPresetMeta {
  preset: ObjectFrameEffectPreset;
  label: string;
  description: string;
  defaultColor: string;
  defaultSecondaryColor: string;
  defaultThickness: number;
  defaultSpeed: number;
}

export const FRAME_EFFECT_PRESETS: FrameEffectPresetMeta[] = [
  {
    preset: 'none',
    label: 'Tanpa Efek',
    description: 'Bingkai standar tanpa animasi tambahan.',
    defaultColor: '#6366F1',
    defaultSecondaryColor: '#38BDF8',
    defaultThickness: 8,
    defaultSpeed: 1,
  },
  {
    preset: 'fire',
    label: 'Terbakar (Fire)',
    description: 'Lidah api menyala & bara naik di sekeliling bingkai.',
    defaultColor: '#F97316',
    defaultSecondaryColor: '#FDE047',
    defaultThickness: 12,
    defaultSpeed: 1.15,
  },
  {
    preset: 'glow',
    label: 'Bercahaya (Glow)',
    description: 'Pendaran cahaya aura lembut yang bernapas dan berputar.',
    defaultColor: '#38BDF8',
    defaultSecondaryColor: '#A855F7',
    defaultThickness: 10,
    defaultSpeed: 1,
  },
  {
    preset: 'wave',
    label: 'Bergelombang (Wave)',
    description: 'Garis bingkai berombak cair harmonis yang terus mengalir.',
    defaultColor: '#22D3EE',
    defaultSecondaryColor: '#6366F1',
    defaultThickness: 8,
    defaultSpeed: 1.1,
  },
  {
    preset: 'neon-pulse',
    label: 'Neon Cyber',
    description: 'Bingkai neon ganda futuristik dengan kilatan energi melintas.',
    defaultColor: '#EC4899',
    defaultSecondaryColor: '#22D3EE',
    defaultThickness: 8,
    defaultSpeed: 1.25,
  },
  {
    preset: 'electric',
    label: 'Listrik / Petir',
    description: 'Busur kilatan plasma bertegangan tinggi menyambar tepi.',
    defaultColor: '#60A5FA',
    defaultSecondaryColor: '#E0F2FE',
    defaultThickness: 9,
    defaultSpeed: 1.4,
  },
  {
    preset: 'prism',
    label: 'Pelangi Prisma',
    description: 'Spektrum warna pelangi holografik yang berputar mulus.',
    defaultColor: '#F43F5E',
    defaultSecondaryColor: '#22D3EE',
    defaultThickness: 8,
    defaultSpeed: 1,
  },
  {
    preset: 'frost',
    label: 'Es Kristal',
    description: 'Kristal es berkilau dingin & pendaran biru salju.',
    defaultColor: '#BAE6FD',
    defaultSecondaryColor: '#38BDF8',
    defaultThickness: 9,
    defaultSpeed: 0.9,
  },
  {
    preset: 'glitch',
    label: 'Glitch Digital',
    description: 'Pergeseran sinyal RGB cyber & garis scanline ritmis.',
    defaultColor: '#06B6D4',
    defaultSecondaryColor: '#F43F5E',
    defaultThickness: 8,
    defaultSpeed: 1.35,
  },
  {
    preset: 'marching-ants',
    label: 'Garis Berjalan',
    description: 'Garis sorotan putus-putus yang melaju rapi mengelilingi tepi.',
    defaultColor: '#FACC15',
    defaultSecondaryColor: '#F97316',
    defaultThickness: 7,
    defaultSpeed: 1.1,
  },
  {
    preset: 'radar',
    label: 'Sonar / Radar',
    description: 'Cincin gelombang pulsa yang memancar keluar dari bingkai.',
    defaultColor: '#34D399',
    defaultSecondaryColor: '#10B981',
    defaultThickness: 8,
    defaultSpeed: 1,
  },
  {
    preset: 'gold-sparkle',
    label: 'Bintang Emas',
    description: 'Bingkai keemasan mewah dengan kilau bintang berkelip.',
    defaultColor: '#FBBF24',
    defaultSecondaryColor: '#FEF3C7',
    defaultThickness: 8,
    defaultSpeed: 1,
  },
  {
    preset: 'aurora',
    label: 'Aurora Mistis',
    description: 'Pita cahaya kutub lembut dua warna yang meluncur tenang.',
    defaultColor: '#2DD4BF',
    defaultSecondaryColor: '#818CF8',
    defaultThickness: 11,
    defaultSpeed: 0.85,
  },
];

export function getFrameEffectPresetMeta(preset: ObjectFrameEffectPreset | undefined): FrameEffectPresetMeta {
  return FRAME_EFFECT_PRESETS.find((p) => p.preset === preset) ?? FRAME_EFFECT_PRESETS[0]!;
}

export function resolveObjectFrameEffect(
  raw: ObjectFrameEffectConfig | undefined
): Required<ObjectFrameEffectConfig> {
  const preset: ObjectFrameEffectPreset =
    raw && FRAME_EFFECT_PRESETS.some((p) => p.preset === raw.preset) ? raw.preset : 'none';
  const meta = getFrameEffectPresetMeta(preset);
  return {
    preset,
    intensity: clamp(Number(raw?.intensity ?? 1) || 1, 0.2, 2),
    speed: clamp(Number(raw?.speed ?? meta.defaultSpeed) || meta.defaultSpeed, 0.2, 3),
    color: normalizeHexColor(raw?.color, meta.defaultColor),
    secondaryColor: normalizeHexColor(raw?.secondaryColor, meta.defaultSecondaryColor),
    thickness: clamp(Number(raw?.thickness ?? meta.defaultThickness) || meta.defaultThickness, 2, 36),
  };
}

export function normalizeOptionalFrameEffect(raw: unknown): ObjectFrameEffectConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.preset !== 'string' || r.preset === 'none') return undefined;
  if (!FRAME_EFFECT_PRESETS.some((p) => p.preset === r.preset)) return undefined;
  const resolved = resolveObjectFrameEffect(r as unknown as ObjectFrameEffectConfig);
  return resolved;
}

export function hasActiveFrameEffect(raw: ObjectFrameEffectConfig | undefined): boolean {
  return Boolean(raw && raw.preset && raw.preset !== 'none');
}

export function serializeObjectFrameEffectKey(raw: ObjectFrameEffectConfig | undefined): string {
  if (!hasActiveFrameEffect(raw)) return 'none';
  const r = resolveObjectFrameEffect(raw);
  return `${r.preset}:${r.intensity.toFixed(2)}:${r.speed.toFixed(2)}:${r.color}:${r.secondaryColor}:${r.thickness}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw.trim())) {
    return raw.trim().toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '6366F1', 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash1(n: number): number {
  return fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);
}

export interface FrameEffectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  radiusPx?: number;
  shape?: 'rect' | 'ellipse' | 'triangle';
}

interface PointSample {
  x: number;
  y: number;
  nx: number; // outward normal x
  ny: number; // outward normal y
  tx: number; // tangent x
  ty: number; // tangent y
}

function samplePerimeterPoint(bounds: FrameEffectBounds, uRaw: number): PointSample {
  const u = fract(uRaw);
  const { x, y, width, height } = bounds;
  if (bounds.shape === 'ellipse') {
    const a = u * Math.PI * 2 - Math.PI / 2;
    const rx = Math.max(1, width / 2);
    const ry = Math.max(1, height / 2);
    const cx = x + width / 2;
    const cy = y + height / 2;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const px = cx + rx * cosA;
    const py = cy + ry * sinA;
    const nLen = Math.hypot(cosA / rx, sinA / ry) || 1;
    const nx = cosA / rx / nLen;
    const ny = sinA / ry / nLen;
    return { x: px, y: py, nx, ny, tx: -ny, ty: nx };
  }

  if (bounds.shape === 'triangle') {
    const v0 = { x: x + width * 0.5, y: y + height * 0.01 };
    const v1 = { x: x + width * 0.99, y: y + height * 0.99 };
    const v2 = { x: x + width * 0.01, y: y + height * 0.99 };
    const e0 = Math.hypot(v1.x - v0.x, v1.y - v0.y);
    const e1 = Math.hypot(v2.x - v1.x, v2.y - v1.y);
    const e2 = Math.hypot(v0.x - v2.x, v0.y - v2.y);
    const total = e0 + e1 + e2;
    let d = u * total;
    const seg = (a: typeof v0, b: typeof v0, t: number): PointSample => {
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const tx = (b.x - a.x) / len;
      const ty = (b.y - a.y) / len;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        nx: ty,
        ny: -tx,
        tx,
        ty,
      };
    };
    if (d <= e0) return seg(v0, v1, d / e0);
    d -= e0;
    if (d <= e1) return seg(v1, v2, d / e1);
    d -= e1;
    return seg(v2, v0, d / e2);
  }

  // Rounded rectangle perimeter
  const r = clamp(bounds.radiusPx ?? 0, 0, Math.min(width, height) * 0.48);
  const topLen = Math.max(0, width - 2 * r);
  const sideLen = Math.max(0, height - 2 * r);
  const arcLen = (Math.PI * r) / 2;
  const total = Math.max(1, 2 * topLen + 2 * sideLen + 4 * arcLen);
  let d = u * total;

  // 1. Top edge
  if (d <= topLen) {
    return { x: x + r + d, y, nx: 0, ny: -1, tx: 1, ty: 0 };
  }
  d -= topLen;
  // 2. Top-right arc
  if (d <= arcLen && r > 0.1) {
    const a = -Math.PI / 2 + (d / arcLen) * (Math.PI / 2);
    const cx = x + width - r;
    const cy = y + r;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: cx + nx * r, y: cy + ny * r, nx, ny, tx: -ny, ty: nx };
  }
  d -= arcLen;
  // 3. Right edge
  if (d <= sideLen) {
    return { x: x + width, y: y + r + d, nx: 1, ny: 0, tx: 0, ty: 1 };
  }
  d -= sideLen;
  // 4. Bottom-right arc
  if (d <= arcLen && r > 0.1) {
    const a = (d / arcLen) * (Math.PI / 2);
    const cx = x + width - r;
    const cy = y + height - r;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: cx + nx * r, y: cy + ny * r, nx, ny, tx: -ny, ty: nx };
  }
  d -= arcLen;
  // 5. Bottom edge
  if (d <= topLen) {
    return { x: x + width - r - d, y: y + height, nx: 0, ny: 1, tx: -1, ty: 0 };
  }
  d -= topLen;
  // 6. Bottom-left arc
  if (d <= arcLen && r > 0.1) {
    const a = Math.PI / 2 + (d / arcLen) * (Math.PI / 2);
    const cx = x + r;
    const cy = y + height - r;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    return { x: cx + nx * r, y: cy + ny * r, nx, ny, tx: -ny, ty: nx };
  }
  d -= arcLen;
  // 7. Left edge
  if (d <= sideLen) {
    return { x, y: y + height - r - d, nx: -1, ny: 0, tx: 0, ty: -1 };
  }
  d -= sideLen;
  // 8. Top-left arc
  const a = Math.PI + (d / Math.max(0.1, arcLen)) * (Math.PI / 2);
  const cx = x + r;
  const cy = y + r;
  const nx = Math.cos(a);
  const ny = Math.sin(a);
  return { x: cx + nx * r, y: cy + ny * r, nx, ny, tx: -ny, ty: nx };
}

function traceShapePath(ctx: any, bounds: FrameEffectBounds, insetPx = 0): void {
  const x = bounds.x + insetPx;
  const y = bounds.y + insetPx;
  const w = Math.max(2, bounds.width - insetPx * 2);
  const h = Math.max(2, bounds.height - insetPx * 2);

  ctx.beginPath();
  if (bounds.shape === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    return;
  }
  if (bounds.shape === 'triangle') {
    ctx.moveTo(x + w * 0.5, y + h * 0.01);
    ctx.lineTo(x + w * 0.99, y + h * 0.99);
    ctx.lineTo(x + w * 0.01, y + h * 0.99);
    ctx.closePath();
    return;
  }
  const r = clamp((bounds.radiusPx ?? 0) - insetPx, 0, Math.min(w, h) * 0.48);
  if (r <= 0.5) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawFourPointStar(ctx: any, cx: number, cy: number, radius: number, rot = 0): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.28;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Menggambar efek frame animasi secara deterministik pada Canvas2D (browser & @napi-rs/canvas).
 */
export function drawObjectFrameEffect(
  rawCtx: unknown,
  bounds: FrameEffectBounds,
  timeSec: number,
  scaleUnit: number,
  rawEffect: ObjectFrameEffectConfig | undefined
): void {
  if (!hasActiveFrameEffect(rawEffect)) return;
  if (!(bounds.width > 2) || !(bounds.height > 2)) return;

  const ctx = rawCtx as any;
  const eff = resolveObjectFrameEffect(rawEffect);
  const t = Math.max(0, timeSec) * eff.speed;
  const th = Math.max(1.5, eff.thickness * scaleUnit);
  const inten = eff.intensity;
  const perimApprox =
    bounds.shape === 'ellipse'
      ? Math.PI * (bounds.width + bounds.height) * 0.5
      : (bounds.width + bounds.height) * 2;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (eff.preset) {
    case 'fire': {
      // Base fiery glow ring
      ctx.shadowColor = rgba(eff.color, 0.85 * clamp(inten, 0.4, 1.4));
      ctx.shadowBlur = th * 2.1 * inten;
      ctx.strokeStyle = rgba(eff.color, 0.85);
      ctx.lineWidth = Math.max(1.5, th * 0.52);
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();

      // Inner bright core line
      ctx.shadowBlur = th * 0.9;
      ctx.strokeStyle = rgba(eff.secondaryColor, 0.9);
      ctx.lineWidth = Math.max(1, th * 0.24);
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Flame tongues dancing along perimeter
      const flameCount = Math.max(26, Math.min(72, Math.round(perimApprox / Math.max(12, th * 1.35))));
      for (let i = 0; i < flameCount; i++) {
        const seed = hash1(i + 1.3);
        const u = i / flameCount + Math.sin(t * 2.2 + i) * 0.004;
        const p = samplePerimeterPoint(bounds, u);
        const flicker = 0.55 + 0.45 * Math.sin(t * (4.5 + seed * 3.5) + i * 1.9);
        const h = th * (1.25 + seed * 1.85) * inten * flicker;
        const baseW = Math.max(2, th * (0.42 + seed * 0.28));

        // Flames rise predominantly upward and outward
        const dirX = p.nx * 0.65 + Math.sin(t * 5 + i) * 0.22;
        const dirY = p.ny * 0.65 - 0.55;
        const len = Math.hypot(dirX, dirY) || 1;
        const ux = dirX / len;
        const uy = dirY / len;
        const tipX = p.x + ux * h;
        const tipY = p.y + uy * h;

        // Outer orange/red flame
        ctx.fillStyle = rgba(eff.color, 0.72 * flicker);
        ctx.beginPath();
        ctx.moveTo(p.x - p.tx * baseW, p.y - p.ty * baseW);
        ctx.quadraticCurveTo(p.x + ux * h * 0.55 - p.tx * baseW * 0.4, p.y + uy * h * 0.55 - p.ty * baseW * 0.4, tipX, tipY);
        ctx.quadraticCurveTo(p.x + ux * h * 0.55 + p.tx * baseW * 0.4, p.y + uy * h * 0.55 + p.ty * baseW * 0.4, p.x + p.tx * baseW, p.y + p.ty * baseW);
        ctx.closePath();
        ctx.fill();

        // Hot yellow core
        if (i % 2 === 0) {
          ctx.fillStyle = rgba(eff.secondaryColor, 0.85 * flicker);
          ctx.beginPath();
          ctx.moveTo(p.x - p.tx * baseW * 0.45, p.y - p.ty * baseW * 0.45);
          ctx.quadraticCurveTo(p.x + ux * h * 0.35, p.y + uy * h * 0.35, p.x + ux * h * 0.62, p.y + uy * h * 0.62);
          ctx.quadraticCurveTo(p.x + ux * h * 0.35, p.y + uy * h * 0.35, p.x + p.tx * baseW * 0.45, p.y + p.ty * baseW * 0.45);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Drifting ember sparks
      const sparkCount = 16;
      for (let i = 0; i < sparkCount; i++) {
        const life = fract(t * (0.45 + hash1(i * 3.1) * 0.45) + hash1(i * 7.7));
        const p = samplePerimeterPoint(bounds, hash1(i * 11.3));
        const drift = th * 3.6 * life * inten;
        const sx = p.x + p.nx * th * 0.7 + Math.sin(t * 4 + i * 2) * th * 0.7;
        const sy = p.y - drift + p.ny * th * 0.4;
        const r = Math.max(1, th * 0.16 * (1 - life * 0.6));
        ctx.fillStyle = rgba(i % 3 === 0 ? eff.secondaryColor : eff.color, (1 - life) * 0.95);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'glow': {
      const pulse = 0.75 + 0.25 * Math.sin(t * 2.6);
      // Outer soft ambient bloom
      ctx.shadowColor = rgba(eff.color, clamp(0.85 * inten * pulse, 0.2, 1));
      ctx.shadowBlur = th * 3.2 * inten * pulse;
      ctx.strokeStyle = rgba(eff.color, 0.7 * pulse);
      ctx.lineWidth = th * 0.7;
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();

      // Secondary aura
      ctx.shadowColor = rgba(eff.secondaryColor, 0.75 * pulse);
      ctx.shadowBlur = th * 1.6 * inten;
      ctx.strokeStyle = rgba(eff.secondaryColor, 0.55);
      ctx.lineWidth = th * 0.36;
      traceShapePath(ctx, bounds, -th * 0.15);
      ctx.stroke();

      // Crisp luminous core
      ctx.shadowBlur = 0;
      ctx.strokeStyle = rgba('#FFFFFF', 0.8 * pulse);
      ctx.lineWidth = Math.max(1, th * 0.16);
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();

      // Orbiting specular hot spots (2 comets)
      for (let c = 0; c < 2; c++) {
        const baseU = fract(t * 0.22 + c * 0.5);
        for (let k = 0; k < 10; k++) {
          const p = samplePerimeterPoint(bounds, baseU - k * 0.008);
          const alpha = (1 - k / 10) * 0.85 * pulse;
          ctx.fillStyle = rgba('#FFFFFF', alpha);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(1.2, th * 0.34 * (1 - k / 12)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'wave': {
      const segs = 120;
      const waves = 2;
      for (let wIdx = 0; wIdx < waves; wIdx++) {
        const amp = th * (0.45 + 0.15 * wIdx) * inten;
        const freq = 10 + wIdx * 4;
        const phase = t * (3.4 - wIdx * 1.1) + wIdx * 1.7;
        const col = wIdx === 0 ? eff.color : eff.secondaryColor;
        ctx.shadowColor = rgba(col, 0.75);
        ctx.shadowBlur = th * 1.1;
        ctx.strokeStyle = rgba(col, wIdx === 0 ? 0.92 : 0.72);
        ctx.lineWidth = Math.max(1.5, th * (0.42 - wIdx * 0.1));
        ctx.beginPath();
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const p = samplePerimeterPoint(bounds, u);
          const offset = Math.sin(u * Math.PI * 2 * freq - phase) * amp;
          const px = p.x + p.nx * offset;
          const py = p.y + p.ny * offset;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      break;
    }

    case 'neon-pulse': {
      const beat = 0.68 + 0.32 * Math.sin(t * 4.2);
      // Outer neon tube
      ctx.shadowColor = eff.color;
      ctx.shadowBlur = th * 2.4 * inten * beat;
      ctx.strokeStyle = rgba(eff.color, 0.95);
      ctx.lineWidth = Math.max(1.8, th * 0.46);
      traceShapePath(ctx, bounds, -th * 0.25);
      ctx.stroke();

      // Inner neon tube
      ctx.shadowColor = eff.secondaryColor;
      ctx.shadowBlur = th * 1.5 * inten;
      ctx.strokeStyle = rgba(eff.secondaryColor, 0.9);
      ctx.lineWidth = Math.max(1.2, th * 0.28);
      traceShapePath(ctx, bounds, th * 0.28);
      ctx.stroke();

      // Bright traveling energy streak
      const head = fract(t * 0.38);
      ctx.shadowColor = '#FFFFFF';
      ctx.shadowBlur = th * 1.8;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = Math.max(1.5, th * 0.32);
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) {
        const p = samplePerimeterPoint(bounds, head - (i / 18) * 0.14);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      break;
    }

    case 'electric': {
      ctx.shadowColor = eff.color;
      ctx.shadowBlur = th * 2.2 * inten;
      const quantT = Math.floor(t * 14);
      const segs = 96;
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass === 0 ? rgba(eff.color, 0.9) : rgba(eff.secondaryColor, 0.95);
        ctx.lineWidth = pass === 0 ? Math.max(1.5, th * 0.45) : Math.max(1, th * 0.18);
        ctx.beginPath();
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const p = samplePerimeterPoint(bounds, u);
          const n = hash1(i * 13.7 + quantT * 5.3 + pass * 41.1) - 0.5;
          const spike = Math.abs(n) > 0.32 ? n * th * 2.1 * inten : n * th * 0.65 * inten;
          const px = p.x + p.nx * spike;
          const py = p.y + p.ny * spike;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      break;
    }

    case 'prism': {
      const segs = 90;
      ctx.shadowBlur = th * 1.2;
      for (let i = 0; i < segs; i++) {
        const u0 = i / segs;
        const u1 = (i + 1.25) / segs;
        const p0 = samplePerimeterPoint(bounds, u0);
        const p1 = samplePerimeterPoint(bounds, u1);
        const hue = Math.round((u0 * 360 + t * 110) % 360);
        const col = `hsla(${hue}, 92%, 62%, 0.95)`;
        ctx.shadowColor = `hsla(${hue}, 92%, 60%, 0.75)`;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2, th * 0.58);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      break;
    }

    case 'frost': {
      ctx.shadowColor = rgba(eff.secondaryColor, 0.8);
      ctx.shadowBlur = th * 1.5 * inten;
      ctx.strokeStyle = rgba(eff.color, 0.9);
      ctx.lineWidth = Math.max(1.5, th * 0.42);
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();

      // Crystalline ice teeth along perimeter
      const teeth = Math.max(32, Math.min(84, Math.round(perimApprox / Math.max(10, th * 1.1))));
      ctx.fillStyle = rgba(eff.color, 0.65);
      for (let i = 0; i < teeth; i++) {
        const u = i / teeth;
        const p = samplePerimeterPoint(bounds, u);
        const shimmer = 0.55 + 0.45 * Math.sin(t * 2.4 + i * 1.3);
        const crystalH = th * (0.75 + hash1(i * 5.7) * 1.1) * inten * shimmer;
        const w = Math.max(2, th * 0.45);
        ctx.beginPath();
        ctx.moveTo(p.x - p.tx * w, p.y - p.ty * w);
        ctx.lineTo(p.x + p.nx * crystalH, p.y + p.ny * crystalH);
        ctx.lineTo(p.x + p.tx * w, p.y + p.ty * w);
        ctx.closePath();
        ctx.fill();
      }
      // Twinkling snowflakes
      for (let i = 0; i < 8; i++) {
        const p = samplePerimeterPoint(bounds, fract(i * 0.125 + t * 0.04));
        const pulse = Math.pow(Math.max(0, Math.sin(t * 3.1 + i * 1.7)), 2);
        ctx.fillStyle = rgba('#FFFFFF', 0.9 * pulse);
        drawFourPointStar(ctx, p.x + p.nx * th * 0.4, p.y + p.ny * th * 0.4, th * (0.65 + 0.5 * pulse), t + i);
      }
      break;
    }

    case 'glitch': {
      const tick = Math.floor(t * 10);
      const jitterA = (hash1(tick * 3.1) - 0.5) * th * 1.4 * inten;
      const jitterB = (hash1(tick * 7.9 + 2) - 0.5) * th * 1.4 * inten;
      ctx.lineWidth = Math.max(1.5, th * 0.4);

      ctx.strokeStyle = rgba(eff.color, 0.85);
      traceShapePath(ctx, { ...bounds, x: bounds.x + jitterA, y: bounds.y - jitterB * 0.4 }, 0);
      ctx.stroke();

      ctx.strokeStyle = rgba(eff.secondaryColor, 0.85);
      traceShapePath(ctx, { ...bounds, x: bounds.x - jitterA, y: bounds.y + jitterB * 0.4 }, 0);
      ctx.stroke();

      // Glitch scanline bars across edges
      for (let i = 0; i < 6; i++) {
        const show = hash1(tick * 11 + i * 3.7) > 0.45;
        if (!show) continue;
        const p = samplePerimeterPoint(bounds, hash1(tick * 5.1 + i * 9.3));
        const barW = th * (1.8 + hash1(i * 4.2 + tick) * 3.2);
        const barH = Math.max(1.5, th * 0.25);
        ctx.fillStyle = rgba(i % 2 === 0 ? eff.color : eff.secondaryColor, 0.92);
        ctx.fillRect(p.x - barW / 2, p.y - barH / 2, barW, barH);
      }
      break;
    }

    case 'marching-ants': {
      const dashLen = Math.max(6, th * 1.5);
      const gapLen = Math.max(4, th * 0.9);
      ctx.shadowColor = rgba(eff.color, 0.5);
      ctx.shadowBlur = th * 0.8;
      ctx.strokeStyle = rgba(eff.color, 0.95);
      ctx.lineWidth = Math.max(2, th * 0.45);
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([dashLen, gapLen]);
        ctx.lineDashOffset = -(t * 55);
      }
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
      break;
    }

    case 'radar': {
      // Static crisp base ring
      ctx.strokeStyle = rgba(eff.color, 0.85);
      ctx.lineWidth = Math.max(1.5, th * 0.36);
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();

      // 3 expanding pulse waves outward
      for (let i = 0; i < 3; i++) {
        const p = fract(t * 0.55 + i / 3);
        const expand = -p * th * 3.2 * inten;
        const alpha = (1 - p) * (1 - p) * 0.85;
        ctx.strokeStyle = rgba(i % 2 === 0 ? eff.color : eff.secondaryColor, alpha);
        ctx.lineWidth = Math.max(1, th * 0.35 * (1 - p * 0.5));
        traceShapePath(ctx, bounds, expand);
        ctx.stroke();
      }
      break;
    }

    case 'gold-sparkle': {
      ctx.shadowColor = rgba(eff.color, 0.75);
      ctx.shadowBlur = th * 1.4;
      ctx.strokeStyle = rgba(eff.color, 0.92);
      ctx.lineWidth = Math.max(1.6, th * 0.38);
      traceShapePath(ctx, bounds, 0);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = rgba(eff.secondaryColor, 0.85);
      ctx.lineWidth = Math.max(1, th * 0.16);
      traceShapePath(ctx, bounds, th * 0.35);
      ctx.stroke();

      const count = 14;
      for (let i = 0; i < count; i++) {
        const u = fract(i / count + t * 0.03 * (i % 2 === 0 ? 1 : -1));
        const p = samplePerimeterPoint(bounds, u);
        const tw = Math.pow(Math.max(0, Math.sin(t * 3.4 + i * 2.1)), 2);
        if (tw < 0.08) continue;
        ctx.fillStyle = rgba(i % 3 === 0 ? eff.secondaryColor : eff.color, tw);
        drawFourPointStar(ctx, p.x, p.y, th * (0.55 + 0.85 * inten * tw), t * 0.7 + i);
      }
      break;
    }

    case 'aurora': {
      const segs = 90;
      const steps = 2;
      for (let pass = 0; pass < steps; pass++) {
        ctx.lineWidth = th * (0.75 - pass * 0.25);
        ctx.shadowBlur = th * 1.8 * inten;
        for (let i = 0; i < segs; i++) {
          const u0 = i / segs;
          const u1 = (i + 1.2) / segs;
          const p0 = samplePerimeterPoint(bounds, u0);
          const p1 = samplePerimeterPoint(bounds, u1);
          const mix = 0.5 + 0.5 * Math.sin(u0 * Math.PI * 4 - t * 2.2 + pass * 1.2);
          const c1 = hexToRgb(eff.color);
          const c2 = hexToRgb(eff.secondaryColor);
          const r = Math.round(c1.r + (c2.r - c1.r) * mix);
          const g = Math.round(c1.g + (c2.g - c1.g) * mix);
          const b = Math.round(c1.b + (c2.b - c1.b) * mix);
          const col = `rgba(${r}, ${g}, ${b}, ${pass === 0 ? 0.55 : 0.9})`;
          ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.7)`;
          ctx.strokeStyle = col;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      break;
    }

    default:
      break;
  }

  ctx.restore();
}
