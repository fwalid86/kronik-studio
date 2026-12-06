import { useEffect, useRef } from 'react';
import type { AtmosphereType } from '../shared/comicTypes';
import { createAtmosphereParticles, drawAtmosphere } from '../shared/atmosphere';

interface AtmosphereCanvasProps {
  atmosphere: AtmosphereType;
  isPaused: boolean;
}

export function AtmosphereCanvas({ atmosphere, isPaused }: AtmosphereCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(0);
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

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
      });
    };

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
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [atmosphere]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
