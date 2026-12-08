import type {
  ComicScene,
  SceneAudioObject,
  SceneAudioWordTiming,
  SceneGroup,
  SceneLayer,
  SceneMarker,
  SceneShotPlan,
  SubtitleConfig,
} from '../shared/comicTypes';
import { alignPhraseTextsToTimings } from '../shared/subtitleLayout';
import {
  BLUEPRINT_MARKER_COLORS,
  buildCameraKeyframesFromShots,
  chunkWords,
  isShotPlaceholderSrc,
  objectTransitionForShot,
  shotPlaceholderLayer,
} from '../shared/storyBlueprint';

export type SubtitleCueItem = NonNullable<SubtitleConfig['cues']>[number];

/** Preset posisi subtitle yang aman dari UI platform vertikal (Reels/Shorts/TikTok). */
export const SUBTITLE_SAFE_ZONE_PRESETS: Array<{
  id: string;
  label: string;
  scope: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  hint: string;
}> = [
  {
    id: 'bawah',
    label: 'Bawah',
    scope: 'Reels · Shorts',
    xPct: 50,
    yPct: 76,
    widthPct: 76,
    hint: 'Tepat di atas caption dan tombol aksi. Aman untuk Instagram Reels dan YouTube Shorts.',
  },
  {
    id: 'bawah-aman',
    label: 'Bawah Ekstra Aman',
    scope: 'TikTok · Reels',
    xPct: 50,
    yPct: 67,
    widthPct: 70,
    hint: 'Naik di atas area caption TikTok yang tinggi; tetap terlihat meski UI platform menutup 18% bawah.',
  },
  {
    id: 'tengah',
    label: 'Tengah',
    scope: 'Semua platform',
    xPct: 50,
    yPct: 50,
    widthPct: 76,
    hint: 'Di tengah frame, bebas dari UI atas maupun bawah.',
  },
  {
    id: 'atas',
    label: 'Atas',
    scope: 'Reels · Shorts',
    xPct: 50,
    yPct: 26,
    widthPct: 76,
    hint: 'Di bawah bilah atas dan area profil, di atas wajah/subjek utama.',
  },
];

export type SubtitleCueDraft = { start: number; end: number; text: string };

let sharedCueClipboard: SubtitleCueDraft[] = [];

export function getSubtitleCueClipboard(): SubtitleCueDraft[] {
  return sharedCueClipboard;
}

export function setSubtitleCueClipboard(cues: SubtitleCueDraft[]): void {
  sharedCueClipboard = cues.map(({ start, end, text }) => ({ start, end, text }));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Pecah teks dialog/narasi menjadi beberapa cue manual.
 * Bila `wordTimings` atau `audioDurationSec` tersedia, waktu cue diselaraskan ke audio nyata.
 */
export function buildSentenceCuesFromText(
  rawText: string,
  totalDurationSec: number,
  wordTimings?: SceneAudioWordTiming[],
  audioDurationSec?: number
): SubtitleCueItem[] {
  const clean = (rawText || '').trim();
  if (!clean) return [];

  const parts = clean
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks =
    parts.length > 1
      ? parts
      : (() => {
          const words = clean.split(/\s+/).filter(Boolean);
          if (words.length <= 8) return [clean];
          const mid = Math.ceil(words.length / 2);
          return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
        })();

  const aligned = alignPhraseTextsToTimings(
    chunks,
    wordTimings,
    totalDurationSec,
    audioDurationSec
  );
  const stamp = Date.now();
  return aligned.map((item, idx) => ({
    id: `cue-${stamp}-${idx}`,
    start: item.start,
    end: item.end,
    text: item.text,
  }));
}

/**
 * Pecah teks narasi/subtitle berdasarkan jumlah kata maksimal per pecahan.
 * Mempertahankan tanda baca asli sambil menyelaraskan waktu ke `wordTimings` / `audioDurationSec`.
 */
export function buildCuesFromTextByWords(
  rawText: string,
  totalDurationSec: number,
  maxWordsPerCue: number,
  wordTimings?: SceneAudioWordTiming[],
  audioDurationSec?: number
): SubtitleCueItem[] {
  const clean = (rawText || '').trim();
  const safeMax = Math.max(2, Math.min(18, Math.round(maxWordsPerCue || 6)));
  const safeDur = Math.max(0.5, totalDurationSec);
  const validTimings = Array.isArray(wordTimings)
    ? wordTimings
        .filter((w) => w && w.word?.trim())
        .map((w) => ({
          word: w.word.trim(),
          start: Math.max(0, Number(w.start) || 0),
          end: Math.max((Number(w.start) || 0) + 0.08, Number(w.end) || (Number(w.start) || 0) + 0.15),
        }))
    : [];

  const textWords = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const stamp = Date.now();

  if (textWords.length > 0) {
    const wordGroups = chunkWords(textWords, safeMax).map((g) => g.join(' '));
    const aligned = alignPhraseTextsToTimings(
      wordGroups,
      validTimings,
      safeDur,
      audioDurationSec
    );
    return aligned.map((item, idx) => ({
      id: `cue-w-${stamp}-${idx}`,
      start: item.start,
      end: item.end,
      text: item.text,
    }));
  }

  if (validTimings.length > 0) {
    const groups: Array<typeof validTimings> = [];
    for (let i = 0; i < validTimings.length; i += safeMax) {
      groups.push(validTimings.slice(i, i + safeMax));
    }
    return groups.map((group, idx) => {
      const start = round2(Math.max(0, Math.min(safeDur - 0.1, group[0].start)));
      const nextStart =
        idx < groups.length - 1
          ? groups[idx + 1][0].start
          : Math.min(safeDur, group[group.length - 1].end + 0.12);
      const rawEnd = Math.max(
        group[group.length - 1].end,
        Math.min(nextStart, group[group.length - 1].end + 0.1)
      );
      const end = round2(Math.max(start + 0.12, Math.min(safeDur, rawEnd)));
      return {
        id: `cue-w-${stamp}-${idx}`,
        start,
        end,
        text: group.map((w) => w.word).join(' '),
      };
    });
  }

  return [];
}

export interface CueSyncDiagnostic {
  state: 'no-audio' | 'auto-mode' | 'no-cues' | 'synced' | 'drifted' | 'estimated';
  maxDriftSec: number;
  label: string;
}

export function inspectCueSyncStatus(
  scene: ComicScene,
  effectiveDur: number
): CueSyncDiagnostic {
  if (!scene.audio?.src) {
    return { state: 'no-audio', maxDriftSec: 0, label: 'Belum ada suara VO' };
  }
  if (scene.subtitle?.timelineMode !== 'manual') {
    return {
      state: 'auto-mode',
      maxDriftSec: 0,
      label: scene.audio.wordTimings?.length
        ? 'Mode Otomatis (mengikuti waktu kata VO)'
        : 'Mode Otomatis',
    };
  }
  const cues = scene.subtitle?.cues || [];
  if (cues.length === 0) {
    return {
      state: 'no-cues',
      maxDriftSec: 0,
      label: 'Belum ada pecahan subtitle',
    };
  }
  const timings = scene.audio.wordTimings || [];
  const audioDur = scene.audio.durationSec || 0;

  if (timings.length > 0) {
    const aligned = alignPhraseTextsToTimings(
      cues.map((c) => c.text),
      timings,
      effectiveDur,
      audioDur
    );
    if (aligned.length === cues.length && aligned.some((a) => a.matched)) {
      let maxDrift = 0;
      for (let i = 0; i < cues.length; i++) {
        maxDrift = Math.max(
          maxDrift,
          Math.abs(cues[i].start - aligned[i].start),
          Math.abs(cues[i].end - aligned[i].end)
        );
      }
      if (maxDrift > 0.35) {
        return {
          state: 'drifted',
          maxDriftSec: round2(maxDrift),
          label: `Timing subtitle selisih ±${maxDrift.toFixed(1)}d dari suara VO`,
        };
      }
      return {
        state: 'synced',
        maxDriftSec: round2(maxDrift),
        label: 'Waktu pecahan selaras dengan suara VO',
      };
    }
  }

  if (audioDur > 0) {
    const lastEnd = cues[cues.length - 1].end;
    if (lastEnd > audioDur + 0.8 || lastEnd < audioDur * 0.6) {
      return {
        state: 'drifted',
        maxDriftSec: round2(Math.abs(lastEnd - audioDur)),
        label: `Batas akhir cue (${lastEnd.toFixed(1)}d) belum pas dengan durasi VO (${audioDur.toFixed(1)}d)`,
      };
    }
  }

  return {
    state: 'estimated',
    maxDriftSec: 0,
    label: 'Menyesuaikan durasi VO',
  };
}

/**
 * Memecah satu pecahan subtitle menjadi dua bagian secara proporsional di tengah.
 */
export function splitSubtitleCueInHalf(cue: SubtitleCueItem): [SubtitleCueItem, SubtitleCueItem] {
  const words = (cue.text || '').trim().split(/\s+/).filter(Boolean);
  const midIdx = words.length > 1 ? Math.ceil(words.length / 2) : 1;
  const textA = words.length > 1 ? words.slice(0, midIdx).join(' ') : cue.text.trim();
  const textB = words.length > 1 ? words.slice(midIdx).join(' ') : cue.text.trim();

  const totalDur = Math.max(0.3, cue.end - cue.start);
  const weightA = Math.max(2, textA.length);
  const weightB = Math.max(2, textB.length);
  const splitOffset = Math.max(0.15, Math.min(totalDur - 0.15, (weightA / (weightA + weightB)) * totalDur));
  const midTime = round2(cue.start + splitOffset);
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 5);

  return [
    {
      id: cue.id,
      start: round2(cue.start),
      end: midTime,
      text: textA,
    },
    {
      id: `cue-${stamp}-${rand}`,
      start: midTime,
      end: round2(Math.max(midTime + 0.15, cue.end)),
      text: textB,
    },
  ];
}

/**
 * Menggabungkan dua pecahan subtitle yang berurutan menjadi satu pecahan.
 */
export function mergeSubtitleCues(cueA: SubtitleCueItem, cueB: SubtitleCueItem): SubtitleCueItem {
  const start = round2(Math.min(cueA.start, cueB.start));
  const end = round2(Math.max(cueA.end, cueB.end, start + 0.15));
  const text = [cueA.text.trim(), cueB.text.trim()].filter(Boolean).join(' ');
  return {
    id: cueA.id,
    start,
    end,
    text,
  };
}

/**
 * Bangun ulang patokan marker subtitle agar selalu selaras dengan daftar cue terbaru.
 */
export function rebuildSubtitleMarkers(
  scene: ComicScene,
  cues: SubtitleCueItem[],
  durationSec: number
): SceneMarker[] {
  const nonSub = (scene.markers || []).filter((m) => m.kind !== 'subtitle');
  const subMarkers: SceneMarker[] = [];
  cues.forEach((cue, ci) => {
    if (ci === 0 || cue.start <= 0.05 || cue.start >= durationSec - 0.05) return;
    subMarkers.push({
      id: `marker-sub-${scene.id}-${ci + 1}`,
      timeSec: round2(cue.start),
      label: `Sub ${String(ci + 1).padStart(2, '0')}`,
      color: '#38BDF8',
      kind: 'subtitle',
    });
  });
  return [...nonSub, ...subMarkers].sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * Memetakan pecahan subtitle mana yang termasuk ke masing-masing shot saat ini.
 * Jika shot belum memiliki `cueIds`, dicocokkan berdasarkan titik tengah waktu cue.
 */
export function resolveCueGroupsFromScene(
  scene: ComicScene,
  cues: SubtitleCueItem[]
): Array<{ shot: SceneShotPlan | null; cueIds: string[] }> {
  const shots = Array.isArray(scene.shots) ? scene.shots : [];
  if (cues.length === 0) return [];
  if (shots.length === 0) {
    return [];
  }

  const cueIdSet = new Set(cues.map((c) => c.id));
  const usedCueIds = new Set<string>();
  const groups: Array<{ shot: SceneShotPlan | null; cueIds: string[] }> = [];

  for (const shot of shots) {
    const explicitIds = (shot.cueIds || []).filter((id) => cueIdSet.has(id) && !usedCueIds.has(id));
    if (explicitIds.length > 0) {
      explicitIds.forEach((id) => usedCueIds.add(id));
      groups.push({ shot, cueIds: explicitIds });
    } else {
      const matched = cues
        .filter((cue) => {
          if (usedCueIds.has(cue.id)) return false;
          const mid = (cue.start + cue.end) / 2;
          return mid >= shot.startSec - 0.04 && mid <= shot.endSec + 0.04;
        })
        .map((c) => c.id);
      matched.forEach((id) => usedCueIds.add(id));
      groups.push({ shot, cueIds: matched });
    }
  }

  // Cue yang belum kebagian shot dimasukkan ke shot terdekat atau jadi grup baru di akhir
  const unassigned = cues.filter((c) => !usedCueIds.has(c.id));
  if (unassigned.length > 0) {
    if (groups.length > 0) {
      for (const cue of unassigned) {
        const mid = (cue.start + cue.end) / 2;
        let bestIdx = groups.length - 1;
        let bestDist = Infinity;
        groups.forEach((g, idx) => {
          if (!g.shot) return;
          const center = (g.shot.startSec + g.shot.endSec) / 2;
          const dist = Math.abs(mid - center);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = idx;
          }
        });
        groups[bestIdx].cueIds.push(cue.id);
      }
    }
  }

  // Urutkan cueIds dalam tiap grup sesuai urutan cues di scene
  const cueOrder = new Map(cues.map((c, idx) => [c.id, idx]));
  const nonEmpty = groups
    .map((g) => ({
      ...g,
      cueIds: [...g.cueIds].sort((a, b) => (cueOrder.get(a) ?? 0) - (cueOrder.get(b) ?? 0)),
    }))
    .filter((g) => g.cueIds.length > 0);

  return nonEmpty;
}

/**
 * Membangun ulang rencana shot (`shots`), layer shot (`layers`), `markers`, dan `cameraKeyframes`
 * berdasarkan pengelompokan pecahan subtitle (`cueGroups`).
 * Satu shot bisa berisi 1 pecahan subtitle atau gabungan beberapa pecahan berurutan.
 * Media visual & deskripsi shot yang sudah ada sebisa mungkin tetap dipertahankan.
 */
export function rebuildShotsFromCueGroups(
  scene: ComicScene,
  cues: SubtitleCueItem[],
  cueGroups: string[][],
  aspectRatio: '9:16' | '16:9',
  sceneDurationSec: number
): Partial<ComicScene> {
  const cueMap = new Map(cues.map((c) => [c.id, c]));
  const normalizedGroups = cueGroups
    .map((ids) => ids.map((id) => cueMap.get(id)).filter((c): c is SubtitleCueItem => Boolean(c)))
    .filter((arr) => arr.length > 0);

  if (normalizedGroups.length === 0) return {};

  const prevShots = Array.isArray(scene.shots) ? scene.shots : [];
  const prevLayers = Array.isArray(scene.layers) ? scene.layers : [];
  const claimedLayerIds = new Set<string>();
  const nextShots: SceneShotPlan[] = [];
  const nextShotLayers: SceneLayer[] = [];

  normalizedGroups.forEach((groupCues, idx) => {
    const firstCue = groupCues[0];
    const lastCue = groupCues[groupCues.length - 1];
    const startSec = round2(idx === 0 ? Math.min(0, firstCue.start) : firstCue.start);
    const isLast = idx === normalizedGroups.length - 1;
    const endSec = round2(
      isLast ? Math.max(lastCue.end, sceneDurationSec) : Math.max(startSec + 0.15, lastCue.end)
    );
    const shotNo = String(idx + 1).padStart(2, '0');
    const groupCueIds = groupCues.map((c) => c.id);
    const narration = groupCues.map((c) => c.text.trim()).filter(Boolean).join(' ');

    // Cari shot lama yang paling cocok (punya irisan cueIds atau waktu)
    const matchedPrev =
      prevShots.find((s) => (s.cueIds || []).some((cid) => groupCueIds.includes(cid))) ??
      prevShots.find((s) => {
        const mid = (startSec + endSec) / 2;
        return mid >= s.startSec && mid <= s.endSec;
      });

    let candidateLayer: SceneLayer | undefined;
    if (matchedPrev?.placeholderLayerId && !claimedLayerIds.has(matchedPrev.placeholderLayerId)) {
      candidateLayer = prevLayers.find((l) => l.id === matchedPrev.placeholderLayerId);
    }
    if (!candidateLayer && matchedPrev) {
      candidateLayer = prevLayers.find(
        (l) => !claimedLayerIds.has(l.id) && l.name.startsWith(`Shot ${matchedPrev.label}`)
      );
    }

    const trIn =
      idx > 0
        ? { mode: 'fade' as const, durationSec: 0.25 }
        : { mode: 'none' as const, durationSec: 0 };
    const trOut = !isLast
      ? objectTransitionForShot(matchedPrev?.transitionOut || 'fade')
      : { mode: 'none' as const, durationSec: 0 };

    let finalLayerId: string;
    if (candidateLayer) {
      claimedLayerIds.add(candidateLayer.id);
      finalLayerId = candidateLayer.id;
      const isPh = isShotPlaceholderSrc(candidateLayer.imageSrc);
      const updatedLayer: SceneLayer = isPh
        ? shotPlaceholderLayer({
            id: candidateLayer.id,
            shotNo,
            visualLabel: 'Shot Narasi',
            description: matchedPrev?.visualDescription || narration,
            accent: BLUEPRINT_MARKER_COLORS[idx % BLUEPRINT_MARKER_COLORS.length],
            aspectRatio,
            startSec,
            endSec,
            sceneDurationSec,
            transitionIn: trIn,
            transitionOut: trOut,
            motionPreset: candidateLayer.motionPreset,
          })
        : {
            ...candidateLayer,
            name: candidateLayer.name.replace(/^Shot \d+/, `Shot ${shotNo}`),
            visibleFromSec: startSec,
            visibleToSec: isLast ? null : endSec,
          };
      nextShotLayers.push(updatedLayer);
    } else {
      finalLayerId = `layer-shot-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 5)}`;
      claimedLayerIds.add(finalLayerId);
      nextShotLayers.push(
        shotPlaceholderLayer({
          id: finalLayerId,
          shotNo,
          visualLabel: 'Shot Narasi',
          description: matchedPrev?.visualDescription || narration,
          accent: BLUEPRINT_MARKER_COLORS[idx % BLUEPRINT_MARKER_COLORS.length],
          aspectRatio,
          startSec,
          endSec,
          sceneDurationSec,
          transitionIn: trIn,
          transitionOut: trOut,
        })
      );
    }

    nextShots.push({
      id: `shot-${scene.id}-${idx + 1}-${Math.random().toString(36).slice(2, 5)}`,
      label: shotNo,
      startSec,
      endSec,
      narration,
      visualDescription: matchedPrev?.visualDescription || narration,
      visualType: matchedPrev?.visualType,
      cameraMovement: matchedPrev?.cameraMovement,
      transitionOut: matchedPrev?.transitionOut,
      placeholderLayerId: finalLayerId,
      cueIds: groupCueIds,
    });
  });

  // Pertahankan layer non-shot (background atau objek overlay tambahan per cue)
  // Jangan buang media nyata meskipun sebelumnya bagian dari shot; hanya buang placeholder lama yang tidak terpakai lagi
  const shotPlaceholderIds = new Set(prevShots.map((s) => s.placeholderLayerId).filter(Boolean));
  const preservedLayers = prevLayers.filter((l) => {
    if (claimedLayerIds.has(l.id)) return false;
    const isOldUnclaimedShotPh =
      isShotPlaceholderSrc(l.imageSrc) &&
      (shotPlaceholderIds.has(l.id) || /^Shot \d+/.test(l.name));
    return !isOldUnclaimedShotPh;
  });

  const bgLayers = preservedLayers.filter(
    (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
  );
  const overlayLayers = preservedLayers.filter((l) => !bgLayers.includes(l));
  const finalLayers = [...bgLayers, ...nextShotLayers, ...overlayLayers];

  // Bangun ulang marker shot & pertahankan marker subtitle
  const subMarkers = rebuildSubtitleMarkers(scene, cues, sceneDurationSec).filter(
    (m) => m.kind === 'subtitle'
  );
  const shotMarkers: SceneMarker[] = [];
  nextShots.forEach((shot, idx) => {
    if (shot.startSec > 0.04 && shot.startSec < sceneDurationSec - 0.04) {
      shotMarkers.push({
        id: `marker-shot-${scene.id}-${idx + 1}`,
        timeSec: shot.startSec,
        label: `Shot ${shot.label}`,
        color: BLUEPRINT_MARKER_COLORS[idx % BLUEPRINT_MARKER_COLORS.length],
        kind: 'shot',
      });
    }
  });

  const nextCamKfs =
    scene.cameraKeyframes && scene.cameraKeyframes.length > 0
      ? scene.cameraKeyframes
      : buildCameraKeyframesFromShots(nextShots, sceneDurationSec);

  return {
    shots: nextShots,
    layers: finalLayers,
    markers: [...shotMarkers, ...subMarkers].sort((a, b) => a.timeSec - b.timeSec),
    cameraKeyframes: nextCamKfs,
  };
}

/**
 * Mengambil seluruh objek (gambar/video, suara, grup template) yang terpasang pada sebuah pecahan subtitle.
 */
export function getCueAttachedItems(
  scene: ComicScene,
  cue: SubtitleCueItem
): {
  layers: SceneLayer[];
  audioObjects: SceneAudioObject[];
  groups: Array<{ group: SceneGroup; memberCount: number }>;
} {
  const shotPlaceholderIds = new Set(
    (scene.shots || []).map((s) => s.placeholderLayerId).filter(Boolean)
  );
  const matchTime = (from?: number, to?: number | null) =>
    typeof from === 'number' &&
    typeof to === 'number' &&
    Math.abs(from - cue.start) <= 0.12 &&
    Math.abs(to - cue.end) <= 0.12;

  const groups: Array<{ group: SceneGroup; memberCount: number }> = [];
  const matchedGroupIds = new Set<string>();

  for (const g of scene.groups || []) {
    const memberLayers = (scene.layers || []).filter((l) => l.groupId === g.id);
    const memberTexts = (scene.textOverlays || []).filter((t) => t.groupId === g.id);
    const memberShapes = (scene.shapes || []).filter((s) => s.groupId === g.id);
    const memberCount = memberLayers.length + memberTexts.length + memberShapes.length;
    const isMatch =
      g.cueId === cue.id ||
      memberLayers.some((l) => l.cueId === cue.id || matchTime(l.visibleFromSec, l.visibleToSec)) ||
      memberTexts.some((t) => t.cueId === cue.id || matchTime(t.visibleFromSec, t.visibleToSec)) ||
      memberShapes.some((s) => s.cueId === cue.id || matchTime(s.visibleFromSec, s.visibleToSec));
    if (isMatch && memberCount > 0) {
      groups.push({ group: g, memberCount });
      matchedGroupIds.add(g.id);
    }
  }

  const layers = (scene.layers || []).filter((l) => {
    if (isShotPlaceholderSrc(l.imageSrc) || shotPlaceholderIds.has(l.id)) return false;
    if (l.groupId && matchedGroupIds.has(l.groupId)) return false;
    if (l.cueId === cue.id) return true;
    return matchTime(l.visibleFromSec, l.visibleToSec);
  });

  const audioObjects = (scene.audioObjects || []).filter((a) => {
    if (a.cueId === cue.id) return true;
    return Math.abs((a.startSec ?? 0) - cue.start) <= 0.12;
  });

  return { layers, audioObjects, groups };
}
