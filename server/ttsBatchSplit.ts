import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { SceneAudioWordTiming } from '../src/shared/comicTypes.ts';
import {
  ASSET_DIR,
  getProjectMediaDir,
  MEDIA_DIR,
  probeAudioDurationSec,
  resolveLocalAssetPath,
  sanitizeFilename,
  sanitizeId,
} from './storage.ts';
import { getTtsCacheAudioPathByKey } from './ttsCache.ts';

export interface AudioSilenceInterval {
  start: number;
  end: number;
  mid: number;
  duration: number;
}

export interface BatchSceneInput {
  sceneId: string;
  title?: string;
  text: string;
}

export interface ComputedSceneBoundary {
  sceneId: string;
  startSec: number;
  endSec: number;
  snappedToSilence: boolean;
}

export interface SliceAudioSegmentInput {
  sceneId: string;
  text: string;
  startSec: number;
  endSec: number;
}

export interface SlicedAudioSegmentResult {
  sceneId: string;
  audioUrl: string;
  durationSec: number;
  startSec: number;
  endSec: number;
  wordTimings: SceneAudioWordTiming[];
}

function roundSec(val: number): number {
  return Math.round(Math.max(0, val) * 1000) / 1000;
}

function runFfmpegCapture(args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    proc.once('error', reject);
    proc.once('close', (code) => {
      resolve({ code: code ?? 1, stderr });
    });
  });
}

export function parseFfmpegSilences(
  stderr: string,
  totalDurationSec?: number
): AudioSilenceInterval[] {
  const intervals: AudioSilenceInterval[] = [];
  let pendingStart: number | null = null;

  for (const line of String(stderr || '').split(/\r?\n/)) {
    const startMatch = line.match(/silence_start:\s*(-?\d+(?:\.\d+)?)/i);
    if (startMatch) {
      const s = Math.max(0, Number(startMatch[1]));
      if (Number.isFinite(s)) {
        pendingStart = s;
      }
      continue;
    }

    const endMatch = line.match(
      /silence_end:\s*(\d+(?:\.\d+)?)(?:\s*\|\s*silence_duration:\s*(\d+(?:\.\d+)?))?/i
    );
    if (endMatch) {
      const end = Math.max(0, Number(endMatch[1]));
      const durFromLog = endMatch[2] !== undefined ? Number(endMatch[2]) : NaN;
      const start =
        pendingStart !== null
          ? pendingStart
          : Number.isFinite(durFromLog)
            ? Math.max(0, end - durFromLog)
            : end;
      pendingStart = null;
      if (Number.isFinite(end) && end > start + 0.02) {
        const dur = end - start;
        intervals.push({
          start: roundSec(start),
          end: roundSec(end),
          mid: roundSec((start + end) / 2),
          duration: roundSec(dur),
        });
      }
    }
  }

  if (
    pendingStart !== null &&
    typeof totalDurationSec === 'number' &&
    Number.isFinite(totalDurationSec) &&
    totalDurationSec > pendingStart + 0.05
  ) {
    const end = totalDurationSec;
    intervals.push({
      start: roundSec(pendingStart),
      end: roundSec(end),
      mid: roundSec((pendingStart + end) / 2),
      duration: roundSec(end - pendingStart),
    });
  }

  return intervals;
}

export async function detectAudioSilences(audioPath: string): Promise<{
  durationSec: number;
  silences: AudioSilenceInterval[];
}> {
  if (!audioPath || !fs.existsSync(audioPath)) {
    throw new Error('Berkas audio tidak ditemukan untuk deteksi jeda.');
  }

  const durationSec = await probeAudioDurationSec(audioPath);
  const firstPass = await runFfmpegCapture([
    '-hide_banner',
    '-nostdin',
    '-i',
    audioPath,
    '-af',
    'silencedetect=noise=-32dB:d=0.22',
    '-f',
    'null',
    '-',
  ]);

  let silences = parseFfmpegSilences(firstPass.stderr, durationSec);
  const internalCount = silences.filter(
    (s) => s.start > 0.2 && (durationSec <= 0 || s.end < durationSec - 0.2)
  ).length;

  if (internalCount === 0 && durationSec > 3) {
    const secondPass = await runFfmpegCapture([
      '-hide_banner',
      '-nostdin',
      '-i',
      audioPath,
      '-af',
      'silencedetect=noise=-26dB:d=0.14',
      '-f',
      'null',
      '-',
    ]);
    const relaxed = parseFfmpegSilences(secondPass.stderr, durationSec);
    if (relaxed.length > silences.length) {
      silences = relaxed;
    }
  }

  return { durationSec, silences };
}

function estimateTextSpeechWeight(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 1;
  const words = clean.split(/\s+/).filter(Boolean);
  let weight = 0;
  for (const token of words) {
    const letters = token.replace(/[^\p{L}\p{N}]/gu, '');
    weight += 0.35 + Math.max(1, letters.length) * 0.085;
    if (/[.!?…]["')\]”’]*$/.test(token)) weight += 0.65;
    else if (/[,;:—–-]["')\]”’]*$/.test(token)) weight += 0.28;
  }
  return Math.max(1, weight);
}

/**
 * Hitung batas potong optimal setiap adegan dengan mencocokkan proporsi bobot teks
 * terhadap jeda diam (silence) asli yang dideteksi FFmpeg, memakai DP agar selalu urut naik.
 */
export function autoComputeSceneBoundaries(
  scenes: BatchSceneInput[],
  durationSec: number,
  silences: AudioSilenceInterval[]
): ComputedSceneBoundary[] {
  const count = scenes.length;
  if (count === 0) return [];
  const totalDur = Math.max(0.4 * count, Number(durationSec) || 0);

  if (count === 1) {
    return [
      {
        sceneId: scenes[0].sceneId,
        startSec: 0,
        endSec: roundSec(totalDur),
        snappedToSilence: false,
      },
    ];
  }

  const weights = scenes.map((s) => estimateTextSpeechWeight(s.text));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || count;

  // Abaikan jeda hening paling awal/akhir agar tidak dianggap batas tengah
  const speechStart =
    silences.length > 0 && silences[0].start < 0.12 && silences[0].end < totalDur * 0.15
      ? silences[0].end
      : 0;
  const lastSil = silences[silences.length - 1];
  const speechEnd =
    lastSil && lastSil.end > totalDur - 0.12 && lastSil.start > totalDur * 0.85
      ? lastSil.start
      : totalDur;
  const activeSpan = Math.max(0.4 * count, speechEnd - speechStart);

  const targets: number[] = [];
  let cumW = 0;
  for (let i = 0; i < count - 1; i++) {
    cumW += weights[i];
    targets.push(speechStart + (cumW / totalWeight) * activeSpan);
  }

  const internalSilences = silences
    .filter((s) => s.start > speechStart + 0.18 && s.end < speechEnd - 0.18 && s.duration >= 0.1)
    .sort((a, b) => a.mid - b.mid);

  const minSegDur = Math.min(0.35, totalDur / (count * 2.5));
  const avgSegDur = activeSpan / count;
  const tolerance = Math.max(1.3, avgSegDur * 0.55);

  // Kumpulan kandidat titik potong untuk tiap batas k (0..count-2)
  type Candidate = { time: number; cost: number; snapped: boolean };
  const candidateSets: Candidate[][] = targets.map((target, k) => {
    const minAllowed = minSegDur * (k + 1);
    const maxAllowed = totalDur - minSegDur * (count - 1 - k);
    const clampedTarget = Math.max(minAllowed, Math.min(maxAllowed, target));

    const list: Candidate[] = [
      { time: clampedTarget, cost: 0.9, snapped: false },
    ];

    for (const sil of internalSilences) {
      if (sil.mid < minAllowed || sil.mid > maxAllowed) continue;
      const dist = Math.abs(sil.mid - clampedTarget);
      if (dist > tolerance) continue;
      // Jeda lebih panjang mendapat bonus agar lebih disukai daripada memotong di tengah ucapan
      const durBonus = Math.min(1.1, sil.duration * 0.9);
      const normDist = dist / Math.max(0.5, avgSegDur);
      const cost = normDist - durBonus * 0.55;
      list.push({ time: sil.mid, cost, snapped: true });
    }
    return list;
  });

  // Dynamic programming agar cuts[0] < cuts[1] < ... < cuts[count - 2]
  const boundaryCount = targets.length;
  const dpCost: number[][] = candidateSets.map((cands) => cands.map(() => Number.POSITIVE_INFINITY));
  const prevIdx: number[][] = candidateSets.map((cands) => cands.map(() => -1));

  for (let j = 0; j < candidateSets[0].length; j++) {
    dpCost[0][j] = candidateSets[0][j].cost;
  }

  for (let k = 1; k < boundaryCount; k++) {
    for (let j = 0; j < candidateSets[k].length; j++) {
      const cur = candidateSets[k][j];
      for (let p = 0; p < candidateSets[k - 1].length; p++) {
        const prev = candidateSets[k - 1][p];
        if (!Number.isFinite(dpCost[k - 1][p])) continue;
        if (cur.time - prev.time < minSegDur) continue;
        const transitionCost = dpCost[k - 1][p] + cur.cost;
        if (transitionCost < dpCost[k][j]) {
          dpCost[k][j] = transitionCost;
          prevIdx[k][j] = p;
        }
      }
      // Fallback aman bila semua kandidat sebelumnya lebih besar/terlalu dekat
      if (!Number.isFinite(dpCost[k][j]) && j === 0) {
        let bestP = 0;
        let bestV = dpCost[k - 1][0];
        for (let p = 1; p < dpCost[k - 1].length; p++) {
          if (dpCost[k - 1][p] < bestV) {
            bestV = dpCost[k - 1][p];
            bestP = p;
          }
        }
        const safeTime = Math.min(
          totalDur - minSegDur * (count - 1 - k),
          Math.max(cur.time, candidateSets[k - 1][bestP].time + minSegDur)
        );
        candidateSets[k][j] = { time: safeTime, cost: 2, snapped: false };
        dpCost[k][j] = bestV + 2;
        prevIdx[k][j] = bestP;
      }
    }
  }

  const chosenCuts: { time: number; snapped: boolean }[] = new Array(boundaryCount);
  let bestLast = 0;
  for (let j = 1; j < dpCost[boundaryCount - 1].length; j++) {
    if (dpCost[boundaryCount - 1][j] < dpCost[boundaryCount - 1][bestLast]) {
      bestLast = j;
    }
  }

  let cursor = bestLast;
  for (let k = boundaryCount - 1; k >= 0; k--) {
    const picked = candidateSets[k][Math.max(0, cursor)];
    chosenCuts[k] = { time: picked.time, snapped: picked.snapped };
    cursor = prevIdx[k][Math.max(0, cursor)];
  }

  const results: ComputedSceneBoundary[] = [];
  let segStart = 0;
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const segEnd = isLast
      ? totalDur
      : Math.max(segStart + minSegDur, Math.min(totalDur - minSegDur * (count - 1 - i), chosenCuts[i].time));
    results.push({
      sceneId: scenes[i].sceneId,
      startSec: roundSec(segStart),
      endSec: roundSec(segEnd),
      snappedToSilence: i > 0 ? Boolean(chosenCuts[i - 1]?.snapped) : Boolean(chosenCuts[0]?.snapped),
    });
    segStart = segEnd;
  }

  return results;
}

/**
 * Bangun wordTimings per kata untuk satu potongan audio berdasarkan panjang kata,
 * tanda baca, serta jeda hening internal (bila tersedia dari silencedetect).
 */
export function buildWordTimingsForSlice(
  text: string,
  sliceDurationSec: number,
  relativeSilences: AudioSilenceInterval[] = []
): SceneAudioWordTiming[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const dur = Math.max(0.25, Number(sliceDurationSec) || 0.25);
  if (words.length === 0) return [];

  // Kurangi sedikit padding hening di awal/akhir potongan jika terdeteksi
  const leadSil = relativeSilences.find((s) => s.start <= 0.08 && s.end < dur * 0.35);
  const trailSil = [...relativeSilences]
    .reverse()
    .find((s) => s.end >= dur - 0.12 && s.start > dur * 0.55);

  const activeStart = leadSil ? Math.min(0.22, Math.max(0.02, leadSil.end * 0.75)) : 0.03;
  const activeEnd = trailSil
    ? Math.max(activeStart + 0.15, Math.min(dur - 0.02, trailSil.start + 0.04))
    : Math.max(activeStart + 0.15, dur - 0.05);
  const span = Math.max(0.15, activeEnd - activeStart);

  const weights = words.map((token) => {
    const letters = token.replace(/[^\p{L}\p{N}]/gu, '');
    const speakW = 0.32 + Math.max(1, letters.length) * 0.095;
    let pauseW = 0.03;
    if (/[.!?…]["')\]”’]*$/.test(token)) pauseW = 0.42;
    else if (/[,;:—–-]["')\]”’]*$/.test(token)) pauseW = 0.19;
    return { speakW, pauseW, totalW: speakW + pauseW };
  });

  const totalWeight = weights.reduce((acc, item) => acc + item.totalW, 0) || words.length;

  // Hitung batas awal tiap kata secara proporsional lalu serap jeda internal bila dekat tanda baca
  const internalSilences = relativeSilences.filter(
    (s) => s.start > activeStart + 0.15 && s.end < activeEnd - 0.15 && s.duration >= 0.12
  );

  const rawBoundaries: number[] = [activeStart];
  let accW = 0;
  for (let i = 0; i < words.length; i++) {
    accW += weights[i].totalW;
    rawBoundaries.push(activeStart + (accW / totalWeight) * span);
  }

  // Geser batas setelah kata bertanda baca ke jeda audio terdekat bila berjarak masuk akal
  if (internalSilences.length > 0 && words.length > 2) {
    let lastSilIdx = 0;
    for (let i = 0; i < words.length - 1; i++) {
      const hasStrongBreak = /[.!?…]["')\]”’]*$/.test(words[i]);
      const hasMildBreak = /[,;:—–-]["')\]”’]*$/.test(words[i]);
      if (!hasStrongBreak && !hasMildBreak) continue;

      const expectedEnd = rawBoundaries[i + 1];
      let bestSilIdx = -1;
      let bestDist = hasStrongBreak ? 0.85 : 0.45;
      for (let si = lastSilIdx; si < internalSilences.length; si++) {
        const sil = internalSilences[si];
        const d = Math.abs(sil.mid - expectedEnd);
        if (d < bestDist && sil.mid > rawBoundaries[i] + 0.08 && sil.mid < activeEnd - 0.1) {
          bestDist = d;
          bestSilIdx = si;
        }
      }
      if (bestSilIdx >= 0) {
        const shift = internalSilences[bestSilIdx].start - rawBoundaries[i + 1];
        const segRemainingBefore = words.length - 1 - i;
        if (segRemainingBefore > 0 && Math.abs(shift) < span * 0.35) {
          // Distribusikan ulang batas setelah titik jeda agar selalu urut naik
          const newAnchor = Math.max(
            rawBoundaries[i] + 0.08,
            Math.min(activeEnd - 0.12, internalSilences[bestSilIdx].mid)
          );
          rawBoundaries[i + 1] = newAnchor;
          const remWeight = weights
            .slice(i + 1)
            .reduce((s, item) => s + item.totalW, 0);
          let remAcc = 0;
          for (let j = i + 1; j < words.length; j++) {
            remAcc += weights[j].totalW;
            rawBoundaries[j + 1] =
              newAnchor + (remAcc / (remWeight || 1)) * (activeEnd - newAnchor);
          }
          lastSilIdx = bestSilIdx + 1;
        }
      }
    }
  }

  const timings: SceneAudioWordTiming[] = [];
  for (let i = 0; i < words.length; i++) {
    const slotStart = rawBoundaries[i];
    const slotEnd = rawBoundaries[i + 1];
    const slotDur = Math.max(0.05, slotEnd - slotStart);
    const speakRatio = Math.min(1, Math.max(0.55, weights[i].speakW / weights[i].totalW));
    const endSec = Math.min(dur, Math.max(slotStart + 0.04, slotStart + slotDur * speakRatio));
    timings.push({
      word: words[i],
      start: roundSec(slotStart),
      end: roundSec(endSec),
    });
  }

  return timings;
}

export function resolveServerAudioFile(audioUrl: string): string {
  const cleanUrl = String(audioUrl || '').split('?')[0].trim();
  if (!cleanUrl) {
    throw new Error('URL audio sumber tidak boleh kosong.');
  }

  if (cleanUrl.startsWith('/api/tts/cache/')) {
    const match = cleanUrl.match(/^\/api\/tts\/cache\/([a-f0-9]{16,64})\/audio$/);
    if (!match) {
      throw new Error('Kunci audio cache TTS tidak valid.');
    }
    const cachedPath = getTtsCacheAudioPathByKey(match[1]);
    if (!cachedPath || !fs.existsSync(cachedPath)) {
      throw new Error('Berkas audio di cache server tidak ditemukan.');
    }
    return cachedPath;
  }

  if (cleanUrl.startsWith('/api/media/')) {
    const rest = cleanUrl.slice('/api/media/'.length);
    const parts = rest.split('/').filter(Boolean);
    if (parts.length !== 2) {
      throw new Error('Path media proyek tidak valid.');
    }
    const safeProject = sanitizeId(decodeURIComponent(parts[0]));
    const safeFile = sanitizeFilename(decodeURIComponent(parts[1]));
    const resolved = path.resolve(MEDIA_DIR, safeProject, safeFile);
    if (!resolved.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(resolved)) {
      throw new Error('Berkas audio media proyek tidak ditemukan di server.');
    }
    return resolved;
  }

  if (cleanUrl.startsWith('/api/assets/')) {
    const rawName = cleanUrl.slice('/api/assets/'.length);
    const safeFile = sanitizeFilename(decodeURIComponent(rawName));
    const resolved = path.resolve(ASSET_DIR, safeFile);
    if (!resolved.startsWith(ASSET_DIR + path.sep) || !fs.existsSync(resolved)) {
      throw new Error('Berkas audio asset library tidak ditemukan di server.');
    }
    return resolved;
  }

  const localBuiltIn = resolveLocalAssetPath(cleanUrl);
  if (localBuiltIn) return localBuiltIn;

  throw new Error('Sumber audio tidak didukung atau berada di luar penyimpanan server.');
}

export async function sliceAudioSegments(params: {
  projectId: string;
  sourcePath: string;
  segments: SliceAudioSegmentInput[];
  masterSilences?: AudioSilenceInterval[];
  masterDurationSec?: number;
}): Promise<{
  durationSec: number;
  segments: SlicedAudioSegmentResult[];
}> {
  if (!fs.existsSync(params.sourcePath)) {
    throw new Error('Berkas audio master tidak ditemukan di server.');
  }
  if (!Array.isArray(params.segments) || params.segments.length === 0) {
    throw new Error('Minimal satu segmen adegan diperlukan untuk memecah audio.');
  }

  const mediaDir = getProjectMediaDir(params.projectId);
  const masterDur =
    params.masterDurationSec && params.masterDurationSec > 0
      ? params.masterDurationSec
      : await probeAudioDurationSec(params.sourcePath);

  const silences = params.masterSilences ?? (await detectAudioSilences(params.sourcePath)).silences;
  const stamp = Date.now();
  const results: SlicedAudioSegmentResult[] = [];

  for (let i = 0; i < params.segments.length; i++) {
    const seg = params.segments[i];
    const safeScene = sanitizeId(seg.sceneId || `scene-${i + 1}`);
    const startSec = Math.max(0, Math.min(Math.max(0, masterDur - 0.15), Number(seg.startSec) || 0));
    const rawEnd = Number(seg.endSec) || masterDur;
    const endSec = Math.max(startSec + 0.15, Math.min(masterDur || rawEnd, rawEnd));
    const clipLen = Math.max(0.15, endSec - startSec);

    const filename = `tts-split-${safeScene}-${stamp}-${i + 1}.mp3`;
    const targetPath = path.resolve(mediaDir, filename);
    const tempPath = `${targetPath}.part.mp3`;

    try {
      const { code, stderr } = await runFfmpegCapture([
        '-y',
        '-hide_banner',
        '-nostdin',
        '-i',
        params.sourcePath,
        '-ss',
        startSec.toFixed(3),
        '-t',
        clipLen.toFixed(3),
        '-vn',
        '-acodec',
        'libmp3lame',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-b:a',
        '128k',
        tempPath,
      ]);
      if (code !== 0 || !fs.existsSync(tempPath)) {
        throw new Error(`FFmpeg gagal memotong segmen ${i + 1}: ${stderr.slice(-220)}`);
      }
      fs.renameSync(tempPath, targetPath);
    } catch (err) {
      fs.rmSync(tempPath, { force: true });
      throw err;
    }

    const probedDur = await probeAudioDurationSec(targetPath);
    const finalDur = probedDur > 0 ? probedDur : clipLen;

    const relativeSilences: AudioSilenceInterval[] = silences
      .filter((s) => s.end > startSec && s.start < endSec)
      .map((s) => {
        const rs = Math.max(0, s.start - startSec);
        const re = Math.min(finalDur, s.end - startSec);
        return {
          start: roundSec(rs),
          end: roundSec(re),
          mid: roundSec((rs + re) / 2),
          duration: roundSec(Math.max(0, re - rs)),
        };
      })
      .filter((s) => s.duration > 0.04);

    const wordTimings = buildWordTimingsForSlice(seg.text, finalDur, relativeSilences);
    results.push({
      sceneId: seg.sceneId,
      audioUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      durationSec: roundSec(finalDur),
      startSec: roundSec(startSec),
      endSec: roundSec(endSec),
      wordTimings,
    });
  }

  return {
    durationSec: roundSec(masterDur),
    segments: results,
  };
}
