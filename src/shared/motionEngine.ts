import type {
  CameraRig,
  ComicScene,
  KeyframeEasing,
  LayerKeyframe,
  SceneLayer,
} from './comicTypes.ts';

export interface EvaluatedLayerTransform {
  xPct: number;
  yPct: number;
  scale: number;
  /** Rasio tambahan per sumbu (1 = normal). */
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  opacity: number;
}

function cubicBezierY(y1: number, y2: number, t: number): number {
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  return ((ay * t + by) * t + cy) * t;
}

function bezierEase(t: number, cp: [number, number, number, number]): number {
  const [x1, y1, x2, y2] = cp;
  // Solve for param s where bezierX(s) = t, then return bezierY(s).
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  let s = t;
  for (let i = 0; i < 6; i++) {
    const x = ((ax * s + bx) * s + cx) * s;
    const d = (3 * ax * s + 2 * bx) * s + cx;
    if (Math.abs(d) < 1e-6) break;
    s -= (x - t) / d;
    s = Math.max(0, Math.min(1, s));
  }
  return cubicBezierY(y1, y2, s);
}

export function applyEasing(
  t: number,
  easing: KeyframeEasing,
  bezierCp?: [number, number, number, number]
): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'easeIn':
      return clamped * clamped;
    case 'easeOut':
      return 1 - (1 - clamped) * (1 - clamped);
    case 'easeInOut':
      return clamped < 0.5
        ? 2 * clamped * clamped
        : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
    case 'bezier':
      return bezierEase(clamped, bezierCp ?? [0.42, 0, 0.58, 1]);
    default:
      return clamped;
  }
}

export function evaluateKeyframesAtTime(
  keyframes: LayerKeyframe[],
  timeSec: number
): EvaluatedLayerTransform {
  if (!keyframes || keyframes.length === 0) {
    return { xPct: 50, yPct: 50, scale: 1, scaleX: 1, scaleY: 1, rotationDeg: 0, opacity: 1 };
  }

  const sorted = [...keyframes].sort((a, b) => a.time - b.time);

  if (timeSec <= sorted[0].time) {
    const k = sorted[0];
    return {
      xPct: k.x,
      yPct: k.y,
      scale: k.scale,
      scaleX: k.scaleX ?? 1,
      scaleY: k.scaleY ?? 1,
      rotationDeg: k.rotation,
      opacity: k.opacity,
    };
  }

  const last = sorted[sorted.length - 1];
  if (timeSec >= last.time) {
    return {
      xPct: last.x,
      yPct: last.y,
      scale: last.scale,
      scaleX: last.scaleX ?? 1,
      scaleY: last.scaleY ?? 1,
      rotationDeg: last.rotation,
      opacity: last.opacity,
    };
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (timeSec >= a.time && timeSec <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const rawT = (timeSec - a.time) / span;
      const e = applyEasing(rawT, b.easing, b.bezierCp);
      return {
        xPct: a.x + (b.x - a.x) * e,
        yPct: a.y + (b.y - a.y) * e,
        scale: a.scale + (b.scale - a.scale) * e,
        scaleX: (a.scaleX ?? 1) + ((b.scaleX ?? 1) - (a.scaleX ?? 1)) * e,
        scaleY: (a.scaleY ?? 1) + ((b.scaleY ?? 1) - (a.scaleY ?? 1)) * e,
        rotationDeg: a.rotation + (b.rotation - a.rotation) * e,
        opacity: a.opacity + (b.opacity - a.opacity) * e,
      };
    }
  }

  return { xPct: 50, yPct: 50, scale: 1, scaleX: 1, scaleY: 1, rotationDeg: 0, opacity: 1 };
}

export function evaluateCameraAtTime(
  scene: ComicScene,
  timeSec: number
): CameraRig {
  const base: CameraRig = scene.camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
  const kfs = scene.cameraKeyframes;
  if (!kfs || kfs.length === 0) {
    return base;
  }

  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  if (timeSec <= sorted[0].time) {
    const k = sorted[0];
    return { panX: k.panX, panY: k.panY, zoom: k.zoom, tilt: k.tilt };
  }

  const last = sorted[sorted.length - 1];
  if (timeSec >= last.time) {
    return { panX: last.panX, panY: last.panY, zoom: last.zoom, tilt: last.tilt };
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (timeSec >= a.time && timeSec <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const rawT = (timeSec - a.time) / span;
      const e = applyEasing(rawT, b.easing, b.bezierCp);
      return {
        panX: a.panX + (b.panX - a.panX) * e,
        panY: a.panY + (b.panY - a.panY) * e,
        zoom: a.zoom + (b.zoom - a.zoom) * e,
        tilt: a.tilt + (b.tilt - a.tilt) * e,
      };
    }
  }

  return base;
}

export function evaluateLayerAtTime(
  layer: SceneLayer,
  scene: ComicScene,
  timeSec: number,
  sceneDurationSec?: number
): EvaluatedLayerTransform {
  const kf = evaluateKeyframesAtTime(layer.keyframes, timeSec);

  // Determine the active keyframe animation (if any) and progress within its segment.
  let segT = 0;
  let activeAnim: string = 'none';
  const sortedKfs = [...(layer.keyframes || [])].sort((a, b) => a.time - b.time);
  if (sortedKfs.length > 0) {
    if (timeSec <= sortedKfs[0].time) {
      segT = 0;
      activeAnim = sortedKfs[0].animation ?? 'none';
    } else if (timeSec >= sortedKfs[sortedKfs.length - 1].time) {
      segT = 1;
      activeAnim = sortedKfs[sortedKfs.length - 1].animation ?? 'none';
    } else {
      for (let i = 0; i < sortedKfs.length - 1; i++) {
        const a = sortedKfs[i];
        const b = sortedKfs[i + 1];
        if (timeSec >= a.time && timeSec <= b.time) {
          const span = Math.max(0.0001, b.time - a.time);
          segT = (timeSec - a.time) / span;
          activeAnim = b.animation ?? a.animation ?? 'none';
          break;
        }
      }
    }
  }

  // Durasi efektif adegan (auto-fit audio) bisa lebih panjang dari durationSec;
  // pakai itu agar gerakan preset tidak berhenti sebelum adegan selesai.
  const duration = Math.max(0.5, sceneDurationSec ?? scene.durationSec);
  const progress = Math.max(0, Math.min(1, timeSec / duration));
  // Campuran setengah linear + setengah kosinus: kecepatan di awal/akhir adegan
  // tidak turun sampai nol, jadi gerakan Ken Burns terasa mengalir, bukan
  // "diam lalu bergerak" yang terlihat kaku/terputus.
  const smooth = 0.5 * progress + 0.25 * (1 - Math.cos(Math.PI * progress));
  // Preset gerak per-layer lebih spesifik: kalau layer punya preset sendiri,
  // pakai itu. Khusus layer background, fallback ke preset kamera adegan;
  // layer objek melayang ('object' / 'contain') tidak ikut mewarisi gerak kamera
  // agar keyframe dan bentuk bingkai tetap sinkron.
  const layerPreset = (layer as any).motionPreset;
  const isFloatingObj =
    layer.layerRole === 'object' ||
    (layer.layerRole === undefined && layer.fitMode === 'contain');
  const rawPreset =
    layerPreset && layerPreset !== 'none'
      ? String(layerPreset)
      : isFloatingObj
        ? 'none'
        : String(scene.cameraMotionPreset ?? 'none');
  // Alias nama preset lama agar proyek lama tetap bergerak.
  const scenePreset = (() => {
    switch (rawPreset) {
      case 'slow-zoom-in':
      case 'zoom-in':
        return 'ken-zoom-in';
      case 'slow-zoom-out':
      case 'zoom-out':
        return 'ken-zoom-out';
      case 'slow-pan-left':
        return 'pan-left';
      case 'slow-pan-right':
        return 'pan-right';
      case 'slow-pan-up':
        return 'pan-up';
      default:
        return rawPreset;
    }
  })();
  const intensity =
    layerPreset && layerPreset !== 'none'
      ? ((layer as any).motionIntensity ?? 1)
      : (scene.cameraMotionIntensity ?? (layer as any).motionIntensity ?? 1);

  let dxPct = 0;
  let dyPct = 0;
  let dScale = 1;
  let dRot = 0;

  switch (scenePreset) {
    case 'ken-zoom-in':
      dScale = 1 + 0.18 * intensity * smooth;
      dxPct = -2.2 * intensity * smooth;
      dyPct = -2.2 * intensity * smooth;
      break;
    case 'ken-zoom-out':
      dScale = 1.18 * intensity - 0.16 * intensity * smooth;
      dxPct = 1.2 * intensity * smooth;
      dyPct = 1.2 * intensity * smooth;
      break;
    case 'pan-left':
      dScale = 1.1;
      dxPct = (4 - 8 * smooth) * intensity;
      break;
    case 'pan-right':
      dScale = 1.1;
      dxPct = (-4 + 8 * smooth) * intensity;
      break;
    case 'pan-up':
      dScale = 1.1;
      dyPct = (4 - 8 * smooth) * intensity;
      break;
    case 'float':
      dyPct = Math.sin(progress * Math.PI * 2) * 3.2 * intensity;
      dxPct = Math.cos(progress * Math.PI * 2) * 1.6 * intensity;
      break;
    case 'sway':
      dRot = Math.sin(progress * Math.PI * 2) * 3.2 * intensity;
      dxPct = Math.sin(progress * Math.PI * 2) * 2.4 * intensity;
      break;
    case 'none':
    default:
      break;
  }

  const sweepProgress = progress - 0.5; // -0.5 -> +0.5
  const cameraDx = 0;
  const cameraDy = 0;


  let animX = 0;
  let animY = 0;
  let animScale = 1;
  let animOpacity = 1;
  const p = Math.max(0, Math.min(1, segT));
  switch (activeAnim) {
    case 'fade-in':
      animOpacity = p;
      break;
    case 'fade-out':
      animOpacity = 1 - p;
      break;
    case 'zoom-in':
      animScale = 0.85 + 0.15 * p;
      animOpacity = 0.2 + 0.8 * p;
      break;
    case 'zoom-out':
      animScale = 1.15 - 0.15 * p;
      animOpacity = 0.2 + 0.8 * p;
      break;
    case 'slide-left':
      animX = (1 - p) * 12;
      break;
    case 'slide-right':
      animX = (p - 1) * 12;
      break;
    case 'bounce': {
      const b = Math.sin(p * Math.PI);
      animY = -4 * b;
      animScale = 1 + 0.04 * b;
      break;
    }
    default:
      break;
  }

  return {
    xPct: kf.xPct + dxPct + cameraDx + animX,
    yPct: kf.yPct + dyPct + cameraDy + animY,
    scale: Math.max(0, kf.scale * dScale * animScale),
    scaleX: kf.scaleX,
    scaleY: kf.scaleY,
    rotationDeg: kf.rotationDeg + dRot,
    opacity: Math.max(0, Math.min(1, kf.opacity * animOpacity)),
  };
}

export function getEffectiveSceneDuration(
  scene: ComicScene,
  autoFitToAudio: boolean
): number {
  const base = Math.max(1.5, scene.durationSec || 6);
  if (autoFitToAudio && scene.audio?.src && scene.audio.durationSec > 0) {
    return Math.max(base, Math.ceil((scene.audio.durationSec + 0.45) * 10) / 10);
  }
  return base;
}
