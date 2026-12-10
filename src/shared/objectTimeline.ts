import type {
  ComicScene,
  LayerKeyframe,
  ObjectTransitionConfig,
  SceneLayer,
  SceneMarker,
  SceneShapeOverlay,
  SceneTextOverlay,
} from './comicTypes.ts';
import { evaluateKeyframesAtTime } from './motionEngine.ts';
import { evaluateObjectTransitionAtTime } from './sceneTransitions.ts';

export type SelectableTimelineTarget =
  | { kind: 'layer'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'shape'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'group'; id: string };

/**
 * Menghitung titik waktu lokal (detik) di mana suatu objek pada adegan pertama kali terlihat/terdengar.
 * Dipakai saat objek diklik di daftar objek adegan agar playhead otomatis menuju ke titik tersebut.
 */
function resolveVisualObjectFirstVisibleSec(
  obj: {
    visibleFromSec?: number;
    visibleToSec?: number | null;
    transitionIn?: ObjectTransitionConfig;
    transitionOut?: ObjectTransitionConfig;
    keyframes?: Array<{
      id?: string;
      time: number;
      x: number;
      y: number;
      scale: number;
      rotation: number;
      opacity: number;
      easing: any;
      bezierCp?: [number, number, number, number];
    }>;
  },
  durationSec: number
): number {
  const dur = Math.max(0.5, durationSec || 6);
  const visFrom = Math.max(0, Math.min(dur - 0.05, Number(obj.visibleFromSec ?? 0) || 0));
  const rawVisTo = typeof obj.visibleToSec === 'number' ? obj.visibleToSec : dur;
  const visTo = Math.max(visFrom + 0.05, Math.min(dur, rawVisTo));

  let candidate = visFrom;

  // Jika keyframe memulai dengan opasitas nol (mis. baru muncul lewat fade keyframe di tengah shot),
  // cari titik paling awal saat opasitas menembus > 0.05 di dalam rentang tampilnya.
  const rawKfs = obj.keyframes || [];
  if (rawKfs.length > 0) {
    const kfs: LayerKeyframe[] = rawKfs.map((k, idx) => ({
      ...k,
      id: k.id ?? `kf-${idx}`,
    }));
    const startEval = evaluateKeyframesAtTime(kfs, candidate);
    if (startEval.opacity <= 0.02 || startEval.scale <= 0.005) {
      const steps = Math.min(240, Math.max(20, Math.ceil((visTo - candidate) * 20)));
      const dt = (visTo - candidate) / steps;
      for (let i = 1; i <= steps; i++) {
        const probe = candidate + dt * i;
        const ev = evaluateKeyframesAtTime(kfs, probe);
        if (ev.opacity > 0.05 && ev.scale > 0.01) {
          candidate = probe;
          break;
        }
      }
    }
  }

  // Jika objek memakai transitionIn yang mulai dari 0% (fade / zoom / wipe),
  // majukan sedikit (~0.10s atau 35% durasi transisi) agar objek langsung tampak di kanvas.
  const tr = evaluateObjectTransitionAtTime({
    timeSec: candidate,
    visibleFromSec: obj.visibleFromSec,
    visibleToSec: obj.visibleToSec,
    sceneDurationSec: dur,
    transitionIn: obj.transitionIn,
    transitionOut: obj.transitionOut,
  });
  const fullyClipped =
    tr.clipInset !== null &&
    (tr.clipInset[0] + tr.clipInset[2] >= 95 || tr.clipInset[1] + tr.clipInset[3] >= 95);
  if (tr.opacity < 0.08 || tr.scale < 0.05 || fullyClipped) {
    const inDur = Math.max(0.08, obj.transitionIn?.durationSec ?? 0.3);
    const nudge = Math.min(0.14, inDur * 0.35);
    candidate = Math.min(visTo - 0.02, candidate + nudge);
  }

  return Math.round(Math.max(0, Math.min(dur - 0.02, candidate)) * 100) / 100;
}

export function resolveObjectFirstVisibleTimeSec(
  scene: ComicScene | undefined,
  target: SelectableTimelineTarget,
  sceneDurationSec?: number
): number {
  if (!scene) return 0;
  const dur = Math.max(0.5, sceneDurationSec ?? scene.durationSec ?? 6);

  if (target.kind === 'audio') {
    const aud = (scene.audioObjects || []).find((a) => a.id === target.id);
    if (!aud) return 0;
    return Math.round(Math.max(0, Math.min(dur - 0.05, Number(aud.startSec ?? 0) || 0)) * 100) / 100;
  }

  if (target.kind === 'layer') {
    const layer = (scene.layers || []).find((l) => l.id === target.id);
    if (!layer) return 0;
    return resolveVisualObjectFirstVisibleSec(layer, dur);
  }

  if (target.kind === 'text') {
    const text = (scene.textOverlays || []).find((t) => t.id === target.id);
    if (!text) return 0;
    return resolveVisualObjectFirstVisibleSec(text, dur);
  }

  if (target.kind === 'shape') {
    const shape = (scene.shapes || []).find((s) => s.id === target.id);
    if (!shape) return 0;
    return resolveVisualObjectFirstVisibleSec(shape, dur);
  }

  // Group: ambil titik tampil paling awal di antara anggota visual grup
  const members: Array<SceneLayer | SceneTextOverlay | SceneShapeOverlay> = [
    ...(scene.layers || []).filter((l) => l.groupId === target.id && l.visible),
    ...(scene.textOverlays || []).filter((t) => t.groupId === target.id && t.enabled !== false),
    ...(scene.shapes || []).filter((s) => s.groupId === target.id),
  ];
  if (members.length === 0) return 0;
  return members.reduce(
    (earliest, item) => Math.min(earliest, resolveVisualObjectFirstVisibleSec(item, dur)),
    dur
  );
}

export interface TimelineSnapTarget {
  timeSec: number;
  kind: 'marker' | 'playhead' | 'object-edge' | 'keyframe' | 'cue' | 'audio-edge' | 'scene-bound';
  markerId?: string;
}

export interface CollectTimelineSnapParams {
  scene: ComicScene | undefined;
  durationSec: number;
  visibleMarkers: SceneMarker[];
  playheadSec: number;
  includePlayhead?: boolean;
  excludeMarkerId?: string;
  excludeObjectId?: string;
  excludeAudioId?: string;
  excludeCueId?: string;
  excludeKeyframeId?: string;
}

export function collectTimelineSnapTargets(params: CollectTimelineSnapParams): TimelineSnapTarget[] {
  const {
    scene,
    durationSec,
    visibleMarkers,
    playheadSec,
    includePlayhead = true,
    excludeMarkerId,
    excludeObjectId,
    excludeAudioId,
    excludeCueId,
    excludeKeyframeId,
  } = params;

  const dur = Math.max(0.5, durationSec || 6);
  const targets: TimelineSnapTarget[] = [
    { timeSec: 0, kind: 'scene-bound' },
    { timeSec: dur, kind: 'scene-bound' },
  ];

  // 1. Marker / patokan waktu (prioritas tertinggi)
  for (const m of visibleMarkers) {
    if (m.id === excludeMarkerId) continue;
    targets.push({ timeSec: m.timeSec, kind: 'marker', markerId: m.id });
  }

  // 2. Playhead aktif
  if (includePlayhead && Number.isFinite(playheadSec)) {
    targets.push({ timeSec: Math.max(0, Math.min(dur, playheadSec)), kind: 'playhead' });
  }

  if (!scene) return targets;

  // 3. Tepi visibilitas & keyframe objek visual (layer, text, shape)
  const pushVisual = (
    id: string,
    from: number | undefined,
    to: number | null | undefined,
    kfs?: Array<{ id: string; time: number }>
  ) => {
    if (id !== excludeObjectId) {
      const f = Math.max(0, Math.min(dur, Number(from ?? 0) || 0));
      const t = to == null ? dur : Math.max(f, Math.min(dur, Number(to)));
      targets.push({ timeSec: f, kind: 'object-edge' });
      targets.push({ timeSec: t, kind: 'object-edge' });
    }
    if (kfs) {
      for (const kf of kfs) {
        if (kf.id === excludeKeyframeId) continue;
        targets.push({ timeSec: Math.max(0, Math.min(dur, kf.time)), kind: 'keyframe' });
      }
    }
  };

  for (const l of scene.layers || []) {
    if (!l.visible) continue;
    pushVisual(l.id, l.visibleFromSec, l.visibleToSec, l.keyframes);
  }
  for (const t of scene.textOverlays || []) {
    if (t.enabled === false) continue;
    pushVisual(t.id, t.visibleFromSec, t.visibleToSec, t.keyframes);
  }
  for (const s of scene.shapes || []) {
    pushVisual(s.id, s.visibleFromSec, s.visibleToSec, s.keyframes);
  }
  for (const ck of scene.cameraKeyframes || []) {
    if (ck.id === excludeKeyframeId) continue;
    targets.push({ timeSec: Math.max(0, Math.min(dur, ck.time)), kind: 'keyframe' });
  }

  // 4. Tepi klip audio
  for (const aud of scene.audioObjects || []) {
    if (aud.id === excludeAudioId) continue;
    const st = Math.max(0, Math.min(dur, Number(aud.startSec ?? 0) || 0));
    const len = Math.max(0.1, Number(aud.durationSec ?? 2) || 2);
    const en = Math.min(dur, st + len);
    targets.push({ timeSec: st, kind: 'audio-edge' });
    targets.push({ timeSec: en, kind: 'audio-edge' });
  }

  // 5. Tepi pecahan subtitle (cues)
  for (const cue of scene.subtitle?.cues || []) {
    if (cue.id === excludeCueId) continue;
    targets.push({ timeSec: Math.max(0, Math.min(dur, cue.start)), kind: 'cue' });
    targets.push({ timeSec: Math.max(0, Math.min(dur, cue.end)), kind: 'cue' });
  }

  return targets;
}

const TARGET_PRIORITY: Record<TimelineSnapTarget['kind'], number> = {
  marker: 0,
  playhead: 1,
  'object-edge': 2,
  'audio-edge': 2,
  keyframe: 3,
  cue: 3,
  'scene-bound': 4,
};

export interface TimelineSnapResult {
  timeSec: number;
  snappedTarget: TimelineSnapTarget | null;
  guideTimeSec: number | null;
}

export function snapTimelinePoint(
  rawTimeSec: number,
  targets: TimelineSnapTarget[],
  thresholdSec: number,
  snapEnabled: boolean,
  gridStepSec = 0.05
): TimelineSnapResult {
  if (snapEnabled && thresholdSec > 0 && targets.length > 0) {
    let best: TimelineSnapTarget | null = null;
    let bestScore = Infinity;
    for (const target of targets) {
      const dist = Math.abs(target.timeSec - rawTimeSec);
      if (dist > thresholdSec) continue;
      const priorityBias = TARGET_PRIORITY[target.kind] * 0.002;
      const score = dist + priorityBias;
      if (score < bestScore) {
        best = target;
        bestScore = score;
      }
    }
    if (best) {
      return {
        timeSec: best.timeSec,
        snappedTarget: best,
        guideTimeSec: best.timeSec,
      };
    }
  }
  const rounded = Math.round(rawTimeSec / gridStepSec) * gridStepSec;
  return {
    timeSec: Math.round(rounded * 1000) / 1000,
    snappedTarget: null,
    guideTimeSec: null,
  };
}

/**
 * Snap segmen klip (move) dengan memeriksa tepi awal MAUPUN tepi akhir klip terhadap semua target.
 */
export function snapTimelineClipRange(
  rawStartSec: number,
  clipLengthSec: number,
  durationSec: number,
  targets: TimelineSnapTarget[],
  thresholdSec: number,
  snapEnabled: boolean,
  gridStepSec = 0.05
): { startSec: number; snappedTarget: TimelineSnapTarget | null; guideTimeSec: number | null } {
  const maxStart = Math.max(0, durationSec - clipLengthSec);
  const clampedStart = Math.max(0, Math.min(maxStart, rawStartSec));

  if (snapEnabled && thresholdSec > 0 && targets.length > 0) {
    let bestStart = clampedStart;
    let bestTarget: TimelineSnapTarget | null = null;
    let bestScore = Infinity;

    for (const target of targets) {
      // Cocokkan tepi kiri klip (start)
      const distStart = Math.abs(target.timeSec - clampedStart);
      if (distStart <= thresholdSec) {
        const candidateStart = Math.max(0, Math.min(maxStart, target.timeSec));
        if (Math.abs(candidateStart - clampedStart) <= thresholdSec) {
          const score = distStart + TARGET_PRIORITY[target.kind] * 0.002;
          if (score < bestScore) {
            bestScore = score;
            bestStart = candidateStart;
            bestTarget = target;
          }
        }
      }
      // Cocokkan tepi kanan klip (start + clipLengthSec)
      const rawEnd = clampedStart + clipLengthSec;
      const distEnd = Math.abs(target.timeSec - rawEnd);
      if (distEnd <= thresholdSec) {
        const candidateStart = Math.max(0, Math.min(maxStart, target.timeSec - clipLengthSec));
        if (Math.abs(candidateStart + clipLengthSec - target.timeSec) <= 0.015) {
          const score = distEnd + TARGET_PRIORITY[target.kind] * 0.002;
          if (score < bestScore) {
            bestScore = score;
            bestStart = candidateStart;
            bestTarget = target;
          }
        }
      }
    }

    if (bestTarget) {
      return {
        startSec: Math.round(bestStart * 100) / 100,
        snappedTarget: bestTarget,
        guideTimeSec: bestTarget.timeSec,
      };
    }
  }

  const rounded = Math.round(clampedStart / gridStepSec) * gridStepSec;
  return {
    startSec: Math.round(Math.max(0, Math.min(maxStart, rounded)) * 100) / 100,
    snappedTarget: null,
    guideTimeSec: null,
  };
}
