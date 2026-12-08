import type {
  AiImageProviderId,
  AspectRatioMode,
  ComicProject,
  ComicScene,
  FreeImageProviderId,
  NarrationStyleId,
  SceneLayer,
  SceneMarker,
  SceneShotPlan,
} from './comicTypes.ts';
import {
  BLUEPRINT_MARKER_COLORS,
  buildCameraKeyframesFromShots,
  chunkWords,
  isShotPlaceholderSrc,
  objectTransitionForShot,
  shotPlaceholderLayer,
} from './storyBlueprint.ts';
import { alignPhraseTextsToTimings } from './subtitleLayout.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function splitIntoSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const raw = normalized.split(/(?<=[.!?])\s+(?=[A-Z0-9"“'(])/);
  return raw.map((s) => s.trim()).filter(Boolean);
}

function splitLongTextByClauses(text: string, maxWordsPerPart: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWordsPerPart) return [text.trim()];
  const clauses = text
    .split(/(?<=[,;:])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length > 1) {
    const groups: string[] = [];
    let current = '';
    let currentWords = 0;
    for (const clause of clauses) {
      const cw = clause.split(/\s+/).filter(Boolean).length;
      if (current && currentWords + cw > maxWordsPerPart) {
        groups.push(current);
        current = clause;
        currentWords = cw;
      } else {
        current = current ? `${current} ${clause}` : clause;
        currentWords += cw;
      }
    }
    if (current) groups.push(current);
    return groups;
  }
  return chunkWords(words, maxWordsPerPart).map((c) => c.join(' '));
}

function splitNarrationIntoScenes(rawText: string): string[] {
  const paragraphs = rawText
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const sourceBlocks =
    paragraphs.length > 0
      ? paragraphs
      : rawText
          .split(/\n+/)
          .map((p) => p.trim())
          .filter(Boolean);

  const sceneTexts: string[] = [];
  for (const block of sourceBlocks) {
    const words = block.split(/\s+/).filter(Boolean);
    const sentences = splitIntoSentences(block);
    if (sentences.length <= 1 && words.length > 55) {
      sceneTexts.push(...splitLongTextByClauses(block, 45));
      continue;
    }
    if (sentences.length <= 4 && words.length <= 70) {
      sceneTexts.push(block);
      continue;
    }
    let current: string[] = [];
    let currentWords = 0;
    for (const sent of sentences) {
      const sw = sent.split(/\s+/).filter(Boolean).length;
      if (current.length > 0 && (current.length >= 3 || currentWords + sw > 58)) {
        sceneTexts.push(current.join(' '));
        current = [sent];
        currentWords = sw;
      } else {
        current.push(sent);
        currentWords += sw;
      }
    }
    if (current.length > 0) sceneTexts.push(current.join(' '));
  }

  return sceneTexts.length > 0 ? sceneTexts : [rawText.trim()].filter(Boolean);
}

function splitSceneNarrationIntoShots(sceneText: string): string[] {
  const sentences = splitIntoSentences(sceneText);
  if (sentences.length >= 2 && sentences.length <= 3) {
    return sentences;
  }
  if (sentences.length > 3) {
    // Kelompokkan menjadi maksimal 3 shot per adegan agar ritme tetap nyaman
    const groups: string[] = ['', '', ''];
    sentences.forEach((s, idx) => {
      const bucket = Math.min(2, Math.floor((idx * 3) / sentences.length));
      groups[bucket] = groups[bucket] ? `${groups[bucket]} ${s}` : s;
    });
    return groups.filter(Boolean);
  }
  const words = sceneText.split(/\s+/).filter(Boolean);
  if (words.length >= 16) {
    const parts = splitLongTextByClauses(sceneText, Math.ceil(words.length / 2));
    return parts.slice(0, 3);
  }
  return [sceneText.trim()];
}

const CAMERA_ROTATION = ['zoom_in', 'pan_right', 'pan_left', 'zoom_out'];
const SHOT_TRANSITION_ROTATION = ['cross_dissolve', 'smooth_zoom', 'cut'];

export interface PlainNarrationProjectOptions {
  title: string;
  rawText: string;
  aspectRatio: AspectRatioMode;
  visualStyle?: string;
  narrationGender?: 'male' | 'female';
  narrationStyle?: NarrationStyleId;
  aiImageProvider?: AiImageProviderId;
  freeImageProvider?: FreeImageProviderId;
  globalSubtitleEnabled?: boolean;
  maxWordsPerCue?: number;
}

export function plainNarrationToProject(opts: PlainNarrationProjectOptions): ComicProject {
  const cleaned = opts.rawText.trim();
  if (!cleaned) {
    throw new Error('Teks narasi tidak boleh kosong.');
  }

  const sceneBlocks = splitNarrationIntoScenes(cleaned);
  const now = new Date().toISOString();
  const maxWords = Math.max(2, Math.min(12, opts.maxWordsPerCue ?? 6));
  const aspectRatio: AspectRatioMode = opts.aspectRatio === '16:9' ? '16:9' : '9:16';
  const stylePrompt =
    cleanText(opts.visualStyle) ||
    'Cinematic documentary illustration, dramatic lighting, no text, no speech bubbles';

  const scenes: ComicScene[] = sceneBlocks.map((block, sceneIdx) => {
    const shotTexts = splitSceneNarrationIntoShots(block);
    const totalWords = Math.max(1, block.split(/\s+/).filter(Boolean).length);
    const sceneDuration = round2(Math.max(4, Math.min(28, totalWords / 2.4 + 0.6)));

    const plans: SceneShotPlan[] = [];
    const layers: SceneLayer[] = [];
    const markers: SceneMarker[] = [];
    const cues: Array<{ id: string; start: number; end: number; text: string }> = [];

    let cursor = 0;
    shotTexts.forEach((shotText, shotIdx) => {
      const shotWords = Math.max(1, shotText.split(/\s+/).filter(Boolean).length);
      const isLastShot = shotIdx === shotTexts.length - 1;
      const share = shotWords / totalWords;
      const shotEnd = isLastShot
        ? sceneDuration
        : round2(Math.min(sceneDuration - 0.3, cursor + Math.max(1.5, sceneDuration * share)));
      const shotNo = String(shotIdx + 1).padStart(2, '0');
      const camMove = CAMERA_ROTATION[(sceneIdx + shotIdx) % CAMERA_ROTATION.length];
      const trOutKey = isLastShot
        ? 'end'
        : SHOT_TRANSITION_ROTATION[(sceneIdx + shotIdx) % SHOT_TRANSITION_ROTATION.length];
      const layerId = `layer-shot-${sceneIdx + 1}-${shotIdx + 1}`;
      const accent = BLUEPRINT_MARKER_COLORS[shotIdx % BLUEPRINT_MARKER_COLORS.length];

      plans.push({
        id: `shot-${sceneIdx + 1}-${shotIdx + 1}`,
        label: shotNo,
        startSec: round2(cursor),
        endSec: round2(shotEnd),
        narration: shotText,
        visualDescription: shotText,
        visualType: 'cinematic_documentary',
        cameraMovement: camMove,
        transitionOut: trOutKey,
        placeholderLayerId: layerId,
      });

      layers.push(
        shotPlaceholderLayer({
          id: layerId,
          shotNo,
          visualLabel: 'Visual Narasi',
          description: shotText,
          accent,
          aspectRatio,
          startSec: cursor,
          endSec: shotEnd,
          sceneDurationSec: sceneDuration,
          transitionIn:
            shotIdx > 0 ? { mode: 'fade', durationSec: 0.25 } : { mode: 'none', durationSec: 0 },
          transitionOut: !isLastShot
            ? objectTransitionForShot(trOutKey)
            : { mode: 'none', durationSec: 0 },
        })
      );

      if (cursor > 0.05 && cursor < sceneDuration - 0.05) {
        markers.push({
          id: `marker-shot-${sceneIdx + 1}-${shotIdx + 1}`,
          timeSec: round2(cursor),
          label: `Shot ${shotNo}`,
          color: accent,
          kind: 'shot',
        });
      }

      const words = shotText.split(/\s+/).filter(Boolean);
      const chunks = chunkWords(words, maxWords);
      const span = Math.max(0.4, shotEnd - cursor);
      let cueTime = cursor;
      const shotCueIds: string[] = [];
      chunks.forEach((chunk, ci) => {
        const cueSpan = Math.max(0.25, span * (chunk.length / words.length));
        const cueEnd =
          ci === chunks.length - 1 ? shotEnd : Math.min(shotEnd, cueTime + cueSpan);
        const cueId = `cue-nar-${sceneIdx + 1}-${cues.length + 1}`;
        shotCueIds.push(cueId);
        cues.push({
          id: cueId,
          start: round2(cueTime),
          end: round2(Math.max(cueTime + 0.15, cueEnd)),
          text: chunk.join(' '),
        });
        cueTime = cueEnd;
      });

      plans[plans.length - 1].cueIds = shotCueIds;
      cursor = shotEnd;
    });

    cues.forEach((cue, ci) => {
      if (ci === 0 || cue.start <= 0.05 || cue.start >= sceneDuration - 0.05) return;
      markers.push({
        id: `marker-sub-${sceneIdx + 1}-${ci + 1}`,
        timeSec: round2(cue.start),
        label: `Sub ${String(ci + 1).padStart(2, '0')}`,
        color: '#38BDF8',
        kind: 'subtitle',
      });
    });

    const titleCandidate =
      shotTexts[0]?.split(/[.!?]/)[0]?.split(/\s+/).slice(0, 6).join(' ') ||
      `Adegan ${sceneIdx + 1}`;
    const cameraKeyframes = buildCameraKeyframesFromShots(plans, sceneDuration);

    return {
      id: `scene-nar-${Date.now()}-${sceneIdx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      title: `Adegan ${sceneIdx + 1}: ${titleCandidate}`.slice(0, 64),
      yearLocation: '',
      durationSec: sceneDuration,
      narrationText: block,
      atmosphere: sceneIdx % 2 === 0 ? 'dust' : 'none',
      transition:
        sceneIdx < sceneBlocks.length - 1
          ? { mode: 'dissolve', durationSec: 0.6 }
          : { mode: 'none', durationSec: 0 },
      vignetteIntensity: 0.4,
      colorGrading: { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 },
      camera: { panX: 0, panY: 0, zoom: 1, tilt: 0 },
      cameraKeyframes,
      cameraSweepX: 0,
      cameraSweepY: 0,
      cameraMotionPreset: 'none',
      cameraMotionIntensity: 1,
      layers,
      groups: [],
      markers,
      shots: plans,
      audioObjects: [],
      subtitle: {
        enabled: opts.globalSubtitleEnabled ?? true,
        text: block,
        titleTag: `ADEGAN ${String(sceneIdx + 1).padStart(2, '0')}`,
        showTitleTag: false,
        xPct: 50,
        yPct: 83,
        widthPct: 0,
        heightPct: 0,
        fontSize: 24,
        titleFontSize: 18,
        titleFontFamily: 'sans',
        wordByWord: false,
        maxWordsPerLine: maxWords,
        activeWordColor: '#FACC15',
        timelineMode: 'manual',
        cues,
        fontFamily: 'sans',
        textAlign: 'center',
        textColor: '#FFFFFF',
        bold: true,
        bgColor: '#000000',
        bgOpacity: 0.58,
        borderColor: '#FFFFFF',
        borderEnabled: false,
        borderWidth: 0,
        borderOpacity: 0,
        borderRadius: 6,
      },
      audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
    };
  });

  return {
    id: `proj-nar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanText(opts.title) || 'Proyek Narasi Cepat',
    subtitle: 'Dibuat otomatis dari narasi',
    aspectRatio,
    globalSubtitleEnabled: opts.globalSubtitleEnabled ?? true,
    ttsProvider: 'edge-tts',
    ttsVoice: opts.narrationGender === 'female' ? 'id-ID-GadisNeural' : 'id-ID-ArdiNeural',
    ttsStyle: opts.narrationStyle ?? 'serius',
    aiImageProvider: opts.aiImageProvider ?? 'pollinations-flux',
    freeImageProvider: opts.freeImageProvider ?? 'auto',
    comicStylePrompt: stylePrompt,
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

export interface SyncSceneTtsOptions {
  syncCues?: boolean;
  syncSubtitleMarkers?: boolean;
  syncShots?: boolean;
  maxWordsPerCue?: number;
  fitDurationFromAudio?: boolean;
  forceRechunk?: boolean;
}

/**
 * Menyelaraskan cue subtitle, marker patokan subtitle, objek terpasang, serta batas shot + layer shot
 * dengan wordTimings TTS (atau distribusi proporsional durasi audio bila wordTimings tidak tersedia).
 */
export function syncSceneFromWordTimings(
  scene: ComicScene,
  options: SyncSceneTtsOptions = {}
): ComicScene {
  const syncCues = options.syncCues ?? true;
  const syncSubtitleMarkers = options.syncSubtitleMarkers ?? true;
  const syncShots = options.syncShots ?? true;
  const maxWordsPerCue = Math.max(2, Math.min(12, options.maxWordsPerCue ?? scene.subtitle?.maxWordsPerLine ?? 6));

  const audioDur = scene.audio?.durationSec && scene.audio.durationSec > 0 ? scene.audio.durationSec : 0;
  const targetDuration = options.fitDurationFromAudio && audioDur > 0
    ? round2(Math.max(scene.durationSec, Math.ceil((audioDur + 0.35) * 10) / 10))
    : round2(Math.max(scene.durationSec, audioDur > 0 ? audioDur : scene.durationSec, 0.5));

  const rawTimings = Array.isArray(scene.audio?.wordTimings) ? scene.audio.wordTimings : [];
  const sourceText = cleanText(scene.narrationText) || cleanText(scene.subtitle?.text);

  let wordTimings = rawTimings
    .filter((w) => w && cleanText(w.word))
    .map((w) => ({
      word: cleanText(w.word),
      start: Math.max(0, Number(w.start) || 0),
      end: Math.max((Number(w.start) || 0) + 0.08, Number(w.end) || (Number(w.start) || 0) + 0.15),
    }));

  if (wordTimings.length === 0 && sourceText) {
    const words = sourceText.split(/\s+/).filter(Boolean);
    const totalCharWeight = Math.max(
      1,
      words.reduce((acc, w) => acc + Math.max(2, w.length), 0)
    );
    const speakSpan = Math.max(0.4, audioDur > 0 ? audioDur : targetDuration - 0.15);
    let t = 0;
    wordTimings = words.map((word) => {
      const wDur = (Math.max(2, word.length) / totalCharWeight) * speakSpan;
      const start = round2(t);
      const end = round2(Math.min(targetDuration, t + wDur));
      t += wDur;
      return { word, start, end: Math.max(start + 0.08, end) };
    });
  }

  const existingCues = Array.isArray(scene.subtitle?.cues) ? [...scene.subtitle.cues] : [];
  let nextCues = existingCues;
  const hasExistingManualCues =
    !options.forceRechunk &&
    scene.subtitle?.timelineMode === 'manual' &&
    existingCues.length > 0 &&
    existingCues.some((c) => cleanText(c.text).length > 0);

  if (syncCues && hasExistingManualCues) {
    // Pertahankan pemecahan & tanda baca cue buatan pengguna, cukup selaraskan waktu start/end ke VO.
    const nonEmpty = existingCues.filter((c) => cleanText(c.text).length > 0);
    const aligned = alignPhraseTextsToTimings(
      nonEmpty.map((c) => cleanText(c.text)),
      wordTimings,
      targetDuration,
      audioDur
    );
    let ai = 0;
    nextCues = existingCues.map((cue) => {
      if (!cleanText(cue.text)) return cue;
      const match = aligned[ai++];
      if (!match) return cue;
      return {
        ...cue,
        start: match.start,
        end: match.end,
      };
    });
  } else if (syncCues && wordTimings.length > 0) {
    const grouped: Array<Array<{ word: string; start: number; end: number }>> = [];
    let current: Array<{ word: string; start: number; end: number }> = [];

    const sourceWords = sourceText ? sourceText.split(/\s+/).filter(Boolean) : [];
    const canKeepPunctuation = sourceWords.length > 0 && sourceWords.length === wordTimings.length;

    wordTimings.forEach((wt, idx) => {
      const prev = idx > 0 ? wordTimings[idx - 1] : null;
      const gap = prev ? wt.start - prev.end : 0;
      const prevToken = canKeepPunctuation && prev ? sourceWords[idx - 1] : prev?.word ?? '';
      const prevEndsPunct = prev ? /[.!?…,;:]$/.test(prevToken) : false;

      if (
        current.length > 0 &&
        (current.length >= maxWordsPerCue ||
          (gap >= 0.28 && current.length >= 2) ||
          (prevEndsPunct && current.length >= 3))
      ) {
        grouped.push(current);
        current = [wt];
      } else {
        current.push(wt);
      }
    });
    if (current.length > 0) grouped.push(current);

    let wordOffset = 0;
    nextCues = grouped.map((chunk, ci) => {
      const start = round2(Math.max(0, Math.min(targetDuration - 0.1, chunk[0].start)));
      const nextChunkStart =
        ci < grouped.length - 1 ? grouped[ci + 1][0].start : Math.min(targetDuration, chunk[chunk.length - 1].end + 0.15);
      const end = round2(
        Math.max(
          start + 0.12,
          Math.min(targetDuration, Math.max(chunk[chunk.length - 1].end, Math.min(nextChunkStart, chunk[chunk.length - 1].end + 0.12)))
        )
      );
      const text = canKeepPunctuation
        ? sourceWords.slice(wordOffset, wordOffset + chunk.length).join(' ')
        : chunk.map((w) => w.word).join(' ');
      wordOffset += chunk.length;
      return {
        id: `cue-sync-${scene.id}-${ci + 1}`,
        start,
        end,
        text,
      };
    });
  }

  // Helper untuk menyelaraskan keyframes objek ketika jendela tampil [oldFrom..oldTo] bergeser ke [newFrom..newTo]
  const oldSceneDur = Math.max(0.5, scene.durationSec || targetDuration);
  const retimeObjectKeyframes = <T extends { time: number }>(
    kfs: T[] | undefined,
    oldFrom: number,
    oldTo: number,
    newFrom: number,
    newTo: number
  ): T[] | undefined => {
    if (!Array.isArray(kfs) || kfs.length === 0) return kfs;
    const safeOldTo = Math.max(oldFrom + 0.1, oldTo);
    const oldSpan = Math.max(0.1, safeOldTo - oldFrom);
    const safeNewTo = Math.max(newFrom + 0.1, newTo);
    const newSpan = Math.max(0.1, safeNewTo - newFrom);
    return kfs
      .map((kf) => {
        const t = typeof kf.time === 'number' && Number.isFinite(kf.time) ? kf.time : oldFrom;
        let nextTime: number;
        if (oldFrom > 0.15 && t < oldFrom - 0.1 && t <= oldSpan + 0.35) {
          // Keyframe lama ternyata relatif terhadap 0; ikat ke jendela baru
          const relOffset = Math.max(0, t);
          nextTime =
            relOffset <= 0.55 && newSpan >= 0.8
              ? newFrom + relOffset
              : newFrom + Math.min(1, relOffset / oldSpan) * newSpan;
        } else {
          const offsetFromStart = t - oldFrom;
          if (offsetFromStart >= -0.02 && offsetFromStart <= 0.55 && newSpan >= 0.8) {
            // Pertahankan kecepatan animasi masuk (pop-in / slide-in) agar tetap responsif
            nextTime = newFrom + Math.max(0, Math.min(newSpan * 0.6, offsetFromStart));
          } else {
            const ratio = Math.max(0, Math.min(1, offsetFromStart / oldSpan));
            nextTime = newFrom + ratio * newSpan;
          }
        }
        return {
          ...kf,
          time: round2(Math.max(newFrom, Math.min(safeNewTo, nextTime))),
        };
      })
      .sort((a, b) => a.time - b.time);
  };

  let nextShots = scene.shots ? [...scene.shots] : undefined;
  const prevShots = Array.isArray(scene.shots) ? scene.shots : [];
  const prevShotById = new Map(prevShots.map((s) => [s.id, s]));

  // Perbarui objek (layer, teks, shape, audioObject) yang terikat via cueId (kecuali yang juga punya shotId saat syncShots aktif)
  const cueMap = new Map(nextCues.map((c) => [c.id, c]));
  const syncCueTimingItem = <
    T extends {
      cueId?: string | null;
      shotId?: string | null;
      visibleFromSec?: number;
      visibleToSec?: number | null;
      keyframes?: Array<{ time: number; [k: string]: any }>;
    }
  >(
    item: T
  ): T => {
    if (!item.cueId) return item;
    if (syncShots && prevShots.length > 0 && item.shotId && prevShotById.has(item.shotId)) {
      return item;
    }
    const cue = cueMap.get(item.cueId);
    if (!cue) return item;
    const oldFrom = typeof item.visibleFromSec === 'number' ? item.visibleFromSec : 0;
    const oldTo = typeof item.visibleToSec === 'number' ? item.visibleToSec : oldSceneDur;
    const newFrom = round2(cue.start);
    const newTo = round2(cue.end);
    const nextKfs = retimeObjectKeyframes(item.keyframes, oldFrom, oldTo, newFrom, newTo);
    return {
      ...item,
      visibleFromSec: newFrom,
      visibleToSec: newTo,
      ...(nextKfs ? { keyframes: nextKfs } : {}),
    };
  };

  let nextLayers = [...scene.layers].map(syncCueTimingItem);
  let nextTextOverlays = Array.isArray(scene.textOverlays)
    ? scene.textOverlays.map(syncCueTimingItem)
    : scene.textOverlays;
  let nextShapes = Array.isArray(scene.shapes)
    ? scene.shapes.map(syncCueTimingItem)
    : scene.shapes;
  const nextAudioObjects = Array.isArray(scene.audioObjects)
    ? scene.audioObjects.map((a) => {
        if (!a.cueId) return a;
        const cue = cueMap.get(a.cueId);
        return cue ? { ...a, startSec: round2(cue.start) } : a;
      })
    : scene.audioObjects;

  if (syncShots && prevShots.length > 0) {
    const shotWordCounts = prevShots.map((s) =>
      Math.max(1, cleanText(s.narration).split(/\s+/).filter(Boolean).length)
    );
    const totalShotWords = Math.max(1, shotWordCounts.reduce((a, b) => a + b, 0));
    const hasWordTimings = wordTimings.length > 0;
    const totalTimedWords = wordTimings.length;
    const spanEnd = audioDur > 0 && audioDur < targetDuration ? Math.min(targetDuration, audioDur + 0.25) : targetDuration;

    let wordCursor = 0;
    let timeCursor = 0;

    nextShots = prevShots.map((shot, idx) => {
      const isLast = idx === prevShots.length - 1;
      const startSec = round2(timeCursor);
      let endSec: number;

      if (isLast) {
        endSec = targetDuration;
      } else if (hasWordTimings && totalTimedWords >= prevShots.length) {
        const proportionalWords = Math.max(
          1,
          Math.round((shotWordCounts[idx] / totalShotWords) * totalTimedWords)
        );
        const endWordIdx = Math.min(totalTimedWords - (prevShots.length - idx), wordCursor + proportionalWords - 1);
        wordCursor = endWordIdx + 1;
        const nextWordStart = wordTimings[endWordIdx + 1]?.start ?? wordTimings[endWordIdx].end;
        endSec = round2(
          Math.max(
            startSec + 0.4,
            Math.min(targetDuration - 0.35, (wordTimings[endWordIdx].end + nextWordStart) / 2)
          )
        );
      } else {
        const share = shotWordCounts[idx] / totalShotWords;
        endSec = round2(Math.max(startSec + 0.4, Math.min(targetDuration - 0.35, timeCursor + spanEnd * share)));
      }

      timeCursor = endSec;
      return {
        ...shot,
        startSec,
        endSec,
      };
    });

    // Petakan cueIds pada tiap shot dan rapatkan batas shot ke pecahan cue terdekat agar tidak memotong tengah frasa
    if (nextCues.length > 0) {
      const assignedByShot: string[][] = nextShots.map(() => []);
      const usedCueIds = new Set<string>();

      // Jika shot sudah memiliki cueIds yang cocok dengan nextCues (cue ID dipertahankan), gunakan itu dulu.
      nextShots.forEach((sh, si) => {
        for (const cid of sh.cueIds || []) {
          if (cueMap.has(cid) && !usedCueIds.has(cid)) {
            assignedByShot[si].push(cid);
            usedCueIds.add(cid);
          }
        }
      });

      nextCues.forEach((cue) => {
        if (usedCueIds.has(cue.id)) return;
        const mid = (cue.start + cue.end) / 2;
        let ownerIdx = nextShots!.findIndex(
          (sh) => mid >= sh.startSec - 0.04 && mid <= sh.endSec + 0.04
        );
        if (ownerIdx < 0) {
          let bestDist = Infinity;
          nextShots!.forEach((sh, si) => {
            const d = Math.abs(mid - (sh.startSec + sh.endSec) / 2);
            if (d < bestDist) {
              bestDist = d;
              ownerIdx = si;
            }
          });
        }
        if (ownerIdx >= 0) assignedByShot[ownerIdx].push(cue.id);
      });

      nextShots = nextShots.map((shot, idx) => {
        const ids = assignedByShot[idx] || [];
        if (ids.length === 0) return shot;
        const firstCue = cueMap.get(ids[0])!;
        const lastCue = cueMap.get(ids[ids.length - 1])!;
        const isFirst = idx === 0;
        const isLast = idx === nextShots!.length - 1;
        return {
          ...shot,
          cueIds: ids,
          startSec: isFirst ? 0 : round2(firstCue.start),
          endSec: isLast ? targetDuration : round2(Math.max(firstCue.start + 0.2, lastCue.end)),
        };
      });

      // Pastikan berkesinambungan tanpa celah antar-shot
      for (let i = 1; i < nextShots.length; i++) {
        nextShots[i] = {
          ...nextShots[i],
          startSec: nextShots[i - 1].endSec,
          endSec: Math.max(nextShots[i - 1].endSec + 0.15, nextShots[i].endSec),
        };
      }
    }

    const nextShotById = new Map(nextShots.map((s) => [s.id, s]));

    // Sesuaikan visibleFromSec / visibleToSec + keyframes layer yang terhubung ke tiap shot (dan cueId bila ada)
    nextLayers = nextLayers.map((layer) => {
      const boundCue = layer.cueId ? cueMap.get(layer.cueId) : undefined;
      if (boundCue && !layer.shotId) return layer;
      const matchedShot =
        (layer.shotId ? nextShotById.get(layer.shotId) : undefined) ??
        nextShots!.find(
          (s) =>
            (s.placeholderLayerId && s.placeholderLayerId === layer.id) ||
            (layer.layerRole !== 'object' && layer.name.startsWith(`Shot ${s.label}`))
        );
      if (!matchedShot) return layer;
      const oldShot = prevShotById.get(matchedShot.id);
      const oldFrom =
        typeof layer.visibleFromSec === 'number'
          ? layer.visibleFromSec
          : oldShot?.startSec ?? 0;
      const oldTo =
        typeof layer.visibleToSec === 'number'
          ? layer.visibleToSec
          : oldShot?.endSec ?? oldSceneDur;
      const newFrom = boundCue ? round2(boundCue.start) : round2(matchedShot.startSec);
      const newTo = boundCue
        ? round2(Math.max(boundCue.end, matchedShot.endSec))
        : round2(matchedShot.endSec);
      const retimedKfs = retimeObjectKeyframes(layer.keyframes, oldFrom, oldTo, newFrom, newTo);
      return {
        ...layer,
        shotId: matchedShot.id,
        visibleFromSec: newFrom,
        visibleToSec: newTo >= targetDuration - 0.03 ? null : newTo,
        ...(retimedKfs ? { keyframes: retimedKfs } : {}),
      };
    });

    // Sesuaikan pula textOverlays & shapes yang terikat via shotId (dan cueId bila ada)
    const syncShotTimingOverlay = <
      T extends {
        cueId?: string | null;
        shotId?: string | null;
        visibleFromSec?: number;
        visibleToSec?: number | null;
        keyframes?: Array<{ time: number; [k: string]: any }>;
      }
    >(
      item: T
    ): T => {
      const boundCue = item.cueId ? cueMap.get(item.cueId) : undefined;
      if (boundCue && !item.shotId) return item;
      if (!item.shotId) return item;
      const matchedShot = nextShotById.get(item.shotId);
      if (!matchedShot) return item;
      const oldShot = prevShotById.get(matchedShot.id);
      const oldFrom =
        typeof item.visibleFromSec === 'number'
          ? item.visibleFromSec
          : oldShot?.startSec ?? 0;
      const oldTo =
        typeof item.visibleToSec === 'number'
          ? item.visibleToSec
          : oldShot?.endSec ?? oldSceneDur;
      const newFrom = boundCue ? round2(boundCue.start) : round2(matchedShot.startSec);
      const newTo = boundCue
        ? round2(Math.max(boundCue.end, matchedShot.endSec))
        : round2(matchedShot.endSec);
      const retimedKfs = retimeObjectKeyframes(item.keyframes, oldFrom, oldTo, newFrom, newTo);
      return {
        ...item,
        visibleFromSec: newFrom,
        visibleToSec: newTo >= targetDuration - 0.03 ? null : newTo,
        ...(retimedKfs ? { keyframes: retimedKfs } : {}),
      };
    };

    if (Array.isArray(nextTextOverlays)) {
      nextTextOverlays = nextTextOverlays.map(syncShotTimingOverlay);
    }
    if (Array.isArray(nextShapes)) {
      nextShapes = nextShapes.map(syncShotTimingOverlay);
    }
  }

  // Untuk objek tanpa ikatan cueId/shotId, tetap skala keyframes bila durasi adegan berubah signifikan
  if (oldSceneDur > 0 && Math.abs(targetDuration - oldSceneDur) > 0.05) {
    const scaleFactor = targetDuration / oldSceneDur;
    const isUnbound = (item: { cueId?: string | null; shotId?: string | null }) =>
      !(item.cueId && cueMap.has(item.cueId)) && !item.shotId;
    const scaleGenericItem = <
      T extends {
        cueId?: string | null;
        shotId?: string | null;
        visibleFromSec?: number;
        visibleToSec?: number | null;
        keyframes?: Array<{ time: number; [k: string]: any }>;
      }
    >(
      item: T
    ): T => {
      if (!isUnbound(item)) return item;
      const nextFrom =
        typeof item.visibleFromSec === 'number'
          ? round2(Math.max(0, Math.min(targetDuration - 0.1, item.visibleFromSec * scaleFactor)))
          : item.visibleFromSec;
      const nextTo =
        typeof item.visibleToSec === 'number'
          ? round2(Math.max((nextFrom ?? 0) + 0.1, Math.min(targetDuration, item.visibleToSec * scaleFactor)))
          : item.visibleToSec;
      const nextKfs = Array.isArray(item.keyframes)
        ? item.keyframes.map((kf) => ({
            ...kf,
            time: round2(Math.max(0, Math.min(targetDuration, (kf.time || 0) * scaleFactor))),
          }))
        : item.keyframes;
      return {
        ...item,
        ...(typeof nextFrom === 'number' ? { visibleFromSec: nextFrom } : {}),
        ...(nextTo !== undefined ? { visibleToSec: nextTo } : {}),
        ...(nextKfs ? { keyframes: nextKfs } : {}),
      };
    };
    nextLayers = nextLayers.map(scaleGenericItem);
    if (Array.isArray(nextTextOverlays)) nextTextOverlays = nextTextOverlays.map(scaleGenericItem);
    if (Array.isArray(nextShapes)) nextShapes = nextShapes.map(scaleGenericItem);
  }

  // Bangun ulang markers agar tetap sinkron
  let nextMarkers = Array.isArray(scene.markers) ? [...scene.markers] : [];
  if (syncSubtitleMarkers) {
    nextMarkers = nextMarkers.filter((m) => m.kind !== 'subtitle');
    nextCues.forEach((cue, ci) => {
      if (ci === 0 || cue.start <= 0.05 || cue.start >= targetDuration - 0.05) return;
      nextMarkers.push({
        id: `marker-sub-${scene.id}-${ci + 1}`,
        timeSec: round2(cue.start),
        label: `Sub ${String(ci + 1).padStart(2, '0')}`,
        color: '#38BDF8',
        kind: 'subtitle',
      });
    });
  }

  if (syncShots && nextShots && nextShots.length > 0) {
    const otherMarkers = nextMarkers.filter((m) => m.kind === 'subtitle');
    const shotMarkers: SceneMarker[] = [];
    nextShots.forEach((shot, idx) => {
      if (shot.startSec > 0.05 && shot.startSec < targetDuration - 0.05) {
        shotMarkers.push({
          id: `marker-shot-${scene.id}-${idx + 1}`,
          timeSec: round2(shot.startSec),
          label: `Shot ${shot.label}`,
          color: BLUEPRINT_MARKER_COLORS[idx % BLUEPRINT_MARKER_COLORS.length],
          kind: 'shot',
        });
      }
    });
    nextMarkers = [...shotMarkers, ...otherMarkers].sort((a, b) => a.timeSec - b.timeSec);
  }

  // Skala cameraKeyframes bila durasi berubah signifikan
  let nextCamKfs = scene.cameraKeyframes;
  if (
    Array.isArray(scene.cameraKeyframes) &&
    scene.cameraKeyframes.length > 0 &&
    oldSceneDur > 0 &&
    Math.abs(targetDuration - oldSceneDur) > 0.05
  ) {
    const scale = targetDuration / oldSceneDur;
    nextCamKfs = scene.cameraKeyframes.map((kf) => ({
      ...kf,
      time: round2(Math.max(0, Math.min(targetDuration, kf.time * scale))),
    }));
  }

  return {
    ...scene,
    durationSec: targetDuration,
    shots: nextShots,
    layers: nextLayers,
    textOverlays: nextTextOverlays,
    shapes: nextShapes,
    audioObjects: nextAudioObjects,
    markers: nextMarkers,
    cameraKeyframes: nextCamKfs,
    subtitle: {
      ...scene.subtitle,
      enabled: nextCues.length > 0 ? true : scene.subtitle.enabled,
      timelineMode: nextCues.length > 0 ? 'manual' : scene.subtitle.timelineMode,
      cues: nextCues.length > 0 ? nextCues : scene.subtitle.cues,
      text: sourceText || scene.subtitle.text,
    },
  };
}

export function countShotPlaceholders(scenes: ComicScene[]): {
  placeholderCount: number;
  emptySceneCount: number;
  totalNeeded: number;
} {
  let placeholderCount = 0;
  let emptySceneCount = 0;
  for (const sc of scenes) {
    const layers = Array.isArray(sc.layers) ? sc.layers : [];
    const ph = layers.filter((l) => isShotPlaceholderSrc(l.imageSrc)).length;
    placeholderCount += ph;
    if (layers.length === 0) {
      emptySceneCount += 1;
    }
  }
  return {
    placeholderCount,
    emptySceneCount,
    totalNeeded: placeholderCount + emptySceneCount,
  };
}
