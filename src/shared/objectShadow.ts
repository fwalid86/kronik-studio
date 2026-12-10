import type { ObjectShadowConfig } from './comicTypes.ts';
import { hexToRgba } from './subtitleLayout.ts';

export const OBJECT_SHADOW_REFERENCE_SHORT_EDGE = 1080;

export const DEFAULT_OBJECT_SHADOW: ObjectShadowConfig = {
  enabled: false,
  color: '#020617',
  opacity: 0.6,
  blur: 24,
  offsetX: 0,
  offsetY: 10,
};

export const DEFAULT_FLOATING_IMAGE_SHADOW: ObjectShadowConfig = {
  enabled: true,
  color: '#020617',
  opacity: 0.62,
  blur: 26,
  offsetX: 0,
  offsetY: 12,
};

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeHexColor(value: unknown, fallback = '#020617'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function resolveObjectShadow(
  shadow: Partial<ObjectShadowConfig> | null | undefined,
  options?: { isFloatingLayer?: boolean }
): ObjectShadowConfig {
  const base = options?.isFloatingLayer ? DEFAULT_FLOATING_IMAGE_SHADOW : DEFAULT_OBJECT_SHADOW;
  if (!shadow || typeof shadow !== 'object') {
    return { ...base };
  }
  return {
    enabled: typeof shadow.enabled === 'boolean' ? shadow.enabled : base.enabled,
    color: normalizeHexColor(shadow.color, base.color),
    opacity: round2(clampNum(shadow.opacity, 0, 1, base.opacity)),
    blur: round2(clampNum(shadow.blur, 0, 80, base.blur)),
    offsetX: round2(clampNum(shadow.offsetX, -60, 60, base.offsetX)),
    offsetY: round2(clampNum(shadow.offsetY, -60, 60, base.offsetY)),
  };
}

export function normalizeOptionalObjectShadow(raw: unknown): ObjectShadowConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  return resolveObjectShadow(raw as Partial<ObjectShadowConfig>);
}

export function getShadowScaleUnit(width: number, height: number): number {
  const shortEdge = Math.min(width, height);
  if (!Number.isFinite(shortEdge) || shortEdge <= 0) return 1;
  return shortEdge / OBJECT_SHADOW_REFERENCE_SHORT_EDGE;
}

export function formatCssDropShadow(
  shadow: Partial<ObjectShadowConfig> | null | undefined,
  scaleUnit = 1,
  options?: { isFloatingLayer?: boolean }
): string | undefined {
  const resolved = resolveObjectShadow(shadow, options);
  if (!resolved.enabled || resolved.opacity <= 0.001) return undefined;
  const unit = Number.isFinite(scaleUnit) && scaleUnit > 0 ? scaleUnit : 1;
  const ox = round2(resolved.offsetX * unit);
  const oy = round2(resolved.offsetY * unit);
  const blur = Math.max(0, round2(resolved.blur * unit));
  const rgba = hexToRgba(resolved.color, resolved.opacity);
  return `drop-shadow(${ox}px ${oy}px ${blur}px ${rgba})`;
}

export function serializeObjectShadowKey(
  shadow: Partial<ObjectShadowConfig> | null | undefined,
  options?: { isFloatingLayer?: boolean }
): string {
  const resolved = resolveObjectShadow(shadow, options);
  if (!resolved.enabled || resolved.opacity <= 0.001) return 'none';
  return `1:${resolved.color}:${resolved.opacity.toFixed(2)}:${resolved.blur.toFixed(1)}:${resolved.offsetX.toFixed(1)}:${resolved.offsetY.toFixed(1)}`;
}

export function computeShadowPadPx(
  shadow: Partial<ObjectShadowConfig> | null | undefined,
  scaleUnit = 1,
  options?: { isFloatingLayer?: boolean }
): number {
  const resolved = resolveObjectShadow(shadow, options);
  if (!resolved.enabled || resolved.opacity <= 0.001) return 0;
  const unit = Number.isFinite(scaleUnit) && scaleUnit > 0 ? scaleUnit : 1;
  const blur = Math.max(0, resolved.blur * unit);
  const offX = Math.abs(resolved.offsetX * unit);
  const offY = Math.abs(resolved.offsetY * unit);
  return Math.ceil(blur * 2 + Math.max(offX, offY) + 4);
}

export interface CanvasShadowTarget {
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
}

export function applyCanvasShadow(
  ctx: CanvasShadowTarget,
  shadow: Partial<ObjectShadowConfig> | null | undefined,
  scaleUnit = 1,
  options?: { isFloatingLayer?: boolean }
): boolean {
  const resolved = resolveObjectShadow(shadow, options);
  if (!resolved.enabled || resolved.opacity <= 0.001) {
    clearCanvasShadow(ctx);
    return false;
  }
  const unit = Number.isFinite(scaleUnit) && scaleUnit > 0 ? scaleUnit : 1;
  ctx.shadowColor = hexToRgba(resolved.color, resolved.opacity);
  ctx.shadowBlur = Math.max(0, resolved.blur * unit);
  ctx.shadowOffsetX = resolved.offsetX * unit;
  ctx.shadowOffsetY = resolved.offsetY * unit;
  return true;
}

export function clearCanvasShadow(ctx: CanvasShadowTarget): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}
