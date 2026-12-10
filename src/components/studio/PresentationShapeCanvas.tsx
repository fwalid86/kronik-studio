import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { SceneShapeOverlay } from '../../shared/comicTypes';
import {
  drawPresentationShapeOnCanvas,
  isAnimatedPresentationShape,
} from '../../shared/presentationShapes';

export interface PresentationShapeCanvasProps {
  drawerId: string;
  shape: SceneShapeOverlay;
  widthPx: number;
  heightPx: number;
  timeSec: number;
  sceneDurationSec: number;
  registerDrawer?: (id: string, fn: ((localTimeSec: number) => void) | null) => void;
  style?: CSSProperties;
}

export function PresentationShapeCanvas({
  drawerId,
  shape,
  widthPx,
  heightPx,
  timeSec,
  sceneDurationSec,
  registerDrawer,
  style,
}: PresentationShapeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const w = Math.max(4, widthPx);
  const h = Math.max(4, heightPx);
  const customKey = JSON.stringify(shape.customProps ?? {});

  const latestRef = useRef({
    shape,
    w,
    h,
    sceneDurationSec,
    timeSec,
  });
  latestRef.current = { shape, w, h, sceneDurationSec, timeSec };

  const drawAt = useRef((t: number) => {
    const canvas = canvasRef.current;
    const p = latestRef.current;
    if (!canvas || !(p.w > 2) || !(p.h > 2)) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const pxW = Math.max(4, Math.round(p.w * dpr));
    const pxH = Math.max(4, Math.round(p.h * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, p.w, p.h);
    ctx.save();
    ctx.translate(p.w / 2, p.h / 2);
    drawPresentationShapeOnCanvas(ctx, p.shape, p.w, p.h, t, p.sceneDurationSec);
    ctx.restore();
  });

  useEffect(() => {
    drawAt.current(timeSec);
  }, [
    timeSec,
    w,
    h,
    sceneDurationSec,
    shape.shape,
    shape.fillColor,
    shape.fillOpacity,
    shape.strokeColor,
    shape.strokeOpacity,
    shape.strokeWidth,
    shape.borderRadius,
    shape.padding,
    shape.visibleFromSec,
    customKey,
  ]);

  const animated = isAnimatedPresentationShape(shape);
  useEffect(() => {
    if (!registerDrawer || !animated) return;
    const fn = (t: number) => drawAt.current(t);
    registerDrawer(drawerId, fn);
    return () => registerDrawer(drawerId, null);
  }, [registerDrawer, drawerId, animated]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none block h-full w-full"
      style={style}
    />
  );
}
