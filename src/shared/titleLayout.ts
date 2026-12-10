import type { ObjectBorderStyle, TitleConfig } from './comicTypes';
import {
  hexToRgba,
  roundedRectPath,
  SUBTITLE_FONT_FAMILY,
  type SubtitleCanvasContext,
  type StageSize,
  type SubtitleTextMeasurer,
  wrapSubtitleLines,
} from './subtitleLayout.ts';
import { applyCanvasShadow, clearCanvasShadow, getShadowScaleUnit } from './objectShadow.ts';
import {
  drawCanvasObjectBorder,
  getBorderScaleUnit,
  normalizeObjectBorderStyle,
} from './objectBorder.ts';
import { drawObjectFrameEffect, hasActiveFrameEffect } from './frameEffects.ts';

/**
 * Judul adegan adalah elemen terpisah dari subtitle: posisinya sendiri,
 * ukurannya sendiri, dan dirender di luar transformasi kamera/layer.
 */
export const TITLE_ACCENT_COLOR = '#818CF8';
export const TITLE_REFERENCE_SHORT_EDGE = 1080;
export const TITLE_FONT_SCALE = 2;

export interface TitleLayout {
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  kickerFontPx: number;
  kickerLineHeightPx: number;
  kickerLetterSpacingPx: number;
  fontPx: number;
  lineHeightPx: number;
  accentWidth: number;
  accentHeight: number;
  accentGapPx: number;
  fontFamilyCss: string;
  kickerFontCss: string;
  kickerFontFamilyCss: string;
  fontCss: string;
  textAlign: 'left' | 'center' | 'right';
  anchorX: number;
  kickerText: string;
  hasKicker: boolean;
  lines: string[];
  /** Padding dalam kotak latar; 0 bila latar dan border tidak aktif. */
  padX: number;
  padY: number;
  contentHeight: number;
  hasFrame: boolean;
  borderPx: number;
  borderStyle: ObjectBorderStyle;
  radiusPx: number;
  bgColorCss: string;
  borderColorCss: string;
}

const round = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

function fontFamilyFor(family: TitleConfig['fontFamily']): string {
  return SUBTITLE_FONT_FAMILY[family] ?? SUBTITLE_FONT_FAMILY.serif;
}

export function layoutTitleCard(
  title: TitleConfig | undefined,
  stage: StageSize,
  measure: SubtitleTextMeasurer
): TitleLayout | null {
  if (!title || !title.enabled) return null;
  if (!(stage.width > 0) || !(stage.height > 0)) return null;

  const text = (title.text ?? '').trim();
  const kickerText = (title.kicker ?? '').trim().toUpperCase();
  if (!text && !kickerText) return null;

  const unit = Math.min(stage.width, stage.height) / TITLE_REFERENCE_SHORT_EDGE;
  const baseFontSize =
    Number.isFinite(title.fontSize) && title.fontSize > 0 ? title.fontSize : 40;

  const fontPx = round(baseFontSize * TITLE_FONT_SCALE * unit, 2);
  const lineHeightPx = round(fontPx * 1.1, 2);
  const kickerBaseFontSize =
    Number.isFinite(title.kickerFontSize) && (title.kickerFontSize as number) > 0
      ? (title.kickerFontSize as number)
      : Math.max(8, Math.round(baseFontSize * 0.3));
  const kickerFontPx = round(kickerBaseFontSize * TITLE_FONT_SCALE * unit, 2);
  const kickerLineHeightPx = round(kickerFontPx * 1.5, 2);
  const kickerLetterSpacingPx = round(kickerFontPx * 0.2, 2);
  const accentWidth = round(fontPx * 0.72, 2);
  const accentHeight = Math.max(1, round(unit * 6, 2));
  const accentGapPx = round(fontPx * 0.28, 2);

  const fontFamilyCss = fontFamilyFor(title.fontFamily);
  const kickerFontFamilyCss = fontFamilyFor(title.kickerFontFamily ?? 'mono');
  const fontCss = `600 ${fontPx}px ${fontFamilyCss}`;
  const kickerFontCss = `600 ${kickerFontPx}px ${kickerFontFamilyCss}`;

  const bgOpacity = Math.max(0, Math.min(1, title.bgOpacity ?? 0));
  const borderOpacity = Math.max(0, Math.min(1, title.borderOpacity ?? 0.35));
  const borderEnabled = title.borderEnabled ?? ((title.borderWidth ?? 0) > 0);
  const borderPx = borderEnabled ? Math.max(0, round(unit * (title.borderWidth ?? 0), 2)) : 0;
  const borderStyle = normalizeObjectBorderStyle(title.borderStyle, 'solid');
  const explicitPad =
    typeof title.padding === 'number' && Number.isFinite(title.padding) && title.padding >= 0
      ? round(unit * Math.min(160, title.padding), 2)
      : null;
  const hasFrame = bgOpacity > 0.01 || borderPx > 0 || (explicitPad !== null && explicitPad > 0);
  const padX = hasFrame
    ? explicitPad !== null
      ? explicitPad
      : round(Math.max(fontPx * 0.36, unit * 16), 2)
    : 0;
  const padY = hasFrame
    ? explicitPad !== null
      ? round(explicitPad * 0.8, 2)
      : round(Math.max(fontPx * 0.26, unit * 12), 2)
    : 0;

  const frameWidth = Math.max(1, ((title.widthPct ?? 86) / 100) * stage.width);
  const textWidth = Math.max(1, Math.min(frameWidth, stage.width - padX * 2));
  const lines = text ? wrapSubtitleLines(text, textWidth, (line) => measure(line, fontCss)) : [];

  const contentHeight =
    (kickerText ? kickerLineHeightPx + accentGapPx + accentHeight : 0) +
    lines.length * lineHeightPx;
  const boxWidth = Math.min(stage.width, textWidth + padX * 2);
  const minHeightPx =
    typeof title.minHeightPct === 'number' && Number.isFinite(title.minHeightPct) && title.minHeightPct > 0
      ? round((title.minHeightPct / 100) * stage.height, 2)
      : 0;
  const boxHeight = Math.max(contentHeight + padY * 2, minHeightPx);

  const centerX = ((title.xPct ?? 50) / 100) * stage.width;
  const centerY = ((title.yPct ?? 18) / 100) * stage.height;
  const boxX = Math.min(stage.width - boxWidth, Math.max(0, centerX - boxWidth / 2));
  const boxY = Math.min(stage.height - boxHeight, Math.max(0, centerY - boxHeight / 2));

  const textAlign = title.textAlign ?? 'left';
  const anchorX =
    textAlign === 'center'
      ? boxX + boxWidth / 2
      : textAlign === 'right'
        ? boxX + boxWidth - padX
        : boxX + padX;

  return {
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    kickerFontPx,
    kickerLineHeightPx,
    kickerLetterSpacingPx,
    fontPx,
    lineHeightPx,
    accentWidth,
    accentHeight,
    accentGapPx,
    fontFamilyCss,
    kickerFontCss,
    kickerFontFamilyCss,
    fontCss,
    textAlign,
    anchorX,
    kickerText,
    hasKicker: Boolean(kickerText),
    lines,
    padX,
    padY,
    contentHeight,
    hasFrame,
    borderPx,
    borderStyle,
    radiusPx: Math.max(0, round(unit * (title.borderRadius ?? 12), 2)),
    bgColorCss: hexToRgba(title.bgColor || '#0F172A', bgOpacity),
    borderColorCss: hexToRgba(title.borderColor || '#818CF8', borderOpacity),
  };
}

interface TitleCanvasContext extends SubtitleCanvasContext {
  font: string;
  textAlign: string;
  textBaseline: string;
  fillStyle: unknown;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  globalAlpha: number;
}

function applyLetterSpacing(ctx: TitleCanvasContext, px: number): void {
  const target = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in target) target.letterSpacing = `${px}px`;
}

/** Menggambar judul pada canvas ekspor PNG maupun frame video. */
export function drawTitleCanvas(
  rawCtx: unknown,
  title: TitleConfig | undefined,
  stage: StageSize,
  opacity = 1,
  transform?: {
    scale?: number;
    rotation?: number;
    opacity?: number;
    offsetX?: number;
    offsetY?: number;
    clipInset?: [number, number, number, number] | null;
    timeSec?: number;
  }
): void {
  const ctx = rawCtx as TitleCanvasContext;
  const layout = layoutTitleCard(title, stage, (text, fontCss) => {
    ctx.font = fontCss;
    return ctx.measureText(text).width;
  });
  if (!layout || !title) return;

  const tScale = Math.max(0, transform?.scale ?? 1);
  if (tScale <= 0.0005) return;

  ctx.save();
  const tRotation = transform?.rotation ?? 0;
  const tOpacity = Math.max(0, Math.min(1, transform?.opacity ?? 1));
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity * tOpacity));
  const offX = transform?.offsetX ?? 0;
  const offY = transform?.offsetY ?? 0;
  if (offX !== 0 || offY !== 0) {
    (ctx as any).translate(offX, offY);
  }
  if (tScale !== 1 || tRotation !== 0) {
    const cx = layout.boxX + layout.boxWidth / 2;
    const cy = layout.boxY + layout.boxHeight / 2;
    (ctx as any).translate(cx, cy);
    (ctx as any).rotate((tRotation * Math.PI) / 180);
    (ctx as any).scale(tScale, tScale);
    (ctx as any).translate(-cx, -cy);
  }
  if (transform?.clipInset) {
    const [topPct, rightPct, bottomPct, leftPct] = transform.clipInset;
    const cx = layout.boxX + (leftPct / 100) * layout.boxWidth;
    const cy = layout.boxY + (topPct / 100) * layout.boxHeight;
    const cw = Math.max(0, layout.boxWidth * (1 - (leftPct + rightPct) / 100));
    const ch = Math.max(0, layout.boxHeight * (1 - (topPct + bottomPct) / 100));
    (ctx as any).beginPath();
    (ctx as any).rect(cx, cy, cw, ch);
    (ctx as any).clip();
  }

  const shadowUnit = getShadowScaleUnit(stage.width, stage.height);
  const hasExplicitShadow = title.shadow !== undefined;

  if (layout.hasFrame) {
    if ((title.bgOpacity ?? 0) > 0.01) {
      if (hasExplicitShadow) {
        applyCanvasShadow(ctx, title.shadow, shadowUnit);
      } else {
        clearCanvasShadow(ctx);
      }
      ctx.fillStyle = layout.bgColorCss;
      roundedRectPath(
        ctx,
        layout.boxX,
        layout.boxY,
        layout.boxWidth,
        layout.boxHeight,
        layout.radiusPx
      );
      ctx.fill();
      clearCanvasShadow(ctx);
    }
    if (layout.borderPx > 0) {
      if (hasExplicitShadow && (title.bgOpacity ?? 0) <= 0.01) {
        applyCanvasShadow(ctx, title.shadow, shadowUnit);
      }
      drawCanvasObjectBorder(
        ctx,
        layout.boxX,
        layout.boxY,
        layout.boxWidth,
        layout.boxHeight,
        layout.radiusPx,
        {
          colorCss: layout.borderColorCss,
          widthPx: layout.borderPx,
          style: layout.borderStyle,
        }
      );
      clearCanvasShadow(ctx);
    }
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = layout.textAlign;
  if (hasExplicitShadow) {
    if (layout.hasFrame) {
      clearCanvasShadow(ctx);
    } else {
      applyCanvasShadow(ctx, title.shadow, shadowUnit);
    }
  } else {
    ctx.shadowColor = 'rgba(8, 7, 6, 0.72)';
    ctx.shadowBlur = Math.max(2, layout.fontPx * 0.18);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  let top = layout.boxY + Math.max(layout.padY, (layout.boxHeight - layout.contentHeight) / 2);
  const accentX =
    layout.textAlign === 'center'
      ? layout.anchorX - layout.accentWidth / 2
      : layout.textAlign === 'right'
        ? layout.anchorX - layout.accentWidth
        : layout.anchorX;

  if (layout.hasKicker) {
    ctx.fillStyle = title.accentColor || TITLE_ACCENT_COLOR;
    ctx.fillRect(accentX, top, layout.accentWidth, layout.accentHeight);
    top += layout.accentHeight + layout.accentGapPx;
    ctx.font = layout.kickerFontCss;
    applyLetterSpacing(ctx, layout.kickerLetterSpacingPx);
    ctx.fillText(
      layout.kickerText,
      layout.anchorX,
      top + layout.kickerLineHeightPx / 2
    );
    applyLetterSpacing(ctx, 0);
    top += layout.kickerLineHeightPx;
  }

  ctx.font = layout.fontCss;
  ctx.fillStyle = title.textColor || '#F1F5F9';
  layout.lines.forEach((line, index) => {
    ctx.fillText(line, layout.anchorX, top + layout.lineHeightPx * (index + 0.5));
  });

  if (hasActiveFrameEffect(title.frameEffect)) {
    drawObjectFrameEffect(
      ctx,
      {
        x: layout.boxX,
        y: layout.boxY,
        width: layout.boxWidth,
        height: layout.boxHeight,
        radiusPx: layout.hasFrame ? layout.radiusPx : 0,
        shape: 'rect',
      },
      transform?.timeSec ?? 0,
      getBorderScaleUnit(stage.width, stage.height),
      title.frameEffect
    );
  }

  ctx.restore();
}
