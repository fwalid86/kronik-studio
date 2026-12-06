export type AspectRatioMode = '9:16' | '16:9';

export type LayerMotionPreset =
  | 'none'
  | 'ken-zoom-in'
  | 'ken-zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'pan-up'
  | 'float'
  | 'sway';

export type KeyframeEasing = 'linear' | 'easeInOut' | 'easeOut' | 'easeIn' | 'bezier';

export type SceneTransitionMode =
  | 'none'
  | 'dissolve'
  | 'fade-black'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'zoom'
  | 'whip-pan-left'
  | 'whip-pan-right'
  | 'push-left'
  | 'push-right'
  | 'iris'
  | 'camera-pan'
  | 'page-turn';

export interface SceneTransitionConfig {
  mode: SceneTransitionMode;
  durationSec: number;
}

export type AtmosphereType =
  | 'none'
  | 'dust'
  | 'pollen'
  | 'snow'
  | 'embers'
  | 'sunbeams'
  | 'rain';

export interface LayerKeyframe {
  id: string;
  time: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  easing: KeyframeEasing;
  /** Control points for `bezier` easing: [x1, y1, x2, y2]. */
  bezierCp?: [number, number, number, number];
  /** Named entrance/exit animation applied at this keyframe. */
  animation?: 'none' | 'fade-in' | 'fade-out' | 'zoom-in' | 'zoom-out' | 'slide-left' | 'slide-right' | 'bounce';
  /** Optional sound effect triggered when this keyframe is reached. */
  sfxSrc?: string | null;
  sfxVolume?: number;
}

export interface ColorGrading {
  brightness: number; // 0.5..1.5, default 1
  contrast: number; // 0.5..1.5
  saturation: number; // 0..2
  temperature: number; // -1..1 (cool..warm)
  tint: number; // -1..1 (green..magenta)
}

export interface CameraRig {
  panX: number; // -100..100 percent of frame
  panY: number;
  zoom: number; // 0.5..2
  tilt: number; // degrees
}

export type LayerMediaType = 'image' | 'video';

export interface SceneLayer {
  id: string;
  name: string;
  imageSrc: string;
  mediaType?: LayerMediaType;
  visible: boolean;
  layerRole?: 'background' | 'object';
  fitMode: 'cover' | 'contain';
  motionPreset: LayerMotionPreset;
  motionIntensity: number;
  blendMode: 'normal' | 'multiply' | 'screen' | 'overlay';
  /** Efek partikel yang digambar di atas gambar/layer ini. */
  particleEffect?: AtmosphereType;
  keyframes: LayerKeyframe[];
}

export interface TitleConfig {
  enabled: boolean;
  kicker: string;
  kickerFontFamily?: 'serif' | 'sans' | 'mono';
  kickerFontSize?: number;
  text: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  fontSize: number;
  fontFamily: 'serif' | 'sans' | 'mono';
  textAlign: 'left' | 'center' | 'right';
  textColor: string;
  accentColor: string;
  /** Kotak latar di belakang judul. Opasitas 0 = transparan (tanpa kotak). */
  bgColor?: string;
  bgOpacity?: number;
  borderColor?: string;
  /** Ketebalan border dalam px pada kanvas referensi 1080. */
  borderWidth?: number;
  /** Tampilkan border kotak judul. Default mengikuti borderWidth > 0. */
  borderEnabled?: boolean;
  borderOpacity?: number;
  borderRadius?: number;
}

export interface SubtitleConfig {
  enabled: boolean;
  text: string;
  titleTag: string;
  showTitleTag: boolean;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct?: number;
  fontSize: number;
  titleFontSize?: number;
  titleFontFamily?: 'serif' | 'sans' | 'mono';
  wordByWord?: boolean;
  maxWordsPerLine?: number;
  timelineMode?: 'auto' | 'manual';
  cues?: Array<{ id: string; start: number; end: number; text: string }>;
  fontFamily: 'serif' | 'sans' | 'mono';
  textAlign: 'left' | 'center' | 'right';
  textColor: string;
  bgColor: string;
  bgOpacity: number;
  borderColor?: string;
  borderWidth?: number;
  /** Tampilkan border kotak subtitle. Default mengikuti borderWidth > 0. */
  borderEnabled?: boolean;
  borderOpacity?: number;
  borderRadius?: number;
}

export interface SceneAudioWordTiming {
  word: string;
  start: number;
  end: number;
}

export interface SceneAudio {
  src: string | null;
  durationSec: number;
  volume: number;
  sourceType: 'none' | 'tts' | 'uploaded';
  provider?: string;
  voice?: string;
  wordTimings?: SceneAudioWordTiming[];
}

export interface ComicScene {
  id: string;
  title: string;
  yearLocation: string;
  durationSec: number;
  narrationText: string;
  atmosphere: AtmosphereType;
  transition?: SceneTransitionConfig;
  vignetteIntensity: number;
  colorGrading?: ColorGrading;
  camera?: CameraRig;
  cameraSweepX: number;
  cameraSweepY: number;
  /** Optional scene-level sound effect played when the scene starts. */
  sfxSrc?: string | null;
  sfxName?: string | null;
  sfxVolume?: number;
  layers: SceneLayer[];
  /** Judul adegan — elemen terpisah dari subtitle, posisinya independen. */
  titleCard?: TitleConfig;
  subtitle: SubtitleConfig;
  audio: SceneAudio;
}

export interface ProjectAudioSettings {
  narrationMode: 'per-scene-gapless' | 'master-vo';
  autoFitSceneDuration: boolean;
  masterVoSrc: string | null;
  masterVoName: string | null;
  masterVoDurationSec: number;
  masterVoVolume: number;
  bgmSrc: string | null;
  bgmName: string | null;
  bgmVolume: number;
  bgmLoop: boolean;
  bgmFadeInSec: number;
  bgmFadeOutSec: number;
  /** BGM otomatis turun saat narasi berbunyi (sidechain ducking). */
  bgmDucking?: boolean;
  /** Rasio penekanan BGM saat ada narasi (2..20, default 8). */
  duckingRatio?: number;
}

export type TtsProviderId =
  | 'edge-tts'
  | 'gemini-tts'
  | 'openai-tts'
  | 'elevenlabs-tts';

export type AiImageProviderId =
  | 'pollinations-flux'
  | 'gemini-image'
  | 'openai-image';

export interface ComicProject {
  id: string;
  title: string;
  subtitle: string;
  aspectRatio: AspectRatioMode;
  globalSubtitleEnabled?: boolean;
  ttsProvider: TtsProviderId;
  ttsVoice: string;
  aiImageProvider: AiImageProviderId;
  comicStylePrompt: string;
  audioSettings: ProjectAudioSettings;
  scenes: ComicScene[];
  createdAt: string;
  updatedAt: string;
}

export interface ProviderStatus {
  tts: Array<{
    id: TtsProviderId;
    label: string;
    free: boolean;
    configured: boolean;
    keyCount?: number;
    voices: Array<{ id: string; label: string }>;
  }>;
  aiImage: Array<{
    id: AiImageProviderId;
    label: string;
    free: boolean;
    configured: boolean;
    keyCount?: number;
  }>;
  aiWriterConfigured: boolean;
  geminiKeyCount: number;
}
