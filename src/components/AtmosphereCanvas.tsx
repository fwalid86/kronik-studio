import { useEffect, useRef } from 'react';
import type { AtmosphereType } from '../shared/comicTypes';
import {
  createAtmosphereParticles,
  drawAtmosphere,
  normalizeAtmosphereIntensity,
} from '../shared/atmosphere';

interface AtmosphereCanvasProps {
  atmosphere: AtmosphereType;
  intensity?: number;
  timeSec?: number;
  isPaused: boolean;
}

export function AtmosphereCanvas({
  atmosphere,
  intensity = 1,
  timeSec,
  isPaused,
}: AtmosphereCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(typeof timeSec === 'number' ? timeSec : 0);
  const pausedRef = useRef(isPaused);
  const intensityRef = useRef(normalizeAtmosphereIntensity(intensity, 1));
  const paintRef = useRef<(() => void) | null>(null);

  pausedRef.current = isPaused;
  intensityRef.current = normalizeAtmosphereIntensity(intensity, 1);

  useEffect(() => {
    if (typeof timeSec === 'number' && Number.isFinite(timeSec)) {
      if (pausedRef.current || Math.abs(timeRef.current - timeSec) > 0.35) {
        timeRef.current = timeSec;
        if (pausedRef.current) {
          paintRef.current?.();
        }
      }
    }
  }, [timeSec]);

  useEffect(() => {
    paintRef.current?.();
  }, [intensity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Same particles + same draw routine as the video renderer.
    const particles = createAtmosphereParticles(atmosphere);

    const paint = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawAtmosphere(ctx, {
        atmosphere,
        timeSec: timeRef.current,
        width: canvas.width,
        height: canvas.height,
        particles,
        intensity: intensityRef.current,
      });
    };
    paintRef.current = paint;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      paint();
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const deltaSec = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (!pausedRef.current && !prefersReducedMotion) {
        timeRef.current += deltaSec;
        paint();
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      paintRef.current = null;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [atmosphere]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="atmosphere-canvas"
      data-atmosphere={atmosphere}
      data-intensity={normalizeAtmosphereIntensity(intensity, 1)}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
