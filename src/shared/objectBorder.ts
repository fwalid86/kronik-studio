import type { ObjectBorderStyle } from './comicTypes.ts';
import { hexToRgba, roundedRectPath, type SubtitleCanvasContext } from './subtitleLayout.ts';
import { normalizeHexColor } from './objectShadow.ts';

export const OBJECT_BORDER_REFERENCE_SHORT_EDGE = 1080;

export const OBJECT_BORDER_STYLE_OPTIONS: Array<{ value: ObjectBorderStyle; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Putus-putus (Dashed)' },
  { value: 'dotted', label: 'Titik-titik (Dotted)' },
  { value: 'double', label: 'Ganda (Double)' },
];

export interface ObjectBorderInput {
  borderEnabled?: boolean;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: ObjectBorderStyle;
  borderOpacity?: number;
  borderRadius?: number;
  padding?: number;
  paddingBgColor?: string;
  paddingBgOpacity?: number;
}

export interface ResolvedObjectBorder {
  enabled: boolean;
  widthRefPx: number;
  widthPx: number;
  color: string;
  style: ObjectBorderStyle;
  opacity: number;
  colorCss: string;
  radiusRefPx: number;
  radiusPx: number;
  paddingRefPx: number;
  paddingPx: number;
  paddingBgColor: string;
  paddingBgOpacity: number;
  paddingBgCss: string;
  hasFrameEffect: boolean;
}

const VALID_BORDER_STYLES = new Set<ObjectBorderStyle>(['solid', 'dashed', 'dotted', 'double']);

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeObjectBorderStyle(
  value: unknown,
  fallback: ObjectBorderStyle = 'solid'
): ObjectBorderStyle {
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase() as ObjectBorderStyle;
    if (VALID_BORDER_STYLES.has(clean)) return clean;
  }
  return fallback;
}

export function getBorderScaleUnit(width: number, height: number): number {
  const shortEdge = Math.min(width, height);
  if (!Number.isFinite(shortEdge) || shortEdge <= 0) return 1;
  return shortEdge / OBJECT_BORDER_REFERENCE_SHORT_EDGE;
}

export function resolveObjectBorder(
  input: ObjectBorderInput | null | undefined,
  scaleUnit = 1,
  defaults?: {
    borderColor?: string;
    borderWidth?: number;
    borderOpacity?: number;
    borderRadius?: number;
    borderStyle?: ObjectBorderStyle;
    padding?: number;
    paddingBgColor?: string;
    paddingBgOpacity?: number;
  }
): ResolvedObjectBorder {
  const unit = Number.isFinite(scaleUnit) && scaleUnit > 0 ? scaleUnit : 1;
  const defWidth = defaults?.borderWidth ?? 0;
  const widthRefPx = round2(clampNum(input?.borderWidth, 0, 48, defWidth));
  const enabled =
    typeof input?.borderEnabled === 'boolean'
      ? input.borderEnabled && widthRefPx > 0
      : widthRefPx > 0;
  const opacity = round2(clampNum(input?.borderOpacity, 0, 1, defaults?.borderOpacity ?? 1));
  const color = normalizeHexColor(input?.borderColor, defaults?.borderColor ?? '#F8FAFC');
  const style = normalizeObjectBorderStyle(input?.borderStyle, defaults?.borderStyle ?? 'solid');
  const radiusRefPx = round2(clampNum(input?.borderRadius, 0, 240, defaults?.borderRadius ?? 0));
  const paddingRefPx = round2(clampNum(input?.padding, 0, 160, defaults?.padding ?? 0));
  const paddingBgColor = normalizeHexColor(
    input?.paddingBgColor,
    defaults?.paddingBgColor ?? '#0F172A'
  );
  const paddingBgOpacity = round2(
    clampNum(input?.paddingBgOpacity, 0, 1, defaults?.paddingBgOpacity ?? 0)
  );

  const widthPx = enabled && opacity > 0.001 ? Math.max(1, round2(widthRefPx * unit)) : 0;
  const radiusPx = Math.max(0, round2(radiusRefPx * unit));
  const paddingPx = Math.max(0, round2(paddingRefPx * unit));
  const hasFrameEffect =
    widthPx > 0 || paddingPx > 0 || radiusPx > 0 || paddingBgOpacity > 0.01;

  return {
    enabled: widthPx > 0,
    widthRefPx,
    widthPx,
    color,
    style,
    opacity,
    colorCss: hexToRgba(color, opacity),
    radiusRefPx,
    radiusPx,
    paddingRefPx,
    paddingPx,
    paddingBgColor,
    paddingBgOpacity,
    paddingBgCss: hexToRgba(paddingBgColor, paddingBgOpacity),
    hasFrameEffect,
  };
}

export function serializeObjectBorderKey(input: ObjectBorderInput | null | undefined): string {
  const r = resolveObjectBorder(input, 1);
  if (!r.hasFrameEffect) return 'none';
  return `${r.enabled ? 1 : 0}:${r.style}:${r.color}:${r.widthRefPx.toFixed(1)}:${r.opacity.toFixed(2)}:${r.radiusRefPx.toFixed(1)}:${r.paddingRefPx.toFixed(1)}:${r.paddingBgColor}:${r.paddingBgOpacity.toFixed(2)}`;
}

export function formatCssBorder(
  widthPx: number,
  style: ObjectBorderStyle,
  colorCss: string
): string | undefined {
  if (!(widthPx > 0)) return undefined;
  return `${widthPx}px ${normalizeObjectBorderStyle(style)} ${colorCss}`;
}

export function getSvgStrokeDasharray(
  style: ObjectBorderStyle,
  strokeWidthPx: number
): string | undefined {
  const sw = Math.max(1, strokeWidthPx);
  switch (normalizeObjectBorderStyle(style)) {
    case 'dashed':
      return `${Math.max(4, sw * 2.8)} ${Math.max(3, sw * 1.8)}`;
    case 'dotted':
      return `${Math.max(1.5, sw * 0.9)} ${Math.max(3, sw * 1.9)}`;
    default:
      return undefined;
  }
}

export function applyCanvasBorderDash(
  ctx: unknown,
  style: ObjectBorderStyle,
  lineWidthPx: number
): void {
  const c = ctx as {
    setLineDash?: (segments: number[]) => void;
    lineCap?: string;
  };
  if (typeof c.setLineDash !== 'function') return;
  const sw = Math.max(1, lineWidthPx);
  const normalized = normalizeObjectBorderStyle(style);
  if (normalized === 'dashed') {
    c.setLineDash([Math.max(4, sw * 2.8), Math.max(3, sw * 1.8)]);
    if ('lineCap' in c) c.lineCap = 'butt';
  } else if (normalized === 'dotted') {
    c.setLineDash([Math.max(1, sw * 0.6), Math.max(3, sw * 2.1)]);
    if ('lineCap' in c) c.lineCap = 'round';
  } else {
    c.setLineDash([]);
  }
}

export function drawCanvasObjectBorder(
  rawCtx: unknown,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  opts: {
    colorCss: string;
    widthPx: number;
    style?: ObjectBorderStyle;
  }
): void {
  const bw = opts.widthPx;
  if (!(bw > 0) || !(w > 0) || !(h > 0)) return;
  const ctx = rawCtx as SubtitleCanvasContext & {
    setLineDash?: (segments: number[]) => void;
    lineCap?: string;
  };
  const style = normalizeObjectBorderStyle(opts.style, 'solid');
  ctx.save();
  ctx.strokeStyle = opts.colorCss;

  if (style === 'double' && bw >= 2.5) {
    const strokeW = Math.max(1, bw * 0.34);
    const outerInset = strokeW / 2;
    const innerInset = Math.max(outerInset + strokeW, bw - strokeW / 2);
    ctx.lineWidth = strokeW;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    if (w > outerInset * 2 && h > outerInset * 2) {
      roundedRectPath(
        ctx,
        x + outerInset,
        y + outerInset,
        w - outerInset * 2,
        h - outerInset * 2,
        Math.max(0, radius - outerInset)
      );
      ctx.stroke();
    }
    if (w > innerInset * 2 && h > innerInset * 2) {
      roundedRectPath(
        ctx,
        x + innerInset,
        y + innerInset,
        w - innerInset * 2,
        h - innerInset * 2,
        Math.max(0, radius - innerInset)
      );
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const inset = bw / 2;
  if (w > bw && h > bw) {
    ctx.lineWidth = bw;
    applyCanvasBorderDash(ctx, style, bw);
    roundedRectPath(
      ctx,
      x + inset,
      y + inset,
      w - bw,
      h - bw,
      Math.max(0, radius - inset)
    );
    ctx.stroke();
  }
  ctx.restore();
}
