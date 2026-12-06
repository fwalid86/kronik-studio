import type { SceneTransitionMode, SceneTransitionConfig } from './comicTypes';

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
    label: 'Buka Halaman',
    description: 'Seperti membuka halaman baru dengan geseran halus.',
  },
];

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

export interface TransitionFrame {
  incoming: TransitionFrameStyle;
  outgoing: TransitionFrameStyle;
  veilOpacity: number;
  veilColor: string;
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
      // Iris is rendered as a veil-like effect by using zoom+opacity + a dark veil that shrinks (approximated)
      // For DOM/canvas we approximate with scale+opacity; true circular mask is handled in renderer when possible.
      const inScale = lerp(0.2, 1, e);
      const outScale = lerp(1, 1.1, e);
      return {
        ...base,
        incoming: { ...base.incoming, opacity: e, scale: inScale },
        outgoing: { ...base.outgoing, opacity: 1 - e * 0.8, scale: outScale },
        veilOpacity: 0,
        veilColor: '#020617',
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
      // Seperti membuka halaman baru: geseran halus + sedikit skala.
      return {
        ...base,
        incoming: { ...base.incoming, translateX: lerp(1, 0, e), opacity: e, scale: lerp(0.96, 1, e) },
        outgoing: { ...base.outgoing, translateX: lerp(0, -0.2, e), opacity: 1 - e * 0.6, scale: lerp(1, 1.02, e) },
        veilOpacity: 0,
        veilColor: '#020617',
      };
    }

    default:
      return { ...base, outgoing: { ...base.outgoing, opacity: 0 } };
  }
}
