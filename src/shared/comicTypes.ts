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

export type ObjectTransitionMode =
  | 'none'
  | 'fade'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'wipe-left'
  | 'wipe-right';

export interface ObjectTransitionConfig {
  mode: ObjectTransitionMode;
  durationSec: number;
}

export type AtmosphereType =
  | 'none'
  | 'dust'
  | 'pollen'
  | 'snow'
  | 'embers'
  | 'sunbeams'
  | 'rain'
  | 'sakura'
  | 'autumn-leaves'
  | 'fireflies'
  | 'starfield'
  | 'confetti'
  | 'bokeh'
  | 'ash'
  | 'bubbles'
  | 'neon-sparks'
  | 'matrix'
  | 'lightning-storm'
  | 'mist'
  | 'blood-spores';

export interface LayerKeyframe {
  id: string;
  time: number;
  x: number;
  y: number;
  scale: number;
  /** Rasio skala per sumbu (default 1). Dipakai handle tepi untuk ubah satu sisi. */
  scaleX?: number;
  scaleY?: number;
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

export interface CameraKeyframe extends CameraRig {
  id: string;
  time: number;
  easing: KeyframeEasing;
  bezierCp?: [number, number, number, number];
}

export interface ObjectShadowConfig {
  enabled: boolean;
  /** Warna bayangan dalam format hex, mis. '#020617'. */
  color: string;
  /** Opasitas bayangan 0..1. */
  opacity: number;
  /** Radius blur dalam px pada referensi sisi pendek 1080 (0..80). */
  blur: number;
  /** Pergeseran horizontal dalam px pada referensi 1080 (-60..60). */
  offsetX: number;
  /** Pergeseran vertikal dalam px pada referensi 1080 (-60..60). */
  offsetY: number;
}

export type ObjectBorderStyle = 'solid' | 'dashed' | 'dotted' | 'double';

export type ObjectFrameEffectPreset =
  | 'none'
  | 'fire'
  | 'glow'
  | 'wave'
  | 'neon-pulse'
  | 'electric'
  | 'prism'
  | 'frost'
  | 'glitch'
  | 'marching-ants'
  | 'radar'
  | 'gold-sparkle'
  | 'aurora';

export interface ObjectFrameEffectConfig {
  preset: ObjectFrameEffectPreset;
  /** Intensitas efek 0.2..2.0 (default 1). */
  intensity?: number;
  /** Kecepatan animasi 0.2..3.0 (default 1). */
  speed?: number;
  /** Warna utama dalam format hex. */
  color?: string;
  /** Warna sekunder dalam format hex. */
  secondaryColor?: string;
  /** Ketebalan efek dalam px pada referensi 1080 (default 8). */
  thickness?: number;
}

export type LayerMediaType = 'image' | 'video';

export interface SceneLayer {
  id: string;
  name: string;
  imageSrc: string;
  /** Grup objek adegan tempat layer ini bergabung (opsional). */
  groupId?: string | null;
  /** ID pecahan subtitle yang menjadi jangkar waktu tampil objek ini (opsional). */
  cueId?: string | null;
  /** ID shot yang menjadi jangkar waktu tampil objek ini (opsional). */
  shotId?: string | null;
  mediaType?: LayerMediaType;
  visible: boolean;
  /** Waktu tampil (detik) dalam adegan. Default 0. */
  visibleFromSec?: number;
  /** Waktu akhir tampil (detik). null/undefined = sampai akhir adegan. */
  visibleToSec?: number | null;
  /** Transisi masuk saat objek mulai tampil (visibleFromSec). */
  transitionIn?: ObjectTransitionConfig;
  /** Transisi keluar sebelum objek selesai tampil (visibleToSec / akhir adegan). */
  transitionOut?: ObjectTransitionConfig;
  layerRole?: 'background' | 'object';
  fitMode: 'cover' | 'contain';
  motionPreset: LayerMotionPreset;
  motionIntensity: number;
  blendMode: 'normal' | 'multiply' | 'screen' | 'overlay';
  /** Pengaturan bayangan (drop shadow) objek. */
  shadow?: ObjectShadowConfig;
  /** Pengaturan border & padding bingkai objek (px @1080). */
  borderEnabled?: boolean;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: ObjectBorderStyle;
  borderOpacity?: number;
  borderRadius?: number;
  padding?: number;
  paddingBgColor?: string;
  paddingBgOpacity?: number;
  /** Efek frame animasi di sekeliling objek (terbakar, bercahaya, bergelombang, dll). */
  frameEffect?: ObjectFrameEffectConfig;
  /** Indeks cue/frasa konteks (jika ditempatkan otomatis oleh AI). */
  cueIndex?: number;
  endCueIndex?: number;
  anchorPhrase?: string;
  /** Deskripsi visual, kata kunci pencarian foto nyata, dan jenis visual khusus layer ini. */
  visualDescription?: string;
  searchKeywords?: string;
  visualType?: string;
  keyframes: LayerKeyframe[];
}

export interface TitleConfig {
  enabled: boolean;
  /** Nama objek teks (opsional). */
  name?: string;
  /** Keyframe animasi posisi/skala/rotasi/opasitas (opsional). */
  keyframes?: LayerKeyframe[];
  /** Waktu tampil (detik) dalam adegan. Default 0. */
  visibleFromSec?: number;
  /** ID pecahan subtitle yang menjadi jangkar waktu tampil teks ini (opsional). */
  cueId?: string | null;
  /** Waktu akhir tampil (detik). null/undefined = sampai akhir adegan. */
  visibleToSec?: number | null;
  /** Transisi masuk & keluar saat teks mulai/selesai tampil. */
  transitionIn?: ObjectTransitionConfig;
  transitionOut?: ObjectTransitionConfig;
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
  /** Format teks dasar. */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** Kotak latar di belakang judul. Opasitas 0 = transparan (tanpa kotak). */
  bgColor?: string;
  bgOpacity?: number;
  borderColor?: string;
  /** Ketebalan border dalam px pada kanvas referensi 1080. */
  borderWidth?: number;
  /** Tampilkan border kotak judul. Default mengikuti borderWidth > 0. */
  borderEnabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  borderOpacity?: number;
  borderRadius?: number;
  /** Padding internal kotak teks (px @1080). */
  padding?: number;
  /** Tinggi minimum kotak (% tinggi panggung) untuk menyamakan tinggi antar kotak sejajar. */
  minHeightPct?: number;
  /** Konteks penempatan cue AI. */
  cueIndex?: number;
  endCueIndex?: number;
  anchorPhrase?: string;
  /** Pengaturan bayangan (drop shadow) objek teks. */
  shadow?: ObjectShadowConfig;
  /** Efek frame animasi di sekeliling kotak teks. */
  frameEffect?: ObjectFrameEffectConfig;
}

export interface SceneTextOverlay extends TitleConfig {
  id: string;
  /** Grup objek adegan tempat teks ini bergabung (opsional). */
  groupId?: string | null;
  /** ID shot yang menjadi jangkar waktu tampil teks ini (opsional). */
  shotId?: string | null;
}

/** Grup objek untuk merapikan layer, teks, dan bentuk di treeview. */
export interface SceneGroup {
  id: string;
  name: string;
  collapsed?: boolean;
  /** ID pecahan subtitle yang menjadi jangkar waktu grup template ini (opsional). */
  cueId?: string | null;
}

/** Patokan waktu di dalam satu adegan (penanda momentum/shot atau potongan subtitle). */
export interface SceneMarker {
  id: string;
  timeSec: number;
  label: string;
  /** Warna garis patokan dalam format hex. */
  color: string;
  /** Jenis patokan: 'shot' (default) atau 'subtitle'. */
  kind?: 'shot' | 'subtitle';
}

/** Rencana shot dari naskah produksi, disimpan agar deskripsi visual tidak hilang. */
export interface SceneShotPlan {
  id: string;
  /** Nomor shot dari naskah, mis. "03". */
  label: string;
  /** Waktu lokal adegan (detik). */
  startSec: number;
  endSec: number;
  narration: string;
  visualDescription: string;
  /** Kata kunci ringkas khusus pencarian foto nyata/arsip (2-4 kata). */
  searchKeywords?: string;
  visualType?: string;
  cameraMovement?: string;
  transitionOut?: string;
  /** ID objek gambar placeholder milik shot ini (dibuat sekali, tidak dibuat ulang bila dihapus). */
  placeholderLayerId?: string;
  /** Daftar ID pecahan subtitle/narasi yang tercakup dalam shot ini (1 shot bisa >= 1 pecahan). */
  cueIds?: string[];
  /** Rentang indeks cue yang dicakup shot ini. */
  startCueIndex?: number;
  endCueIndex?: number;
}

export type PresentationShapePresetKind =
  | 'counter'
  | 'kpi-card'
  | 'progress-bar'
  | 'radial-gauge'
  | 'stat-pill'
  | 'bar-chart'
  | 'hbar-chart'
  | 'line-chart'
  | 'area-chart'
  | 'pie-chart'
  | 'donut-chart'
  | 'funnel-chart'
  | 'pyramid-chart'
  | 'comparison-bars'
  | 'timeline-steps'
  | 'venn-diagram'
  | 'comparison-table'
  | 'checklist-card'
  | 'speech-bubble'
  | 'quote-card'
  | 'badge-ribbon'
  | 'arrow'
  | 'double-arrow'
  | 'curved-arrow'
  | 'star'
  | 'hexagon'
  | 'diamond'
  | 'spotlight-box'
  | 'divider';

export type SceneShapeKind =
  | 'rectangle'
  | 'ellipse'
  | 'triangle'
  | 'line'
  | PresentationShapePresetKind;

export type SceneShapePurpose =
  | 'photo_frame'
  | 'text_backdrop'
  | 'timeline_divider'
  | 'focus_callout';

/** Bentuk dekoratif & aset presentasi (kotak, elips, grafik, counter, diagram, dll) di atas layer adegan. */
export interface SceneShapeOverlay {
  id: string;
  name?: string;
  /** Tujuan fungsional bentuk agar AI tidak membuat shape dekoratif acak tanpa fungsi. */
  purpose?: SceneShapePurpose;
  /** Grup objek adegan tempat bentuk ini bergabung (opsional). */
  groupId?: string | null;
  shape: SceneShapeKind;
  /** Properti kustom khusus aset/preset presentasi (counter, chart data, gauge, dll). */
  customProps?: Record<string, any>;
  /** Pusat objek dalam persen frame. */
  xPct: number;
  yPct: number;
  /** Ukuran kotak dalam persen frame. */
  widthPct: number;
  heightPct: number;
  rotationDeg: number;
  /** Skala tampilan bentuk (1 = ukuran asli). Default 1. */
  scale?: number;
  fillColor: string;
  /** 0..1 */
  fillOpacity: number;
  strokeColor: string;
  /** Ketebalan garis dalam px layar (0 = tanpa garis). */
  strokeWidth: number;
  /** Gaya garis border/outline shape. */
  strokeStyle?: ObjectBorderStyle;
  /** 0..1 */
  strokeOpacity: number;
  /** Padding inset di dalam bentuk (px @1080). */
  padding?: number;
  /** Sudut membulat kotak (px), hanya untuk bentuk persegi panjang & kartu. */
  borderRadius: number;
  /** Keyframe animasi bentuk (posisi, skala, rotasi, opasitas). */
  keyframes?: LayerKeyframe[];
  visibleFromSec?: number;
  visibleToSec?: number | null;
  /** ID pecahan subtitle yang menjadi jangkar waktu tampil bentuk ini (opsional). */
  cueId?: string | null;
  /** ID shot yang menjadi jangkar waktu tampil bentuk ini (opsional). */
  shotId?: string | null;
  cueIndex?: number;
  endCueIndex?: number;
  anchorPhrase?: string;
  transitionIn?: ObjectTransitionConfig;
  transitionOut?: ObjectTransitionConfig;
  /** ID layer foto melayang yang dibingkai bentuk ini agar ukuran, posisi & animasi selalu sinkron. */
  linkedLayerId?: string | null;
  /** ID textOverlay yang menjadi jangkar backdrop bentuk ini (opsional). */
  linkedTextId?: string | null;
  /** Pengaturan bayangan (drop shadow) objek bentuk. */
  shadow?: ObjectShadowConfig;
  /** Efek frame animasi di sekeliling objek bentuk. */
  frameEffect?: ObjectFrameEffectConfig;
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
  activeWordColor?: string;
  timelineMode?: 'auto' | 'manual';
  cues?: Array<{ id: string; start: number; end: number; text: string }>;
  fontFamily: 'serif' | 'sans' | 'mono';
  textAlign: 'left' | 'center' | 'right';
  textColor: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  bgColor: string;
  bgOpacity: number;
  /** Gaya latar subtitle: 'box' = blok satu kotak utuh, 'line' = blok per baris/kalimat mengikuti teks. */
  bgStyle?: 'box' | 'line';
  borderColor?: string;
  borderWidth?: number;
  /** Tampilkan border kotak subtitle. Default mengikuti borderWidth > 0. */
  borderEnabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  borderOpacity?: number;
  borderRadius?: number;
  /** Padding kotak subtitle (px @1080). */
  padding?: number;
}

export interface SceneAudioWordTiming {
  word: string;
  start: number;
  end: number;
}

import type { NarrationStyleId } from './narrationStyles.ts';
export type { NarrationStyleId } from './narrationStyles.ts';

export interface SceneAudio {
  src: string | null;
  durationSec: number;
  volume: number;
  sourceType: 'none' | 'tts' | 'uploaded';
  provider?: string;
  voice?: string;
  style?: NarrationStyleId;
  wordTimings?: SceneAudioWordTiming[];
}

export type SceneAudioKind = 'narration' | 'sfx' | 'music' | 'ambience';

export interface SceneAudioObject {
  id: string;
  name: string;
  src: string;
  kind: SceneAudioKind;
  volume: number;
  startSec: number;
  durationSec?: number | null;
  fadeInSec: number;
  fadeOutSec: number;
  loop: boolean;
  muted: boolean;
  /** ID pecahan subtitle tempat suara ini disematkan (opsional). */
  cueId?: string | null;
}

export interface ComicScene {
  id: string;
  title: string;
  yearLocation: string;
  durationSec: number;
  narrationText: string;
  atmosphere: AtmosphereType;
  /** Intensitas kepadatan, kecerahan & ukuran partikel atmosfer (0.1..2.5, default 1). */
  atmosphereIntensity?: number;
  transition?: SceneTransitionConfig;
  vignetteIntensity: number;
  colorGrading?: ColorGrading;
  camera?: CameraRig;
  /** Keyframe animasi kamera virtual (panX, panY, zoom, tilt sepanjang waktu). */
  cameraKeyframes?: CameraKeyframe[];
  cameraSweepX: number;
  cameraSweepY: number;
  /** Preset gerak kamera Ken Burns level adegan (bukan per objek). */
  cameraMotionPreset?: LayerMotionPreset;
  cameraMotionIntensity?: number;
  /** Optional scene-level sound effect played when the scene starts. */
  sfxSrc?: string | null;
  sfxName?: string | null;
  sfxVolume?: number;
  layers: SceneLayer[];
  /** Judul adegan — elemen terpisah dari subtitle, posisinya independen. */
  titleCard?: TitleConfig;
  /** Objek teks pada adegan — dapat ditambah/dihapus, posisinya independen. */
  textOverlays?: SceneTextOverlay[];
  /** Objek bentuk dekoratif pada adegan. */
  shapes?: SceneShapeOverlay[];
  /** Grup objek pada adegan. */
  groups?: SceneGroup[];
  /** Patokan waktu untuk momentum pergantian objek dan snap. */
  markers?: SceneMarker[];
  /** Rencana shot asal naskah produksi (opsional). */
  shots?: SceneShotPlan[];
  /** Objek audio pada adegan (narasi, SFX, musik, ambience). */
  audioObjects?: SceneAudioObject[];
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
  /** Kunci cache batch TTS di server agar pemotongan manual bisa memuat ulang tanpa download ulang. */
  masterVoBatchCacheKey?: string | null;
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
  | 'gemini-tts-expressive'
  | 'openai-tts'
  | 'elevenlabs-tts';

export type AiImageProviderId =
  | 'pollinations-flux'
  | 'pollinations-sana'
  | 'aihorde'
  | 'pollinations-zimage'
  | 'pollinations-klein'
  | 'pollinations-mai'
  | 'cloudflare-flux'
  | 'huggingface-flux'
  | 'huggingface-sdxl'
  | 'together-flux'
  | 'siliconflow-flux'
  | 'segmind-sdxl'
  | 'nvidia-flux'
  | 'gemini-image'
  | 'openai-image';

export type FreeImageProviderId =
  | 'auto'
  | 'news-auto'
  | 'news-id'
  | 'news-global'
  | 'wikipedia-en'
  | 'wikipedia-id'
  | 'wikimedia-commons'
  | 'openverse'
  | 'nasa-images'
  | 'artic'
  | 'cleveland'
  | 'vam'
  | 'archive'
  | 'inaturalist'
  | 'wallhaven'
  | 'pexels'
  | 'unsplash'
  | 'pixabay'
  | 'smithsonian'
  | 'harvard'
  | 'europeana';

export type NewsRegion = 'all' | 'id' | 'global';

export type NewsCategory =
  | 'all'
  | 'general'
  | 'national'
  | 'world'
  | 'business'
  | 'tech'
  | 'science'
  | 'law';

export type NewsKronikMode = 'auto' | 'chronology' | 'multi-perspective' | 'daily-digest';

export type NewsProviderId =
  | 'auto'
  | 'kompas'
  | 'antara'
  | 'detik'
  | 'cnn-id'
  | 'cnbc-id'
  | 'liputan6'
  | 'viva'
  | 'sindonews'
  | 'okezone'
  | 'republika'
  | 'tempo'
  | 'tirto'
  | 'kumparan'
  | 'katadata'
  | 'projectmultatuli'
  | 'kontan'
  | 'bisnis'
  | 'hukumonline'
  | 'jawapos'
  | 'conversation-id'
  | 'mongabay-id'
  | 'beritajatim'
  | 'pikiranrakyat'
  | 'harianjogja'
  | 'balipost'
  | 'tribunnews'
  | 'suara'
  | 'merdeka'
  | 'mediaindonesia'
  | 'rri'
  | 'tvri'
  | 'beritasatu'
  | 'idntimes'
  | 'jakartapost'
  | 'voi'
  | 'alinea'
  | 'mojok'
  | 'bbc-id'
  | 'wiki-news-id'
  | 'bing-news-id'
  | 'gnews-rss-id'
  | 'gdelt'
  | 'bbc-world'
  | 'apnews'
  | 'cna'
  | 'france24'
  | 'euronews'
  | 'nytimes'
  | 'un-news'
  | 'wiki-news-en'
  | 'aljazeera'
  | 'dw'
  | 'npr'
  | 'theconversation-en'
  | 'spaceflight'
  | 'bing-news-global'
  | 'gnews-rss-global'
  | 'guardian'
  | 'gnews-api'
  | 'newsdata'
  | 'thenewsapi'
  | 'newsapi';

export interface NewsArticleItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  imageUrl: string | null;
  images: string[];
  source: Exclude<NewsProviderId, 'auto'>;
  sourceLabel: string;
  region: 'id' | 'global';
  language: 'id' | 'en' | string;
  publishedAt: string | null;
  category?: string;
  author?: string | null;
  /** ID klaster peristiwa yang sama lintas media (hasil deduplikasi peristiwa). */
  clusterId?: string;
  /** Jumlah media berbeda yang melaporkan peristiwa yang sama dalam klaster ini. */
  clusterSize?: number;
  /** Daftar media yang melaporkan peristiwa yang sama. */
  clusterOutlets?: string[];
}

export interface NewsProviderHealthItem {
  id: Exclude<NewsProviderId, 'auto'>;
  label: string;
  region: 'auto' | 'id' | 'global';
  status: 'ok' | 'slow' | 'empty' | 'error' | 'unconfigured';
  latencyMs: number;
  sampleCount: number;
  error?: string;
  checkedAt: string;
}

export interface NewsProviderHealthReport {
  checkedAt: string;
  totalChecked: number;
  healthyCount: number;
  slowCount: number;
  emptyCount: number;
  errorCount: number;
  items: NewsProviderHealthItem[];
}

export interface NewsEventCluster {
  id: string;
  title: string;
  dateYmd: string | null;
  outlets: string[];
  articleCount: number;
  articleUrls: string[];
  leadUrl: string;
  keywords: string[];
}

export interface NewsTrendRadar {
  totalArticles: number;
  uniqueOutlets: number;
  dateSpan: {
    earliest: string | null;
    latest: string | null;
  };
  topOutlets: Array<{
    label: string;
    count: number;
    sharePct: number;
  }>;
  timelineBuckets: Array<{
    date: string;
    count: number;
  }>;
  topKeywords: Array<{
    word: string;
    count: number;
  }>;
  sentimentCounts: {
    positive: number;
    neutral: number;
    negative: number;
  };
  eventClusters: NewsEventCluster[];
}

export interface NewsFullArticle {
  url: string;
  title: string;
  summary: string;
  content: string;
  paragraphs: string[];
  author: string | null;
  publishedAt: string | null;
  category: string | null;
  sourceLabel: string;
  images: string[];
}

export interface NewsStoryboardSource {
  title: string;
  sourceLabel: string;
  publishedAt?: string | null;
  author?: string | null;
  url: string;
  content: string;
  images?: string[];
}

export type VisualSourceMode = 'auto' | 'ai-only' | 'real-photo-only';

export interface VisualStoryContext {
  projectTitle?: string;
  projectSubtitle?: string;
  sceneTitle?: string;
  sceneIndex?: number;
  totalScenes?: number;
  yearLocation?: string;
  fullSceneNarration?: string;
  prevSceneSummary?: string;
  nextSceneSummary?: string;
  shotNarration?: string;
  layerName?: string;
  layerRole?: 'background' | 'object';
}

export interface ComicProject {
  id: string;
  title: string;
  subtitle: string;
  aspectRatio: AspectRatioMode;
  globalSubtitleEnabled?: boolean;
  ttsProvider: TtsProviderId;
  ttsVoice: string;
  ttsStyle?: NarrationStyleId;
  aiImageProvider: AiImageProviderId;
  freeImageProvider?: FreeImageProviderId;
  visualMode?: VisualSourceMode;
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
    quotaLabel?: string;
    keyCount?: number;
    voices: Array<{ id: string; label: string }>;
  }>;
  aiImage: Array<{
    id: AiImageProviderId;
    label: string;
    free: boolean;
    configured: boolean;
    requiresKey?: boolean;
    quotaLabel?: string;
    envVar?: string;
    keyCount?: number;
  }>;
  freeImage: Array<{
    id: FreeImageProviderId;
    label: string;
    category: 'auto' | 'gratis' | 'kunci-gratis';
    free: boolean;
    configured: boolean;
    requiresKey: boolean;
    quotaLabel?: string;
    envVar?: string;
    keyCount?: number;
  }>;
  news?: Array<{
    id: NewsProviderId;
    label: string;
    region: 'auto' | 'id' | 'global';
    category: 'auto' | 'gratis' | 'kunci-gratis';
    free: boolean;
    configured: boolean;
    requiresKey: boolean;
    quotaLabel?: string;
    envVar?: string;
    keyCount?: number;
  }>;
  narrationStyles: Array<{
    id: NarrationStyleId;
    label: string;
    shortDesc: string;
    badge: string;
  }>;
  aiWriterConfigured: boolean;
  geminiKeyCount: number;
}
