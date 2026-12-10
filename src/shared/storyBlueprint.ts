import type {
  AtmosphereType,
  CameraKeyframe,
  ColorGrading,
  ComicProject,
  ComicScene,
  KeyframeEasing,
  LayerKeyframe,
  LayerMotionPreset,
  ObjectBorderStyle,
  ObjectTransitionConfig,
  ObjectTransitionMode,
  SceneLayer,
  SceneMarker,
  SceneShapeKind,
  SceneShapeOverlay,
  SceneShapePurpose,
  SceneShotPlan,
  SceneTextOverlay,
  SceneTransitionMode,
  SubtitleConfig,
} from './comicTypes.ts';
import { isNarrationStyleId } from './narrationStyles.ts';
import { normalizeObjectBorderStyle } from './objectBorder.ts';
import { BOOK_PAGE_TURN_PRESET } from './sceneTransitions.ts';
import {
  buildSyncedBorderShapeForLayer,
  resolveSceneLayoutCollisions,
  type FrameBorderSpec,
  type PairingHint,
} from './sceneLayoutSolver.ts';

/** Warna patokan mengikuti siklus yang dipakai timeline. */
export const BLUEPRINT_MARKER_COLORS = ['#F59E0B', '#38BDF8', '#34D399', '#FB7185', '#A78BFA'];

const FALLBACK_SCENE_DURATION_SEC = 7;
const MIN_CUE_DURATION_SEC = 0.1;

export interface BlueprintSubtitleLine {
  text?: string;
  start?: string | number;
  end?: string | number;
}

export interface BlueprintKeyframeInput {
  time?: string | number;
  x?: number;
  y?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  scale_x?: number;
  scale_y?: number;
  rotation?: number;
  opacity?: number;
  easing?: string;
  animation?: LayerKeyframe['animation'];
}

export interface BlueprintCameraKeyframeInput {
  time?: string | number;
  panX?: number;
  panY?: number;
  pan_x?: number;
  pan_y?: number;
  zoom?: number;
  tilt?: number;
  easing?: string;
}

export interface BlueprintTextOverlayInput {
  name?: string;
  kicker?: string;
  text?: string;
  xPct?: number;
  yPct?: number;
  x_pct?: number;
  y_pct?: number;
  widthPct?: number;
  width_pct?: number;
  fontSize?: number;
  font_size?: number;
  fontFamily?: 'serif' | 'sans' | 'mono';
  font_family?: 'serif' | 'sans' | 'mono';
  textAlign?: 'left' | 'center' | 'right';
  text_align?: 'left' | 'center' | 'right';
  textColor?: string;
  text_color?: string;
  accentColor?: string;
  accent_color?: string;
  bold?: boolean;
  italic?: boolean;
  bgColor?: string;
  bg_color?: string;
  bgOpacity?: number;
  bg_opacity?: number;
  borderColor?: string;
  border_color?: string;
  borderEnabled?: boolean;
  border_enabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  border_style?: ObjectBorderStyle;
  borderOpacity?: number;
  border_opacity?: number;
  borderWidth?: number;
  border_width?: number;
  borderRadius?: number;
  border_radius?: number;
  padding?: number;
  minHeightPct?: number;
  min_height_pct?: number;
  start?: string | number;
  end?: string | number;
  visible_from_sec?: number;
  visible_to_sec?: number | null;
  shot_id?: string | number;
  cue_index?: number;
  transition_in?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  transition_out?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  keyframes?: BlueprintKeyframeInput[];
}

export interface BlueprintShapeInput {
  name?: string;
  purpose?: SceneShapePurpose | string;
  shape?: SceneShapeKind;
  xPct?: number;
  yPct?: number;
  x_pct?: number;
  y_pct?: number;
  widthPct?: number;
  heightPct?: number;
  width_pct?: number;
  height_pct?: number;
  rotationDeg?: number;
  rotation_deg?: number;
  scale?: number;
  fillColor?: string;
  fill_color?: string;
  fillOpacity?: number;
  fill_opacity?: number;
  strokeColor?: string;
  stroke_color?: string;
  strokeWidth?: number;
  stroke_width?: number;
  strokeStyle?: ObjectBorderStyle;
  stroke_style?: ObjectBorderStyle;
  strokeOpacity?: number;
  stroke_opacity?: number;
  padding?: number;
  borderRadius?: number;
  border_radius?: number;
  start?: string | number;
  end?: string | number;
  visible_from_sec?: number;
  visible_to_sec?: number | null;
  shot_id?: string | number;
  cue_index?: number;
  transition_in?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  transition_out?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  keyframes?: BlueprintKeyframeInput[];
  pairWith?: string;
  pair_with?: string;
  targetLayerId?: string;
  target_layer_id?: string;
  targetTextId?: string;
  target_text_id?: string;
}

export interface BlueprintOverlayLayerInput {
  name?: string;
  visual_description?: string;
  visual_type?: string;
  image_src?: string;
  layer_role?: 'background' | 'object';
  fit_mode?: 'cover' | 'contain';
  motion_preset?: string;
  motion_intensity?: number;
  blend_mode?: 'normal' | 'multiply' | 'screen' | 'overlay';
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  borderEnabled?: boolean;
  border_enabled?: boolean;
  borderColor?: string;
  border_color?: string;
  borderWidth?: number;
  border_width?: number;
  borderStyle?: ObjectBorderStyle;
  border_style?: ObjectBorderStyle;
  borderOpacity?: number;
  border_opacity?: number;
  borderRadius?: number;
  border_radius?: number;
  padding?: number;
  paddingBgColor?: string;
  padding_bg_color?: string;
  paddingBgOpacity?: number;
  padding_bg_opacity?: number;
  start?: string | number;
  end?: string | number;
  visible_from_sec?: number;
  visible_to_sec?: number | null;
  shot_id?: string | number;
  cue_index?: number;
  transition_in?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  transition_out?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  keyframes?: BlueprintKeyframeInput[];
  frameBorder?: FrameBorderSpec;
  frame_border?: FrameBorderSpec & {
    stroke_width?: number;
    stroke_opacity?: number;
    border_radius?: number;
    fill_color?: string;
    fill_opacity?: number;
    padding_pct?: number;
  };
}

export interface BlueprintShot {
  shot_id?: string | number;
  start?: string | number;
  end?: string | number;
  duration?: number;
  narration?: string;
  visual_description?: string;
  visual_type?: string;
  camera_movement?: string;
  motion_preset?: string;
  motion_intensity?: number;
  layer_role?: 'background' | 'object';
  fit_mode?: 'cover' | 'contain';
  blend_mode?: 'normal' | 'multiply' | 'screen' | 'overlay';
  transition_in?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  transition_out?: string | { mode?: string; durationSec?: number; duration_sec?: number };
  keyframes?: BlueprintKeyframeInput[];
  subtitles?: BlueprintSubtitleLine[];
  cue_indexes?: number[];
  text_overlays?: BlueprintTextOverlayInput[];
  shapes?: BlueprintShapeInput[];
  overlay_objects?: BlueprintOverlayLayerInput[];
}

export interface BlueprintScene {
  scene_id?: string | number;
  scene_title?: string;
  year_location?: string;
  start?: string | number;
  end?: string | number;
  duration?: number;
  purpose?: string;
  atmosphere?: string;
  transition?: string;
  transition_duration?: number;
  transitionDuration?: number;
  vignette?: number;
  color_grading?: Partial<ColorGrading>;
  camera_motion_preset?: string;
  camera_keyframes?: BlueprintCameraKeyframeInput[];
  subtitle_cues?: BlueprintSubtitleLine[];
  shots?: BlueprintShot[];
  text_overlays?: BlueprintTextOverlayInput[];
  shapes?: BlueprintShapeInput[];
  overlay_objects?: BlueprintOverlayLayerInput[];
}

export interface BlueprintSubtitleSettings {
  max_words_per_segment?: number;
  max_lines?: number;
  font_style?: string;
  font_size?: string | number;
  text_alignment?: string;
  text_color?: string;
  background?: string;
  bg_style?: 'box' | 'line';
  bg_color?: string;
  bg_opacity?: number;
  word_by_word?: boolean;
  active_word_color?: string;
  y_pct?: number;
  border_enabled?: boolean;
  border_style?: ObjectBorderStyle;
  border_color?: string;
  border_width?: number;
  border_opacity?: number;
  border_radius?: number;
  padding?: number;
}

export interface StoryBlueprint {
  project?: {
    title?: string;
    category?: string;
    style_preset?: string;
    language?: string;
    aspect_ratio?: string;
    visual_style?: string;
    narration_style?: string;
    total_duration_seconds?: number;
  };
  subtitle_settings?: BlueprintSubtitleSettings;
  scenes?: BlueprintScene[];
}

interface DraftCue {
  start: number;
  end: number;
  text: string;
  shotIdx: number;
}

const VISUAL_TYPE_LABELS: Record<string, string> = {
  animated_map: 'Peta animasi',
  historical_map: 'Peta sejarah',
  historical_map_animation: 'Peta sejarah animasi',
  animated_historical_map: 'Peta sejarah animasi',
  historical_illustration_and_map: 'Ilustrasi & peta',
  historical_illustration: 'Ilustrasi sejarah',
  ai_illustration: 'Ilustrasi AI',
  data_infographic: 'Infografik data',
  timeline_graphic: 'Grafik kronologi',
  document_scan: 'Dokumen & berkas',
  real_photo: 'Foto nyata',
  evidence_photo: 'Foto bukti',
  news_photo: 'Foto berita',
  archival_photography: 'Foto arsip',
  archival_photography_or_reconstruction: 'Arsip / rekonstruksi',
  archival_documentary: 'Arsip dokumenter',
  historical_reconstruction: 'Rekonstruksi sejarah',
  documentary_photography: 'Foto dokumenter',
  cinematic_photography: 'Sinematik',
  cinematic_documentary: 'Dokumenter sinematik',
};

/** Mengenali apakah visualType shot sebaiknya diisi foto nyata/arsip daripada ilustrasi AI. */
export function isRealPhotoVisualType(visualType?: string | null): boolean {
  const raw = cleanText(visualType).toLowerCase();
  if (!raw) return false;
  return (
    raw === 'real_photo' ||
    raw === 'evidence_photo' ||
    raw === 'news_photo' ||
    raw === 'press_photo' ||
    raw === 'portrait_photo' ||
    raw === 'stock_photo' ||
    raw === 'documentary_photography' ||
    raw === 'archival_photography' ||
    raw === 'archival_documentary' ||
    raw === 'foto_dokumenter' ||
    raw === 'foto_arsip' ||
    raw === 'foto_nyata' ||
    raw.includes('archival_photo') ||
    raw.includes('documentary_photo') ||
    raw.includes('real_photo') ||
    raw.includes('foto_nyata') ||
    raw.includes('foto_arsip')
  );
}

export function isShotPlaceholderSrc(src?: string | null): boolean {
  if (typeof src !== 'string' || !src.startsWith('data:image/svg+xml')) return false;
  return (
    src.includes('PLACEHOLDER%20OBJEK%20GAMBAR') ||
    src.includes('PLACEHOLDER OBJEK GAMBAR')
  );
}

const VALID_ATMOSPHERES = new Set<AtmosphereType>([
  'none',
  'dust',
  'pollen',
  'snow',
  'embers',
  'sunbeams',
  'rain',
  'sakura',
  'autumn-leaves',
  'fireflies',
  'starfield',
  'confetti',
  'bokeh',
  'ash',
  'bubbles',
  'neon-sparks',
  'matrix',
  'lightning-storm',
  'mist',
  'blood-spores',
]);

export function normalizeAtmosphere(value: unknown, fallback: AtmosphereType = 'none'): AtmosphereType {
  const raw = cleanText(value).toLowerCase();
  if (!raw) return fallback;
  if (VALID_ATMOSPHERES.has(raw as AtmosphereType)) return raw as AtmosphereType;
  if (raw === 'fog' || raw === 'haze') return 'mist';
  if (raw === 'fire' || raw === 'sparks') return 'embers';
  if (raw === 'sun' || raw === 'light') return 'sunbeams';
  if (raw === 'storm' || raw === 'thunder') return 'lightning-storm';
  if (raw === 'stars' || raw === 'galaxy' || raw === 'cosmos') return 'starfield';
  if (raw === 'leaves' || raw === 'autumn') return 'autumn-leaves';
  if (raw === 'blossom' || raw === 'petals') return 'sakura';
  if (raw === 'neon' || raw === 'cyber') return 'neon-sparks';
  if (raw === 'digital' || raw === 'code') return 'matrix';
  if (raw === 'spores' || raw === 'horror') return 'blood-spores';
  return fallback;
}

const VALID_SCENE_TRANSITIONS = new Set<SceneTransitionMode>([
  'none',
  'dissolve',
  'fade-black',
  'slide-left',
  'slide-right',
  'slide-up',
  'zoom',
  'whip-pan-left',
  'whip-pan-right',
  'push-left',
  'push-right',
  'iris',
  'camera-pan',
  'page-turn',
]);

export function normalizeSceneTransitionMode(
  value: unknown,
  fallback: SceneTransitionMode = 'dissolve'
): SceneTransitionMode {
  const raw = cleanText(value).toLowerCase().replace(/_/g, '-');
  if (!raw || raw === 'end') return 'none';
  if (VALID_SCENE_TRANSITIONS.has(raw as SceneTransitionMode)) {
    return raw as SceneTransitionMode;
  }
  if (raw === 'fade' || raw === 'cross-dissolve' || raw === 'document-transition' || raw === 'cut' || raw === 'soft-cut') {
    return 'dissolve';
  }
  if (raw === 'fade-black' || raw === 'cinematic-fade') return 'fade-black';
  if (raw === 'slide') return 'slide-left';
  if (raw === 'wipe') return 'slide-right';
  if (raw === 'smooth-zoom' || raw === 'zoom-transition' || raw === 'morph' || raw === 'map-transition') {
    return 'zoom';
  }
  if (raw === 'whip-pan') return 'whip-pan-left';
  if (raw === 'push') return 'push-left';
  if (raw === 'buka-halaman-buku' || raw === 'book-page-turn' || raw === 'flip-page' || raw === 'page-flip') {
    return 'page-turn';
  }
  return fallback;
}

/**
 * Naskah produksi dikenali dari `scenes[].shots` dan tidak memiliki `layers`
 * (proyek hasil ekspor selalu punya `layers`, walau kosong).
 */
export function isStoryBlueprint(value: unknown): value is StoryBlueprint {
  if (!value || typeof value !== 'object') return false;
  const scenes = (value as { scenes?: unknown }).scenes;
  if (!Array.isArray(scenes) || scenes.length === 0) return false;
  let hasShots = false;
  let looksLikeProject = false;
  for (const scene of scenes) {
    if (!scene || typeof scene !== 'object') continue;
    const record = scene as Record<string, unknown>;
    if (Array.isArray(record.shots) && record.shots.length > 0) hasShots = true;
    if (Array.isArray(record.layers)) looksLikeProject = true;
  }
  return hasShots && !looksLikeProject;
}

/** Menerima angka detik atau string "mm:ss", "mm:ss.s", "hh:mm:ss". */
export function parseTimecode(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(',', '.');
  if (!raw) return null;
  const parts = raw.split(':');
  if (parts.length === 0 || parts.length > 3) return null;
  let total = 0;
  for (const part of parts) {
    const trimmed = part.trim();
    if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
    total = total * 60 + Number(trimmed);
  }
  return total;
}

/**
 * Mengubah naskah produksi menjadi proyek Kronik Studio:
 * satu adegan per scene, satu marker per pergantian shot, satu cue per frasa subtitle.
 */
export function blueprintToProject(blueprint: StoryBlueprint): ComicProject {
  const scenesIn = (Array.isArray(blueprint.scenes) ? blueprint.scenes : []).filter(
    (scene): scene is BlueprintScene => Boolean(scene) && typeof scene === 'object'
  );
  if (scenesIn.length === 0) {
    throw new Error('Naskah tidak memiliki adegan. Pastikan ada array "scenes" berisi "shots".');
  }

  const settings = blueprint.subtitle_settings ?? {};
  const maxWords = clampInt(settings.max_words_per_segment, 1, 40, 6);
  const now = new Date().toISOString();
  const projectMeta = blueprint.project ?? {};

  let cursor = 0;
  const scenes: ComicScene[] = scenesIn.map((rawScene, index) => {
    const explicitStart = parseTimecode(rawScene.start);
    const explicitEnd = parseTimecode(rawScene.end);
    const declaredDuration = positiveNumber(rawScene.duration);
    const start = explicitStart ?? cursor;

    let duration = explicitEnd !== null ? explicitEnd - start : declaredDuration ?? 0;
    if (!(duration > 0)) {
      const shotEnds = (Array.isArray(rawScene.shots) ? rawScene.shots : []).reduce((max, shot) => {
        const shotEnd = shot ? parseTimecode(shot.end) : null;
        return shotEnd !== null ? Math.max(max, shotEnd) : max;
      }, start);
      duration = shotEnds > start ? shotEnds - start : FALLBACK_SCENE_DURATION_SEC;
    }
    duration = round2(Math.max(0.5, duration));

    const scene = buildScene(
      rawScene,
      index,
      start,
      duration,
      settings,
      maxWords,
      projectMeta.aspect_ratio === '16:9' ? '16:9' : '9:16'
    );
    cursor = start + duration;
    return scene;
  });

  const narrationStyle = String(projectMeta.narration_style ?? '');
  const resolvedTtsStyle = isNarrationStyleId(projectMeta.narration_style)
    ? projectMeta.narration_style
    : /santai|kasual|casual/i.test(narrationStyle)
      ? 'santai'
      : /explain|eduk/i.test(narrationStyle)
        ? 'explainer'
        : /investig/i.test(narrationStyle)
          ? 'investigatif'
          : /mister|gelap|dark/i.test(narrationStyle)
            ? 'misteri'
            : /drama|sinemat/i.test(narrationStyle)
              ? 'dramatis'
              : /berita|news|jurnal/i.test(narrationStyle)
                ? 'berita'
                : /enerj|cepat|antusias/i.test(narrationStyle)
                  ? 'enerjik'
                  : /puit/i.test(narrationStyle)
                    ? 'puitis'
                    : /cerita|story/i.test(narrationStyle)
                      ? 'bercerita'
                      : /dokumenter|history|sejarah/i.test(narrationStyle)
                        ? 'dokumenter'
                        : 'serius';

  return {
    id: `proj-naskah-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanText(projectMeta.title) || 'Naskah Impor',
    subtitle:
      [cleanText(projectMeta.category), cleanText(projectMeta.style_preset), cleanText(projectMeta.visual_style)]
        .filter(Boolean)
        .join(' · ') || 'Naskah impor',
    aspectRatio: projectMeta.aspect_ratio === '16:9' ? '16:9' : '9:16',
    globalSubtitleEnabled: true,
    ttsProvider: 'edge-tts',
    ttsVoice: /male|pria|deep/i.test(narrationStyle) ? 'id-ID-ArdiNeural' : 'id-ID-GadisNeural',
    ttsStyle: resolvedTtsStyle,
    aiImageProvider: 'pollinations-flux',
    freeImageProvider: 'auto',
    comicStylePrompt:
      cleanText(projectMeta.visual_style) || 'Cinematic documentary illustration, no text, no speech bubbles',
    audioSettings: {
      narrationMode: 'per-scene-gapless',
      autoFitSceneDuration: true,
      masterVoSrc: null,
      masterVoName: null,
      masterVoDurationSec: 0,
      masterVoVolume: 1,
      bgmSrc: null,
      bgmName: null,
      bgmVolume: 0.22,
      bgmLoop: true,
      bgmFadeInSec: 1.5,
      bgmFadeOutSec: 2,
    },
    scenes,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Melengkapi proyek lama yang punya `shots` tetapi belum punya objek gambar:
 * satu placeholder per shot, ditandai `placeholderLayerId` agar tidak dibuat ulang
 * setelah pengguna menghapusnya.
 */
export function ensureShotPlaceholders(project: ComicProject): ComicProject {
  if (!project || !Array.isArray(project.scenes)) return project;
  const aspectRatio: '9:16' | '16:9' = project.aspectRatio === '16:9' ? '16:9' : '9:16';
  let changed = false;

  const scenes = project.scenes.map((scene, sceneIndex) => {
    const shots = Array.isArray(scene.shots) ? scene.shots : [];
    if (shots.length === 0) return scene;
    const layers = Array.isArray(scene.layers) ? [...scene.layers] : [];
    const usedIds = new Set(layers.map((layer) => layer?.id));
    let sceneChanged = false;

    const nextShots = shots.map((shot, i) => {
      if (!shot || shot.placeholderLayerId) return shot;
      const id = `layer-shot-${sceneIndex + 1}-${i + 1}`;
      if (usedIds.has(id)) return shot;
      const visualLabel = visualTypeLabel(shot.visualType);
      const tr = objectTransitionForShot(shot.transitionOut);
      layers.push(
        shotPlaceholderLayer({
          id,
          shotNo: shot.label || String(i + 1).padStart(2, '0'),
          visualLabel,
          description: shot.visualDescription || shot.narration || '',
          accent: BLUEPRINT_MARKER_COLORS[i % BLUEPRINT_MARKER_COLORS.length],
          aspectRatio,
          startSec: shot.startSec,
          endSec: shot.endSec,
          sceneDurationSec: scene.durationSec,
          transitionIn: i > 0 ? { mode: 'fade', durationSec: 0.25 } : { mode: 'none', durationSec: 0 },
          transitionOut: i < shots.length - 1 ? tr : { mode: 'none', durationSec: 0 },
          layerRole: 'background',
          fitMode: 'cover',
        })
      );
      usedIds.add(id);
      sceneChanged = true;
      return { ...shot, placeholderLayerId: id };
    });

    if (!sceneChanged) return scene;
    changed = true;
    return { ...scene, layers, shots: nextShots };
  });

  return changed ? { ...project, scenes } : project;
}

export function objectTransitionForShot(transitionOut: unknown): ObjectTransitionConfig {
  if (transitionOut && typeof transitionOut === 'object') {
    const obj = transitionOut as { mode?: unknown; durationSec?: unknown; duration_sec?: unknown };
    const sub = objectTransitionForShot(obj.mode);
    const dur =
      typeof obj.durationSec === 'number'
        ? obj.durationSec
        : typeof obj.duration_sec === 'number'
          ? obj.duration_sec
          : sub.durationSec;
    return { mode: sub.mode, durationSec: clamp(dur, 0, 3) };
  }
  const value = cleanText(transitionOut).toLowerCase().replace(/_/g, '-');
  if (!value || value === 'end' || value === 'none') {
    return { mode: 'none', durationSec: 0 };
  }
  const VALID_OBJECT_MODES = new Set<ObjectTransitionMode>([
    'none',
    'fade',
    'slide-left',
    'slide-right',
    'slide-up',
    'slide-down',
    'zoom-in',
    'zoom-out',
    'wipe-left',
    'wipe-right',
  ]);
  if (VALID_OBJECT_MODES.has(value as ObjectTransitionMode)) {
    return { mode: value as ObjectTransitionMode, durationSec: 0.35 };
  }
  if (value.includes('zoom-out')) return { mode: 'zoom-out', durationSec: 0.35 };
  if (value.includes('zoom')) return { mode: 'zoom-in', durationSec: 0.35 };
  if (value.includes('wipe-left')) return { mode: 'wipe-left', durationSec: 0.35 };
  if (value.includes('slide-right') || value.includes('wipe-right')) {
    return { mode: 'wipe-right', durationSec: 0.35 };
  }
  if (value.includes('slide-up')) return { mode: 'slide-up', durationSec: 0.35 };
  if (value.includes('slide-down')) return { mode: 'slide-down', durationSec: 0.35 };
  if (value.includes('slide') || value.includes('push') || value.includes('whip')) {
    return { mode: 'slide-left', durationSec: 0.35 };
  }
  if (value.includes('cut')) return { mode: 'fade', durationSec: 0.2 };
  return { mode: 'fade', durationSec: 0.35 };
}

export function buildCameraKeyframesFromShots(
  shots: Array<{ startSec: number; endSec: number; cameraMovement?: string }>,
  sceneDurationSec: number
): CameraKeyframe[] {
  if (!Array.isArray(shots) || shots.length === 0) return [];
  const hasAnyMovement = shots.some((s) => {
    const m = cleanText(s.cameraMovement).toLowerCase();
    return Boolean(m && m !== 'static' && m !== 'none');
  });
  if (!hasAnyMovement) return [];

  const keyframes: CameraKeyframe[] = [];
  const pushKf = (
    time: number,
    rig: { panX: number; panY: number; zoom: number; tilt: number },
    suffix: string
  ) => {
    const t = round2(clamp(time, 0, Math.max(0.2, sceneDurationSec)));
    const existingIdx = keyframes.findIndex((k) => Math.abs(k.time - t) < 0.04);
    const kf: CameraKeyframe = {
      id: `cam-kf-${suffix}-${Math.round(t * 100)}`,
      time: t,
      panX: rig.panX,
      panY: rig.panY,
      zoom: rig.zoom,
      tilt: rig.tilt,
      easing: 'easeInOut',
    };
    if (existingIdx >= 0) {
      // Untuk batas shot berikutnya, gunakan rig awal shot baru agar tidak lompat aneh,
      // atau beri jeda kecil 0.05s jika berbeda signifikan.
      const prev = keyframes[existingIdx];
      const differs =
        Math.abs(prev.zoom - rig.zoom) > 0.03 ||
        Math.abs(prev.panX - rig.panX) > 2 ||
        Math.abs(prev.panY - rig.panY) > 2;
      if (differs && t + 0.05 < sceneDurationSec) {
        keyframes.push({ ...kf, time: round2(t + 0.05) });
      }
    } else {
      keyframes.push(kf);
    }
  };

  shots.forEach((shot, i) => {
    const m = cleanText(shot.cameraMovement).toLowerCase();
    let startRig = { panX: 0, panY: 0, zoom: 1, tilt: 0 };
    let endRig = { panX: 0, panY: 0, zoom: 1, tilt: 0 };

    if (m.includes('zoom_out') || m.includes('zoom-out')) {
      startRig = { panX: 0, panY: 0, zoom: 1.18, tilt: 0 };
      endRig = { panX: 0, panY: 0, zoom: 1.0, tilt: 0 };
    } else if (m.includes('pan_left') || m.includes('pan-left') || m.includes('pan_to_map')) {
      startRig = { panX: 8, panY: 0, zoom: 1.12, tilt: 0 };
      endRig = { panX: -8, panY: 0, zoom: 1.12, tilt: 0 };
    } else if (
      m.includes('pan_right') ||
      m.includes('pan-right') ||
      m.includes('tracking') ||
      m.includes('slow_pan') ||
      m.includes('archival_pan')
    ) {
      startRig = { panX: -8, panY: 0, zoom: 1.12, tilt: 0 };
      endRig = { panX: 8, panY: 0, zoom: 1.12, tilt: 0 };
    } else if (m.includes('pan_up') || m.includes('pan-up')) {
      startRig = { panX: 0, panY: 7, zoom: 1.12, tilt: 0 };
      endRig = { panX: 0, panY: -7, zoom: 1.12, tilt: 0 };
    } else if (m.includes('pan_down') || m.includes('pan-down')) {
      startRig = { panX: 0, panY: -7, zoom: 1.12, tilt: 0 };
      endRig = { panX: 0, panY: 7, zoom: 1.12, tilt: 0 };
    } else if (
      m.includes('zoom') ||
      m.includes('push') ||
      m.includes('aerial') ||
      m.includes('montage') ||
      m.includes('highlight')
    ) {
      startRig = { panX: 0, panY: 0, zoom: 1.0, tilt: 0 };
      endRig = { panX: 0, panY: 0, zoom: 1.18, tilt: 0 };
    }

    pushKf(shot.startSec, startRig, `s${i}a`);
    if (shot.endSec - shot.startSec >= 0.25) {
      pushKf(shot.endSec, endRig, `s${i}b`);
    }
  });

  return keyframes.sort((a, b) => a.time - b.time);
}

export function shotPlaceholderLayer(opts: {
  id: string;
  shotNo: string;
  visualLabel: string;
  description: string;
  accent: string;
  aspectRatio: '9:16' | '16:9';
  startSec: number;
  endSec: number;
  sceneDurationSec: number;
  transitionIn?: ObjectTransitionConfig;
  transitionOut?: ObjectTransitionConfig;
  motionPreset?: LayerMotionPreset;
  motionIntensity?: number;
  layerRole?: 'background' | 'object';
  fitMode?: 'cover' | 'contain';
  blendMode?: SceneLayer['blendMode'];
  keyframes?: LayerKeyframe[];
  nameOverride?: string;
}): SceneLayer {
  const startSec = round2(Math.max(0, opts.startSec));
  const role = opts.layerRole ?? 'object';
  const fit = opts.fitMode ?? 'contain';
  const kfs =
    Array.isArray(opts.keyframes) && opts.keyframes.length > 0
      ? opts.keyframes
      : [
          {
            id: `${opts.id}-kf-0`,
            time: 0,
            x: 50,
            y: 50,
            scale: 1,
            rotation: 0,
            opacity: 1,
            easing: 'easeInOut' as const,
          },
        ];
  return {
    id: opts.id,
    name:
      opts.nameOverride ||
      `Shot ${opts.shotNo}${opts.visualLabel ? ` · ${opts.visualLabel}` : ''}`.slice(0, 60),
    imageSrc: shotPlaceholderImage({
      shotNo: opts.shotNo,
      label: opts.visualLabel || 'Objek gambar',
      description: opts.description,
      accent: opts.accent,
      aspectRatio: opts.aspectRatio,
    }),
    mediaType: 'image',
    visible: true,
    layerRole: role,
    fitMode: fit,
    motionPreset: opts.motionPreset ?? 'none',
    motionIntensity: typeof opts.motionIntensity === 'number' ? clamp(opts.motionIntensity, 0, 3) : 1,
    blendMode: opts.blendMode ?? 'normal',
    visibleFromSec: startSec,
    visibleToSec:
      opts.endSec >= opts.sceneDurationSec - 0.02 ? null : round2(Math.max(startSec, opts.endSec)),
    ...(opts.transitionIn ? { transitionIn: opts.transitionIn } : {}),
    ...(opts.transitionOut ? { transitionOut: opts.transitionOut } : {}),
    keyframes: kfs,
  };
}

function normalizeBlueprintKeyframes(
  raw: BlueprintKeyframeInput[] | undefined,
  idPrefix: string,
  fallback: { x: number; y: number; scale: number; rotation: number; opacity: number },
  sceneStart = 0,
  maxLocalTime = 999
): LayerKeyframe[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .map((k, ki) => {
      let t = parseTimecode(k?.time);
      if (t === null) t = ki;
      if (sceneStart > 0 && t >= sceneStart && t - sceneStart <= maxLocalTime + 0.2) {
        t = t - sceneStart;
      }
      const scaleXRaw = typeof k.scaleX === 'number' ? k.scaleX : k.scale_x;
      const scaleYRaw = typeof k.scaleY === 'number' ? k.scaleY : k.scale_y;
      const easingRaw = cleanText(k?.easing);
      const easing: KeyframeEasing =
        easingRaw === 'linear' ||
        easingRaw === 'easeInOut' ||
        easingRaw === 'easeOut' ||
        easingRaw === 'easeIn' ||
        easingRaw === 'bezier'
          ? easingRaw
          : 'easeInOut';
      return {
        id: `${idPrefix}-kf-${ki}`,
        time: round2(Math.max(0, t)),
        x: typeof k?.x === 'number' ? clamp(k.x, -50, 150) : fallback.x,
        y: typeof k?.y === 'number' ? clamp(k.y, -50, 150) : fallback.y,
        scale: typeof k?.scale === 'number' ? clamp(k.scale, 0, 10) : fallback.scale,
        ...(typeof scaleXRaw === 'number' ? { scaleX: clamp(scaleXRaw, 0, 10) } : {}),
        ...(typeof scaleYRaw === 'number' ? { scaleY: clamp(scaleYRaw, 0, 10) } : {}),
        rotation: typeof k?.rotation === 'number' ? k.rotation : fallback.rotation,
        opacity: typeof k?.opacity === 'number' ? clamp(k.opacity, 0, 1) : fallback.opacity,
        easing,
        ...(k?.animation ? { animation: k.animation } : {}),
      } satisfies LayerKeyframe;
    })
    .sort((a, b) => a.time - b.time);
}

function resolveOverlayTiming(
  item: {
    start?: string | number;
    end?: string | number;
    visible_from_sec?: number;
    visible_to_sec?: number | null;
    shot_id?: string | number;
    cue_index?: number;
  },
  sceneStart: number,
  sceneDuration: number,
  plans: SceneShotPlan[],
  cues: Array<{ id: string; start: number; end: number; text: string }>,
  defaultSpan?: { start: number; end: number }
): { fromSec: number; toSec: number | null; cueId?: string } {
  if (typeof item.cue_index === 'number' && cues[item.cue_index]) {
    const cue = cues[item.cue_index];
    return {
      fromSec: round2(cue.start),
      toSec: round2(cue.end),
      cueId: cue.id,
    };
  }
  if (item.shot_id != null && String(item.shot_id).trim()) {
    const needle = String(item.shot_id).trim();
    const matchedShot = plans.find((p) => p.label === needle || p.id === needle);
    if (matchedShot) {
      return {
        fromSec: round2(matchedShot.startSec),
        toSec: matchedShot.endSec >= sceneDuration - 0.02 ? null : round2(matchedShot.endSec),
      };
    }
  }
  const parsedStart =
    typeof item.visible_from_sec === 'number'
      ? item.visible_from_sec
      : parseTimecode(item.start);
  const parsedEnd =
    item.visible_to_sec === null
      ? null
      : typeof item.visible_to_sec === 'number'
        ? item.visible_to_sec
        : parseTimecode(item.end);

  let fromSec = defaultSpan ? defaultSpan.start : 0;
  if (parsedStart !== null) {
    fromSec =
      sceneStart > 0 && parsedStart >= sceneStart && parsedStart - sceneStart <= sceneDuration + 0.2
        ? parsedStart - sceneStart
        : parsedStart;
  }
  fromSec = round2(clamp(fromSec, 0, sceneDuration));

  let toSec: number | null = defaultSpan
    ? defaultSpan.end >= sceneDuration - 0.02
      ? null
      : round2(defaultSpan.end)
    : null;
  if (parsedEnd === null) {
    toSec = null;
  } else if (typeof parsedEnd === 'number') {
    const localEnd =
      sceneStart > 0 && parsedEnd >= sceneStart && parsedEnd - sceneStart <= sceneDuration + 0.2
        ? parsedEnd - sceneStart
        : parsedEnd;
    toSec =
      localEnd >= sceneDuration - 0.02
        ? null
        : round2(clamp(Math.max(fromSec + 0.1, localEnd), 0, sceneDuration));
  }
  return { fromSec, toSec };
}

function buildTextOverlayFromBlueprint(
  raw: BlueprintTextOverlayInput,
  id: string,
  timing: { fromSec: number; toSec: number | null; cueId?: string },
  sceneStart: number,
  duration: number
): SceneTextOverlay {
  const xPct = typeof raw.xPct === 'number' ? raw.xPct : typeof raw.x_pct === 'number' ? raw.x_pct : 50;
  const yPct = typeof raw.yPct === 'number' ? raw.yPct : typeof raw.y_pct === 'number' ? raw.y_pct : 20;
  const widthPct =
    typeof raw.widthPct === 'number'
      ? raw.widthPct
      : typeof raw.width_pct === 'number'
        ? raw.width_pct
        : 80;
  const fontSize =
    typeof raw.fontSize === 'number'
      ? raw.fontSize
      : typeof raw.font_size === 'number'
        ? raw.font_size
        : 34;
  const fontFamily = raw.fontFamily ?? raw.font_family ?? 'sans';
  const textAlign = raw.textAlign ?? raw.text_align ?? 'center';
  const textColor = hexOr(raw.textColor ?? raw.text_color, '#F8FAFC');
  const accentColor = hexOr(raw.accentColor ?? raw.accent_color, '#F59E0B');
  const bgColor = hexOr(raw.bgColor ?? raw.bg_color, '#0F172A');
  const bgOpacity =
    typeof raw.bgOpacity === 'number'
      ? clamp(raw.bgOpacity, 0, 1)
      : typeof raw.bg_opacity === 'number'
        ? clamp(raw.bg_opacity, 0, 1)
        : 0.72;
  const borderColor = hexOr(raw.borderColor ?? raw.border_color, accentColor);
  const borderWidth =
    typeof raw.borderWidth === 'number'
      ? raw.borderWidth
      : typeof raw.border_width === 'number'
        ? raw.border_width
        : 1;
  const borderEnabled =
    typeof raw.borderEnabled === 'boolean'
      ? raw.borderEnabled
      : typeof raw.border_enabled === 'boolean'
        ? raw.border_enabled
        : borderWidth > 0;
  const borderStyle = normalizeObjectBorderStyle(raw.borderStyle ?? raw.border_style, 'solid');
  const borderOpacityRaw =
    typeof raw.borderOpacity === 'number'
      ? raw.borderOpacity
      : typeof raw.border_opacity === 'number'
        ? raw.border_opacity
        : undefined;
  const borderOpacity =
    typeof borderOpacityRaw === 'number'
      ? clamp(borderOpacityRaw, 0, 1)
      : borderEnabled && borderWidth > 0
        ? 0.65
        : 0;
  const borderRadius =
    typeof raw.borderRadius === 'number'
      ? raw.borderRadius
      : typeof raw.border_radius === 'number'
        ? raw.border_radius
        : 10;
  const paddingRaw = typeof raw.padding === 'number' ? clamp(raw.padding, 0, 160) : undefined;
  const minHeightRaw =
    typeof raw.minHeightPct === 'number'
      ? raw.minHeightPct
      : typeof raw.min_height_pct === 'number'
        ? raw.min_height_pct
        : undefined;

  const kfs = normalizeBlueprintKeyframes(
    raw.keyframes,
    id,
    { x: xPct, y: yPct, scale: 1, rotation: 0, opacity: 1 },
    sceneStart,
    duration
  );

  const trIn = raw.transition_in
    ? objectTransitionForShot(raw.transition_in)
    : { mode: 'fade' as const, durationSec: 0.25 };
  const trOut = raw.transition_out
    ? objectTransitionForShot(raw.transition_out)
    : { mode: 'fade' as const, durationSec: 0.2 };

  return {
    id,
    enabled: true,
    name: cleanText(raw.name) || cleanText(raw.kicker) || cleanText(raw.text).slice(0, 28) || 'Teks Info',
    kicker: cleanText(raw.kicker),
    text: cleanText(raw.text) || 'Info',
    xPct: clamp(xPct, 0, 100),
    yPct: clamp(yPct, 0, 100),
    widthPct: clamp(widthPct, 10, 100),
    fontSize: clamp(fontSize, 10, 160),
    fontFamily,
    textAlign,
    textColor,
    accentColor,
    bold: typeof raw.bold === 'boolean' ? raw.bold : true,
    italic: Boolean(raw.italic),
    bgColor,
    bgOpacity,
    borderColor,
    borderWidth: clamp(borderWidth, 0, 48),
    borderEnabled,
    borderStyle,
    borderOpacity,
    borderRadius: clamp(borderRadius, 0, 64),
    ...(typeof paddingRaw === 'number' ? { padding: paddingRaw } : {}),
    ...(typeof minHeightRaw === 'number' && minHeightRaw > 0
      ? { minHeightPct: clamp(minHeightRaw, 1, 90) }
      : {}),
    visibleFromSec: timing.fromSec,
    visibleToSec: timing.toSec,
    ...(timing.cueId ? { cueId: timing.cueId } : {}),
    transitionIn: trIn,
    transitionOut: trOut,
    keyframes:
      kfs.length > 0
        ? kfs
        : [
            {
              id: `${id}-kf-0`,
              time: 0,
              x: clamp(xPct, 0, 100),
              y: clamp(yPct, 0, 100),
              scale: 1,
              rotation: 0,
              opacity: 1,
              easing: 'easeInOut',
            },
          ],
  };
}

function buildShapeFromBlueprint(
  raw: BlueprintShapeInput,
  id: string,
  timing: { fromSec: number; toSec: number | null; cueId?: string },
  sceneStart: number,
  duration: number
): SceneShapeOverlay {
  const xPct = typeof raw.xPct === 'number' ? raw.xPct : typeof raw.x_pct === 'number' ? raw.x_pct : 50;
  const yPct = typeof raw.yPct === 'number' ? raw.yPct : typeof raw.y_pct === 'number' ? raw.y_pct : 50;
  const widthPct =
    typeof raw.widthPct === 'number'
      ? raw.widthPct
      : typeof raw.width_pct === 'number'
        ? raw.width_pct
        : 32;
  const heightPct =
    typeof raw.heightPct === 'number'
      ? raw.heightPct
      : typeof raw.height_pct === 'number'
        ? raw.height_pct
        : 20;
  const rotationDeg =
    typeof raw.rotationDeg === 'number'
      ? raw.rotationDeg
      : typeof raw.rotation_deg === 'number'
        ? raw.rotation_deg
        : 0;
  const scale = typeof raw.scale === 'number' ? clamp(raw.scale, 0, 10) : 1;
  const fillColor = hexOr(raw.fillColor ?? raw.fill_color, '#EF4444');
  const fillOpacity =
    typeof raw.fillOpacity === 'number'
      ? clamp(raw.fillOpacity, 0, 1)
      : typeof raw.fill_opacity === 'number'
        ? clamp(raw.fill_opacity, 0, 1)
        : 0.18;
  const strokeColor = hexOr(raw.strokeColor ?? raw.stroke_color, '#EF4444');
  const strokeWidth =
    typeof raw.strokeWidth === 'number'
      ? raw.strokeWidth
      : typeof raw.stroke_width === 'number'
        ? raw.stroke_width
        : 3;
  const strokeOpacity =
    typeof raw.strokeOpacity === 'number'
      ? clamp(raw.strokeOpacity, 0, 1)
      : typeof raw.stroke_opacity === 'number'
        ? clamp(raw.stroke_opacity, 0, 1)
        : 0.95;
  const strokeStyle = normalizeObjectBorderStyle(raw.strokeStyle ?? raw.stroke_style, 'solid');
  const paddingRaw = typeof raw.padding === 'number' ? clamp(raw.padding, 0, 160) : undefined;
  const borderRadius =
    typeof raw.borderRadius === 'number'
      ? raw.borderRadius
      : typeof raw.border_radius === 'number'
        ? raw.border_radius
        : 10;

  const kfs = normalizeBlueprintKeyframes(
    raw.keyframes,
    id,
    { x: xPct, y: yPct, scale, rotation: rotationDeg, opacity: 1 },
    sceneStart,
    duration
  );

  const rawPurpose = cleanText(raw.purpose) as SceneShapePurpose | '';
  const validPurpose: SceneShapePurpose | undefined =
    rawPurpose === 'photo_frame' ||
    rawPurpose === 'text_backdrop' ||
    rawPurpose === 'timeline_divider' ||
    rawPurpose === 'focus_callout'
      ? rawPurpose
      : undefined;

  return {
    id,
    name: cleanText(raw.name) || 'Penanda Visual',
    ...(validPurpose ? { purpose: validPurpose } : {}),
    shape:
      raw.shape === 'ellipse' || raw.shape === 'triangle' || raw.shape === 'line'
        ? raw.shape
        : 'rectangle',
    xPct: clamp(xPct, 0, 100),
    yPct: clamp(yPct, 0, 100),
    widthPct: clamp(widthPct, 1, 100),
    heightPct: clamp(heightPct, 1, 100),
    rotationDeg,
    scale,
    fillColor,
    fillOpacity,
    strokeColor,
    strokeWidth: clamp(strokeWidth, 0, 24),
    strokeStyle,
    strokeOpacity,
    ...(typeof paddingRaw === 'number' ? { padding: paddingRaw } : {}),
    borderRadius: clamp(borderRadius, 0, 120),
    visibleFromSec: timing.fromSec,
    visibleToSec: timing.toSec,
    ...(timing.cueId ? { cueId: timing.cueId } : {}),
    ...(raw.transition_in ? { transitionIn: objectTransitionForShot(raw.transition_in) } : {}),
    ...(raw.transition_out ? { transitionOut: objectTransitionForShot(raw.transition_out) } : {}),
    ...(cleanText(raw.targetLayerId ?? raw.target_layer_id)
      ? { linkedLayerId: cleanText(raw.targetLayerId ?? raw.target_layer_id) }
      : {}),
    ...(cleanText(raw.targetTextId ?? raw.target_text_id)
      ? { linkedTextId: cleanText(raw.targetTextId ?? raw.target_text_id) }
      : {}),
    ...(kfs.length > 0 ? { keyframes: kfs } : {}),
  };
}

function normalizeBlueprintFrameBorderSpec(
  raw: BlueprintOverlayLayerInput['frame_border'] | BlueprintOverlayLayerInput['frameBorder'] | undefined
): FrameBorderSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.enabled) return null;
  const anyRaw = raw as Record<string, unknown>;
  const strokeWidth =
    typeof anyRaw.strokeWidth === 'number'
      ? anyRaw.strokeWidth
      : typeof anyRaw.stroke_width === 'number'
        ? anyRaw.stroke_width
        : undefined;
  const strokeOpacity =
    typeof anyRaw.strokeOpacity === 'number'
      ? anyRaw.strokeOpacity
      : typeof anyRaw.stroke_opacity === 'number'
        ? anyRaw.stroke_opacity
        : undefined;
  const borderRadius =
    typeof anyRaw.borderRadius === 'number'
      ? anyRaw.borderRadius
      : typeof anyRaw.border_radius === 'number'
        ? anyRaw.border_radius
        : undefined;
  const fillColor =
    typeof anyRaw.fillColor === 'string'
      ? anyRaw.fillColor
      : typeof anyRaw.fill_color === 'string'
        ? anyRaw.fill_color
        : undefined;
  const fillOpacity =
    typeof anyRaw.fillOpacity === 'number'
      ? anyRaw.fillOpacity
      : typeof anyRaw.fill_opacity === 'number'
        ? anyRaw.fill_opacity
        : undefined;
  const paddingPct =
    typeof anyRaw.paddingPct === 'number'
      ? anyRaw.paddingPct
      : typeof anyRaw.padding_pct === 'number'
        ? anyRaw.padding_pct
        : undefined;
  return {
    enabled: true,
    ...(anyRaw.shape === 'ellipse' || anyRaw.shape === 'rectangle' ? { shape: anyRaw.shape } : {}),
    ...(typeof anyRaw.color === 'string' ? { color: anyRaw.color } : {}),
    ...(typeof strokeWidth === 'number' ? { strokeWidth } : {}),
    ...(typeof strokeOpacity === 'number' ? { strokeOpacity } : {}),
    ...(typeof borderRadius === 'number' ? { borderRadius } : {}),
    ...(typeof fillColor === 'string' ? { fillColor } : {}),
    ...(typeof fillOpacity === 'number' ? { fillOpacity } : {}),
    ...(typeof paddingPct === 'number' ? { paddingPct } : {}),
  };
}

function buildScene(
  rawScene: BlueprintScene,
  index: number,
  sceneStart: number,
  duration: number,
  settings: BlueprintSubtitleSettings,
  maxWords: number,
  aspectRatio: '9:16' | '16:9'
): ComicScene {
  const shotsRaw = (Array.isArray(rawScene.shots) ? rawScene.shots : []).filter(
    (shot): shot is BlueprintShot => Boolean(shot) && typeof shot === 'object'
  );
  const markers: SceneMarker[] = [];
  const plans: SceneShotPlan[] = [];
  const shotLayers: SceneLayer[] = [];
  const extraOverlayLayers: SceneLayer[] = [];
  const draftCues: DraftCue[] = [];
  const defaultSpan = shotsRaw.length > 0 ? Math.max(0.5, duration / shotsRaw.length) : duration;
  let cursor = 0;

  const pendingShotTexts: Array<{ raw: BlueprintTextOverlayInput; span: { start: number; end: number } }> = [];
  const pendingShotShapes: Array<{ raw: BlueprintShapeInput; span: { start: number; end: number } }> = [];
  const pendingShotOverlays: Array<{ raw: BlueprintOverlayLayerInput; span: { start: number; end: number }; shotNo: string }> = [];

  shotsRaw.forEach((rawShot, i) => {
    const shotStartRaw = parseTimecode(rawShot.start);
    const shotEndRaw = parseTimecode(rawShot.end);
    const shotDuration = positiveNumber(rawShot.duration);
    const localStart = clamp(shotStartRaw !== null ? shotStartRaw - sceneStart : cursor, 0, duration);
    let localEnd = clamp(
      shotEndRaw !== null ? shotEndRaw - sceneStart : localStart + (shotDuration ?? defaultSpan),
      localStart,
      duration
    );
    if (localEnd - localStart < 0.05) localEnd = Math.min(duration, localStart + 0.05);
    cursor = localEnd;

    const shotNo =
      rawShot.shot_id != null && String(rawShot.shot_id).trim()
        ? String(rawShot.shot_id).trim()
        : String(i + 1).padStart(2, '0');
    const visualLabel = visualTypeLabel(rawShot.visual_type);
    const layerAccent = BLUEPRINT_MARKER_COLORS[i % BLUEPRINT_MARKER_COLORS.length];

    plans.push({
      id: `shot-${index + 1}-${i + 1}`,
      label: shotNo,
      startSec: round2(localStart),
      endSec: round2(localEnd),
      narration: cleanText(rawShot.narration),
      visualDescription: cleanText(rawShot.visual_description),
      visualType: cleanText(rawShot.visual_type) || undefined,
      cameraMovement: cleanText(rawShot.camera_movement) || undefined,
      transitionOut:
        typeof rawShot.transition_out === 'string'
          ? cleanText(rawShot.transition_out) || undefined
          : rawShot.transition_out && typeof rawShot.transition_out === 'object'
            ? cleanText(rawShot.transition_out.mode) || undefined
            : undefined,
      placeholderLayerId: `layer-shot-${index + 1}-${i + 1}`,
      cueIds: [],
    });

    const isFirstShot = i === 0;
    const isLastShot = i === shotsRaw.length - 1;
    const trOut = !isLastShot
      ? objectTransitionForShot(rawShot.transition_out)
      : { mode: 'none' as const, durationSec: 0 };
    const trIn = rawShot.transition_in
      ? objectTransitionForShot(rawShot.transition_in)
      : !isFirstShot
        ? { mode: 'fade' as const, durationSec: 0.25 }
        : { mode: 'none' as const, durationSec: 0 };

    const shotLayerId = `layer-shot-${index + 1}-${i + 1}`;
    const shotKeyframes = normalizeBlueprintKeyframes(
      rawShot.keyframes,
      shotLayerId,
      { x: 50, y: 50, scale: 1, rotation: 0, opacity: 1 },
      sceneStart,
      duration
    );
    const shotMotion = rawShot.motion_preset
      ? motionPresetFor(rawShot.motion_preset)
      : shotKeyframes.length > 0
        ? 'none'
        : motionPresetFor(rawShot.camera_movement);

    const shotRole: 'background' | 'object' =
      rawShot.layer_role === 'object' ? 'object' : 'background';
    const shotFit: 'cover' | 'contain' =
      rawShot.fit_mode ?? (shotRole === 'background' ? 'cover' : 'contain');

    // Setiap shot mendapat slot objek gambar sendiri, tampil hanya selama shot itu.
    shotLayers.push(
      shotPlaceholderLayer({
        id: shotLayerId,
        shotNo,
        visualLabel,
        description: cleanText(rawShot.visual_description) || cleanText(rawShot.narration),
        accent: layerAccent,
        aspectRatio,
        startSec: localStart,
        endSec: localEnd,
        sceneDurationSec: duration,
        transitionIn: trIn,
        transitionOut: trOut,
        motionPreset: shotMotion,
        motionIntensity: rawShot.motion_intensity,
        layerRole: shotRole,
        fitMode: shotFit,
        blendMode: rawShot.blend_mode ?? 'normal',
        keyframes: shotKeyframes.length > 0 ? shotKeyframes : undefined,
      })
    );

    // Kumpulkan overlay kreatif yang ditempel di dalam shot ini
    if (Array.isArray(rawShot.text_overlays)) {
      rawShot.text_overlays.forEach((ov) => {
        if (ov && typeof ov === 'object') {
          pendingShotTexts.push({ raw: ov, span: { start: localStart, end: localEnd } });
        }
      });
    }
    if (Array.isArray(rawShot.shapes)) {
      rawShot.shapes.forEach((sh) => {
        if (sh && typeof sh === 'object') {
          pendingShotShapes.push({ raw: sh, span: { start: localStart, end: localEnd } });
        }
      });
    }
    if (Array.isArray(rawShot.overlay_objects)) {
      rawShot.overlay_objects.forEach((obj) => {
        if (obj && typeof obj === 'object') {
          pendingShotOverlays.push({ raw: obj, span: { start: localStart, end: localEnd }, shotNo });
        }
      });
    }

    // Shot pembuka mulai di detik 0, jadi tidak perlu garis patokan.
    if (localStart > 0.02 && localStart < duration - 0.02) {
      markers.push({
        id: `marker-${index + 1}-${markers.length + 1}`,
        timeSec: round2(localStart),
        label: `Shot ${shotNo}${visualLabel ? ` · ${visualLabel}` : ''}`.slice(0, 80),
        color: BLUEPRINT_MARKER_COLORS[markers.length % BLUEPRINT_MARKER_COLORS.length],
        kind: 'shot',
      });
    }

    const lines = Array.isArray(rawShot.subtitles) ? rawShot.subtitles : [];
    let pushedForShot = 0;
    for (const line of lines) {
      const text = cleanText(line?.text);
      const lineStart = parseTimecode(line?.start);
      const lineEnd = parseTimecode(line?.end);
      if (!text || lineStart === null || lineEnd === null) continue;
      if (pushDraftCue(draftCues, lineStart - sceneStart, lineEnd - sceneStart, text, duration, i)) {
        pushedForShot += 1;
      }
    }

    // Jika shot tidak mencantumkan subtitles[] dan scene tidak punya subtitle_cues tingkat adegan,
    // pecah narasi shot menjadi cue pendek otomatis agar tetap terhubung 1 shot -> 1/N pecahan.
    if (pushedForShot === 0 && !Array.isArray(rawScene.subtitle_cues)) {
      const shotNar = cleanText(rawShot.narration);
      if (shotNar) {
        const words = shotNar.split(/\s+/).filter(Boolean);
        const chunks = chunkWords(words, maxWords);
        const span = Math.max(MIN_CUE_DURATION_SEC, round2(localEnd) - round2(localStart));
        let time = round2(localStart);
        for (const chunk of chunks) {
          const share = chunk.length / Math.max(1, words.length);
          const cueSpan = Math.max(MIN_CUE_DURATION_SEC, span * share);
          pushDraftCue(draftCues, time, time + cueSpan, chunk.join(' '), duration, i);
          time += cueSpan;
        }
      }
    }
  });

  // Dukungan opsional bila AI memberi subtitle_cues di tingkat adegan + cue_indexes pada shot
  if (draftCues.length === 0 && Array.isArray(rawScene.subtitle_cues)) {
    rawScene.subtitle_cues.forEach((line, li) => {
      const text = cleanText(line?.text);
      const lineStart = parseTimecode(line?.start);
      const lineEnd = parseTimecode(line?.end);
      if (!text || lineStart === null || lineEnd === null) return;
      const localMid = (lineStart - sceneStart + (lineEnd - sceneStart)) / 2;
      let ownerShotIdx = shotsRaw.findIndex(
        (rs) => Array.isArray(rs.cue_indexes) && rs.cue_indexes.includes(li)
      );
      if (ownerShotIdx < 0) {
        ownerShotIdx = plans.findIndex((p) => localMid >= p.startSec - 0.04 && localMid <= p.endSec + 0.04);
      }
      pushDraftCue(
        draftCues,
        lineStart - sceneStart,
        lineEnd - sceneStart,
        text,
        duration,
        Math.max(0, ownerShotIdx)
      );
    });
  }

  draftCues.sort((a, b) => a.start - b.start);
  const cues = draftCues.map((cue, i) => {
    const cueId = `cue-${index + 1}-${i + 1}`;
    const targetPlan = plans[cue.shotIdx];
    if (targetPlan) {
      targetPlan.cueIds = [...(targetPlan.cueIds || []), cueId];
    }
    return {
      id: cueId,
      start: round2(cue.start),
      end: round2(cue.end),
      text: cue.text,
    };
  });

  // Tambahkan patokan subtitle di titik mulai cue ke-2 dan seterusnya agar mode subtitle langsung siap diedit.
  cues.forEach((cue, ci) => {
    if (ci === 0 || cue.start <= 0.05 || cue.start >= duration - 0.05) return;
    markers.push({
      id: `marker-sub-${index + 1}-${ci + 1}`,
      timeSec: round2(cue.start),
      label: `Sub ${String(ci + 1).padStart(2, '0')}`,
      color: '#38BDF8',
      kind: 'subtitle',
    });
  });

  // Bangun textOverlays (gabungan level adegan + level shot)
  const textOverlays: SceneTextOverlay[] = [];
  (Array.isArray(rawScene.text_overlays) ? rawScene.text_overlays : []).forEach((ov, oi) => {
    if (!ov || typeof ov !== 'object') return;
    const timing = resolveOverlayTiming(ov, sceneStart, duration, plans, cues);
    textOverlays.push(
      buildTextOverlayFromBlueprint(ov, `text-bp-${index + 1}-${oi + 1}`, timing, sceneStart, duration)
    );
  });
  pendingShotTexts.forEach((entry, oi) => {
    const timing = resolveOverlayTiming(entry.raw, sceneStart, duration, plans, cues, entry.span);
    textOverlays.push(
      buildTextOverlayFromBlueprint(
        entry.raw,
        `text-bp-s-${index + 1}-${oi + 1}`,
        timing,
        sceneStart,
        duration
      )
    );
  });

  // Bangun shapes yang jelas tujuannya (gabungan level adegan + level shot)
  const shapes: SceneShapeOverlay[] = [];
  const pairingHints: PairingHint[] = [];
  const isPurposefulBlueprintShape = (shRaw: BlueprintShapeInput): boolean => {
    if (cleanText(shRaw.purpose)) return true;
    if (cleanText(shRaw.pairWith ?? shRaw.pair_with)) return true;
    if (cleanText(shRaw.targetLayerId ?? shRaw.target_layer_id)) return true;
    if (cleanText(shRaw.targetTextId ?? shRaw.target_text_id)) return true;
    if (shRaw.shape === 'line') return true;
    const nm = cleanText(shRaw.name).toLowerCase();
    return /(border|bingkai|frame|panel|backdrop|scrim|timeline|divider|garis|sorot|highlight|callout|fokus)/i.test(
      nm
    );
  };
  const registerBlueprintShape = (shRaw: BlueprintShapeInput, built: SceneShapeOverlay) => {
    if (!isPurposefulBlueprintShape(shRaw)) return;
    shapes.push(built);
    const targetName = cleanText(shRaw.pairWith ?? shRaw.pair_with);
    const targetLayerId = cleanText(shRaw.targetLayerId ?? shRaw.target_layer_id);
    const targetTextId = cleanText(shRaw.targetTextId ?? shRaw.target_text_id);
    if (targetName || targetLayerId || targetTextId) {
      pairingHints.push({
        shapeId: built.id,
        ...(targetName ? { targetName } : {}),
        ...(targetLayerId ? { targetLayerId } : {}),
        ...(targetTextId ? { targetTextId } : {}),
      });
    }
  };
  (Array.isArray(rawScene.shapes) ? rawScene.shapes : []).forEach((sh, si) => {
    if (!sh || typeof sh !== 'object') return;
    const timing = resolveOverlayTiming(sh, sceneStart, duration, plans, cues);
    registerBlueprintShape(
      sh,
      buildShapeFromBlueprint(sh, `shape-bp-${index + 1}-${si + 1}`, timing, sceneStart, duration)
    );
  });
  pendingShotShapes.forEach((entry, si) => {
    const timing = resolveOverlayTiming(entry.raw, sceneStart, duration, plans, cues, entry.span);
    registerBlueprintShape(
      entry.raw,
      buildShapeFromBlueprint(
        entry.raw,
        `shape-bp-s-${index + 1}-${si + 1}`,
        timing,
        sceneStart,
        duration
      )
    );
  });

  // Bangun objek gambar tambahan (overlay_objects level adegan + level shot)
  const allOverlayInputs = [
    ...(Array.isArray(rawScene.overlay_objects) ? rawScene.overlay_objects : []).map((raw) => ({
      raw,
      span: undefined as { start: number; end: number } | undefined,
      shotNo: 'OBJ',
    })),
    ...pendingShotOverlays,
  ];
  allOverlayInputs.forEach((entry, oi) => {
    const raw = entry.raw;
    if (!raw || typeof raw !== 'object') return;
    const timing = resolveOverlayTiming(raw, sceneStart, duration, plans, cues, entry.span);
    const id = `layer-obj-bp-${index + 1}-${oi + 1}`;
    const role = raw.layer_role === 'background' ? 'background' : 'object';
    const fitMode = raw.fit_mode ?? (role === 'background' ? 'cover' : 'contain');
    const x = typeof raw.x === 'number' ? clamp(raw.x, -50, 150) : 50;
    const y = typeof raw.y === 'number' ? clamp(raw.y, -50, 150) : 45;
    const scale = typeof raw.scale === 'number' ? clamp(raw.scale, 0, 10) : 0.48;
    const rotation = typeof raw.rotation === 'number' ? raw.rotation : 0;
    const opacity = typeof raw.opacity === 'number' ? clamp(raw.opacity, 0, 1) : 1;
    const kfs = normalizeBlueprintKeyframes(
      raw.keyframes,
      id,
      { x, y, scale, rotation, opacity },
      sceneStart,
      duration
    );
    const visualLabel = visualTypeLabel(raw.visual_type) || 'Objek Overlay';
    const layer = shotPlaceholderLayer({
      id,
      shotNo: entry.shotNo,
      visualLabel,
      description: cleanText(raw.visual_description) || cleanText(raw.name) || 'Objek overlay visual',
      accent: BLUEPRINT_MARKER_COLORS[(oi + 2) % BLUEPRINT_MARKER_COLORS.length],
      aspectRatio,
      startSec: timing.fromSec,
      endSec: timing.toSec ?? duration,
      sceneDurationSec: duration,
      transitionIn: raw.transition_in
        ? objectTransitionForShot(raw.transition_in)
        : { mode: 'fade', durationSec: 0.25 },
      transitionOut: raw.transition_out
        ? objectTransitionForShot(raw.transition_out)
        : { mode: 'fade', durationSec: 0.2 },
      motionPreset: raw.motion_preset ? motionPresetFor(raw.motion_preset) : 'none',
      motionIntensity: raw.motion_intensity,
      layerRole: role,
      fitMode,
      blendMode: raw.blend_mode ?? 'normal',
      keyframes:
        kfs.length > 0
          ? kfs
          : [{ id: `${id}-kf-0`, time: 0, x, y, scale, rotation, opacity, easing: 'easeInOut' }],
      nameOverride: cleanText(raw.name) || `Objek ${oi + 1}`,
    });
    if (cleanText(raw.image_src)) {
      layer.imageSrc = cleanText(raw.image_src);
    }
    if (timing.cueId) layer.cueId = timing.cueId;
    const rawBorderWidth =
      typeof raw.borderWidth === 'number'
        ? raw.borderWidth
        : typeof raw.border_width === 'number'
          ? raw.border_width
          : undefined;
    const rawBorderEnabled =
      typeof raw.borderEnabled === 'boolean'
        ? raw.borderEnabled
        : typeof raw.border_enabled === 'boolean'
          ? raw.border_enabled
          : typeof rawBorderWidth === 'number'
            ? rawBorderWidth > 0
            : undefined;
    if (rawBorderEnabled !== undefined) layer.borderEnabled = rawBorderEnabled;
    if (typeof (raw.borderColor ?? raw.border_color) === 'string') {
      layer.borderColor = hexOr(raw.borderColor ?? raw.border_color, '#F8FAFC');
    }
    if (typeof rawBorderWidth === 'number') {
      layer.borderWidth = clamp(rawBorderWidth, 0, 48);
    } else if (rawBorderEnabled) {
      layer.borderWidth = 4;
    }
    if (raw.borderStyle ?? raw.border_style) {
      layer.borderStyle = normalizeObjectBorderStyle(raw.borderStyle ?? raw.border_style, 'solid');
    }
    const rawBorderOpacity =
      typeof raw.borderOpacity === 'number'
        ? raw.borderOpacity
        : typeof raw.border_opacity === 'number'
          ? raw.border_opacity
          : undefined;
    if (typeof rawBorderOpacity === 'number') {
      layer.borderOpacity = clamp(rawBorderOpacity, 0, 1);
    } else if (rawBorderEnabled) {
      layer.borderOpacity = 0.9;
    }
    const rawBorderRadius =
      typeof raw.borderRadius === 'number'
        ? raw.borderRadius
        : typeof raw.border_radius === 'number'
          ? raw.border_radius
          : undefined;
    if (typeof rawBorderRadius === 'number') {
      layer.borderRadius = clamp(rawBorderRadius, 0, 240);
    }
    if (typeof raw.padding === 'number') {
      layer.padding = clamp(raw.padding, 0, 160);
    }
    const rawPadBgColor = raw.paddingBgColor ?? raw.padding_bg_color;
    if (typeof rawPadBgColor === 'string') {
      layer.paddingBgColor = hexOr(rawPadBgColor, '#0F172A');
    }
    const rawPadBgOpacity =
      typeof raw.paddingBgOpacity === 'number'
        ? raw.paddingBgOpacity
        : typeof raw.padding_bg_opacity === 'number'
          ? raw.padding_bg_opacity
          : undefined;
    if (typeof rawPadBgOpacity === 'number') {
      layer.paddingBgOpacity = clamp(rawPadBgOpacity, 0, 1);
    }
    extraOverlayLayers.push(layer);

    const fbSpec = normalizeBlueprintFrameBorderSpec(raw.frame_border ?? raw.frameBorder);
    if (fbSpec && role === 'object' && !rawBorderEnabled && typeof raw.padding !== 'number') {
      const borderShape = buildSyncedBorderShapeForLayer({
        layer,
        aspectRatio,
        sceneDurationSec: duration,
        spec: fbSpec,
        shapeId: `shape-frame-${id}`,
      });
      shapes.push(borderShape);
      pairingHints.push({ shapeId: borderShape.id, targetLayerId: layer.id });
    }
  });

  const narrationText = plans
    .map((plan) => plan.narration)
    .filter(Boolean)
    .join(' ');
  const firstShot = shotsRaw[0];
  const lastPlan = plans[plans.length - 1];

  // Camera keyframes eksplisit dari blueprint (jika ada) atau otomatis dari shot camera_movement
  const explicitCameraKeyframes: CameraKeyframe[] = Array.isArray(rawScene.camera_keyframes)
    ? rawScene.camera_keyframes
        .map((ck, cki) => {
          let t = parseTimecode(ck?.time);
          if (t === null) t = cki * 2;
          if (sceneStart > 0 && t >= sceneStart && t - sceneStart <= duration + 0.2) {
            t = t - sceneStart;
          }
          const panX = typeof ck.panX === 'number' ? ck.panX : typeof ck.pan_x === 'number' ? ck.pan_x : 0;
          const panY = typeof ck.panY === 'number' ? ck.panY : typeof ck.pan_y === 'number' ? ck.pan_y : 0;
          const easingRaw = cleanText(ck?.easing);
          const easing: KeyframeEasing =
            easingRaw === 'linear' || easingRaw === 'easeOut' || easingRaw === 'easeIn'
              ? easingRaw
              : 'easeInOut';
          return {
            id: `cam-kf-bp-${index + 1}-${cki}`,
            time: round2(clamp(t, 0, duration)),
            panX: clamp(panX, -100, 100),
            panY: clamp(panY, -100, 100),
            zoom: typeof ck?.zoom === 'number' ? clamp(ck.zoom, 0.5, 3) : 1,
            tilt: typeof ck?.tilt === 'number' ? clamp(ck.tilt, -45, 45) : 0,
            easing,
          } satisfies CameraKeyframe;
        })
        .sort((a, b) => a.time - b.time)
    : [];

  const cameraKeyframes =
    explicitCameraKeyframes.length > 0
      ? explicitCameraKeyframes
      : buildCameraKeyframesFromShots(plans, duration);

  const rawGrading = rawScene.color_grading ?? {};
  const colorGrading: ColorGrading = {
    brightness: typeof rawGrading.brightness === 'number' ? clamp(rawGrading.brightness, 0.5, 1.5) : 1,
    contrast: typeof rawGrading.contrast === 'number' ? clamp(rawGrading.contrast, 0.5, 1.5) : 1,
    saturation: typeof rawGrading.saturation === 'number' ? clamp(rawGrading.saturation, 0, 2) : 1,
    temperature: typeof rawGrading.temperature === 'number' ? clamp(rawGrading.temperature, -1, 1) : 0,
    tint: typeof rawGrading.tint === 'number' ? clamp(rawGrading.tint, -1, 1) : 0,
  };

  const builtScene: ComicScene = {
    id: `scene-naskah-${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanText(rawScene.scene_title) || `Adegan ${index + 1}`,
    yearLocation: cleanText(rawScene.year_location),
    durationSec: duration,
    narrationText,
    atmosphere: rawScene.atmosphere
      ? normalizeAtmosphere(rawScene.atmosphere, atmosphereFor(firstShot?.visual_type))
      : atmosphereFor(firstShot?.visual_type),
    transition: rawScene.transition
      ? (() => {
          const mode = normalizeSceneTransitionMode(rawScene.transition, 'dissolve');
          const explicitDur = positiveNumber(rawScene.transition_duration ?? rawScene.transitionDuration);
          const defaultDur = mode === 'page-turn' ? BOOK_PAGE_TURN_PRESET.durationSec : 0.6;
          return { mode, durationSec: clamp(explicitDur ?? defaultDur, 0.2, 2.5) };
        })()
      : transitionFor(lastPlan?.transitionOut),
    vignetteIntensity:
      typeof rawScene.vignette === 'number' ? clamp(rawScene.vignette, 0, 1) : 0.45,
    colorGrading,
    camera: { panX: 0, panY: 0, zoom: 1, tilt: 0 },
    cameraKeyframes,
    cameraSweepX: 0,
    cameraSweepY: 0,
    cameraMotionPreset:
      rawScene.camera_motion_preset
        ? motionPresetFor(rawScene.camera_motion_preset)
        : cameraKeyframes.length > 0
          ? 'none'
          : motionPresetFor(firstShot?.camera_movement),
    cameraMotionIntensity: 1,
    layers: [...shotLayers, ...extraOverlayLayers],
    ...(textOverlays.length > 0 ? { textOverlays } : {}),
    ...(shapes.length > 0 ? { shapes } : {}),
    groups: [],
    markers,
    shots: plans,
    audioObjects: [],
    subtitle: buildSubtitle(settings, cues, maxWords),
    audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
  };
  return resolveSceneLayoutCollisions(builtScene, aspectRatio, pairingHints);
}

function buildSubtitle(
  settings: BlueprintSubtitleSettings,
  cues: Array<{ id: string; start: number; end: number; text: string }>,
  maxWords: number
): SubtitleConfig {
  const fontStyle = cleanText(settings.font_style).toLowerCase();
  const fontSize =
    typeof settings.font_size === 'number'
      ? clamp(settings.font_size, 12, 72)
      : settings.font_size === 'small'
        ? 18
        : settings.font_size === 'large'
          ? 28
          : 24;
  const bgOpacity =
    typeof settings.bg_opacity === 'number'
      ? clamp(settings.bg_opacity, 0, 1)
      : /transparent|subtle/i.test(String(settings.background ?? ''))
        ? 0.45
        : 0.72;
  const bgStyle: 'box' | 'line' =
    settings.bg_style === 'line'
      ? 'line'
      : settings.bg_style === 'box'
        ? 'box'
        : /line|kalimat/i.test(String(settings.background ?? ''))
          ? 'line'
          : 'box';

  return {
    enabled: cues.length > 0,
    text: cues.map((cue) => cue.text).join(' '),
    titleTag: '',
    showTitleTag: false,
    xPct: 50,
    yPct: typeof settings.y_pct === 'number' ? clamp(settings.y_pct, 5, 95) : 83,
    widthPct: 0,
    heightPct: 0,
    fontSize,
    titleFontSize: 18,
    titleFontFamily: 'sans',
    wordByWord: Boolean(settings.word_by_word),
    maxWordsPerLine: maxWords,
    activeWordColor: hexOr(settings.active_word_color, '#FACC15'),
    timelineMode: 'manual',
    cues,
    fontFamily: fontStyle.includes('serif') ? 'serif' : fontStyle.includes('mono') ? 'mono' : 'sans',
    textAlign:
      settings.text_alignment === 'left'
        ? 'left'
        : settings.text_alignment === 'right'
          ? 'right'
          : 'center',
    textColor: hexOr(settings.text_color, '#FFFFFF'),
    bold: fontStyle ? fontStyle.includes('bold') : true,
    bgColor: hexOr(settings.bg_color, '#000000'),
    bgOpacity,
    bgStyle,
    borderColor: hexOr(settings.border_color, '#FFFFFF'),
    borderEnabled: Boolean(settings.border_enabled),
    borderStyle: normalizeObjectBorderStyle(settings.border_style, 'solid'),
    borderWidth:
      typeof settings.border_width === 'number'
        ? clamp(settings.border_width, 0, 48)
        : settings.border_enabled
          ? 4
          : 0,
    borderOpacity:
      typeof settings.border_opacity === 'number'
        ? clamp(settings.border_opacity, 0, 1)
        : settings.border_enabled
          ? 0.85
          : 0,
    borderRadius:
      typeof settings.border_radius === 'number' ? clamp(settings.border_radius, 0, 48) : 6,
    ...(typeof settings.padding === 'number' ? { padding: clamp(settings.padding, 0, 120) } : {}),
  };
}

/** Gambar placeholder bawaan (SVG) untuk slot gambar sebuah shot. */
function shotPlaceholderImage(opts: {
  shotNo: string;
  label: string;
  description: string;
  accent: string;
  aspectRatio: '9:16' | '16:9';
}): string {
  const portrait = opts.aspectRatio !== '16:9';
  const width = portrait ? 900 : 1600;
  const height = portrait ? 1600 : 900;
  const lines = wrapText(
    opts.description || 'Deskripsi visual belum diisi.',
    portrait ? 34 : 62,
    portrait ? 7 : 4
  );
  const shotY = portrait ? 660 : 400;
  const labelY = shotY + (portrait ? 86 : 76);
  const descStartY = labelY + (portrait ? 96 : 88);
  const descLineHeight = portrait ? 54 : 48;
  const descSize = portrait ? 34 : 32;

  const descriptionSvg = lines
    .map(
      (line, i) =>
        `<text x="${width / 2}" y="${descStartY + i * descLineHeight}" fill="#94A3B8" font-size="${descSize}">${escapeXml(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif" text-anchor="middle">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0F172A"/><stop offset="1" stop-color="#1E293B"/></linearGradient></defs>
<rect width="${width}" height="${height}" fill="url(#bg)"/>
<rect x="36" y="36" width="${width - 72}" height="${height - 72}" rx="28" fill="none" stroke="${opts.accent}" stroke-opacity="0.8" stroke-width="4" stroke-dasharray="20 14"/>
<text x="${width / 2}" y="${portrait ? 150 : 120}" fill="${opts.accent}" font-size="${portrait ? 26 : 24}" letter-spacing="6">PLACEHOLDER OBJEK GAMBAR</text>
<text x="${width / 2}" y="${shotY}" fill="#F8FAFC" font-size="${portrait ? 170 : 130}" font-weight="700">SHOT ${escapeXml(opts.shotNo)}</text>
<text x="${width / 2}" y="${labelY}" fill="#CBD5E1" font-size="${portrait ? 44 : 40}">${escapeXml(opts.label)}</text>
${descriptionSvg}
<text x="${width / 2}" y="${height - (portrait ? 110 : 80)}" fill="#64748B" font-size="${portrait ? 28 : 26}">Placeholder · ganti lewat panel Layer</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Bungkus teks panjang jadi beberapa baris; baris terakhir diberi elipsis bila terpotong. */
function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  let consumed = 0;
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars || !current) {
      current = candidate;
      consumed += 1;
      continue;
    }
    lines.push(current);
    current = word;
    consumed += 1;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && current) {
    lines.push(current);
    consumed = words.length;
  }
  if (consumed < words.length && lines.length > 0) {
    const last = lines[lines.length - 1];
    const shorter = last.length > maxChars - 1 ? last.slice(0, maxChars - 1) : last;
    lines[lines.length - 1] = `${shorter.trimEnd()}…`;
  }
  return lines.slice(0, maxLines);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pushDraftCue(
  cues: DraftCue[],
  startSec: number,
  endSec: number,
  text: string,
  duration: number,
  shotIdx: number
): boolean {
  let start = clamp(startSec, 0, duration);
  let end = clamp(Math.max(endSec, startSec + MIN_CUE_DURATION_SEC), 0, duration);
  if (end - start < MIN_CUE_DURATION_SEC) {
    if (start + MIN_CUE_DURATION_SEC <= duration) {
      end = start + MIN_CUE_DURATION_SEC;
    } else {
      start = Math.max(0, duration - MIN_CUE_DURATION_SEC);
      end = duration;
    }
  }
  if (end <= start) return false;
  cues.push({ start, end, text, shotIdx });
  return true;
}

function visualTypeLabel(type: unknown): string {
  const key = cleanText(type).toLowerCase();
  return VISUAL_TYPE_LABELS[key] ?? '';
}

function atmosphereFor(type: unknown): AtmosphereType {
  const value = cleanText(type).toLowerCase();
  if (value.includes('map')) return 'none';
  if (value.includes('cinematic')) return 'sunbeams';
  if (value.includes('archival')) return 'dust';
  return 'dust';
}

function motionPresetFor(movement: unknown): LayerMotionPreset {
  const value = cleanText(movement).toLowerCase();
  if (!value) return 'none';
  if (value.includes('zoom_out')) return 'ken-zoom-out';
  if (value.includes('pan_to_map') || value.includes('pan_left')) return 'pan-left';
  if (
    value.includes('pan_right') ||
    value.includes('tracking') ||
    value.includes('slow_pan') ||
    value.includes('archival_pan')
  ) {
    return 'pan-right';
  }
  if (value.includes('pan_up')) return 'pan-up';
  if (
    value.includes('zoom') ||
    value.includes('push') ||
    value.includes('aerial') ||
    value.includes('montage') ||
    value.includes('map_highlight') ||
    value.includes('map_fade')
  ) {
    return 'ken-zoom-in';
  }
  return 'none';
}

function transitionFor(transitionOut: unknown): { mode: SceneTransitionMode; durationSec: number } {
  const value = cleanText(transitionOut).toLowerCase();
  if (!value || value === 'end') return { mode: 'none', durationSec: 0 };
  const mode = normalizeSceneTransitionMode(value, 'dissolve');
  if (mode === 'none') return { mode: 'none', durationSec: 0 };
  if (value.includes('cut')) return { mode, durationSec: 0.35 };
  if (mode === 'zoom') return { mode: 'zoom', durationSec: 0.5 };
  if (mode === 'page-turn') return { mode: 'page-turn', durationSec: BOOK_PAGE_TURN_PRESET.durationSec };
  return { mode, durationSec: 0.6 };
}

export function chunkWords(words: string[], maxWords: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords));
  }
  return chunks;
}

export function prefersRealPhotoForVisual(params: {
  visualType?: string | null;
  projectStyle?: string | null;
}): boolean {
  const vt = cleanText(params.visualType).toLowerCase();
  const st = cleanText(params.projectStyle).toLowerCase();
  if (isRealPhotoVisualType(vt)) return true;
  if (
    vt.includes('illustration') ||
    vt.includes('ilustrasi') ||
    vt.includes('reconstruction') ||
    vt.includes('rekonstruksi') ||
    vt.includes('infographic') ||
    vt.includes('infografik') ||
    vt.includes('diagram') ||
    vt.includes('comic') ||
    vt.includes('komik') ||
    vt.includes('cartoon') ||
    vt.includes('anime') ||
    vt.includes('animated_map') ||
    vt.includes('painting')
  ) {
    return false;
  }
  if (/(komik|comic|cartoon|kartun|anime|manga|fantasi|fantasy|gouache|watercolor)/i.test(st)) {
    return false;
  }
  // Untuk dokumenter, berita, investigasi, kronologi, sejarah nyata, edukasi, atau topik umum:
  // utamakan foto/dokumen nyata terlebih dahulu agar visual realistis.
  return true;
}

export function sanitizeTextOverlayGeometry(params: {
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  fontSize?: number;
  aspectRatio: '9:16' | '16:9';
  text?: string;
}): { xPct: number; yPct: number; widthPct: number; fontSize: number } {
  const isPortrait = params.aspectRatio !== '16:9';
  const rawW = typeof params.widthPct === 'number' && Number.isFinite(params.widthPct)
    ? params.widthPct
    : isPortrait
      ? 78
      : 54;
  const textLen = cleanText(params.text).length;
  const minW = textLen > 24 ? (isPortrait ? 58 : 40) : isPortrait ? 36 : 24;
  const maxW = isPortrait ? 86 : 74;
  const widthPct = round2(clamp(rawW, minW, maxW));

  const rawFont = typeof params.fontSize === 'number' && Number.isFinite(params.fontSize)
    ? params.fontSize
    : isPortrait
      ? 24
      : 26;
  // TITLE_FONT_SCALE = 2: fontSize 24 => 48px di kanvas 1080p. Jaga agar tidak raksasa/terpotong.
  const fontSize = Math.round(clamp(rawFont, 16, isPortrait ? 34 : 38));

  const halfW = widthPct / 2;
  const minX = Math.min(48, Math.max(8, halfW + 4));
  const maxX = Math.max(52, Math.min(92, 96 - halfW));
  const rawX = typeof params.xPct === 'number' && Number.isFinite(params.xPct) ? params.xPct : 50;
  const xPct = round2(clamp(rawX, minX, maxX));

  const rawY = typeof params.yPct === 'number' && Number.isFinite(params.yPct) ? params.yPct : 20;
  // Hindari zona subtitle di bagian bawah frame (yPct ~ 74..96) & margin atas (< 11)
  const yPct = round2(rawY > 68 ? (isPortrait ? 65 : 67) : clamp(rawY, 12, 68));

  return { xPct, yPct, widthPct, fontSize };
}

export function sanitizeShapeGeometry(params: {
  shape: SceneShapeKind;
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  heightPct?: number;
  scale?: number;
  aspectRatio: '9:16' | '16:9';
}): { xPct: number; yPct: number; widthPct: number; heightPct: number; scale: number } {
  const isPortrait = params.aspectRatio !== '16:9';
  const rawScale = typeof params.scale === 'number' && Number.isFinite(params.scale) ? params.scale : 1;
  const scale = round2(clamp(rawScale, 0.2, 2.5));

  if (params.shape === 'line') {
    const widthPct = round2(
      clamp(typeof params.widthPct === 'number' && Number.isFinite(params.widthPct) ? params.widthPct : isPortrait ? 62 : 44, 14, 84)
    );
    const heightPct = round2(
      clamp(typeof params.heightPct === 'number' && Number.isFinite(params.heightPct) ? params.heightPct : 1.5, 0.4, 3)
    );
    const halfW = (widthPct * Math.min(scale, 1.4)) / 2;
    const minX = Math.min(48, Math.max(6, halfW + 4));
    const maxX = Math.max(52, Math.min(94, 96 - halfW));
    const xPct = round2(clamp(typeof params.xPct === 'number' ? params.xPct : 50, minX, maxX));
    const rawY = typeof params.yPct === 'number' ? params.yPct : 32;
    const yPct = round2(rawY > 71 ? (isPortrait ? 68 : 70) : clamp(rawY, 8, 71));
    return { xPct, yPct, widthPct, heightPct, scale };
  }

  let widthPct = clamp(
    typeof params.widthPct === 'number' && Number.isFinite(params.widthPct)
      ? params.widthPct
      : isPortrait
        ? 44
        : 28,
    10,
    isPortrait ? 84 : 70
  );
  let heightPct = clamp(
    typeof params.heightPct === 'number' && Number.isFinite(params.heightPct)
      ? params.heightPct
      : isPortrait
        ? 22
        : 30,
    6,
    isPortrait ? 52 : 64
  );

  // Jika AI menulis lingkaran (ellipse) dengan persen lebar & tinggi yang sama, koreksi agar tidak lonjong
  if (params.shape === 'ellipse' && Math.abs(widthPct - heightPct) <= 3) {
    heightPct = isPortrait
      ? clamp(widthPct * (9 / 16), 6, 48)
      : clamp(widthPct * (16 / 9), 10, 62);
  }

  widthPct = round2(widthPct);
  heightPct = round2(heightPct);

  const halfW = (widthPct * Math.min(scale, 1.3)) / 2;
  const minX = Math.min(48, Math.max(6, halfW + 4));
  const maxX = Math.max(52, Math.min(94, 96 - halfW));
  const xPct = round2(clamp(typeof params.xPct === 'number' ? params.xPct : 50, minX, maxX));

  const halfH = (heightPct * Math.min(scale, 1.3)) / 2;
  const minY = Math.min(45, Math.max(8, halfH + 6));
  const maxY = Math.max(46, Math.min(68, 72 - halfH));
  const rawY = typeof params.yPct === 'number' ? params.yPct : 44;
  const yPct = round2(rawY > 70 ? maxY : clamp(rawY, minY, maxY));

  return { xPct, yPct, widthPct, heightPct, scale };
}

export function sanitizeLayerGeometry(params: {
  x?: number;
  y?: number;
  scale?: number;
  layerRole: 'background' | 'object';
  fitMode: 'cover' | 'contain';
  aspectRatio: '9:16' | '16:9';
}): { x: number; y: number; scale: number } {
  const isBg = params.layerRole === 'background' || params.fitMode === 'cover';
  if (isBg) {
    return {
      x: round2(clamp(typeof params.x === 'number' && Number.isFinite(params.x) ? params.x : 50, 35, 65)),
      y: round2(clamp(typeof params.y === 'number' && Number.isFinite(params.y) ? params.y : 50, 35, 65)),
      scale: round2(clamp(typeof params.scale === 'number' && Number.isFinite(params.scale) ? params.scale : 1, 0.85, 2.2)),
    };
  }
  const isPortrait = params.aspectRatio !== '16:9';
  const defaultObjScale = isPortrait ? 0.58 : 0.48;
  const rawScale = typeof params.scale === 'number' && Number.isFinite(params.scale) ? params.scale : defaultObjScale;
  // Layer object memiliki kotak dasar 78%: skala 1 hampir memenuhi layar, jadi clamp ke rentang wajar
  const normalizedScale = rawScale >= 0.95 ? defaultObjScale : clamp(rawScale, 0.25, 0.85);
  return {
    x: round2(clamp(typeof params.x === 'number' && Number.isFinite(params.x) ? params.x : 50, 18, 82)),
    y: round2(clamp(typeof params.y === 'number' && Number.isFinite(params.y) ? params.y : 42, 16, 66)),
    scale: round2(normalizedScale),
  };
}

export function normalizeAnchoredKeyframes(params: {
  rawKfs: unknown;
  idPrefix: string;
  fallback: { x: number; y: number; scale: number; rotation: number; opacity: number };
  windowFromSec: number;
  windowToSec: number | null;
  sceneDurationSec: number;
  clampMode?: 'background' | 'object' | 'text' | 'shape' | 'none';
  aspectRatio?: '9:16' | '16:9';
}): LayerKeyframe[] {
  const { rawKfs, idPrefix, fallback } = params;
  if (!Array.isArray(rawKfs) || rawKfs.length === 0) return [];

  const sceneDur = Math.max(0.5, params.sceneDurationSec || 7);
  const fromSec = round2(Math.max(0, Math.min(sceneDur - 0.1, params.windowFromSec || 0)));
  const toSec = round2(
    typeof params.windowToSec === 'number' && Number.isFinite(params.windowToSec)
      ? Math.max(fromSec + 0.12, Math.min(sceneDur, params.windowToSec))
      : sceneDur
  );
  const spanSec = Math.max(0.12, toSec - fromSec);

  const parsedTimes = rawKfs.map((k: any, ki: number) => {
    const t = typeof k?.time === 'number' && Number.isFinite(k.time) ? Math.max(0, k.time) : ki * 0.4;
    return t;
  });
  const minRaw = Math.min(...parsedTimes);
  const maxRaw = Math.max(...parsedTimes);

  // Deteksi apakah AI menulis keyframe dalam waktu relatif (0..durasiShot) meski objek baru muncul di fromSec > 0
  const looksRelativeToZero = fromSec > 0.15 && minRaw < fromSec - 0.1 && maxRaw <= spanSec + 0.5;
  const isPortrait = params.aspectRatio !== '16:9';

  const mapped: LayerKeyframe[] = rawKfs.map((k: any, ki: number) => {
    const rawT = parsedTimes[ki];
    let t = looksRelativeToZero ? fromSec + rawT : rawT;
    t = round2(clamp(t, fromSec, toSec));

    let x = typeof k?.x === 'number' && Number.isFinite(k.x) ? k.x : fallback.x;
    let y = typeof k?.y === 'number' && Number.isFinite(k.y) ? k.y : fallback.y;
    let scale = typeof k?.scale === 'number' && Number.isFinite(k.scale) ? clamp(k.scale, 0, 10) : fallback.scale;

    if (params.clampMode === 'text') {
      x = round2(clamp(x, 10, 90));
      y = round2(y > 68 ? (isPortrait ? 65 : 67) : clamp(y, 10, 68));
      scale = round2(clamp(scale, 0, 2.2));
    } else if (params.clampMode === 'shape') {
      x = round2(clamp(x, 6, 94));
      y = round2(y > 71 ? (isPortrait ? 68 : 70) : clamp(y, 8, 71));
      scale = round2(clamp(scale, 0, 3));
    } else if (params.clampMode === 'object') {
      x = round2(clamp(x, 10, 90));
      y = round2(clamp(y, 12, 72));
      if (scale > 0.95) scale = round2(fallback.scale);
    } else if (params.clampMode === 'background') {
      x = round2(clamp(x, 30, 70));
      y = round2(clamp(y, 30, 70));
      scale = round2(clamp(scale, 0.75, 2.5));
    }

    const easingRaw = cleanText(k?.easing);
    const easing: KeyframeEasing =
      easingRaw === 'linear' ||
      easingRaw === 'easeInOut' ||
      easingRaw === 'easeOut' ||
      easingRaw === 'easeIn' ||
      easingRaw === 'bezier'
        ? easingRaw
        : 'easeInOut';

    return {
      id: `${idPrefix}-kf-${ki}-${Date.now()}`,
      time: t,
      x,
      y,
      scale,
      ...(typeof k?.scaleX === 'number' ? { scaleX: clamp(k.scaleX, 0, 10) } : {}),
      ...(typeof k?.scaleY === 'number' ? { scaleY: clamp(k.scaleY, 0, 10) } : {}),
      rotation: typeof k?.rotation === 'number' && Number.isFinite(k.rotation) ? clamp(k.rotation, -360, 360) : fallback.rotation,
      opacity: typeof k?.opacity === 'number' && Number.isFinite(k.opacity) ? clamp(k.opacity, 0, 1) : fallback.opacity,
      easing,
      ...(typeof k?.animation === 'string' ? { animation: k.animation as LayerKeyframe['animation'] } : {}),
    };
  });

  mapped.sort((a, b) => a.time - b.time);

  // Deduplikasi timestamp identik sambil menjaga keyframe awal & akhir
  const deduped: LayerKeyframe[] = [];
  for (const kf of mapped) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.time - kf.time) < 0.03) {
      deduped[deduped.length - 1] = { ...kf, time: prev.time };
    } else {
      deduped.push(kf);
    }
  }
  return deduped;
}

export function buildAnchoredEntranceKeyframes(params: {
  idPrefix: string;
  x: number;
  y: number;
  scale: number;
  rotation?: number;
  fromSec: number;
  toSec: number | null;
  sceneDurationSec: number;
  style?: 'pop' | 'slide-up' | 'fade-scale';
}): LayerKeyframe[] {
  const sceneDur = Math.max(0.5, params.sceneDurationSec || 7);
  const fromSec = round2(Math.max(0, Math.min(sceneDur - 0.15, params.fromSec || 0)));
  const toSec = round2(
    typeof params.toSec === 'number' && Number.isFinite(params.toSec)
      ? Math.max(fromSec + 0.15, Math.min(sceneDur, params.toSec))
      : sceneDur
  );
  const settleTime = round2(Math.min(toSec, fromSec + Math.min(0.35, Math.max(0.14, (toSec - fromSec) * 0.3))));
  const rot = params.rotation ?? 0;
  const style = params.style ?? 'pop';
  return [
    {
      id: `${params.idPrefix}-kf-0`,
      time: fromSec,
      x: params.x,
      y: style === 'slide-up' ? round2(clamp(params.y + 4, 10, 70)) : params.y,
      scale: style === 'pop' ? round2(Math.max(0.7, params.scale * 0.78)) : round2(Math.max(0.88, params.scale * 0.92)),
      rotation: rot,
      opacity: 0,
      easing: 'easeOut',
    },
    {
      id: `${params.idPrefix}-kf-1`,
      time: settleTime,
      x: params.x,
      y: params.y,
      scale: params.scale,
      rotation: rot,
      opacity: 1,
      easing: 'easeInOut',
    },
  ];
}

export function pickDefaultShotMotionPreset(shotIndex: number): LayerMotionPreset {
  const presets: LayerMotionPreset[] = ['ken-zoom-in', 'pan-right', 'ken-zoom-out', 'pan-left'];
  return presets[Math.abs(shotIndex) % presets.length];
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function hexOr(value: unknown, fallback: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toUpperCase() : fallback;
}

function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
