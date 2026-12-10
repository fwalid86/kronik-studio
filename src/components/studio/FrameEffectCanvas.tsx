import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { ObjectFrameEffectConfig } from '../../shared/comicTypes';
import {
  drawObjectFrameEffect,
  hasActiveFrameEffect,
  resolveObjectFrameEffect,
} from '../../shared/frameEffects';

export interface FrameEffectCanvasProps {
  effectId: string;
  effect: ObjectFrameEffectConfig | undefined;
  widthPx: number;
  heightPx: number;
  radiusPx?: number;
  shape?: 'rect' | 'ellipse' | 'triangle';
  scaleUnit: number;
  timeSec: number;
  registerDrawer?: (id: string, fn: ((localTimeSec: number) => void) | null) => void;
  className?: string;
  style?: CSSProperties;
}

export function FrameEffectCanvas({
  effectId,
  effect,
  widthPx,
  heightPx,
  radiusPx = 0,
  shape = 'rect',
  scaleUnit,
  timeSec,
  registerDrawer,
  className = '',
  style,
}: FrameEffectCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const active = hasActiveFrameEffect(effect) && widthPx > 2 && heightPx > 2;
  const eff = resolveObjectFrameEffect(effect);
  const unit = Number.isFinite(scaleUnit) && scaleUnit > 0 ? scaleUnit : 1;
  const bleed = active
    ? Math.ceil(Math.max(24, eff.thickness * unit * 4.4 * Math.max(0.8, eff.intensity)))
    : 0;
  const cssW = Math.ceil(widthPx) + bleed * 2;
  const cssH = Math.ceil(heightPx) + bleed * 2;

  const latestRef = useRef({
    active,
    effect,
    widthPx,
    heightPx,
    radiusPx,
    shape,
    unit,
    bleed,
    cssW,
    cssH,
    timeSec,
  });
  latestRef.current = {
    active,
    effect,
    widthPx,
    heightPx,
    radiusPx,
    shape,
    unit,
    bleed,
    cssW,
    cssH,
    timeSec,
  };

  const drawAt = useRef((t: number) => {
    const canvas = canvasRef.current;
    const p = latestRef.current;
    if (!canvas || !p.active) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const pxW = Math.max(2, Math.round(p.cssW * dpr));
    const pxH = Math.max(2, Math.round(p.cssH * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, p.cssW, p.cssH);
    drawObjectFrameEffect(
      ctx,
      {
        x: p.bleed,
        y: p.bleed,
        width: p.widthPx,
        height: p.heightPx,
        radiusPx: p.radiusPx,
        shape: p.shape,
      },
      t,
      p.unit,
      p.effect
    );
  });

  useEffect(() => {
    if (!active) return;
    drawAt.current(timeSec);
  }, [
    active,
    timeSec,
    widthPx,
    heightPx,
    radiusPx,
    shape,
    unit,
    effect?.preset,
    effect?.intensity,
    effect?.speed,
    effect?.color,
    effect?.secondaryColor,
    effect?.thickness,
  ]);

  useEffect(() => {
    if (!registerDrawer || !active) return;
    const fn = (t: number) => drawAt.current(t);
    registerDrawer(effectId, fn);
    return () => registerDrawer(effectId, null);
  }, [registerDrawer, effectId, active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute ${className}`}
      style={{
        left: `-${bleed}px`,
        top: `-${bleed}px`,
        width: `${cssW}px`,
        height: `${cssH}px`,
        maxWidth: 'none',
        maxHeight: 'none',
        zIndex: 15,
        ...style,
      }}
    />
  );
}
