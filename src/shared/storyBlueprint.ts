import type {
  AtmosphereType,
  CameraKeyframe,
  ComicProject,
  ComicScene,
  LayerMotionPreset,
  ObjectTransitionConfig,
  SceneLayer,
  SceneMarker,
  SceneShotPlan,
  SceneTransitionMode,
  SubtitleConfig,
} from './comicTypes.ts';

/** Warna patokan mengikuti siklus yang dipakai timeline. */
export const BLUEPRINT_MARKER_COLORS = ['#F59E0B', '#38BDF8', '#34D399', '#FB7185', '#A78BFA'];

const FALLBACK_SCENE_DURATION_SEC = 7;
const MIN_CUE_DURATION_SEC = 0.1;

export interface BlueprintSubtitleLine {
  text?: string;
  start?: string | number;
  end?: string | number;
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
  transition_out?: string;
  subtitles?: BlueprintSubtitleLine[];
  cue_indexes?: number[];
}

export interface BlueprintScene {
  scene_id?: string | number;
  scene_title?: string;
  start?: string | number;
  end?: string | number;
  duration?: number;
  purpose?: string;
  atmosphere?: string;
  transition?: string;
  subtitle_cues?: BlueprintSubtitleLine[];
  shots?: BlueprintShot[];
}

export interface BlueprintSubtitleSettings {
  max_words_per_segment?: number;
  max_lines?: number;
  font_style?: string;
  font_size?: string;
  text_alignment?: string;
  text_color?: string;
  background?: string;
}

export interface StoryBlueprint {
  project?: {
    title?: string;
    category?: string;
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
  archival_photography: 'Foto arsip',
  archival_photography_or_reconstruction: 'Arsip / rekonstruksi',
  archival_documentary: 'Arsip dokumenter',
  historical_reconstruction: 'Rekonstruksi sejarah',
  documentary_photography: 'Foto dokumenter',
  cinematic_photography: 'Sinematik',
  cinematic_documentary: 'Dokumenter sinematik',
};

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
]);

export function normalizeAtmosphere(value: unknown, fallback: AtmosphereType = 'none'): AtmosphereType {
  const raw = cleanText(value).toLowerCase();
  if (!raw) return fallback;
  if (VALID_ATMOSPHERES.has(raw as AtmosphereType)) return raw as AtmosphereType;
  if (raw === 'fog' || raw === 'mist' || raw === 'haze') return 'dust';
  if (raw === 'fire' || raw === 'sparks') return 'embers';
  if (raw === 'sun' || raw === 'light') return 'sunbeams';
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

  return {
    id: `proj-naskah-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanText(projectMeta.title) || 'Naskah Impor',
    subtitle:
      [cleanText(projectMeta.category), cleanText(projectMeta.visual_style)].filter(Boolean).join(' · ') ||
      'Naskah impor',
    aspectRatio: projectMeta.aspect_ratio === '16:9' ? '16:9' : '9:16',
    globalSubtitleEnabled: true,
    ttsProvider: 'edge-tts',
    ttsVoice: /male|pria|deep/i.test(narrationStyle) ? 'id-ID-ArdiNeural' : 'id-ID-GadisNeural',
    aiImageProvider: 'pollinations-flux',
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
  const value = cleanText(transitionOut).toLowerCase().replace(/_/g, '-');
  if (!value || value === 'end' || value === 'none') {
    return { mode: 'none', durationSec: 0 };
  }
  if (value.includes('zoom')) return { mode: 'zoom-in', durationSec: 0.35 };
  if (value.includes('slide-right') || value.includes('wipe-right')) {
    return { mode: 'wipe-right', durationSec: 0.35 };
  }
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
}): SceneLayer {
  const startSec = round2(Math.max(0, opts.startSec));
  return {
    id: opts.id,
    name: `Shot ${opts.shotNo}${opts.visualLabel ? ` · ${opts.visualLabel}` : ''}`.slice(0, 60),
    imageSrc: shotPlaceholderImage({
      shotNo: opts.shotNo,
      label: opts.visualLabel || 'Objek gambar',
      description: opts.description,
      accent: opts.accent,
      aspectRatio: opts.aspectRatio,
    }),
    mediaType: 'image',
    visible: true,
    layerRole: 'object',
    fitMode: 'contain',
    motionPreset: opts.motionPreset ?? 'none',
    motionIntensity: 1,
    blendMode: 'normal',
    visibleFromSec: startSec,
    visibleToSec:
      opts.endSec >= opts.sceneDurationSec - 0.02 ? null : round2(Math.max(startSec, opts.endSec)),
    ...(opts.transitionIn ? { transitionIn: opts.transitionIn } : {}),
    ...(opts.transitionOut ? { transitionOut: opts.transitionOut } : {}),
    keyframes: [
      {
        id: `${opts.id}-kf-0`,
        time: 0,
        x: 50,
        y: 50,
        scale: 1,
        rotation: 0,
        opacity: 1,
        easing: 'easeInOut',
      },
    ],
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
  const draftCues: DraftCue[] = [];
  const defaultSpan = shotsRaw.length > 0 ? Math.max(0.5, duration / shotsRaw.length) : duration;
  let cursor = 0;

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
      transitionOut: cleanText(rawShot.transition_out) || undefined,
      placeholderLayerId: `layer-shot-${index + 1}-${i + 1}`,
      cueIds: [],
    });

    const isFirstShot = i === 0;
    const isLastShot = i === shotsRaw.length - 1;
    const trOut = !isLastShot ? objectTransitionForShot(rawShot.transition_out) : { mode: 'none' as const, durationSec: 0 };
    const trIn = !isFirstShot ? { mode: 'fade' as const, durationSec: 0.25 } : { mode: 'none' as const, durationSec: 0 };

    // Setiap shot mendapat slot objek gambar sendiri, tampil hanya selama shot itu.
    shotLayers.push(
      shotPlaceholderLayer({
        id: `layer-shot-${index + 1}-${i + 1}`,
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
      })
    );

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

  const narrationText = plans
    .map((plan) => plan.narration)
    .filter(Boolean)
    .join(' ');
  const firstShot = shotsRaw[0];
  const lastPlan = plans[plans.length - 1];
  const cameraKeyframes = buildCameraKeyframesFromShots(plans, duration);

  return {
    id: `scene-naskah-${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanText(rawScene.scene_title) || `Adegan ${index + 1}`,
    yearLocation: '',
    durationSec: duration,
    narrationText,
    atmosphere: rawScene.atmosphere
      ? normalizeAtmosphere(rawScene.atmosphere, atmosphereFor(firstShot?.visual_type))
      : atmosphereFor(firstShot?.visual_type),
    transition: rawScene.transition
      ? { mode: normalizeSceneTransitionMode(rawScene.transition, 'dissolve'), durationSec: 0.6 }
      : transitionFor(lastPlan?.transitionOut),
    vignetteIntensity: 0.45,
    colorGrading: { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 },
    camera: { panX: 0, panY: 0, zoom: 1, tilt: 0 },
    cameraKeyframes,
    cameraSweepX: 0,
    cameraSweepY: 0,
    cameraMotionPreset: cameraKeyframes.length > 0 ? 'none' : motionPresetFor(firstShot?.camera_movement),
    cameraMotionIntensity: 1,
    layers: shotLayers,
    groups: [],
    markers,
    shots: plans,
    audioObjects: [],
    subtitle: buildSubtitle(settings, cues, maxWords),
    audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
  };
}

function buildSubtitle(
  settings: BlueprintSubtitleSettings,
  cues: Array<{ id: string; start: number; end: number; text: string }>,
  maxWords: number
): SubtitleConfig {
  const fontStyle = cleanText(settings.font_style).toLowerCase();
  const fontSize =
    settings.font_size === 'small' ? 18 : settings.font_size === 'large' ? 28 : 24;
  const bgOpacity = /transparent|subtle/i.test(String(settings.background ?? '')) ? 0.45 : 0.6;

  return {
    enabled: cues.length > 0,
    text: cues.map((cue) => cue.text).join(' '),
    titleTag: '',
    showTitleTag: false,
    xPct: 50,
    yPct: 83,
    widthPct: 0,
    heightPct: 0,
    fontSize,
    titleFontSize: 18,
    titleFontFamily: 'sans',
    wordByWord: false,
    maxWordsPerLine: maxWords,
    activeWordColor: '#FACC15',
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
    bgColor: '#000000',
    bgOpacity,
    borderColor: '#FFFFFF',
    borderEnabled: false,
    borderWidth: 0,
    borderOpacity: 0,
    borderRadius: 6,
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
  return { mode, durationSec: 0.6 };
}

export function chunkWords(words: string[], maxWords: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords));
  }
  return chunks;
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
