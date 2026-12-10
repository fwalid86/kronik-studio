import type {
  ObjectTransitionConfig,
  ObjectTransitionMode,
  SceneTransitionConfig,
  SceneTransitionMode,
} from './comicTypes.ts';

export interface SceneTransitionOption {
  id: SceneTransitionMode;
  label: string;
  description: string;
}

export const SCENE_TRANSITION_OPTIONS: SceneTransitionOption[] = [
  { id: 'none', label: 'Tanpa Transisi', description: 'Potong langsung ke adegan berikutnya.' },
  {
    id: 'dissolve',
    label: 'Larut Lembut',
    description: 'Dua adegan saling melebur halus (cross dissolve).',
  },
  {
    id: 'fade-black',
    label: 'Redup ke Hitam',
    description: 'Adegan meredup ke hitam lalu membuka ke adegan berikutnya.',
  },
  {
    id: 'slide-left',
    label: 'Geser ke Kiri',
    description: 'Adegan berikutnya masuk dari kanan, mendorong adegan sebelumnya.',
  },
  {
    id: 'slide-right',
    label: 'Geser ke Kanan',
    description: 'Adegan berikutnya masuk dari kiri.',
  },
  {
    id: 'slide-up',
    label: 'Geser ke Atas',
    description: 'Adegan berikutnya masuk dari bawah ke atas.',
  },
  { id: 'zoom', label: 'Zoom Masuk', description: 'Adegan berikutnya membesar masuk di atas adegan lama.' },
  { id: 'whip-pan-left', label: 'Whip Pan Kiri', description: 'Geser cepat dengan blur arah ke kiri.' },
  { id: 'whip-pan-right', label: 'Whip Pan Kanan', description: 'Geser cepat dengan blur arah ke kanan.' },
  { id: 'push-left', label: 'Dorong Kiri', description: 'Adegan baru mendorong adegan lama keluar.' },
  { id: 'push-right', label: 'Dorong Kanan', description: 'Adegan baru mendorong dari kiri.' },
  { id: 'iris', label: 'Iris', description: 'Membuka lingkaran dari tengah.' },
  {
    id: 'camera-pan',
    label: 'Pan Kamera',
    description: 'Kamera bergeser halus dari satu foto ke foto lain (seperti memindai dinding).',
  },
  {
    id: 'page-turn',
    label: 'Buka Halaman Buku',
    description: 'Efek membalik halaman buku 3D realistis lengkap dengan lipatan kertas & bayangan punggung.',
  },
];

export const BOOK_PAGE_TURN_PRESET: SceneTransitionConfig = {
  mode: 'page-turn',
  durationSec: 0.9,
};

export const DEFAULT_SCENE_TRANSITION: SceneTransitionConfig = {
  mode: 'dissolve',
  durationSec: 0.6,
};

export const MIN_SCENE_TRANSITION_SEC = 0.2;
export const MAX_SCENE_TRANSITION_SEC = 2.5;

export function resolveSceneTransition(
  transition: SceneTransitionConfig | undefined
): SceneTransitionConfig {
  if (!transition) return { ...DEFAULT_SCENE_TRANSITION };
  const mode = transition.mode ?? DEFAULT_SCENE_TRANSITION.mode;
  const durationSec = Number.isFinite(transition.durationSec)
    ? Math.max(MIN_SCENE_TRANSITION_SEC, Math.min(MAX_SCENE_TRANSITION_SEC, transition.durationSec))
    : DEFAULT_SCENE_TRANSITION.durationSec;
  return { mode, durationSec };
}

export interface TransitionFrameStyle {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
}

export interface PageTurnFrameState {
  progress: number;
  /** Derajat buka halaman keluar (0..112 deg) berporos di tepi kiri (punggung buku). */
  flipDeg: number;
  /** Posisi lipatan tepi kanan halaman yang terangkat (100% -> 0%). */
  seamPct: number;
  /** Skala horizontal proyeksi halaman keluar (cos sudut, 1 -> 0). */
  outgoingScaleX: number;
  /** Skala vertikal efek perspektif halaman terangkat di sisi kanan. */
  liftScaleY: number;
  /** Lebar efek lengkung/kilau lipatan (% lebar frame). */
  curlWidthPct: number;
  /** Opasitas bayangan lipatan di punggung buku. */
  spineShadowOpacity: number;
  /** Opasitas bayangan yang jatuh ke halaman baru di belakangnya. */
  castShadowOpacity: number;
  /** Opasitas kilau cahaya di puncak lengkungan kertas. */
  pageHighlightOpacity: number;
}

export interface TransitionFrame {
  incoming: TransitionFrameStyle;
  outgoing: TransitionFrameStyle;
  veilOpacity: number;
  veilColor: string;
  /** Radius 0..1 untuk transisi iris melingkar (undefined bila bukan iris). */
  irisRadiusRatio?: number;
  /** Detail geometri 3D buka halaman buku (aktif saat mode === 'page-turn'). */
  pageTurn?: PageTurnFrameState;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

export function computeTransitionFrame(mode: SceneTransitionMode, progress: number): TransitionFrame {
  const p = clamp01(progress);
  const e = easeInOut(p);

  const base: TransitionFrame = {
    incoming: { opacity: 1, translateX: 0, translateY: 0, scale: 1 },
    outgoing: { opacity: 1, translateX: 0, translateY: 0, scale: 1 },
    veilOpacity: 0,
    veilColor: '#020617',
  };

  switch (mode) {
    case 'none':
      return { ...base, outgoing: { ...base.outgoing, opacity: 0 } };

    case 'dissolve':
      return { ...base, incoming: { ...base.incoming, opacity: e }, outgoing: { ...base.outgoing, opacity: 1 - e } };

    case 'fade-black': {
      // 0..0.5: old fades to black, 0.5..1: new fades in from black
      const outOpacity = p < 0.5 ? 1 - easeInOut(p / 0.5) : 0;
      const inOpacity = p < 0.5 ? 0 : easeInOut((p - 0.5) / 0.5);
      const veil = p < 0.5 ? easeInOut(p / 0.5) : 1 - easeInOut((p - 0.5) / 0.5);
      return {
        incoming: { ...base.incoming, opacity: inOpacity },
        outgoing: { ...base.outgoing, opacity: outOpacity },
        veilOpacity: veil,
        veilColor: '#020617',
      };
    }

    case 'slide-left':
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(1, 0, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, -0.35, e), opacity: lerp(1, 0.35, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'slide-right':
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(-1, 0, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, 0.35, e), opacity: lerp(1, 0.35, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'slide-up':
      return {
        ...base,
        incoming: { ...base.incoming, translateY: lerp(1, 0, e) },
        outgoing: { ...base.outgoing, translateY: lerp(0, -0.25, e), opacity: lerp(1, 0.35, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'zoom':
      return {
        ...base,
        incoming: { ...base.incoming, opacity: e, scale: lerp(0.86, 1, e) },
        outgoing: { ...base.outgoing, opacity: 1 - e * 0.75, scale: lerp(1, 1.08, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'whip-pan-left':
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(1.1, 0, e), opacity: lerp(0.6, 1, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, -1.1, e), opacity: lerp(1, 0.3, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'whip-pan-right':
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(-1.1, 0, e), opacity: lerp(0.6, 1, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, 1.1, e), opacity: lerp(1, 0.3, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'push-left':
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(1, 0, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, -1, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'push-right':
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(-1, 0, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, 1, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };

    case 'iris': {
      // Iris membuka lingkaran dari tengah (ditambah sedikit skala agar terasa hidup).
      const inScale = lerp(0.92, 1, e);
      const outScale = lerp(1, 1.06, e);
      return {
        ...base,
        incoming: { ...base.incoming, opacity: clamp01(e * 1.4), scale: inScale },
        outgoing: { ...base.outgoing, opacity: 1 - e * 0.5, scale: outScale },
        veilOpacity: 0,
        veilColor: '#020617',
        irisRadiusRatio: e,
      };
    }

    case 'camera-pan': {
      // Kamera bergeser halus: adegan lama bergeser ke kiri, adegan baru mengikuti dari kanan,
      // dengan sedikit zoom/parallax agar terasa seperti memindai dinding foto.
      const outX = lerp(0, -0.85, e);
      const inX = lerp(0.85, 0, e);
      const outScale = lerp(1, 1.06, e);
      const inScale = lerp(1.06, 1, e);
      return {
        ...base,
        incoming: { ...base.incoming, translateX: inX, opacity: lerp(0.55, 1, e), scale: inScale },
        outgoing: { ...base.outgoing, translateX: outX, opacity: lerp(1, 0.45, e), scale: outScale },
        veilOpacity: 0,
        veilColor: '#020617',
      };
    }

    case 'page-turn': {
      // Efek ganti halaman buku: halaman keluar terangkat & berputar ke kiri pada punggung x=0,
      // menyingkap halaman berikutnya di bawahnya lengkap dengan kilau lengkungan & bayangan jatuh.
      const turnEase = 1 - Math.pow(1 - p, 2.4);
      const halfArc = Math.sin(p * Math.PI);
      const flipDeg = lerp(0, 108, turnEase);
      const rad = (Math.min(89.5, flipDeg) * Math.PI) / 180;
      const cosProj = flipDeg >= 90 ? 0 : Math.max(0, Math.cos(rad));
      const seamPct = clamp01(cosProj) * 100;
      const outgoingOpacity = p < 0.72 ? 1 : clamp01(1 - (p - 0.72) / 0.24);
      const inBrightnessScale = lerp(0.985, 1, turnEase);
      return {
        ...base,
        incoming: { ...base.incoming, translateX: 0, translateY: 0, opacity: 1, scale: inBrightnessScale },
        outgoing: {
          ...base.outgoing,
          translateX: 0,
          translateY: 0,
          opacity: outgoingOpacity,
          scale: 1,
        },
        veilOpacity: 0,
        veilColor: '#020617',
        pageTurn: {
          progress: p,
          flipDeg,
          seamPct,
          outgoingScaleX: cosProj,
          liftScaleY: 1 + halfArc * 0.035,
          curlWidthPct: 4.5 + halfArc * 7.5,
          spineShadowOpacity: 0.18 + halfArc * 0.34,
          castShadowOpacity: p < 0.92 ? 0.16 + halfArc * 0.56 : lerp(0.16, 0, (p - 0.92) / 0.08),
          pageHighlightOpacity: halfArc * 0.42,
        },
      };
    }

    default:
      return { ...base, outgoing: { ...base.outgoing, opacity: 0 } };
  }
}

export interface ObjectTransitionOption {
  id: ObjectTransitionMode;
  label: string;
}

export const OBJECT_TRANSITION_OPTIONS: ObjectTransitionOption[] = [
  { id: 'none', label: 'Tanpa Transisi' },
  { id: 'fade', label: 'Fade (Opasitas)' },
  { id: 'slide-left', label: 'Geser Kiri' },
  { id: 'slide-right', label: 'Geser Kanan' },
  { id: 'slide-up', label: 'Geser Atas' },
  { id: 'slide-down', label: 'Geser Bawah' },
  { id: 'zoom-in', label: 'Zoom Masuk' },
  { id: 'zoom-out', label: 'Zoom Keluar' },
  { id: 'wipe-left', label: 'Sapu Kiri (Wipe)' },
  { id: 'wipe-right', label: 'Sapu Kanan (Wipe)' },
];

export const DEFAULT_OBJECT_TRANSITION: ObjectTransitionConfig = {
  mode: 'none',
  durationSec: 0.4,
};

export const MIN_OBJECT_TRANSITION_SEC = 0.1;
export const MAX_OBJECT_TRANSITION_SEC = 3.0;

const VALID_OBJECT_MODES = new Set<ObjectTransitionMode>(
  OBJECT_TRANSITION_OPTIONS.map((o) => o.id)
);

export function resolveObjectTransition(
  transition: ObjectTransitionConfig | undefined | null
): ObjectTransitionConfig {
  if (!transition || typeof transition !== 'object') {
    return { ...DEFAULT_OBJECT_TRANSITION };
  }
  const mode = VALID_OBJECT_MODES.has(transition.mode)
    ? transition.mode
    : DEFAULT_OBJECT_TRANSITION.mode;
  const durationSec = Number.isFinite(transition.durationSec)
    ? Math.max(MIN_OBJECT_TRANSITION_SEC, Math.min(MAX_OBJECT_TRANSITION_SEC, transition.durationSec))
    : DEFAULT_OBJECT_TRANSITION.durationSec;
  return { mode, durationSec };
}

export interface EvaluatedObjectTransition {
  opacity: number;
  offsetXPct: number;
  offsetYPct: number;
  scale: number;
  /** Inset clip dalam persen [top, right, bottom, left] untuk efek wipe, atau null. */
  clipInset: [number, number, number, number] | null;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInCubic = (t: number) => {
  const c = clamp01(t);
  return c * c * c;
};

export function getEffectiveObjectTransitionDurations(params: {
  visibleFromSec?: number;
  visibleToSec?: number | null;
  sceneDurationSec: number;
  transitionIn?: ObjectTransitionConfig;
  transitionOut?: ObjectTransitionConfig;
}): { inDur: number; outDur: number; startSec: number; endSec: number; spanSec: number } {
  const startSec =
    typeof params.visibleFromSec === 'number' && Number.isFinite(params.visibleFromSec)
      ? Math.max(0, params.visibleFromSec)
      : 0;
  const rawEnd =
    typeof params.visibleToSec === 'number' && Number.isFinite(params.visibleToSec)
      ? params.visibleToSec
      : params.sceneDurationSec;
  const endSec = Math.max(startSec, rawEnd);
  const spanSec = Math.max(0, endSec - startSec);
  const inCfg = resolveObjectTransition(params.transitionIn);
  const outCfg = resolveObjectTransition(params.transitionOut);

  let inDur = inCfg.mode !== 'none' && spanSec > 0 ? Math.min(inCfg.durationSec, spanSec) : 0;
  let outDur = outCfg.mode !== 'none' && spanSec > 0 ? Math.min(outCfg.durationSec, spanSec) : 0;
  if (inDur + outDur > spanSec && inDur + outDur > 0) {
    const k = spanSec / (inDur + outDur);
    inDur *= k;
    outDur *= k;
  }
  return { inDur, outDur, startSec, endSec, spanSec };
}

export function evaluateObjectTransitionAtTime(params: {
  timeSec: number;
  visibleFromSec?: number;
  visibleToSec?: number | null;
  sceneDurationSec: number;
  transitionIn?: ObjectTransitionConfig;
  transitionOut?: ObjectTransitionConfig;
}): EvaluatedObjectTransition {
  const { timeSec, transitionIn, transitionOut } = params;
  const inCfg = resolveObjectTransition(transitionIn);
  const outCfg = resolveObjectTransition(transitionOut);

  if (inCfg.mode === 'none' && outCfg.mode === 'none') {
    return { opacity: 1, offsetXPct: 0, offsetYPct: 0, scale: 1, clipInset: null };
  }

  const { inDur, outDur, startSec, endSec, spanSec } =
    getEffectiveObjectTransitionDurations(params);
  if (spanSec <= 0.001) {
    return { opacity: 1, offsetXPct: 0, offsetYPct: 0, scale: 1, clipInset: null };
  }

  let opacity = 1;
  let offsetXPct = 0;
  let offsetYPct = 0;
  let scale = 1;
  let clipTop = 0;
  let clipRight = 0;
  let clipBottom = 0;
  let clipLeft = 0;
  let hasClip = false;

  const SLIDE_DIST_PCT = 18;

  if (inDur > 0.001 && timeSec < startSec + inDur) {
    const p = clamp01((timeSec - startSec) / inDur);
    const e = easeOutCubic(p);
    switch (inCfg.mode) {
      case 'fade':
        opacity *= e;
        break;
      case 'slide-left':
        offsetXPct += (1 - e) * SLIDE_DIST_PCT;
        opacity *= lerp(0.15, 1, e);
        break;
      case 'slide-right':
        offsetXPct += (1 - e) * -SLIDE_DIST_PCT;
        opacity *= lerp(0.15, 1, e);
        break;
      case 'slide-up':
        offsetYPct += (1 - e) * SLIDE_DIST_PCT;
        opacity *= lerp(0.15, 1, e);
        break;
      case 'slide-down':
        offsetYPct += (1 - e) * -SLIDE_DIST_PCT;
        opacity *= lerp(0.15, 1, e);
        break;
      case 'zoom-in':
        scale *= lerp(0.72, 1, e);
        opacity *= e;
        break;
      case 'zoom-out':
        scale *= lerp(1.28, 1, e);
        opacity *= e;
        break;
      case 'wipe-left':
        hasClip = true;
        clipLeft = Math.max(clipLeft, (1 - e) * 100);
        break;
      case 'wipe-right':
        hasClip = true;
        clipRight = Math.max(clipRight, (1 - e) * 100);
        break;
      default:
        break;
    }
  }

  if (outDur > 0.001 && timeSec > endSec - outDur) {
    const p = clamp01((timeSec - (endSec - outDur)) / outDur);
    const e = easeInCubic(p);
    switch (outCfg.mode) {
      case 'fade':
        opacity *= 1 - e;
        break;
      case 'slide-left':
        offsetXPct += -SLIDE_DIST_PCT * e;
        opacity *= lerp(1, 0, e);
        break;
      case 'slide-right':
        offsetXPct += SLIDE_DIST_PCT * e;
        opacity *= lerp(1, 0, e);
        break;
      case 'slide-up':
        offsetYPct += -SLIDE_DIST_PCT * e;
        opacity *= lerp(1, 0, e);
        break;
      case 'slide-down':
        offsetYPct += SLIDE_DIST_PCT * e;
        opacity *= lerp(1, 0, e);
        break;
      case 'zoom-in':
        scale *= lerp(1, 1.28, e);
        opacity *= 1 - e;
        break;
      case 'zoom-out':
        scale *= lerp(1, 0.72, e);
        opacity *= 1 - e;
        break;
      case 'wipe-left':
        hasClip = true;
        clipRight = Math.max(clipRight, e * 100);
        break;
      case 'wipe-right':
        hasClip = true;
        clipLeft = Math.max(clipLeft, e * 100);
        break;
      default:
        break;
    }
  }

  return {
    opacity: clamp01(opacity),
    offsetXPct,
    offsetYPct,
    scale: Math.max(0, scale),
    clipInset: hasClip ? [clipTop, clipRight, clipBottom, clipLeft] : null,
  };
}
