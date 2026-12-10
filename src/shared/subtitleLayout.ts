import type { ObjectBorderStyle, SubtitleConfig } from './comicTypes';
import { drawCanvasObjectBorder, normalizeObjectBorderStyle } from './objectBorder.ts';

/**
 * Every subtitle metric is derived from the stage's short edge so the DOM
 * preview and the rendered video/canvas share identical proportions.
 */
export const SUBTITLE_REFERENCE_SHORT_EDGE = 1080;

/** Body font multiplier, chosen so the preview keeps its current size. */
export const SUBTITLE_FONT_SCALE = 2;

export const SUBTITLE_TITLE_TAG_COLOR = '#C7D2FE';
export const SUBTITLE_BORDER_COLOR = 'rgba(247, 244, 238, 0.16)';

export const SUBTITLE_FONT_FAMILY = {
  serif: '"Cormorant Garamond", Georgia, serif',
  sans: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, monospace',
} as const;

export type SubtitleTextMeasurer = (text: string, fontCss: string) => number;

export interface StageSize {
  width: number;
  height: number;
}

export const DEFAULT_SUBTITLE_ACTIVE_WORD_COLOR = '#FACC15';

export interface SubtitleWordToken {
  text: string;
  isActive: boolean;
}

export type SubtitleBgStyle = 'box' | 'line';

export interface SubtitleLineBox {
  x: number;
  y: number;
  width: number;
  height: number;
  textWidth: number;
}

export interface SubtitleLayout {
  fontPx: number;
  lineHeightPx: number;
  tagFontPx: number;
  tagLineHeightPx: number;
  tagGapPx: number;
  tagLetterSpacingPx: number;
  padX: number;
  padY: number;
  borderPx: number;
  borderStyle: ObjectBorderStyle;
  radiusPx: number;
  borderColorCss: string;
  bgStyle: SubtitleBgStyle;
  lineBoxes: SubtitleLineBox[];
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  contentHeight: number;
  fontCss: string;
  tagFontCss: string;
  fontFamilyCss: string;
  tagFontFamilyCss: string;
  textAlign: 'left' | 'center' | 'right';
  textAnchorX: number;
  tagText: string;
  hasTag: boolean;
  lines: string[];
  lineTokens?: SubtitleWordToken[][];
  activeWordColor?: string;
  wordByWordActive?: boolean;
}

export interface SubtitleWordChunk {
  start: number;
  end: number;
  text: string;
}

export function buildSubtitleWordChunks(
  text: string,
  maxWordsPerChunk = 4
): SubtitleWordChunk[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const maxWords = Math.max(1, Math.min(8, Math.floor(maxWordsPerChunk)));
  const chunks: SubtitleWordChunk[] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push({
      start: i,
      end: Math.min(words.length, i + maxWords),
      text: words.slice(i, i + maxWords).join(' '),
    });
  }
  return chunks;
}

export function getSubtitleChunkIndex(
  chunkCount: number,
  localTimeSec: number,
  durationSec: number
): number {
  if (chunkCount <= 1) return 0;
  const duration = Math.max(0.2, durationSec);
  const progress = Math.max(0, Math.min(0.999, localTimeSec / duration));
  return Math.min(chunkCount - 1, Math.floor(progress * chunkCount));
}

export function getSubtitleDisplayDurationSec(
  sceneDurationSec: number,
  audioDurationSec?: number
): number {
  const audioDur = Number.isFinite(audioDurationSec) ? (audioDurationSec as number) : 0;
  if (audioDur > 0.2) return audioDur;
  return Math.max(0.2, sceneDurationSec);
}

/**
 * Menentukan waktu mulai suara voiceover dalam detik lokal adegan:
 * - Memprioritaskan waktu kata pertama pada `wordTimings` (jika tersedia).
 * - Jika tidak ada `audio.src` adegan namun ada `audioObjects` bertipe `narration`,
 *   menggunakan `startSec` paling awal dari objek narasi aktif.
 */
export function resolveVoiceoverStartSec(scene: {
  audio?: { src?: string | null; wordTimings?: Array<{ start: number }> };
  audioObjects?: Array<{ kind?: string; muted?: boolean; startSec?: number }>;
}): number | undefined {
  const wt = scene.audio?.wordTimings;
  const validStarts = Array.isArray(wt)
    ? wt.map((w) => Number(w?.start)).filter((n) => Number.isFinite(n) && n >= 0)
    : [];
  if (validStarts.length > 0) {
    return Math.min(...validStarts);
  }
  if (!scene.audio?.src && Array.isArray(scene.audioObjects)) {
    const narrationStarts = scene.audioObjects
      .filter((a) => a && a.kind === 'narration' && !a.muted)
      .map((a) => Math.max(0, Number(a.startSec) || 0));
    if (narrationStarts.length > 0) {
      return Math.min(...narrationStarts);
    }
  }
  return undefined;
}

function fontFamilyFor(family: SubtitleConfig['fontFamily']): string {
  return SUBTITLE_FONT_FAMILY[family] ?? SUBTITLE_FONT_FAMILY.sans;
}

const round = (value: number, decimals = 3) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

export function wrapSubtitleLines(
  text: string,
  maxWidth: number,
  measure: (line: string) => number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function normalizeTextForMatch(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

interface TimedWordSlot {
  word: string;
  start: number;
  end: number;
}

function extractWordSubTokens(word: string): string[] {
  return String(word || '')
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/)
    .filter(Boolean);
}

function estimateProportionalWordTimings(
  words: string[],
  startSec: number,
  endSec: number
): TimedWordSlot[] {
  if (words.length === 0) return [];
  const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
  const safeEnd = Math.max(safeStart + 0.08, Number.isFinite(endSec) ? endSec : safeStart + 1);
  const safeSpan = safeEnd - safeStart;
  const weights = words.map((w) => {
    const cleanLen = extractWordSubTokens(w).join('').length || w.length;
    const punctBonus = /[.!?…]$/.test(w) ? 3.2 : /[,;:]$/.test(w) ? 1.6 : 0;
    return Math.max(2, cleanLen) + punctBonus;
  });
  const totalWeight = Math.max(1, weights.reduce((acc, v) => acc + v, 0));
  let cursor = safeStart;
  return words.map((word, idx) => {
    const dur = (weights[idx] / totalWeight) * safeSpan;
    const wStart = cursor;
    const wEnd = idx === words.length - 1 ? safeEnd : Math.min(safeEnd, cursor + dur);
    cursor = wEnd;
    return { word, start: wStart, end: Math.max(wStart + 0.02, wEnd) };
  });
}

function alignWordsToTimings(
  words: string[],
  timings: TimedWordSlot[],
  fallbackStartSec: number,
  fallbackEndSec: number
): TimedWordSlot[] | null {
  if (words.length === 0 || timings.length === 0) return null;

  if (words.length === timings.length) {
    let matches = 0;
    for (let i = 0; i < words.length; i++) {
      const a = extractWordSubTokens(words[i]).join('');
      const b = extractWordSubTokens(timings[i].word).join('');
      if ((a && a === b) || (a && b && a[0] === b[0])) {
        matches += 1;
      }
    }
    if (words.length <= 2 || matches >= Math.ceil(words.length * 0.5)) {
      return words.map((w, i) => ({
        word: w,
        start: Math.max(0, timings[i].start),
        end: Math.max(Math.max(0, timings[i].start) + 0.04, timings[i].end),
      }));
    }
  }

  const aligned: Array<TimedWordSlot | null> = new Array(words.length).fill(null);
  let ti = 0;
  let matchedCount = 0;
  const maxLookahead = words.length > 10 ? 8 : 6;

  for (let wi = 0; wi < words.length && ti < timings.length; wi++) {
    const subs = extractWordSubTokens(words[wi]);
    if (subs.length === 0) continue;
    const joinedSubs = subs.join('');
    let foundAt = -1;
    const limit = Math.min(timings.length, ti + maxLookahead);
    for (let k = ti; k < limit; k++) {
      const tSubs = extractWordSubTokens(timings[k].word);
      const tJoined = tSubs.join('');
      if (
        (tJoined && joinedSubs && tJoined === joinedSubs) ||
        (tSubs.length > 0 &&
          (tSubs[0] === subs[0] || timings[k].word.toLowerCase() === words[wi].toLowerCase()))
      ) {
        foundAt = k;
        break;
      }
    }
    if (foundAt !== -1) {
      const start = Math.max(0, timings[foundAt].start);
      let endIdx = foundAt;
      for (let si = 1; si < subs.length && endIdx + 1 < timings.length; si++) {
        const nextSubs = extractWordSubTokens(timings[endIdx + 1].word);
        if (nextSubs[0] === subs[si]) {
          endIdx += 1;
        } else {
          break;
        }
      }
      const end = Math.max(start + 0.04, timings[endIdx].end);
      aligned[wi] = { word: words[wi], start, end };
      ti = endIdx + 1;
      matchedCount += 1;
    }
  }

  if (matchedCount < Math.max(1, Math.ceil(words.length * 0.45))) {
    return null;
  }

  // Isi celah kata yang tidak terpetakan secara proporsional di antara tetangganya.
  let idx = 0;
  while (idx < aligned.length) {
    if (aligned[idx] !== null) {
      idx += 1;
      continue;
    }
    let gapEnd = idx;
    while (gapEnd + 1 < aligned.length && aligned[gapEnd + 1] === null) {
      gapEnd += 1;
    }
    const prevSlot = idx > 0 ? aligned[idx - 1] : null;
    const nextSlot = gapEnd + 1 < aligned.length ? aligned[gapEnd + 1] : null;
    const spanStart = prevSlot ? prevSlot.end : fallbackStartSec;
    const spanEnd = nextSlot ? Math.max(spanStart + 0.04, nextSlot.start) : Math.max(spanStart + 0.1, fallbackEndSec);
    const gapWords = words.slice(idx, gapEnd + 1);
    const filled = estimateProportionalWordTimings(gapWords, spanStart, spanEnd);
    for (let j = 0; j < filled.length; j++) {
      aligned[idx + j] = filled[j];
    }
    idx = gapEnd + 1;
  }

  return aligned as TimedWordSlot[];
}

/**
 * Menyelaraskan daftar frasa/cue ke array `wordTimings` (jika tersedia) sambil
 * mempertahankan teks asli tiap frasa beserta tanda bacanya.
 */
export function alignPhraseTextsToTimings(
  phrases: string[],
  rawWordTimings: Array<{ word: string; start: number; end: number }> | undefined,
  totalDurationSec: number,
  audioDurationSec?: number
): Array<{ start: number; end: number; text: string; matched: boolean }> {
  const cleaned = phrases.map((p) => String(p || '').trim()).filter(Boolean);
  if (cleaned.length === 0) return [];

  const safeDur = Math.max(0.5, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);
  const validTimings: TimedWordSlot[] = Array.isArray(rawWordTimings)
    ? rawWordTimings
        .filter(
          (w) =>
            w &&
            String(w.word || '').trim().length > 0 &&
            Number.isFinite(w.start) &&
            Number.isFinite(w.end)
        )
        .map((w) => ({
          word: String(w.word).trim(),
          start: Math.max(0, Number(w.start)),
          end: Math.max(Math.max(0, Number(w.start)) + 0.06, Number(w.end)),
        }))
    : [];

  const audioDur =
    typeof audioDurationSec === 'number' && Number.isFinite(audioDurationSec) && audioDurationSec > 0
      ? Math.min(safeDur, audioDurationSec)
      : 0;

  if (validTimings.length > 0) {
    const phraseWordLists = cleaned.map((p) => p.split(/\s+/).filter(Boolean));
    const flatWords = phraseWordLists.flat();
    const firstTimingStart = Math.max(0, Math.min(safeDur - 0.15, validTimings[0].start));
    const lastTimingEnd = Math.min(
      safeDur,
      Math.max(firstTimingStart + 0.2, validTimings[validTimings.length - 1].end)
    );
    const speechEnd = audioDur > 0 ? Math.max(lastTimingEnd, audioDur) : lastTimingEnd;

    const alignedFlat = alignWordsToTimings(flatWords, validTimings, firstTimingStart, speechEnd);
    if (alignedFlat && alignedFlat.length === flatWords.length) {
      const phraseRanges: Array<{ start: number; end: number; text: string }> = [];
      let cursor = 0;
      for (let pi = 0; pi < cleaned.length; pi++) {
        const wCount = phraseWordLists[pi].length;
        const slice = alignedFlat.slice(cursor, cursor + Math.max(1, wCount));
        cursor += wCount;
        const start = slice.length > 0 ? slice[0].start : firstTimingStart;
        const end = slice.length > 0 ? slice[slice.length - 1].end : Math.min(safeDur, start + 0.4);
        phraseRanges.push({ start, end, text: cleaned[pi] });
      }

      return phraseRanges.map((pr, idx) => {
        const start = round(Math.max(0, Math.min(safeDur - 0.12, pr.start)), 2);
        const nextStart =
          idx < phraseRanges.length - 1
            ? Math.max(start + 0.12, phraseRanges[idx + 1].start)
            : Math.min(safeDur, pr.end + 0.15);
        const gapToNext = idx < phraseRanges.length - 1 ? nextStart - pr.end : 0;
        const rawEnd =
          idx < phraseRanges.length - 1
            ? gapToNext >= 0.22
              ? Math.min(nextStart, pr.end + 0.1)
              : nextStart
            : Math.min(safeDur, pr.end + 0.15);
        const end = round(Math.max(start + 0.12, Math.min(safeDur, rawEnd)), 2);
        return { start, end, text: pr.text, matched: true };
      });
    }

    // Fallback bila teks banyak diubah: distribusikan pada rentang suara aktual, bukan keheningan akhir.
    const slots = estimateProportionalWordTimings(
      cleaned,
      firstTimingStart,
      Math.max(firstTimingStart + 0.3, Math.min(safeDur, speechEnd))
    );
    return slots.map((s, idx) => {
      const start = round(Math.max(0, Math.min(safeDur - 0.12, s.start)), 2);
      const end = round(
        Math.max(start + 0.12, Math.min(safeDur, idx === slots.length - 1 ? s.end : slots[idx + 1].start)),
        2
      );
      return { start, end, text: cleaned[idx], matched: false };
    });
  }

  const speakSpan = audioDur > 0.2 ? Math.min(safeDur, audioDur) : safeDur;
  const slots = estimateProportionalWordTimings(cleaned, 0, speakSpan);
  return slots.map((s, idx) => {
    const start = round(Math.max(0, Math.min(safeDur - 0.12, s.start)), 2);
    const end = round(
      Math.max(start + 0.12, Math.min(safeDur, idx === slots.length - 1 ? speakSpan : slots[idx + 1].start)),
      2
    );
    return { start, end, text: cleaned[idx], matched: false };
  });
}

function resolveWordTimingsForWords(
  words: string[],
  rawWordTimings: Array<{ word: string; start: number; end: number }> | undefined,
  fallbackStartSec: number,
  fallbackEndSec: number,
  windowBias?: { start: number; end: number }
): TimedWordSlot[] {
  if (words.length === 0) return [];
  const valid: TimedWordSlot[] = (rawWordTimings ?? [])
    .filter(
      (w) =>
        w &&
        String(w.word || '').trim().length > 0 &&
        Number.isFinite(w.start) &&
        Number.isFinite(w.end)
    )
    .map((w) => ({
      word: String(w.word).trim(),
      start: Math.max(0, Number(w.start)),
      end: Math.max(Math.max(0, Number(w.start)) + 0.04, Number(w.end)),
    }));

  if (valid.length === 0) {
    return estimateProportionalWordTimings(words, fallbackStartSec, fallbackEndSec);
  }

  if (windowBias) {
    const strictInWin = valid.filter((w) => {
      const mid = (w.start + w.end) / 2;
      return mid >= windowBias.start - 0.08 && mid <= windowBias.end + 0.08;
    });
    const alignedStrict = alignWordsToTimings(words, strictInWin, fallbackStartSec, fallbackEndSec);
    if (alignedStrict) return alignedStrict;

    const looseInWin = valid.filter(
      (w) => w.end >= windowBias.start - 0.25 && w.start <= windowBias.end + 0.25
    );
    const alignedLoose = alignWordsToTimings(words, looseInWin, fallbackStartSec, fallbackEndSec);
    if (alignedLoose) return alignedLoose;

    return estimateProportionalWordTimings(words, fallbackStartSec, fallbackEndSec);
  }

  const alignedAll = alignWordsToTimings(words, valid, fallbackStartSec, fallbackEndSec);
  return alignedAll ?? estimateProportionalWordTimings(words, fallbackStartSec, fallbackEndSec);
}

const VO_PAUSE_GAP_SEC = 0.22;

function findActiveWordIndex(
  slots: TimedWordSlot[],
  timeSec: number,
  windowStartSec: number,
  windowEndSec: number
): number {
  if (slots.length === 0) return -1;
  const firstStart = slots[0].start;
  if (timeSec < firstStart) {
    if (windowStartSec > 0.05 && firstStart - windowStartSec <= 0.12 && timeSec >= windowStartSec - 0.01) {
      return 0;
    }
    return -1;
  }

  for (let i = 0; i < slots.length; i++) {
    const cur = slots[i];
    const next = i < slots.length - 1 ? slots[i + 1] : null;
    const gapToNext = next ? next.start - cur.end : 0;
    const activeUntil = next
      ? gapToNext >= VO_PAUSE_GAP_SEC
        ? Math.min(next.start, cur.end + 0.1)
        : Math.min(next.start, cur.end + 0.45)
      : windowEndSec - cur.end > VO_PAUSE_GAP_SEC
        ? cur.end + 0.15
        : windowEndSec + 0.05;
    if (timeSec >= cur.start && timeSec < activeUntil) {
      return i;
    }
  }

  return -1;
}

export function getSubtitleChunkIndexFromWordTimings(
  chunks: { start: number; end: number; text: string }[],
  wordTimings: Array<{ word: string; start: number; end: number }>,
  maxWordsPerChunk: number,
  localTimeSec: number
): number {
  if (chunks.length <= 1) return 0;
  // Build per-chunk time ranges from word timings (assuming subtitle text == narration text).
  const chunkRanges: Array<{ start: number; end: number }> = [];
  let wi = 0;
  for (let ci = 0; ci < chunks.length; ci++) {
    const wordStart = wordTimings[wi];
    const lastIdx = Math.min(wordTimings.length - 1, wi + maxWordsPerChunk - 1);
    const wordEnd = wordTimings[lastIdx];
    const start = wordStart ? wordStart.start : 0;
    const end = wordEnd ? wordEnd.end : start + 0.5;
    chunkRanges.push({ start, end });
    wi += maxWordsPerChunk;
    if (wi >= wordTimings.length) wi = wordTimings.length - 1;
  }
  // Find active chunk: first whose end > time, else last.
  for (let ci = 0; ci < chunkRanges.length; ci++) {
    if (localTimeSec < chunkRanges[ci].end) return ci;
  }
  return chunkRanges.length - 1;
}

export function layoutSubtitle(
  sub: SubtitleConfig | undefined,
  stage: StageSize,
  measure: SubtitleTextMeasurer,
  timeSec = 0,
  sceneDurationSec = 0,
  narrationText?: string,
  wordTimings?: Array<{ word: string; start: number; end: number }>,
  voiceoverStartSec?: number
): SubtitleLayout | null {
  if (!sub || !sub.enabled) return null;
  if (!(stage.width > 0) || !(stage.height > 0)) return null;

  const wordByWordActive = Boolean(sub.wordByWord);
  const validWordTimings = Array.isArray(wordTimings)
    ? wordTimings
        .filter(
          (w) =>
            w &&
            String(w.word || '').trim().length > 0 &&
            Number.isFinite(w.start) &&
            Number.isFinite(w.end)
        )
        .map((w) => ({
          word: String(w.word).trim(),
          start: Math.max(0, Number(w.start)),
          end: Math.max(Math.max(0, Number(w.start)) + 0.04, Number(w.end)),
        }))
    : [];
  const hasWordTimings = validWordTimings.length > 0;
  const firstWordStart = hasWordTimings
    ? Math.min(...validWordTimings.map((w) => w.start))
    : null;
  const explicitVoStart =
    typeof voiceoverStartSec === 'number' && Number.isFinite(voiceoverStartSec)
      ? Math.max(0, voiceoverStartSec)
      : null;
  const effectiveVoStart =
    firstWordStart !== null && explicitVoStart !== null
      ? Math.max(firstWordStart, explicitVoStart)
      : firstWordStart ?? explicitVoStart;

  // Jangan tampilkan subtitle sebelum suara voiceover benar-benar mulai berjalan.
  if (effectiveVoStart !== null && timeSec < effectiveVoStart - 0.005) {
    return null;
  }

  const isVoiceoverSynced = wordByWordActive || hasWordTimings;
  const activeWordColor = sub.activeWordColor || DEFAULT_SUBTITLE_ACTIVE_WORD_COLOR;
  const effectiveDuration = Math.max(0.2, Number.isFinite(sceneDurationSec) ? sceneDurationSec : 0);

  let text = (sub.text ?? '').trim();
  let activeWordIndex = -1;

  if (sub.timelineMode === 'manual' && Array.isArray(sub.cues) && sub.cues.length > 0) {
    const sorted = [...sub.cues].sort((a, b) => a.start - b.start);
    const activeCue = sorted.find(
      (c) => timeSec >= c.start && timeSec < c.end
    );
    if (activeCue) {
      text = activeCue.text.trim();
      if (isVoiceoverSynced && text) {
        const cueWords = text.split(/\s+/).filter(Boolean);
        const cueStart = Math.max(0, activeCue.start);
        const cueEnd = Math.max(cueStart + 0.05, activeCue.end);
        const slots = resolveWordTimingsForWords(cueWords, validWordTimings, cueStart, cueEnd, {
          start: cueStart,
          end: cueEnd,
        });
        if (activeCue === sorted[0] && slots.length > 0 && timeSec < slots[0].start - 0.005) {
          return null;
        }
        if (wordByWordActive) {
          activeWordIndex = findActiveWordIndex(slots, timeSec, cueStart, cueEnd);
        }
      }
    } else {
      // Di luar rentang waktu cue (jeda antar cue atau setelah cue terakhir): sembunyikan subtitle.
      text = '';
    }
  } else {
    const baseText = text || (isVoiceoverSynced ? (narrationText ?? '').trim() : '');
    if (isVoiceoverSynced && baseText) {
      const allWords = baseText.split(/\s+/).filter(Boolean);
      const allSlots = resolveWordTimingsForWords(allWords, wordTimings, 0, effectiveDuration);
      const maxChunkWords =
        sub.maxWordsPerLine && sub.maxWordsPerLine > 0
          ? Math.max(1, Math.min(16, Math.floor(sub.maxWordsPerLine)))
          : 0;

      if (wordByWordActive && maxChunkWords > 0 && allWords.length > maxChunkWords) {
        const chunks = buildSubtitleWordChunks(baseText, maxChunkWords);
        let activeChunkIdx = chunks.length - 1;
        for (let ci = 0; ci < chunks.length; ci++) {
          const nextStart =
            ci < chunks.length - 1
              ? allSlots[chunks[ci + 1].start]?.start ?? effectiveDuration
              : effectiveDuration + 1;
          if (timeSec < nextStart) {
            activeChunkIdx = ci;
            break;
          }
        }
        const activeChunk = chunks[activeChunkIdx];
        const chunkWords = allWords.slice(activeChunk.start, activeChunk.end);
        const chunkSlots = allSlots.slice(activeChunk.start, activeChunk.end);
        const chunkWinStart = activeChunkIdx === 0 ? 0 : chunkSlots[0]?.start ?? 0;
        const chunkWinEnd =
          activeChunkIdx < chunks.length - 1
            ? allSlots[chunks[activeChunkIdx + 1].start]?.start ?? effectiveDuration
            : effectiveDuration;
        text = chunkWords.join(' ');
        activeWordIndex = findActiveWordIndex(chunkSlots, timeSec, chunkWinStart, chunkWinEnd);
      } else {
        text = baseText;
        if (wordByWordActive) {
          activeWordIndex = findActiveWordIndex(allSlots, timeSec, 0, effectiveDuration);
        }
      }
    } else {
      text = baseText;
    }
  }
  // Fitur tag judul dihapus: subtitle hanya menampilkan teks dialognya.
  const tagText = '';
  if (!text) return null;

  const unit = Math.min(stage.width, stage.height) / SUBTITLE_REFERENCE_SHORT_EDGE;
  const baseFontSize = Number.isFinite(sub.fontSize) && sub.fontSize > 0 ? sub.fontSize : 22;
  const baseTitleFontSize =
    Number.isFinite(sub.titleFontSize) && (sub.titleFontSize as number) > 0
      ? (sub.titleFontSize as number)
      : baseFontSize * 0.8;

  const fontPx = round(baseFontSize * SUBTITLE_FONT_SCALE * unit, 2);
  const lineHeightPx = round(fontPx * 1.42, 2);
  const tagFontPx = round(baseTitleFontSize * SUBTITLE_FONT_SCALE * unit, 2);
  const tagLineHeightPx = round(tagFontPx * 1.5, 2);
  const tagGapPx = round(fontPx * 0.36, 2);
  const tagLetterSpacingPx = round(tagFontPx * 0.14, 2);
  const explicitPad =
    typeof sub.padding === 'number' && Number.isFinite(sub.padding) && sub.padding >= 0
      ? round(unit * Math.min(160, sub.padding), 2)
      : null;
  const padX = explicitPad !== null ? explicitPad : round(fontPx * 1.14, 2);
  const padY = explicitPad !== null ? round(explicitPad * 0.72, 2) : round(fontPx * 0.81, 2);
  const borderEnabled = sub.borderEnabled ?? ((sub.borderWidth ?? 0) > 0);
  const borderPx = borderEnabled ? Math.max(0, round(unit * (sub.borderWidth ?? 7.4), 2)) : 0;
  const borderStyle = normalizeObjectBorderStyle(sub.borderStyle, 'solid');
  const radiusPx = Math.max(0, round(unit * (sub.borderRadius ?? 7.4), 2));
  const borderColorCss = hexToRgba(sub.borderColor || '#F1F5F9', sub.borderOpacity ?? 0.16);

  const fontFamilyCss = fontFamilyFor(sub.fontFamily);
  const tagFontFamilyCss = fontFamilyFor(sub.titleFontFamily ?? 'mono');
  const fontCss = `500 ${fontPx}px ${fontFamilyCss}`;
  const tagFontCss = `600 ${tagFontPx}px ${tagFontFamilyCss}`;

  // widthPct <= 0 berarti "otomatis": lebar box mengikuti panjang teks.
  const configuredWidthPct = Number.isFinite(sub.widthPct) ? (sub.widthPct as number) : 0;
  const autoWidth = configuredWidthPct <= 0;
  const maxBoxWidth = Math.max(1, stage.width * 0.96);

  let lines: string[];
  let boxWidth: number;
  if (autoWidth) {
    const rawLines = text
      ? text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      : [];
    const sourceLines = rawLines.length > 0 ? rawLines : (text ? [text] : []);
    const maxTextWidth = sourceLines.reduce((max, line) => {
      const w = measure(line, fontCss);
      return w > max ? w : max;
    }, 0);
    const tagWidth = tagText ? measure(tagText, tagFontCss) : 0;
    const naturalWidth = Math.max(maxTextWidth, tagWidth) + padX * 2;
    boxWidth = Math.max(1, Math.min(maxBoxWidth, naturalWidth));

    // Jika teks alami lebih lebar dari panggung, bungkus agar tetap muat.
    const textAreaWidth = Math.max(1, boxWidth - padX * 2);
    lines = text ? wrapSubtitleLines(text, textAreaWidth, (line) => measure(line, fontCss)) : [];
    // Sesuaikan ulang lebar ke baris terpanjang hasil bungkus (shrink-wrap).
    const wrappedMax = lines.reduce((max, line) => {
      const w = measure(line, fontCss);
      return w > max ? w : max;
    }, 0);
    const fittedWidth = Math.max(wrappedMax, tagWidth) + padX * 2;
    boxWidth = Math.max(1, Math.min(maxBoxWidth, fittedWidth));
  } else {
    boxWidth = Math.max(1, (configuredWidthPct / 100) * stage.width);
    const textAreaWidth = Math.max(1, boxWidth - padX * 2);
    lines = text ? wrapSubtitleLines(text, textAreaWidth, (line) => measure(line, fontCss)) : [];
  }

  const hasTag = Boolean(tagText);
  const contentHeight =
    padY * 2 + (hasTag ? tagLineHeightPx + tagGapPx : 0) + lines.length * lineHeightPx;
  const minHeight =
    sub.heightPct && sub.heightPct > 0 ? (sub.heightPct / 100) * stage.height : 0;
  const boxHeight = Math.max(contentHeight, minHeight);

  const centerX = ((sub.xPct ?? 50) / 100) * stage.width;
  const centerY = ((sub.yPct ?? 85) / 100) * stage.height;
  const boxX = centerX - boxWidth / 2;
  const boxY = centerY - boxHeight / 2;

  const textAlign = sub.textAlign ?? 'left';
  const textAnchorX =
    textAlign === 'center'
      ? boxX + boxWidth / 2
      : textAlign === 'right'
        ? boxX + boxWidth - padX
        : boxX + padX;

  const bgStyle: SubtitleBgStyle = sub.bgStyle === 'line' ? 'line' : 'box';
  const linePadX = round(fontPx * 0.42, 2);
  const lineBlockH = round(
    Math.min(lineHeightPx - Math.max(2, fontPx * 0.08), fontPx * 1.24),
    2
  );
  const linesTop =
    boxY +
    (boxHeight - contentHeight) / 2 +
    padY +
    (hasTag ? tagLineHeightPx + tagGapPx : 0);
  const lineBoxes: SubtitleLineBox[] = lines.map((line, index) => {
    const textWidth = line.trim() ? measure(line, fontCss) : 0;
    const width =
      textWidth > 0 ? Math.min(boxWidth, round(textWidth + linePadX * 2, 2)) : 0;
    const rawX =
      textAlign === 'center'
        ? textAnchorX - width / 2
        : textAlign === 'right'
          ? textAnchorX - textWidth - linePadX
          : textAnchorX - linePadX;
    const x = Math.max(boxX, Math.min(boxX + boxWidth - width, round(rawX, 2)));
    const centerY = linesTop + lineHeightPx * (index + 0.5);
    const y = round(centerY - lineBlockH / 2, 2);
    return { x, y, width, height: textWidth > 0 ? lineBlockH : 0, textWidth };
  });

  let lineTokens: SubtitleWordToken[][] | undefined;
  if (wordByWordActive && lines.length > 0) {
    let globalWordCursor = 0;
    lineTokens = lines.map((line) => {
      const lineWords = line.trim().split(/\s+/).filter(Boolean);
      return lineWords.map((w) => {
        const isActive = globalWordCursor === activeWordIndex;
        globalWordCursor += 1;
        return { text: w, isActive };
      });
    });
  }

  return {
    fontPx,
    lineHeightPx,
    tagFontPx,
    tagLineHeightPx,
    tagGapPx,
    tagLetterSpacingPx,
    padX,
    padY,
    borderPx,
    borderStyle,
    radiusPx,
    borderColorCss,
    bgStyle,
    lineBoxes,
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    contentHeight,
    fontCss,
    tagFontCss,
    fontFamilyCss,
    tagFontFamilyCss,
    textAlign,
    textAnchorX,
    tagText,
    hasTag,
    lines,
    lineTokens,
    activeWordColor,
    wordByWordActive,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return `rgba(20, 18, 16, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface SubtitleCanvasContext {
  font: string;
  textAlign: string;
  textBaseline: string;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  globalAlpha: number;
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
}

export function roundedRectPath(
  ctx: SubtitleCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  if (radius === 0) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function applyLetterSpacing(ctx: SubtitleCanvasContext, px: number): void {
  const target = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in target) target.letterSpacing = `${px}px`;
}

/**
 * Draws the subtitle box on any 2D canvas (editor PNG export, video frames).
 * The stage preview renders the same layout with DOM/CSS.
 */
export function drawSubtitleCanvas(
  rawCtx: unknown,
  sub: SubtitleConfig | undefined,
  stage: StageSize,
  opacity = 1,
  timeSec = 0,
  sceneDurationSec = 0,
  narrationText?: string,
  wordTimings?: Array<{ word: string; start: number; end: number }>,
  voiceoverStartSec?: number
): void {
  const ctx = rawCtx as SubtitleCanvasContext;
  const layout = layoutSubtitle(sub, stage, (text, fontCss) => {
    ctx.font = fontCss;
    return ctx.measureText(text).width;
  }, timeSec, sceneDurationSec, narrationText, wordTimings, voiceoverStartSec);
  if (!layout || !sub) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

  if (sub.bgOpacity > 0.01 || layout.borderPx > 0) {
    const r = Math.max(0, layout.radiusPx);
    const drawBgRect = (rx: number, ry: number, rw: number, rh: number) => {
      if (rw <= 0 || rh <= 0) return;
      if (sub.bgOpacity > 0.01) {
        ctx.fillStyle = hexToRgba(sub.bgColor || '#0F172A', sub.bgOpacity);
        roundedRectPath(ctx, rx, ry, rw, rh, r);
        ctx.fill();
      }
      if (layout.borderPx > 0) {
        drawCanvasObjectBorder(ctx, rx, ry, rw, rh, r, {
          colorCss: layout.borderColorCss,
          widthPx: layout.borderPx,
          style: layout.borderStyle,
        });
      }
    };

    if (layout.bgStyle === 'line') {
      for (const lb of layout.lineBoxes) {
        drawBgRect(lb.x, lb.y, lb.width, lb.height);
      }
    } else {
      drawBgRect(layout.boxX, layout.boxY, layout.boxWidth, layout.boxHeight);
    }
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = layout.textAlign;

  let contentTop = layout.boxY + (layout.boxHeight - layout.contentHeight) / 2 + layout.padY;

  if (layout.hasTag) {
    ctx.font = layout.tagFontCss;
    ctx.fillStyle = SUBTITLE_TITLE_TAG_COLOR;
    applyLetterSpacing(ctx, layout.tagLetterSpacingPx);
    ctx.fillText(layout.tagText, layout.textAnchorX, contentTop + layout.tagLineHeightPx / 2);
    applyLetterSpacing(ctx, 0);
    contentTop += layout.tagLineHeightPx + layout.tagGapPx;
  }

  ctx.font = layout.fontCss;
  const baseColor = sub.textColor || '#F1F5F9';
  const highlightColor = layout.activeWordColor || DEFAULT_SUBTITLE_ACTIVE_WORD_COLOR;
  layout.lines.forEach((line, index) => {
    const y = contentTop + layout.lineHeightPx * (index + 0.5);
    const tokens = layout.wordByWordActive ? layout.lineTokens?.[index] : undefined;
    if (!tokens || tokens.length === 0) {
      ctx.fillStyle = baseColor;
      ctx.fillText(line, layout.textAnchorX, y);
      return;
    }

    const totalWidth = ctx.measureText(line).width;
    const startX =
      layout.textAlign === 'center'
        ? layout.textAnchorX - totalWidth / 2
        : layout.textAlign === 'right'
          ? layout.textAnchorX - totalWidth
          : layout.textAnchorX;

    const prevAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    let spokenPrefix = '';
    for (let ti = 0; ti < tokens.length; ti++) {
      const tok = tokens[ti];
      const prefixWithSpace = ti > 0 ? `${spokenPrefix} ` : '';
      const wordX = startX + (prefixWithSpace ? ctx.measureText(prefixWithSpace).width : 0);
      ctx.fillStyle = tok.isActive ? highlightColor : baseColor;
      ctx.fillText(tok.text, wordX, y);
      spokenPrefix = prefixWithSpace + tok.text;
    }
    ctx.textAlign = prevAlign;
  });

  ctx.restore();
}
