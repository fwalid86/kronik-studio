import type {
  AspectRatioMode,
  ComicScene,
  LayerKeyframe,
  ObjectBorderStyle,
  SceneLayer,
  SceneMarker,
  SceneShapeKind,
  SceneShapeOverlay,
  SceneShapePurpose,
  SceneShotPlan,
  SceneTextOverlay,
} from './comicTypes.ts';
import { createDefaultTextOverlay } from './defaultProject.ts';
import { deriveNarrationSearchKeywords } from './narrationKeywords.ts';
import { resolveSceneLayoutCollisions } from './sceneLayoutSolver.ts';
import {
  buildAnchoredEntranceKeyframes,
  buildCameraKeyframesFromShots,
  isShotPlaceholderSrc,
  normalizeAnchoredKeyframes,
  objectTransitionForShot,
  pickDefaultShotMotionPreset,
  shotPlaceholderLayer,
} from './storyBlueprint.ts';

export interface AiCueBasedShotPlan {
  startCueIndex: number;
  endCueIndex: number;
  visualPrompt: string;
  searchKeywords?: string;
  visualType?: string;
  cameraMovement?: string;
  motionPreset?: string;
  transitionOut?: string;
}

export interface AiCueBasedOverlayObject {
  cueIndex: number;
  endCueIndex?: number;
  anchorPhrase?: string;
  contextReason?: string;
  name?: string;
  visualPrompt: string;
  searchKeywords?: string;
  visualType?: string;
  x?: number;
  y?: number;
  scale?: number;
  motionPreset?: string;
  transitionIn?: string;
  transitionOut?: string;
  borderEnabled?: boolean;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: ObjectBorderStyle;
  padding?: number;
}

export interface AiCueBasedTextOverlay {
  cueIndex: number;
  endCueIndex?: number;
  anchorPhrase?: string;
  kicker?: string;
  text: string;
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  fontSize?: number;
  accentColor?: string;
  bgColor?: string;
  bgOpacity?: number;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: ObjectBorderStyle;
  padding?: number;
}

export interface AiCueBasedShapeOverlay {
  cueIndex: number;
  endCueIndex?: number;
  anchorPhrase?: string;
  name?: string;
  purpose?: SceneShapePurpose;
  shape?: SceneShapeKind;
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  heightPct?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeStyle?: ObjectBorderStyle;
  fillColor?: string;
  fillOpacity?: number;
}

export interface AiSceneCuePlanResult {
  sceneIndex?: number;
  sceneId?: string;
  shots: AiCueBasedShotPlan[];
  overlayObjects?: AiCueBasedOverlayObject[];
  textOverlays?: AiCueBasedTextOverlay[];
  shapes?: AiCueBasedShapeOverlay[];
}

const BLUEPRINT_MARKER_COLORS = ['#6366F1', '#10B981', '#F59E0B', '#EC4899', '#38BDF8'];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function isRealPhotoType(visualType?: string): boolean {
  const v = String(visualType || '').toLowerCase();
  return /real|photo|archival|document|news|map|diagram|portrait/.test(v);
}

/**
 * Memetakan rencana shot dan sisipan objek dari AI langsung ke pecahan subtitle (`cues[]`)
 * yang timing-nya berasal dari audio Voiceover asli, sehingga:
 * - Shot tidak pernah memotong kalimat di tengah cue.
 * - Shot tidak balapan (terlalu cepat) atau tertinggal (terlalu lambat) terhadap suara.
 * - Sisipan objek muncul tepat saat kata/kalimat konteksnya (`cueIndex`) diucapkan.
 */
export function applyAiShotAndInsertPlanToScene(opts: {
  scene: ComicScene;
  sceneIndex: number;
  aspectRatio: AspectRatioMode;
  plan: AiSceneCuePlanResult | undefined | null;
  topic?: string;
}): ComicScene {
  const { scene, sceneIndex, aspectRatio, plan, topic } = opts;
  const dur = Math.max(0.8, scene.durationSec || 7);
  const cues = [...(scene.subtitle?.cues || [])].sort((a, b) => a.start - b.start);
  const cueCount = cues.length;

  // 1. Normalisasi partisi cue menjadi shot berurutan tanpa celah atau tumpang tindih
  interface NormalizedCueRange {
    startCueIndex: number;
    endCueIndex: number;
    raw: AiCueBasedShotPlan;
  }

  const rawShots = Array.isArray(plan?.shots) ? plan!.shots.filter(Boolean) : [];
  const normalizedShots: NormalizedCueRange[] = [];

  if (cueCount > 0 && rawShots.length > 0) {
    const sortedRaw = [...rawShots]
      .map((s) => ({
        ...s,
        startCueIndex: clamp(Math.round(Number(s.startCueIndex) || 0), 0, cueCount - 1),
        endCueIndex: clamp(
          Math.round(Number(s.endCueIndex ?? s.startCueIndex) || 0),
          0,
          cueCount - 1
        ),
      }))
      .sort((a, b) => a.startCueIndex - b.startCueIndex);

    let cursorCue = 0;
    for (let i = 0; i < sortedRaw.length && cursorCue < cueCount; i++) {
      const candidate = sortedRaw[i];
      const startIdx = cursorCue;
      const isLastCandidate = i === sortedRaw.length - 1;
      const desiredEnd = Math.max(startIdx, candidate.endCueIndex);
      const endIdx = isLastCandidate ? cueCount - 1 : clamp(desiredEnd, startIdx, cueCount - 1);
      normalizedShots.push({ startCueIndex: startIdx, endCueIndex: endIdx, raw: candidate });
      cursorCue = endIdx + 1;
    }

    if (normalizedShots.length > 0 && normalizedShots[normalizedShots.length - 1].endCueIndex < cueCount - 1) {
      normalizedShots[normalizedShots.length - 1].endCueIndex = cueCount - 1;
    }

    // Jaga ritme shot agar tidak balapan (<1.35s) maupun terlalu lambat (>7.5s) sambil tetap 100% di batas cue
    const rangeStartSec = (idx: number, sCue: number) => (idx === 0 ? 0 : cues[sCue].start);
    const rangeEndSec = (idx: number, eCue: number, total: number) =>
      idx === total - 1 ? dur : cues[eCue].end;

    // 1a) Pecah shot tunggal yang terlalu panjang (>7.5 detik & >=4 cue) pada batas cue tengah
    for (let si = 0; si < normalizedShots.length; si++) {
      const cur = normalizedShots[si];
      const cueSpan = cur.endCueIndex - cur.startCueIndex + 1;
      const spanStart = rangeStartSec(si, cur.startCueIndex);
      const spanEnd = rangeEndSec(si, cur.endCueIndex, normalizedShots.length);
      if (spanEnd - spanStart > 7.5 && cueSpan >= 4) {
        const midTime = (spanStart + spanEnd) / 2;
        let bestSplit = -1;
        let bestScore = Infinity;
        for (let k = cur.startCueIndex + 1; k < cur.endCueIndex - 1; k++) {
          const leftDur = cues[k].end - spanStart;
          const rightDur = spanEnd - cues[k + 1].start;
          if (leftDur < 2.0 || rightDur < 2.0) continue;
          const punctBonus = /[.,;!?]$/.test(cues[k].text.trim()) ? -0.4 : 0;
          const score = Math.abs(cues[k].end - midTime) + punctBonus;
          if (score < bestScore) {
            bestScore = score;
            bestSplit = k;
          }
        }
        if (bestSplit >= cur.startCueIndex) {
          const rightText = cues.slice(bestSplit + 1, cur.endCueIndex + 1).map((c) => c.text).join(' ');
          const secondHalf: NormalizedCueRange = {
            startCueIndex: bestSplit + 1,
            endCueIndex: cur.endCueIndex,
            raw: {
              ...cur.raw,
              startCueIndex: bestSplit + 1,
              endCueIndex: cur.endCueIndex,
              visualPrompt: rightText ? `${cur.raw.visualPrompt} (${rightText})` : cur.raw.visualPrompt,
            },
          };
          cur.endCueIndex = bestSplit;
          normalizedShots.splice(si + 1, 0, secondHalf);
        }
      }
    }

    // 1b) Gabungkan shot yang terlalu cepat (<1.35 detik) ke tetangga yang paling sesuai jika tetap <= 6.5 detik
    let mergedShort = true;
    while (mergedShort && normalizedShots.length > 1) {
      mergedShort = false;
      for (let si = 0; si < normalizedShots.length; si++) {
        const cur = normalizedShots[si];
        const spanStart = rangeStartSec(si, cur.startCueIndex);
        const spanEnd = rangeEndSec(si, cur.endCueIndex, normalizedShots.length);
        if (spanEnd - spanStart >= 1.35) continue;

        const prev = si > 0 ? normalizedShots[si - 1] : null;
        const next = si + 1 < normalizedShots.length ? normalizedShots[si + 1] : null;
        const prevMergedDur = prev
          ? spanEnd - rangeStartSec(si - 1, prev.startCueIndex)
          : Infinity;
        const nextMergedDur = next
          ? rangeEndSec(si + 1, next.endCueIndex, normalizedShots.length) - spanStart
          : Infinity;

        if (next && nextMergedDur <= 6.5 && nextMergedDur <= prevMergedDur) {
          next.startCueIndex = cur.startCueIndex;
          normalizedShots.splice(si, 1);
          mergedShort = true;
          break;
        }
        if (prev && prevMergedDur <= 6.5) {
          prev.endCueIndex = cur.endCueIndex;
          normalizedShots.splice(si, 1);
          mergedShort = true;
          break;
        }
      }
    }
  } else if (cueCount > 0) {
    // Fallback otomatis berbasis cue apabila AI tidak mengirim daftar shot
    const shotGroupSize = cueCount >= 4 ? 2 : 1;
    for (let ci = 0; ci < cueCount; ci += shotGroupSize) {
      const endIdx = Math.min(cueCount - 1, ci + shotGroupSize - 1);
      const sliceText = cues.slice(ci, endIdx + 1).map((c) => c.text).join(' ');
      normalizedShots.push({
        startCueIndex: ci,
        endCueIndex: endIdx,
        raw: {
          startCueIndex: ci,
          endCueIndex: endIdx,
          visualPrompt: sliceText || scene.narrationText || scene.title,
          visualType: 'real_photo',
          cameraMovement: normalizedShots.length % 2 === 0 ? 'slow_zoom_in' : 'pan_right',
          transitionOut: 'fade',
        },
      });
    }
  } else {
    normalizedShots.push({
      startCueIndex: 0,
      endCueIndex: 0,
      raw: rawShots[0] ?? {
        startCueIndex: 0,
        endCueIndex: 0,
        visualPrompt: scene.narrationText || scene.title,
        visualType: 'real_photo',
      },
    });
  }

  // 2. Bangun plans + shot background layers yang mengunci timing tepat ke batas cue
  const shotPlans: SceneShotPlan[] = [];
  const shotLayers: SceneLayer[] = [];
  const shotMarkers: SceneMarker[] = [];

  normalizedShots.forEach((entry, si) => {
    const isFirst = si === 0;
    const isLast = si === normalizedShots.length - 1;
    const nextEntry = !isLast ? normalizedShots[si + 1] : null;

    let startSec = 0;
    let endSec = dur;
    let shotCueIds: string[] = [];
    let shotNarration = '';

    if (cueCount > 0) {
      const firstCue = cues[entry.startCueIndex];
      const lastCue = cues[entry.endCueIndex];
      startSec = isFirst ? 0 : round2(clamp(firstCue.start, 0, dur - 0.1));
      if (isLast) {
        endSec = dur;
      } else if (nextEntry) {
        const nextFirstCue = cues[nextEntry.startCueIndex];
        // Potong pergantian shot tepat saat cue berikutnya mulai (setelah cue terakhir shot ini selesai),
        // sehingga narasi tidak pernah terpotong dan shot tidak mendahului suara.
        const rawBoundary = Math.max(lastCue.end, nextFirstCue.start);
        endSec = round2(clamp(rawBoundary, startSec + 0.25, dur - 0.15));
      }
      const sliceCues = cues.slice(entry.startCueIndex, entry.endCueIndex + 1);
      shotCueIds = sliceCues.map((c) => c.id);
      shotNarration = sliceCues.map((c) => c.text).join(' ').trim();
    } else {
      const chunkDur = dur / normalizedShots.length;
      startSec = round2(si * chunkDur);
      endSec = isLast ? dur : round2((si + 1) * chunkDur);
      shotNarration = scene.narrationText || '';
    }

    const shotNo = String(si + 1).padStart(2, '0');
    const shotId = `shot-${sceneIndex + 1}-${si + 1}`;
    const layerId = `layer-shot-${sceneIndex + 1}-${si + 1}`;
    const accent = BLUEPRINT_MARKER_COLORS[si % BLUEPRINT_MARKER_COLORS.length];
    const visualDesc = String(entry.raw.visualPrompt || shotNarration || scene.title).trim();
    const keywords = deriveNarrationSearchKeywords({
      shotNarration,
      cueText: shotNarration,
      aiSearchKeywords: entry.raw.searchKeywords,
      sceneNarration: scene.narrationText,
      topic,
    });

    shotPlans.push({
      id: shotId,
      label: shotNo,
      startSec,
      endSec,
      narration: shotNarration,
      visualDescription: visualDesc,
      ...(keywords ? { searchKeywords: keywords } : {}),
      ...(entry.raw.visualType ? { visualType: entry.raw.visualType } : {}),
      ...(entry.raw.cameraMovement ? { cameraMovement: entry.raw.cameraMovement } : {}),
      ...(entry.raw.transitionOut ? { transitionOut: entry.raw.transitionOut } : {}),
      placeholderLayerId: layerId,
      ...(shotCueIds.length > 0 ? { cueIds: shotCueIds } : {}),
      ...(cueCount > 0
        ? { startCueIndex: entry.startCueIndex, endCueIndex: entry.endCueIndex }
        : {}),
    });

    const motionPresetRaw = String(entry.raw.motionPreset || '').trim();
    const motionPreset =
      motionPresetRaw && motionPresetRaw !== 'none'
        ? (motionPresetRaw as SceneLayer['motionPreset'])
        : pickDefaultShotMotionPreset(si);

    shotLayers.push({
      ...shotPlaceholderLayer({
        id: layerId,
        shotNo,
        visualLabel: isRealPhotoType(entry.raw.visualType) ? 'Foto Nyata' : 'Visual AI',
        description: visualDesc,
        accent,
        aspectRatio,
        startSec,
        endSec,
        sceneDurationSec: dur,
        transitionIn: !isFirst ? { mode: 'fade', durationSec: 0.22 } : { mode: 'none', durationSec: 0 },
        transitionOut: !isLast
          ? objectTransitionForShot(entry.raw.transitionOut)
          : { mode: 'none', durationSec: 0 },
        motionPreset,
        motionIntensity: 0.85,
        layerRole: 'background',
        fitMode: 'cover',
      }),
      shotId,
      ...(shotCueIds[0] ? { cueId: shotCueIds[0] } : {}),
      ...(cueCount > 0
        ? { cueIndex: entry.startCueIndex, endCueIndex: entry.endCueIndex }
        : {}),
      ...(keywords ? { searchKeywords: keywords } : {}),
      ...(entry.raw.visualType ? { visualType: entry.raw.visualType } : {}),
      visualDescription: visualDesc,
    });

    if (startSec > 0.05 && startSec < dur - 0.05) {
      shotMarkers.push({
        id: `marker-shot-${sceneIndex + 1}-${si + 1}`,
        timeSec: startSec,
        label: `Shot ${shotNo}`,
        color: accent,
        kind: 'shot',
      });
    }
  });

  // 3. Helper resolve jendela waktu objek sisipan dari cueIndex & anchorPhrase
  const resolveInsertWindow = (rawCueIdx: unknown, rawEndCueIdx?: unknown) => {
    if (cueCount === 0) {
      return { fromSec: 0, toSec: null as number | null, cueId: undefined as string | undefined, cueIndex: 0, endCueIndex: 0 };
    }
    const cStartIdx = clamp(Math.round(Number(rawCueIdx) || 0), 0, cueCount - 1);
    const cEndIdx = clamp(
      Math.round(Number(rawEndCueIdx ?? cStartIdx)),
      cStartIdx,
      cueCount - 1
    );
    const fromSec = round2(clamp(cues[cStartIdx].start, 0, Math.max(0, dur - 0.25)));
    const endRaw = cues[cEndIdx].end;
    const toSec =
      cEndIdx === cueCount - 1 && endRaw >= dur - 0.25
        ? null
        : round2(clamp(Math.max(fromSec + 0.35, endRaw), 0, dur));
    return {
      fromSec,
      toSec,
      cueId: cues[cStartIdx].id,
      cueIndex: cStartIdx,
      endCueIndex: cEndIdx,
    };
  };

  // 4. Materialisasi overlayObjects (sisipan gambar/foto kontekstual)
  const floatingLayers: SceneLayer[] = [];
  const rawOverlayObjects = Array.isArray(plan?.overlayObjects) ? plan!.overlayObjects : [];
  const defaultObjX = aspectRatio === '9:16' ? [50, 28, 72] : [26, 74, 50];
  const defaultObjY = aspectRatio === '9:16' ? [38, 44, 34] : [40, 44, 36];

  rawOverlayObjects.forEach((raw, oi) => {
    if (!raw || typeof raw !== 'object') return;
    const win = resolveInsertWindow(raw.cueIndex, raw.endCueIndex);
    const endSec = win.toSec ?? dur;
    const ownerShot =
      shotPlans.find(
        (sh) =>
          (win.cueId && sh.cueIds?.includes(win.cueId)) ||
          (win.fromSec >= sh.startSec - 0.05 && win.fromSec <= sh.endSec + 0.05)
      ) || shotPlans[0];
    const objId = `layer-obj-${sceneIndex + 1}-${oi + 1}`;
    const xPct = clamp(
      typeof raw.x === 'number' && Number.isFinite(raw.x)
        ? raw.x
        : defaultObjX[oi % defaultObjX.length],
      18,
      82
    );
    const yPct = clamp(
      typeof raw.y === 'number' && Number.isFinite(raw.y)
        ? raw.y
        : defaultObjY[oi % defaultObjY.length],
      18,
      62
    );
    const scale = clamp(
      typeof raw.scale === 'number' && Number.isFinite(raw.scale)
        ? raw.scale
        : aspectRatio === '9:16'
          ? 0.48
          : 0.44,
      0.28,
      0.66
    );
    const rot = oi % 2 === 0 ? -1.5 : 1.5;
    const visualDesc = String(raw.visualPrompt || raw.name || 'Sisipan visual').trim();
    const cueSliceText = cueCount > 0 ? cues.slice(win.cueIndex, win.endCueIndex + 1).map((c) => c.text).join(' ') : '';
    const keywords = deriveNarrationSearchKeywords({
      shotNarration: cueSliceText,
      cueText: raw.anchorPhrase || cueSliceText,
      aiSearchKeywords: raw.searchKeywords,
      sceneNarration: scene.narrationText,
      topic,
    });

    const settleT = round2(Math.min(endSec, win.fromSec + Math.min(0.32, (endSec - win.fromSec) * 0.25)));
    const driftT = round2(Math.max(settleT + 0.1, endSec - 0.08));
    const kfs: LayerKeyframe[] = [
      {
        id: `${objId}-kf-0`,
        time: win.fromSec,
        x: xPct,
        y: round2(Math.min(64, yPct + 2.5)),
        scale: round2(Math.max(0.24, scale * 0.86)),
        rotation: rot,
        opacity: 0.88,
        easing: 'easeOut',
      },
      {
        id: `${objId}-kf-1`,
        time: settleT,
        x: xPct,
        y: yPct,
        scale,
        rotation: rot,
        opacity: 1,
        easing: 'easeInOut',
      },
      {
        id: `${objId}-kf-2`,
        time: driftT,
        x: xPct,
        y: round2(Math.max(16, yPct - 1.4)),
        scale: round2(Math.min(0.7, scale * 1.04)),
        rotation: round2(-rot * 0.6),
        opacity: 1,
        easing: 'easeInOut',
      },
    ];

    const layer = shotPlaceholderLayer({
      id: objId,
      shotNo: ownerShot?.label || String(oi + 1).padStart(2, '0'),
      visualLabel: isRealPhotoType(raw.visualType) ? 'Foto Sisipan' : 'Objek AI',
      description: visualDesc,
      accent: BLUEPRINT_MARKER_COLORS[(oi + 1) % BLUEPRINT_MARKER_COLORS.length],
      aspectRatio,
      startSec: win.fromSec,
      endSec,
      sceneDurationSec: dur,
      transitionIn: raw.transitionIn
        ? objectTransitionForShot(raw.transitionIn)
        : { mode: 'fade', durationSec: 0.25 },
      transitionOut: raw.transitionOut
        ? objectTransitionForShot(raw.transitionOut)
        : { mode: 'fade', durationSec: 0.2 },
      motionPreset: (raw.motionPreset as SceneLayer['motionPreset']) || (oi % 2 === 0 ? 'float' : 'sway'),
      motionIntensity: 0.9,
      layerRole: 'object',
      fitMode: 'contain',
      keyframes: kfs,
      nameOverride: String(raw.name || raw.anchorPhrase || `Sisipan ${oi + 1}`).slice(0, 60),
    });

    floatingLayers.push({
      ...layer,
      ...(ownerShot ? { shotId: ownerShot.id } : {}),
      ...(win.cueId ? { cueId: win.cueId } : {}),
      cueIndex: win.cueIndex,
      endCueIndex: win.endCueIndex,
      ...(raw.anchorPhrase ? { anchorPhrase: String(raw.anchorPhrase).trim() } : {}),
      ...(keywords ? { searchKeywords: keywords } : {}),
      ...(raw.visualType ? { visualType: raw.visualType } : {}),
      visualDescription: visualDesc,
      ...(raw.borderEnabled
        ? {
            borderEnabled: true,
            borderColor: raw.borderColor || '#F8FAFC',
            borderWidth: typeof raw.borderWidth === 'number' ? clamp(raw.borderWidth, 1, 16) : 3,
            borderStyle: raw.borderStyle || 'solid',
            borderOpacity: 0.9,
            borderRadius: 12,
            padding: typeof raw.padding === 'number' ? clamp(raw.padding, 0, 48) : 6,
          }
        : {}),
    });
  });

  // 5. Materialisasi textOverlays (kotak fakta/data/kalimat konteks) + pertahankan title card
  const preservedSpecialTexts = (scene.textOverlays || []).filter(
    (t) => t.id === '__title_card__' || t.id === '__title_tag__'
  );
  const rawTextOverlays = Array.isArray(plan?.textOverlays) ? plan!.textOverlays : [];
  const contextualTexts: SceneTextOverlay[] = rawTextOverlays
    .filter((t) => t && typeof t.text === 'string' && t.text.trim().length > 0)
    .map((ov, ti) => {
      const win = resolveInsertWindow(ov.cueIndex, ov.endCueIndex);
      const id = `text-ctx-${sceneIndex + 1}-${ti + 1}`;
      const base = createDefaultTextOverlay(ov.text.trim(), String(ov.kicker || '').trim());
      const xPct = clamp(typeof ov.xPct === 'number' ? ov.xPct : 50, 14, 86);
      const yPct = clamp(typeof ov.yPct === 'number' ? ov.yPct : 24, 14, 62);
      const widthPct = clamp(typeof ov.widthPct === 'number' ? ov.widthPct : 72, 24, 75);
      const fontSize = clamp(typeof ov.fontSize === 'number' ? ov.fontSize : 28, 16, 64);
      const bgOpacity = clamp(typeof ov.bgOpacity === 'number' ? ov.bgOpacity : 0.82, 0.45, 0.95);
      const borderWidth = clamp(typeof ov.borderWidth === 'number' ? ov.borderWidth : 2, 0, 12);
      const ownerShot = shotPlans.find(
        (sh) =>
          (win.cueId && sh.cueIds?.includes(win.cueId)) ||
          (win.fromSec >= sh.startSec - 0.05 && win.fromSec <= sh.endSec + 0.05)
      );

      const kfs = buildAnchoredEntranceKeyframes({
        idPrefix: id,
        x: xPct,
        y: yPct,
        scale: 1,
        fromSec: win.fromSec,
        toSec: win.toSec,
        sceneDurationSec: dur,
        style: 'slide-up',
      });

      return {
        ...base,
        id,
        enabled: true,
        name: String(ov.anchorPhrase || ov.kicker || ov.text).trim().slice(0, 36) || `Info ${ti + 1}`,
        kicker: String(ov.kicker || '').trim(),
        text: ov.text.trim(),
        xPct,
        yPct,
        widthPct,
        fontSize,
        fontFamily: 'sans',
        textAlign: 'center',
        textColor: '#F8FAFC',
        accentColor: ov.accentColor || '#F59E0B',
        bgColor: ov.bgColor || '#0F172A',
        bgOpacity,
        borderEnabled: borderWidth > 0,
        borderColor: ov.borderColor || ov.accentColor || '#F59E0B',
        borderWidth,
        borderStyle: ov.borderStyle || 'solid',
        borderOpacity: borderWidth > 0 ? 0.72 : 0,
        borderRadius: 12,
        padding: typeof ov.padding === 'number' ? clamp(ov.padding, 6, 48) : 16,
        visibleFromSec: win.fromSec,
        visibleToSec: win.toSec,
        ...(win.cueId ? { cueId: win.cueId } : {}),
        ...(ownerShot ? { shotId: ownerShot.id } : {}),
        cueIndex: win.cueIndex,
        endCueIndex: win.endCueIndex,
        ...(ov.anchorPhrase ? { anchorPhrase: String(ov.anchorPhrase).trim() } : {}),
        transitionIn: { mode: 'fade', durationSec: 0.22 },
        transitionOut: { mode: 'fade', durationSec: 0.18 },
        keyframes: normalizeAnchoredKeyframes({
          rawKfs: kfs,
          idPrefix: id,
          fallback: { x: xPct, y: yPct, scale: 1, rotation: 0, opacity: 1 },
          windowFromSec: win.fromSec,
          windowToSec: win.toSec,
          sceneDurationSec: dur,
          clampMode: 'text',
          aspectRatio,
        }),
      };
    });

  // 6. Materialisasi shapes fungsional (jika ada)
  const rawShapes = Array.isArray(plan?.shapes) ? plan!.shapes : [];
  const contextualShapes: SceneShapeOverlay[] = rawShapes
    .filter((sh) => sh && typeof sh === 'object')
    .map((sh, shi) => {
      const win = resolveInsertWindow(sh.cueIndex, sh.endCueIndex);
      const id = `shape-ctx-${sceneIndex + 1}-${shi + 1}`;
      const xPct = clamp(typeof sh.xPct === 'number' ? sh.xPct : 50, 10, 90);
      const yPct = clamp(typeof sh.yPct === 'number' ? sh.yPct : 36, 12, 66);
      const widthPct = clamp(typeof sh.widthPct === 'number' ? sh.widthPct : 36, 6, 86);
      const heightPct = clamp(typeof sh.heightPct === 'number' ? sh.heightPct : 18, 2, 54);
      const ownerShot = shotPlans.find(
        (p) => win.cueId && p.cueIds?.includes(win.cueId)
      );
      return {
        id,
        name: String(sh.name || sh.anchorPhrase || `Sorotan ${shi + 1}`).slice(0, 48),
        purpose: sh.purpose || 'focus_callout',
        shape: sh.shape || 'rectangle',
        xPct,
        yPct,
        widthPct,
        heightPct,
        rotationDeg: 0,
        scale: 1,
        fillColor: sh.fillColor || '#F59E0B',
        fillOpacity: clamp(typeof sh.fillOpacity === 'number' ? sh.fillOpacity : 0.08, 0, 0.5),
        strokeColor: sh.strokeColor || '#F59E0B',
        strokeWidth: clamp(typeof sh.strokeWidth === 'number' ? sh.strokeWidth : 3, 0, 16),
        strokeStyle: sh.strokeStyle || 'solid',
        strokeOpacity: 0.9,
        borderRadius: 12,
        visibleFromSec: win.fromSec,
        visibleToSec: win.toSec,
        ...(win.cueId ? { cueId: win.cueId } : {}),
        ...(ownerShot ? { shotId: ownerShot.id } : {}),
        cueIndex: win.cueIndex,
        endCueIndex: win.endCueIndex,
        ...(sh.anchorPhrase ? { anchorPhrase: String(sh.anchorPhrase).trim() } : {}),
        transitionIn: { mode: 'fade', durationSec: 0.2 },
        transitionOut: { mode: 'fade', durationSec: 0.18 },
        keyframes: buildAnchoredEntranceKeyframes({
          idPrefix: id,
          x: xPct,
          y: yPct,
          scale: 1,
          fromSec: win.fromSec,
          toSec: win.toSec,
          sceneDurationSec: dur,
          style: 'fade-scale',
        }),
      };
    });

  // Pertahankan layer non-placeholder manual jika sebelumnya ada
  const existingCustomLayers = (scene.layers || []).filter(
    (l) => !isShotPlaceholderSrc(l.imageSrc) && !l.id.startsWith('layer-shot-') && !l.id.startsWith('layer-obj-')
  );

  const cameraKeyframes = buildCameraKeyframesFromShots(shotPlans, dur);
  const subtitleMarkers: SceneMarker[] = cues
    .filter((c, ci) => ci > 0 && c.start > 0.05 && c.start < dur - 0.05)
    .map((c, ci) => ({
      id: `marker-sub-${sceneIndex + 1}-${ci + 2}`,
      timeSec: round2(c.start),
      label: `Sub ${String(ci + 2).padStart(2, '0')}`,
      color: '#38BDF8',
      kind: 'subtitle',
    }));
  const baseMarkers = [...shotMarkers, ...subtitleMarkers].sort((a, b) => a.timeSec - b.timeSec);

  const nextScene: ComicScene = {
    ...scene,
    durationSec: dur,
    shots: shotPlans,
    layers: [...shotLayers, ...existingCustomLayers, ...floatingLayers],
    textOverlays: [...preservedSpecialTexts, ...contextualTexts],
    shapes: contextualShapes,
    markers: baseMarkers,
    ...(cameraKeyframes.length > 0
      ? { cameraKeyframes, cameraMotionPreset: 'none' }
      : {}),
  };

  return resolveSceneLayoutCollisions(nextScene, aspectRatio);
}
