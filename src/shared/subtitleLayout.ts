import type { SubtitleConfig } from './comicTypes';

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
  radiusPx: number;
  borderColorCss: string;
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
  wordTimings?: Array<{ word: string; start: number; end: number }>
): SubtitleLayout | null {
  if (!sub || !sub.enabled) return null;
  if (!(stage.width > 0) || !(stage.height > 0)) return null;

  let text = (sub.text ?? '').trim();
  if (sub.timelineMode === 'manual' && Array.isArray(sub.cues) && sub.cues.length > 0) {
    // Hormati waktu mulai & selesai setiap cue: hanya tampilkan cue yang
    // cakupan waktunya memuat timeSec. Di luar semua cue (termasuk celah
    // antar cue dan setelah cue terakhir) tidak ditampilkan.
    const sorted = [...sub.cues].sort((a, b) => a.start - b.start);
    const activeCue = sorted.find(
      (c) => timeSec >= c.start && timeSec < c.end
    );
    if (activeCue) {
      text = activeCue.text;
    } else {
      text = '';
    }
  }
  const tagText = sub.showTitleTag ? (sub.titleTag ?? '').trim().toUpperCase() : '';
  if (!text && !tagText) return null;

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
  const padX = round(fontPx * 1.14, 2);
  const padY = round(fontPx * 0.81, 2);
  const borderEnabled = sub.borderEnabled ?? ((sub.borderWidth ?? 0) > 0);
  const borderPx = borderEnabled ? Math.max(0, round(unit * (sub.borderWidth ?? 7.4), 2)) : 0;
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
    radiusPx,
    borderColorCss,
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
  wordTimings?: Array<{ word: string; start: number; end: number }>
): void {
  const ctx = rawCtx as SubtitleCanvasContext;
  const layout = layoutSubtitle(sub, stage, (text, fontCss) => {
    ctx.font = fontCss;
    return ctx.measureText(text).width;
  }, timeSec, sceneDurationSec, narrationText, wordTimings);
  if (!layout || !sub) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

  if (sub.bgOpacity > 0.01) {
    const r = Math.max(0, layout.radiusPx);
    // Latar belakang dengan sudut membulat (sama seperti pratinjau DOM).
    ctx.fillStyle = hexToRgba(sub.bgColor || '#0F172A', sub.bgOpacity);
    roundedRectPath(ctx, layout.boxX, layout.boxY, layout.boxWidth, layout.boxHeight, r);
    ctx.fill();

    if (layout.borderPx > 0) {
      ctx.strokeStyle = layout.borderColorCss;
      ctx.lineWidth = layout.borderPx;
      const inset = layout.borderPx / 2;
      roundedRectPath(
        ctx,
        layout.boxX + inset,
        layout.boxY + inset,
        layout.boxWidth - layout.borderPx,
        layout.boxHeight - layout.borderPx,
        Math.max(0, r - inset)
      );
      ctx.stroke();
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
  ctx.fillStyle = sub.textColor || '#F1F5F9';
  layout.lines.forEach((line, index) => {
    ctx.fillText(line, layout.textAnchorX, contentTop + layout.lineHeightPx * (index + 0.5));
  });

  ctx.restore();
}
