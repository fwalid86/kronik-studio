import type {
  AspectRatioMode,
  ComicScene,
  LayerKeyframe,
  ObjectTransitionConfig,
  SceneGroup,
  SceneLayer,
  SceneShapeKind,
  SceneShapeOverlay,
  SceneTextOverlay,
} from './comicTypes.ts';
import { evaluateLayerAtTime } from './motionEngine.ts';
import { resolveObjectBorder } from './objectBorder.ts';
import { evaluateObjectTransitionAtTime } from './sceneTransitions.ts';

export interface LayoutBoxPct {
  cx: number;
  cy: number;
  w: number;
  h: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PairingHint {
  shapeId?: string;
  targetName?: string;
  targetLayerId?: string;
  targetTextId?: string;
}

export interface FrameBorderSpec {
  enabled?: boolean;
  shape?: SceneShapeKind;
  color?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  borderRadius?: number;
  fillColor?: string;
  fillOpacity?: number;
  paddingPct?: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function makeBox(cx: number, cy: number, w: number, h: number): LayoutBoxPct {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  return {
    cx,
    cy,
    w: safeW,
    h: safeH,
    left: cx - safeW / 2,
    top: cy - safeH / 2,
    right: cx + safeW / 2,
    bottom: cy + safeH / 2,
  };
}

export function isFloatingObjectLayer(layer: SceneLayer): boolean {
  return (
    layer.layerRole === 'object' ||
    (layer.layerRole === undefined && layer.fitMode === 'contain')
  );
}

/** Mengambil titik keyframe stabil (bukan frame entrance scale=0/opacity=0) sebagai acuan tata letak. */
function getSettledTransform(
  keyframes: LayerKeyframe[] | undefined,
  fallback: { x: number; y: number; scale: number; rotation: number }
): { x: number; y: number; scale: number; rotation: number } {
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    return fallback;
  }
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const visible = sorted.filter((k) => (k.opacity ?? 1) > 0.25 && (k.scale ?? 1) > 0.05);
  const pick =
    visible.length >= 2
      ? visible[Math.min(1, visible.length - 1)]
      : visible[0] ?? sorted[sorted.length - 1];
  return {
    x: Number.isFinite(pick.x) ? pick.x : fallback.x,
    y: Number.isFinite(pick.y) ? pick.y : fallback.y,
    scale:
      typeof pick.scale === 'number' && Number.isFinite(pick.scale) && pick.scale > 0.05
        ? pick.scale
        : fallback.scale,
    rotation: Number.isFinite(pick.rotation) ? pick.rotation : fallback.rotation,
  };
}

function getEffectiveScale(keyframes: LayerKeyframe[] | undefined, baseScale: number): number {
  if (!Array.isArray(keyframes) || keyframes.length === 0) return baseScale;
  const visibleScales = keyframes
    .filter((k) => (k.opacity ?? 1) > 0.25 && (k.scale ?? 1) > 0.05)
    .map((k) => k.scale);
  if (visibleScales.length === 0) return baseScale;
  return Math.max(baseScale, ...visibleScales);
}

function estimateWrappedLineCount(
  text: string,
  maxWidthPx: number,
  fontPx: number,
  fontFamily?: 'serif' | 'sans' | 'mono'
): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  const charFactor = fontFamily === 'mono' ? 0.62 : fontFamily === 'serif' ? 0.54 : 0.56;
  const avgCharPx = Math.max(4, fontPx * charFactor);
  const usableW = Math.max(fontPx * 2, maxWidthPx * 0.94);

  let totalLines = 0;
  for (const para of clean.split(/\r?\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      totalLines += 1;
      continue;
    }
    let lineW = 0;
    let linesInPara = 1;
    for (const w of words) {
      const wordW = w.length * avgCharPx;
      const spaceW = lineW > 0 ? avgCharPx * 0.35 : 0;
      if (lineW > 0 && lineW + spaceW + wordW > usableW) {
        linesInPara += 1;
        lineW = wordW;
      } else {
        lineW += spaceW + wordW;
      }
    }
    totalLines += linesInPara;
  }
  return Math.max(1, totalLines);
}

/** Estimasi kotak bounding `SceneTextOverlay` dalam persen kanvas (0..100), mengikuti `titleLayout.ts`. */
export function estimateTextOverlayBox(
  ov: SceneTextOverlay,
  aspectRatio: AspectRatioMode
): LayoutBoxPct {
  const isPortrait = aspectRatio !== '16:9';
  const W = isPortrait ? 1080 : 1920;
  const H = isPortrait ? 1920 : 1080;

  const baseFontSize = Number.isFinite(ov.fontSize) && ov.fontSize > 0 ? ov.fontSize : 24;
  const fontPx = baseFontSize * 2;
  const lineHeightPx = fontPx * 1.1;

  const kickerText = (ov.kicker ?? '').trim();
  const kickerBase =
    typeof ov.kickerFontSize === 'number' && ov.kickerFontSize > 0
      ? ov.kickerFontSize
      : Math.max(8, Math.round(baseFontSize * 0.3));
  const kickerFontPx = kickerBase * 2;
  const kickerLineHeightPx = kickerFontPx * 1.5;
  const accentHeight = 6;
  const accentGapPx = fontPx * 0.28;

  const bgOpacity = Math.max(0, Math.min(1, ov.bgOpacity ?? 0));
  const borderEnabled = ov.borderEnabled ?? ((ov.borderWidth ?? 0) > 0);
  const borderPx = borderEnabled ? Math.max(0, ov.borderWidth ?? 0) : 0;
  const explicitPad =
    typeof ov.padding === 'number' && Number.isFinite(ov.padding) && ov.padding >= 0
      ? Math.min(160, ov.padding)
      : null;
  const hasFrame = bgOpacity > 0.01 || borderPx > 0 || (explicitPad !== null && explicitPad > 0);
  const padX = hasFrame ? (explicitPad !== null ? explicitPad : Math.max(fontPx * 0.36, 16)) : 0;
  const padY = hasFrame ? (explicitPad !== null ? explicitPad * 0.8 : Math.max(fontPx * 0.26, 12)) : 0;

  const frameWidth = Math.max(1, ((ov.widthPct ?? 78) / 100) * W);
  const textWidth = Math.max(1, Math.min(frameWidth, W - padX * 2));
  const lineCount = estimateWrappedLineCount(ov.text, textWidth, fontPx, ov.fontFamily);

  const contentHeight =
    (kickerText ? kickerLineHeightPx + accentGapPx + accentHeight : 0) +
    lineCount * lineHeightPx;
  const boxWidthPx = Math.min(W, textWidth + padX * 2);
  const minHeightPx =
    typeof ov.minHeightPct === 'number' && Number.isFinite(ov.minHeightPct) && ov.minHeightPct > 0
      ? (ov.minHeightPct / 100) * H
      : 0;
  const boxHeightPx = Math.max(contentHeight + padY * 2, minHeightPx);

  const settled = getSettledTransform(ov.keyframes, {
    x: ov.xPct ?? 50,
    y: ov.yPct ?? 20,
    scale: 1,
    rotation: 0,
  });
  const effScale = clamp(getEffectiveScale(ov.keyframes, settled.scale), 0.5, 1.5);

  const wPct = Math.min(96, (boxWidthPx / W) * 100 * effScale);
  const hPct = Math.min(72, (boxHeightPx / H) * 100 * effScale);
  return makeBox(settled.x, settled.y, wPct, hPct);
}

export function estimateShapeBox(sh: SceneShapeOverlay): LayoutBoxPct {
  const baseScale = typeof sh.scale === 'number' && Number.isFinite(sh.scale) ? sh.scale : 1;
  const settled = getSettledTransform(sh.keyframes, {
    x: sh.xPct ?? 50,
    y: sh.yPct ?? 44,
    scale: baseScale,
    rotation: sh.rotationDeg ?? 0,
  });
  const effScale = clamp(
    getEffectiveScale(sh.keyframes, settled.scale) * (baseScale > 0.05 ? baseScale / Math.max(0.05, settled.scale) : 1),
    0.25,
    2.5
  );
  // Untuk shape yang sudah memakai keyframes absolut, skala efektif = baseScale * max(kf.scale)
  const kfScaleMax =
    Array.isArray(sh.keyframes) && sh.keyframes.length > 0
      ? Math.max(
          0.3,
          ...sh.keyframes
            .filter((k) => (k.opacity ?? 1) > 0.25 && (k.scale ?? 1) > 0.05)
            .map((k) => k.scale)
        )
      : 1;
  const s = clamp(baseScale * (Array.isArray(sh.keyframes) && sh.keyframes.length > 0 ? kfScaleMax : effScale), 0.25, 2.5);
  const wPct = Math.max(2, (sh.widthPct ?? 36) * s);
  const hPct = Math.max(1.2, (sh.heightPct ?? 20) * s);
  return makeBox(settled.x, settled.y, wPct, hPct);
}

/** Estimasi dimensi dasar objek foto melayang `contain` pada skala=1 (dalam persen kanvas). */
export function estimateFloatingBasePctAtScaleOne(
  aspectRatio: AspectRatioMode,
  assumedImageAspect = 4 / 3
): { wPct: number; hPct: number } {
  const boxAspect = aspectRatio === '9:16' ? 9 / 16 : 16 / 9;
  const base = 78;
  if (assumedImageAspect >= boxAspect) {
    return {
      wPct: base,
      hPct: round2(base * (boxAspect / assumedImageAspect)),
    };
  }
  return {
    wPct: round2(base * (assumedImageAspect / boxAspect)),
    hPct: base,
  };
}

export function estimateFloatingLayerBox(
  layer: SceneLayer,
  aspectRatio: AspectRatioMode
): LayoutBoxPct {
  const isPortrait = aspectRatio !== '16:9';
  const settled = getSettledTransform(layer.keyframes, {
    x: 50,
    y: 42,
    scale: isPortrait ? 0.48 : 0.44,
    rotation: 0,
  });
  const effScale = clamp(getEffectiveScale(layer.keyframes, settled.scale), 0.24, 0.88);
  // Estimasi konservatif (mencakup foto lanskap, 4:3, 1:1, hingga potret) agar gambar tidak menyentuh tulisan
  const wPct = Math.min(92, 78 * effScale);
  const hPct = isPortrait ? Math.min(74, 78 * effScale * 0.86) : Math.min(74, 78 * effScale * 0.94);
  return makeBox(settled.x, settled.y, wPct, hPct);
}

/** Estimasi kotak bounding subtitle dalam persen kanvas (0..100) agar seluruh elemen menghindari area subtitle. */
export function estimateSubtitleBox(
  scene: ComicScene,
  aspectRatio: AspectRatioMode
): LayoutBoxPct | null {
  const sub = scene.subtitle;
  if (!sub || sub.enabled === false) return null;
  const isPortrait = aspectRatio !== '16:9';
  const W = isPortrait ? 1080 : 1920;
  const H = isPortrait ? 1920 : 1080;
  const cx = typeof sub.xPct === 'number' && Number.isFinite(sub.xPct) ? sub.xPct : 50;
  const cy = typeof sub.yPct === 'number' && Number.isFinite(sub.yPct) ? sub.yPct : 83;
  const wPct = clamp(typeof sub.widthPct === 'number' && Number.isFinite(sub.widthPct) ? sub.widthPct : 86, 28, 96);
  const fontPx = (typeof sub.fontSize === 'number' && sub.fontSize > 0 ? sub.fontSize : 16) * 2;
  const maxLines = Math.max(1, Math.min(4, Math.ceil((sub.text || '').split(/\s+/).filter(Boolean).length / Math.max(3, sub.maxWordsPerLine ?? 6))));
  const estHeightPx = fontPx * 1.4 * Math.min(3, Math.max(2, maxLines)) + (sub.showTitleTag ? fontPx * 1.2 : 0) + 44;
  const hPct = clamp(
    typeof sub.heightPct === 'number' && Number.isFinite(sub.heightPct) && sub.heightPct > 4
      ? sub.heightPct
      : (estHeightPx / H) * 100,
    10,
    28
  );
  return makeBox(cx, cy, Math.min(96, (W * (wPct / 100)) / W * 100), hPct);
}

function getTimeWindow(
  item: { visibleFromSec?: number; visibleToSec?: number | null },
  sceneDurationSec: number
): { from: number; to: number } {
  const dur = Math.max(0.5, sceneDurationSec || 7);
  const from = typeof item.visibleFromSec === 'number' && Number.isFinite(item.visibleFromSec)
    ? clamp(item.visibleFromSec, 0, dur)
    : 0;
  const to =
    typeof item.visibleToSec === 'number' && Number.isFinite(item.visibleToSec)
      ? clamp(Math.max(from + 0.1, item.visibleToSec), 0, dur)
      : dur;
  return { from, to };
}

function windowsOverlap(
  a: { from: number; to: number },
  b: { from: number; to: number }
): boolean {
  return Math.min(a.to, b.to) - Math.max(a.from, b.from) > 0.08;
}

function boxesOverlap(a: LayoutBoxPct, b: LayoutBoxPct, gapX = 2.0, gapY = 2.2): boolean {
  return !(
    a.right + gapX <= b.left ||
    b.right + gapX <= a.left ||
    a.bottom + gapY <= b.top ||
    b.bottom + gapY <= a.top
  );
}

/**
 * Menghitung apakah dua objek foto melayang boleh tumpang tindih ringan secara estetis
 * (kolase / tumpukan kartu berjenjang di tepi <= 24% area dan pusat terpisah rapi),
 * namun tetap menolak tumpang tindih berat yang menutupi objek lain.
 */
function floatingImagesHeavilyCollide(a: LayoutBoxPct, b: LayoutBoxPct): boolean {
  const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  if (ix <= 0 || iy <= 0) return false;

  const interArea = ix * iy;
  const minW = Math.max(1, Math.min(a.w, b.w));
  const minH = Math.max(1, Math.min(a.h, b.h));
  const minArea = Math.max(1, Math.min(a.w * a.h, b.w * b.h));
  const overlapRatio = interArea / minArea;
  const centerDist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
  const visibleFractionX = 1 - ix / minW;
  const visibleFractionY = 1 - iy / minH;

  const isAestheticCornerOverlap =
    overlapRatio <= 0.24 &&
    centerDist >= Math.max(12, minW * 0.48) &&
    (visibleFractionX >= 0.28 || visibleFractionY >= 0.28);

  return !isAestheticCornerOverlap;
}

function shiftKeyframes(
  keyframes: LayerKeyframe[] | undefined,
  dx: number,
  dy: number,
  scaleMul = 1
): LayerKeyframe[] | undefined {
  if (!Array.isArray(keyframes) || keyframes.length === 0) return keyframes;
  return keyframes.map((kf) => ({
    ...kf,
    x: round2(kf.x + dx),
    y: round2(kf.y + dy),
    ...(scaleMul !== 1 ? { scale: round2(clamp(kf.scale * scaleMul, 0, 10)) } : {}),
  }));
}

function makeBorderKeyframesFromLayer(
  layerKfs: LayerKeyframe[] | undefined,
  shapeId: string,
  settledScale: number,
  fallbackX: number,
  fallbackY: number,
  fallbackRot: number
): LayerKeyframe[] {
  const safeSettled = Math.max(0.08, settledScale);
  if (!Array.isArray(layerKfs) || layerKfs.length === 0) {
    return [
      {
        id: `${shapeId}-kf-0`,
        time: 0,
        x: fallbackX,
        y: fallbackY,
        scale: 1,
        rotation: fallbackRot,
        opacity: 1,
        easing: 'easeInOut',
      },
    ];
  }
  return layerKfs.map((kf, i) => ({
    id: `${shapeId}-kf-${i}`,
    time: kf.time,
    x: kf.x,
    y: kf.y,
    scale: round2(clamp((kf.scale ?? safeSettled) / safeSettled, 0, 4)),
    ...(typeof kf.scaleX === 'number' ? { scaleX: kf.scaleX } : {}),
    ...(typeof kf.scaleY === 'number' ? { scaleY: kf.scaleY } : {}),
    rotation: kf.rotation ?? fallbackRot,
    opacity: kf.opacity ?? 1,
    easing: kf.easing ?? 'easeInOut',
    ...(kf.animation ? { animation: kf.animation } : {}),
  }));
}

/**
 * Jika sebuah layer objek melayang memiliki preset gerak ('float' / 'sway') sekaligus dibingkai shape,
 * pindahkan gerak melayang ke keyframe yang sama pada layer & shape lalu set motionPreset='none'
 * sehingga animasi keduanya 100% identik di setiap milidetik.
 */
function ensureSharedFloatingKeyframes(
  layer: SceneLayer,
  fromSec: number,
  toSec: number | null,
  sceneDurationSec: number
): void {
  const preset = layer.motionPreset;
  if (!preset || preset === 'none') return;
  const dur = Math.max(0.5, sceneDurationSec || 7);
  const endT = toSec !== null ? Math.min(dur, toSec) : dur;
  const settled = getSettledTransform(layer.keyframes, {
    x: 50,
    y: 42,
    scale: 0.48,
    rotation: 0,
  });

  if (Array.isArray(layer.keyframes) && layer.keyframes.length >= 2) {
    // Keyframes sudah punya gerak masuk/tahan — pastikan tidak ada drift acak ekstra dari motionPreset
    layer.motionPreset = 'none';
    return;
  }

  const midT = round2(Math.min(endT, fromSec + Math.min(0.4, (endT - fromSec) * 0.28)));
  const tailT = round2(Math.max(midT + 0.15, endT - 0.1));
  const dyDrift = preset === 'float' ? -1.4 : 0;
  const dxDrift = preset === 'sway' ? 1.4 : 0;
  const dRot = preset === 'sway' ? 1.8 : 0;
  const dScale = preset === 'ken-zoom-in' ? 1.04 : preset === 'ken-zoom-out' ? 0.96 : 1;

  layer.keyframes = [
    {
      id: `${layer.id}-kf-0`,
      time: round2(fromSec),
      x: settled.x,
      y: round2(settled.y + 2),
      scale: round2(settled.scale * 0.92),
      rotation: settled.rotation,
      opacity: 0.85,
      easing: 'easeOut',
    },
    {
      id: `${layer.id}-kf-1`,
      time: midT,
      x: settled.x,
      y: settled.y,
      scale: settled.scale,
      rotation: settled.rotation,
      opacity: 1,
      easing: 'easeInOut',
    },
    {
      id: `${layer.id}-kf-2`,
      time: tailT,
      x: round2(settled.x + dxDrift),
      y: round2(settled.y + dyDrift),
      scale: round2(settled.scale * dScale),
      rotation: round2(settled.rotation + dRot),
      opacity: 1,
      easing: 'easeInOut',
    },
  ];
  layer.motionPreset = 'none';
}

/** Membuat `SceneShapeOverlay` bingkai foto yang otomatis tersinkronisasi & terhubung ke `layer.id`. */
export function buildSyncedBorderShapeForLayer(opts: {
  layer: SceneLayer;
  aspectRatio: AspectRatioMode;
  sceneDurationSec: number;
  spec?: FrameBorderSpec;
  shapeId?: string;
  groupId?: string;
}): SceneShapeOverlay {
  const { layer, aspectRatio, sceneDurationSec, spec } = opts;
  const fromSec = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
  const toSec = layer.visibleToSec ?? null;
  ensureSharedFloatingKeyframes(layer, fromSec, toSec, sceneDurationSec);

  const settled = getSettledTransform(layer.keyframes, {
    x: 50,
    y: 42,
    scale: aspectRatio === '9:16' ? 0.48 : 0.44,
    rotation: 0,
  });
  const baseAtOne = estimateFloatingBasePctAtScaleOne(aspectRatio, 4 / 3);
  const pad = typeof spec?.paddingPct === 'number' ? clamp(spec.paddingPct, 0, 6) : 1.6;
  const widthPct = round2(clamp(baseAtOne.wPct * settled.scale + pad, 10, 92));
  const heightPct = round2(clamp(baseAtOne.hPct * settled.scale + pad, 6, 72));

  const id =
    opts.shapeId ||
    `shape-frame-${layer.id}-${Math.random().toString(36).slice(2, 6)}`;
  const shapeKind: SceneShapeKind =
    spec?.shape === 'ellipse' ? 'ellipse' : 'rectangle';

  const kfs = makeBorderKeyframesFromLayer(
    layer.keyframes,
    id,
    settled.scale,
    settled.x,
    settled.y,
    settled.rotation
  );

  return {
    id,
    name: `Bingkai · ${layer.name}`.slice(0, 56),
    groupId: opts.groupId ?? layer.groupId ?? null,
    shape: shapeKind,
    xPct: settled.x,
    yPct: settled.y,
    widthPct,
    heightPct,
    rotationDeg: settled.rotation,
    scale: 1,
    fillColor: spec?.fillColor || '#0F172A',
    fillOpacity: typeof spec?.fillOpacity === 'number' ? clamp(spec.fillOpacity, 0, 0.25) : 0,
    strokeColor: spec?.color || '#F59E0B',
    strokeWidth: typeof spec?.strokeWidth === 'number' ? clamp(spec.strokeWidth, 1, 16) : 4,
    strokeOpacity: typeof spec?.strokeOpacity === 'number' ? clamp(spec.strokeOpacity, 0.1, 1) : 0.95,
    borderRadius: typeof spec?.borderRadius === 'number' ? clamp(spec.borderRadius, 0, 80) : 12,
    visibleFromSec: layer.visibleFromSec,
    visibleToSec: layer.visibleToSec,
    ...(layer.cueId ? { cueId: layer.cueId } : {}),
    ...(layer.shotId ? { shotId: layer.shotId } : {}),
    ...(layer.transitionIn ? { transitionIn: { ...layer.transitionIn } } : {}),
    ...(layer.transitionOut ? { transitionOut: { ...layer.transitionOut } } : {}),
    linkedLayerId: layer.id,
    keyframes: kfs,
  };
}

function isLikelyBorderShapeForPhoto(sh: SceneShapeOverlay): boolean {
  if (sh.shape === 'line' || sh.shape === 'triangle') return false;
  if (sh.purpose === 'timeline_divider' || sh.purpose === 'text_backdrop') return false;
  if (sh.purpose === 'photo_frame') return true;
  const nm = (sh.name || '').toLowerCase();
  const nameHints = /(border|bingkai|frame|foto|photo|gambar|image|objek|card|kartu|highlight|sorot)/i.test(nm);
  const hasVisibleStroke = (sh.strokeWidth ?? 0) > 0 && (sh.strokeOpacity ?? 1) > 0.15;
  const lowFill = (sh.fillOpacity ?? 0) <= 0.35;
  return (hasVisibleStroke && lowFill) || nameHints;
}

function isLikelyBackingShapeForText(sh: SceneShapeOverlay): boolean {
  if (sh.shape === 'line' || sh.shape === 'triangle') return false;
  if (sh.purpose === 'timeline_divider' || sh.purpose === 'photo_frame' || sh.purpose === 'focus_callout') {
    return false;
  }
  if (sh.purpose === 'text_backdrop') return true;
  const nm = (sh.name || '').toLowerCase();
  const nameHints = /(panel|card|kartu|backdrop|scrim|bg|latar|teks|text|judul|title|box|kotak)/i.test(nm);
  return nameHints && ((sh.fillOpacity ?? 0) >= 0.2 || (sh.strokeWidth ?? 0) > 0);
}

function matchNameNeedle(candidateName: string | undefined, needle: string): boolean {
  const c = (candidateName || '').trim().toLowerCase();
  const n = needle.trim().toLowerCase();
  if (!c || !n) return false;
  return c === n || c.includes(n) || n.includes(c);
}

function ensureGroupForMembers(
  groups: SceneGroup[],
  groupName: string,
  cueId?: string | null,
  preferredGroupId?: string | null
): SceneGroup {
  if (preferredGroupId) {
    const existing = groups.find((g) => g.id === preferredGroupId);
    if (existing) return existing;
  }
  const newGroup: SceneGroup = {
    id:
      preferredGroupId ||
      `grp-sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: groupName.slice(0, 48) || 'Grup Objek',
    collapsed: false,
    ...(cueId ? { cueId } : {}),
  };
  groups.push(newGroup);
  return newGroup;
}

/**
 * Menyelaraskan shape yang dimaksudkan sebagai bingkai foto atau panel teks
 * (baik lewat hint eksplisit `pairWith`/`linkedLayerId` maupun deteksi heuristik posisi & waktu),
 * sehingga posisi, ukuran, transisi, keyframe, dan grupnya selalu sinkron 100%.
 */
export function syncSceneShapesWithTargets(
  scene: ComicScene,
  aspectRatio: AspectRatioMode,
  hints: PairingHint[] = []
): ComicScene {
  const dur = Math.max(0.5, scene.durationSec || 7);
  const layers = (scene.layers || []).map((l) => ({
    ...l,
    keyframes: Array.isArray(l.keyframes) ? l.keyframes.map((k) => ({ ...k })) : [],
  }));
  const texts = (scene.textOverlays || []).map((t) => ({
    ...t,
    keyframes: Array.isArray(t.keyframes) ? t.keyframes.map((k) => ({ ...k })) : [],
  }));
  const shapes = (scene.shapes || []).map((s) => ({
    ...s,
    keyframes: Array.isArray(s.keyframes) ? s.keyframes.map((k) => ({ ...k })) : [],
  }));
  const groups: SceneGroup[] = Array.isArray(scene.groups)
    ? scene.groups.map((g) => ({ ...g }))
    : [];

  const floatingLayers = layers.filter(isFloatingObjectLayer);
  const hintByShapeId = new Map(
    hints.filter((h) => h.shapeId).map((h) => [h.shapeId as string, h])
  );

  for (const sh of shapes) {
    const shWin = getTimeWindow(sh, dur);
    const shSettled = getSettledTransform(sh.keyframes, {
      x: sh.xPct ?? 50,
      y: sh.yPct ?? 44,
      scale: sh.scale ?? 1,
      rotation: sh.rotationDeg ?? 0,
    });
    const hint = hintByShapeId.get(sh.id);

    // 1) Coba hubungkan ke layer foto melayang
    let targetLayer: SceneLayer | undefined;
    if (sh.linkedLayerId) {
      targetLayer = floatingLayers.find((l) => l.id === sh.linkedLayerId);
    }
    if (!targetLayer && hint?.targetLayerId) {
      targetLayer = floatingLayers.find((l) => l.id === hint.targetLayerId);
    }
    if (!targetLayer && hint?.targetName) {
      targetLayer = floatingLayers.find((l) => matchNameNeedle(l.name, hint.targetName!));
    }
    if (!targetLayer && sh.groupId) {
      targetLayer = floatingLayers.find((l) => l.groupId === sh.groupId);
    }
    if (!targetLayer && isLikelyBorderShapeForPhoto(sh)) {
      let bestDist = Infinity;
      for (const layer of floatingLayers) {
        if (layer.groupId && sh.groupId && layer.groupId !== sh.groupId) continue;
        const lWin = getTimeWindow(layer, dur);
        const sameAnchor =
          (sh.shotId && layer.shotId && sh.shotId === layer.shotId) ||
          (sh.cueId && layer.cueId && sh.cueId === layer.cueId);
        if (!sameAnchor && !windowsOverlap(shWin, lWin)) continue;
        const lBox = estimateFloatingLayerBox(layer, aspectRatio);
        const dist = Math.hypot(shSettled.x - lBox.cx, shSettled.y - lBox.cy);
        const maxRadius = sameAnchor ? 28 : 20;
        if (dist <= maxRadius && dist < bestDist) {
          bestDist = dist;
          targetLayer = layer;
        }
      }
    }

    if (targetLayer) {
      const fromSec = typeof targetLayer.visibleFromSec === 'number' ? targetLayer.visibleFromSec : 0;
      const toSec = targetLayer.visibleToSec ?? null;
      ensureSharedFloatingKeyframes(targetLayer, fromSec, toSec, dur);
      const lSettled = getSettledTransform(targetLayer.keyframes, {
        x: 50,
        y: 42,
        scale: aspectRatio === '9:16' ? 0.48 : 0.44,
        rotation: 0,
      });

      const grp = ensureGroupForMembers(
        groups,
        `Bingkai · ${targetLayer.name}`,
        targetLayer.cueId ?? sh.cueId ?? null,
        targetLayer.groupId || sh.groupId || null
      );
      targetLayer.groupId = grp.id;
      sh.groupId = grp.id;
      sh.linkedLayerId = targetLayer.id;
      sh.linkedTextId = null;

      // Sinkronkan waktu & transisi
      sh.visibleFromSec = targetLayer.visibleFromSec;
      sh.visibleToSec = targetLayer.visibleToSec;
      if (targetLayer.cueId !== undefined) sh.cueId = targetLayer.cueId;
      if (targetLayer.shotId !== undefined) sh.shotId = targetLayer.shotId;
      sh.transitionIn = targetLayer.transitionIn
        ? { ...targetLayer.transitionIn }
        : ({ mode: 'fade', durationSec: 0.25 } satisfies ObjectTransitionConfig);
      sh.transitionOut = targetLayer.transitionOut
        ? { ...targetLayer.transitionOut }
        : ({ mode: 'fade', durationSec: 0.2 } satisfies ObjectTransitionConfig);

      // Bingkai di atas layer tidak boleh menutupi foto dengan isi semi-opak
      sh.fillOpacity = 0;
      sh.strokeWidth = Math.max(2.5, sh.strokeWidth || 3.5);
      sh.strokeOpacity = Math.max(0.75, sh.strokeOpacity ?? 0.95);

      const baseAtOne = estimateFloatingBasePctAtScaleOne(aspectRatio, 4 / 3);
      const pad = 1.6;
      sh.widthPct = round2(clamp(baseAtOne.wPct * lSettled.scale + pad, 10, 92));
      sh.heightPct = round2(clamp(baseAtOne.hPct * lSettled.scale + pad, 6, 72));
      sh.xPct = lSettled.x;
      sh.yPct = lSettled.y;
      sh.rotationDeg = lSettled.rotation;
      sh.scale = 1;
      sh.keyframes = makeBorderKeyframesFromLayer(
        targetLayer.keyframes,
        sh.id,
        lSettled.scale,
        lSettled.x,
        lSettled.y,
        lSettled.rotation
      );
      continue;
    }

    // 2) Jika bukan bingkai foto, cek apakah dimaksudkan sebagai backdrop/panel untuk TextOverlay
    let targetText: SceneTextOverlay | undefined;
    if (sh.linkedTextId) {
      targetText = texts.find((t) => t.id === sh.linkedTextId);
    }
    if (!targetText && hint?.targetTextId) {
      targetText = texts.find((t) => t.id === hint.targetTextId);
    }
    if (!targetText && hint?.targetName) {
      targetText = texts.find(
        (t) => matchNameNeedle(t.name, hint.targetName!) || matchNameNeedle(t.text, hint.targetName!)
      );
    }
    if (!targetText && sh.groupId) {
      targetText = texts.find((t) => t.groupId === sh.groupId);
    }
    if (!targetText && isLikelyBackingShapeForText(sh)) {
      let bestDist = Infinity;
      for (const tx of texts) {
        if (tx.enabled === false) continue;
        const tWin = getTimeWindow(tx, dur);
        const sameAnchor =
          (sh.shotId && tx.shotId && sh.shotId === tx.shotId) ||
          (sh.cueId && tx.cueId && sh.cueId === tx.cueId);
        if (!sameAnchor && !windowsOverlap(shWin, tWin)) continue;
        const tBox = estimateTextOverlayBox(tx, aspectRatio);
        const dist = Math.hypot(shSettled.x - tBox.cx, shSettled.y - tBox.cy);
        if (dist <= 18 && dist < bestDist) {
          bestDist = dist;
          targetText = tx;
        }
      }
    }

    if (targetText) {
      const tBox = estimateTextOverlayBox(targetText, aspectRatio);
      const grp = ensureGroupForMembers(
        groups,
        `Panel · ${targetText.name || targetText.text}`,
        targetText.cueId ?? sh.cueId ?? null,
        targetText.groupId || sh.groupId || null
      );
      targetText.groupId = grp.id;
      sh.groupId = grp.id;
      sh.linkedTextId = targetText.id;
      sh.linkedLayerId = null;

      sh.visibleFromSec = targetText.visibleFromSec;
      sh.visibleToSec = targetText.visibleToSec;
      if (targetText.cueId !== undefined) sh.cueId = targetText.cueId;
      if (targetText.shotId !== undefined) sh.shotId = targetText.shotId;
      sh.transitionIn = targetText.transitionIn
        ? { ...targetText.transitionIn }
        : { mode: 'fade', durationSec: 0.22 };
      sh.transitionOut = targetText.transitionOut
        ? { ...targetText.transitionOut }
        : { mode: 'fade', durationSec: 0.2 };

      sh.xPct = round2(tBox.cx);
      sh.yPct = round2(tBox.cy);
      sh.widthPct = round2(clamp(tBox.w + 3.6, 12, 94));
      sh.heightPct = round2(clamp(tBox.h + 2.4, 6, 56));
      sh.rotationDeg = 0;
      sh.scale = 1;
      if (Array.isArray(targetText.keyframes) && targetText.keyframes.length > 0) {
        sh.keyframes = targetText.keyframes.map((kf, i) => ({
          ...kf,
          id: `${sh.id}-kf-${i}`,
        }));
      }
    }
  }

  const orphanShapeIds = new Set<string>();
  for (const sh of shapes) {
    if (sh.purpose === 'photo_frame' && !sh.linkedLayerId) {
      orphanShapeIds.add(sh.id);
    } else if (sh.purpose === 'text_backdrop' && !sh.linkedTextId) {
      orphanShapeIds.add(sh.id);
    }
  }
  const activeShapes = orphanShapeIds.size > 0
    ? shapes.filter((sh) => !orphanShapeIds.has(sh.id))
    : shapes;

  return {
    ...scene,
    layers,
    ...(texts.length > 0 || scene.textOverlays ? { textOverlays: texts } : {}),
    ...(activeShapes.length > 0 || scene.shapes ? { shapes: activeShapes } : {}),
    groups,
  };
}

interface LayoutUnit {
  id: string;
  priority: number;
  kind: 'title' | 'floating-group' | 'floating-solo' | 'text' | 'shape';
  timeWindow: { from: number; to: number };
  box: LayoutBoxPct;
  layerIndices: number[];
  textIndices: number[];
  shapeIndices: number[];
}

function getSafeVerticalBand(
  scene: ComicScene,
  aspectRatio: AspectRatioMode
): {
  safeLeft: number;
  safeRight: number;
  safeTop: number;
  safeBottom: number;
  subtitleBox: LayoutBoxPct | null;
} {
  const subtitleBox = estimateSubtitleBox(scene, aspectRatio);
  if (!subtitleBox) {
    return {
      safeLeft: 4,
      safeRight: 96,
      safeTop: 6.5,
      safeBottom: 92,
      subtitleBox: null,
    };
  }
  const subY = subtitleBox.cy;
  const safeTop = subY <= 34 ? clamp(subtitleBox.bottom + 2.2, 18, 46) : 6.5;
  const safeBottom = subY >= 60 ? clamp(subtitleBox.top - 2.0, 52, 71) : 92;
  return {
    safeLeft: 4,
    safeRight: 96,
    safeTop,
    safeBottom,
    subtitleBox,
  };
}

function clampBoxToSafeBand(
  box: LayoutBoxPct,
  band: { safeLeft: number; safeRight: number; safeTop: number; safeBottom: number }
): { dx: number; dy: number } {
  const halfW = box.w / 2;
  const halfH = box.h / 2;
  const minCx = Math.min(50, band.safeLeft + halfW);
  const maxCx = Math.max(50, band.safeRight - halfW);
  const minCy = Math.min((band.safeTop + band.safeBottom) / 2, band.safeTop + halfH);
  const maxCy = Math.max((band.safeTop + band.safeBottom) / 2, band.safeBottom - halfH);
  const nextCx = clamp(box.cx, minCx, maxCx);
  const nextCy = clamp(box.cy, minCy, maxCy);
  return { dx: round2(nextCx - box.cx), dy: round2(nextCy - box.cy) };
}

function unionBoxes(boxes: LayoutBoxPct[]): LayoutBoxPct {
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  const right = Math.max(...boxes.map((b) => b.right));
  const bottom = Math.max(...boxes.map((b) => b.bottom));
  return makeBox((left + right) / 2, (top + bottom) / 2, right - left, bottom - top);
}

export function isBoxedTextInsertOverlay(ov: SceneTextOverlay): boolean {
  if (!ov || ov.enabled === false) return false;
  if (ov.id === '__title_card__' || ov.id === '__title_tag__') return false;
  return (
    (ov.bgOpacity ?? 0) > 0.01 ||
    ov.borderEnabled === true ||
    (ov.borderWidth ?? 0) > 0
  );
}

/**
 * Mengatur tata letak otomatis untuk sisipan teks berkotak (`textOverlays` selain judul utama):
 * - 1 sisipan kotak: diperlebar hingga <=75% lebar layar agar menonjol & mudah dibaca.
 * - 2-3 sisipan berdampingan mendatar dengan tinggi kompatibel: dijajarkan mendatar rapi dengan gap & `minHeightPct` seragam.
 * - >= 4 sisipan (2 baris): ditata dalam grid simetris dengan gap horizontal/vertikal & tinggi baris seragam.
 * - Jika tinggi antar sisipan berbeda jauh (>1.55x) atau tidak muat sejajar: dijajarkan vertikal rapi, atau ditampilkan bergantian satu per satu dengan animasi keyframe kustom.
 */
export function applySmartBoxedTextLayout(
  scene: ComicScene,
  aspectRatio: AspectRatioMode
): ComicScene {
  const overlays = Array.isArray(scene.textOverlays) ? scene.textOverlays : [];
  if (overlays.length === 0) return scene;

  const boxedIndices = overlays
    .map((ov, idx) => (isBoxedTextInsertOverlay(ov) ? idx : -1))
    .filter((idx) => idx >= 0);
  if (boxedIndices.length === 0) return scene;

  const dur = Math.max(0.5, scene.durationSec || 7);
  const band = getSafeVerticalBand(scene, aspectRatio);
  const nextOverlays = overlays.map((t) => ({
    ...t,
    keyframes: Array.isArray(t.keyframes) ? t.keyframes.map((k) => ({ ...k })) : [],
  }));

  const windows = boxedIndices.map((idx) => ({
    idx,
    win: getTimeWindow(nextOverlays[idx], dur),
  }));

  // Kelompokkan komponen yang waktunya saling bertumpukan secara bersamaan
  const visited = new Set<number>();
  const clusters: number[][] = [];
  for (let i = 0; i < windows.length; i++) {
    if (visited.has(i)) continue;
    const queue = [i];
    visited.add(i);
    const cluster: number[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      cluster.push(windows[cur].idx);
      for (let j = 0; j < windows.length; j++) {
        if (visited.has(j)) continue;
        if (windowsOverlap(windows[cur].win, windows[j].win)) {
          visited.add(j);
          queue.push(j);
        }
      }
    }
    cluster.sort((a, b) => a - b);
    clusters.push(cluster);
  }

  const updatePositionKeyframes = (
    ov: SceneTextOverlay,
    targetX: number,
    targetY: number
  ) => {
    if (!Array.isArray(ov.keyframes) || ov.keyframes.length === 0) {
      ov.keyframes = [
        {
          id: `${ov.id}-kf-0`,
          time: round2(ov.visibleFromSec ?? 0),
          x: targetX,
          y: targetY,
          scale: 1,
          rotation: 0,
          opacity: 1,
          easing: 'easeInOut',
        },
      ];
      return;
    }
    const baseSettled = getSettledTransform(ov.keyframes, {
      x: ov.xPct,
      y: ov.yPct,
      scale: 1,
      rotation: 0,
    });
    const dx = targetX - baseSettled.x;
    const dy = targetY - baseSettled.y;
    ov.keyframes = ov.keyframes.map((k) => ({
      ...k,
      x: round2(k.x + dx),
      y: round2(k.y + dy),
    }));
  };

  const safeW = Math.max(40, band.safeRight - band.safeLeft);
  const safeH = Math.max(24, band.safeBottom - band.safeTop);
  const safeCenterY = round2((band.safeTop + band.safeBottom) / 2);

  for (const cluster of clusters) {
    if (cluster.length === 1) {
      const idx = cluster[0];
      const ov = nextOverlays[idx];
      const expandedW = round2(clamp(Math.max(ov.widthPct || 70, 72), 48, 75));
      ov.widthPct = expandedW;
      ov.minHeightPct = undefined;
      if ((ov.fontSize || 0) < 26) {
        ov.fontSize = Math.max(26, ov.fontSize || 26);
      }
      ov.xPct = 50;
      const est = estimateTextOverlayBox(ov, aspectRatio);
      const minCy = band.safeTop + est.h / 2 + 1;
      const maxCy = band.safeBottom - est.h / 2 - 1;
      ov.yPct = round2(
        clamp(ov.yPct ?? safeCenterY, Math.min(safeCenterY, minCy), Math.max(safeCenterY, maxCy))
      );
      updatePositionKeyframes(ov, ov.xPct, ov.yPct);
      continue;
    }

    const items = cluster.map((idx) => nextOverlays[idx]);
    const isGridTwoRows = items.length >= 4;
    const cols = isGridTwoRows ? (items.length <= 4 ? 2 : 3) : items.length;
    const gapX = cols === 2 ? 4.2 : 3.4;
    const gapY = 3.4;
    const colBoxWidthPct = round2(
      Math.min(cols === 2 ? 43 : 28.5, Math.max(22, (safeW - gapX * (cols - 1) - cols * 2.4) / cols))
    );

    const estAtCols = items.map((ov) =>
      estimateTextOverlayBox(
        { ...ov, widthPct: colBoxWidthPct, minHeightPct: undefined },
        aspectRatio
      )
    );
    const naturalHeights = estAtCols.map((b) => b.h);
    const minNatH = Math.max(1, Math.min(...naturalHeights));
    const maxNatH = Math.max(...naturalHeights);
    const heightRatio = maxNatH / minNatH;

    // Kelompokkan per baris untuk mengecek kesesuaian grid 1 baris atau 2 baris
    const rowsIndices: number[][] = [];
    for (let rStart = 0; rStart < items.length; rStart += cols) {
      const rowSlice: number[] = [];
      for (let k = rStart; k < Math.min(items.length, rStart + cols); k++) {
        rowSlice.push(k);
      }
      rowsIndices.push(rowSlice);
    }

    const rowMaxHeights = rowsIndices.map((row) =>
      round2(Math.max(...row.map((k) => naturalHeights[k])))
    );
    const totalGridH =
      rowMaxHeights.reduce((acc, h) => acc + h, 0) + gapY * Math.max(0, rowsIndices.length - 1);

    const canUseHorizontalOrGrid =
      cols <= 3 &&
      rowsIndices.length <= 2 &&
      heightRatio <= 1.55 &&
      totalGridH <= safeH * 0.94;

    if (canUseHorizontalOrGrid) {
      let yCursor = clamp(
        safeCenterY - totalGridH / 2,
        band.safeTop + 0.8,
        Math.max(band.safeTop + 0.8, band.safeBottom - totalGridH - 0.8)
      );

      rowsIndices.forEach((row, rIdx) => {
        const rowH = rowMaxHeights[rIdx];
        const cy = round2(yCursor + rowH / 2);
        const rowCols = row.length;
        // Gunakan lebar kotak aktual hasil estimasi agar gap antar tepi luar kotak pasti >= gapX
        const rowWidths = row.map((k) => {
          const probe = estimateTextOverlayBox(
            { ...items[k], widthPct: colBoxWidthPct, minHeightPct: rowH },
            aspectRatio
          );
          return Math.max(colBoxWidthPct, probe.w);
        });
        const spanW =
          rowWidths.reduce((s, w) => s + w, 0) + gapX * Math.max(0, rowCols - 1);
        let xCursor = round2(50 - spanW / 2);
        row.forEach((itemPos, cIdx) => {
          const ov = items[itemPos];
          const wActual = rowWidths[cIdx];
          const cx = round2(clamp(xCursor + wActual / 2, band.safeLeft + wActual / 2, band.safeRight - wActual / 2));
          ov.widthPct = colBoxWidthPct;
          ov.minHeightPct = rowH;
          ov.xPct = cx;
          ov.yPct = cy;
          updatePositionKeyframes(ov, cx, cy);
          xCursor += wActual + gapX;
        });
        yCursor += rowH + gapY;
      });
      continue;
    }

    // Jika tinggi antar kotak berbeda jauh atau layout grid tidak muat:
    // Pilihan 1: Jajarkan vertikal rapi dengan gap konsisten bila muat di safe band.
    const vWidthPct = round2(clamp(items.length === 2 ? 64 : 68, 42, 75));
    const vEst = items.map((ov) =>
      estimateTextOverlayBox({ ...ov, widthPct: vWidthPct, minHeightPct: undefined }, aspectRatio)
    );
    const totalVerticalH =
      vEst.reduce((acc, b) => acc + b.h, 0) + gapY * Math.max(0, items.length - 1);

    if (items.length <= 3 && totalVerticalH <= safeH * 0.94) {
      let yCursor = clamp(
        safeCenterY - totalVerticalH / 2,
        band.safeTop + 0.8,
        Math.max(band.safeTop + 0.8, band.safeBottom - totalVerticalH - 0.8)
      );
      items.forEach((ov, idx) => {
        const bh = vEst[idx].h;
        const cy = round2(yCursor + bh / 2);
        ov.widthPct = vWidthPct;
        ov.minHeightPct = undefined;
        ov.xPct = 50;
        ov.yPct = cy;
        updatePositionKeyframes(ov, 50, cy);
        yCursor += bh + gapY;
      });
      continue;
    }

    // Pilihan 2: Tampilkan secara bergantian satu per satu dengan animasi kustom + keyframe.
    const winStarts = cluster.map((idx) => windows.find((w) => w.idx === idx)!.win.from);
    const winEnds = cluster.map((idx) => windows.find((w) => w.idx === idx)!.win.to);
    const groupFrom = Math.max(0, Math.min(...winStarts));
    const groupTo = Math.min(dur, Math.max(groupFrom + 1.2, Math.max(...winEnds)));
    const slotDur = (groupTo - groupFrom) / items.length;
    const reachesSceneEnd = items.some((ov) => ov.visibleToSec === null || (ov.visibleToSec ?? dur) >= dur - 0.05);

    items.forEach((ov, idx) => {
      const slotFrom = round2(groupFrom + idx * slotDur);
      const isLast = idx === items.length - 1;
      const slotEnd = round2(isLast ? groupTo : groupFrom + (idx + 1) * slotDur);
      const soloWidthPct = round2(clamp(Math.max(ov.widthPct || 68, 70), 48, 75));
      ov.widthPct = soloWidthPct;
      ov.minHeightPct = undefined;
      ov.visibleFromSec = slotFrom;
      ov.visibleToSec = isLast && reachesSceneEnd ? null : slotEnd;
      const est = estimateTextOverlayBox(ov, aspectRatio);
      const targetY = round2(
        clamp(
          safeCenterY,
          band.safeTop + est.h / 2 + 1,
          Math.max(band.safeTop + est.h / 2 + 1, band.safeBottom - est.h / 2 - 1)
        )
      );
      ov.xPct = 50;
      ov.yPct = targetY;

      const span = Math.max(0.4, slotEnd - slotFrom);
      const enterTime = round2(slotFrom + Math.min(0.28, span * 0.25));
      const exitStart = round2(Math.max(enterTime + 0.1, slotEnd - Math.min(0.22, span * 0.2)));
      const slideX = idx % 2 === 0 ? -5.5 : 5.5;
      ov.transitionIn = { mode: 'fade', durationSec: 0.18 };
      ov.transitionOut = { mode: 'fade', durationSec: 0.18 };
      ov.keyframes = [
        {
          id: `${ov.id}-stagger-kf-0`,
          time: slotFrom,
          x: round2(50 + slideX),
          y: round2(targetY + 3.5),
          scale: 0.9,
          rotation: 0,
          opacity: 0,
          easing: 'easeOut',
          animation: idx % 2 === 0 ? 'slide-right' : 'slide-left',
        },
        {
          id: `${ov.id}-stagger-kf-1`,
          time: enterTime,
          x: 50,
          y: targetY,
          scale: 1,
          rotation: 0,
          opacity: 1,
          easing: 'easeInOut',
        },
        {
          id: `${ov.id}-stagger-kf-2`,
          time: exitStart,
          x: 50,
          y: targetY,
          scale: 1.02,
          rotation: 0,
          opacity: 1,
          easing: 'easeIn',
        },
        {
          id: `${ov.id}-stagger-kf-3`,
          time: slotEnd,
          x: round2(50 - slideX * 0.6),
          y: round2(targetY - 2.5),
          scale: 0.95,
          rotation: 0,
          opacity: 0,
          easing: 'easeIn',
        },
      ];
    });
  }

  return {
    ...scene,
    textOverlays: nextOverlays,
  };
}

/**
 * Menyelesaikan tumpang tindih koordinat antar `textOverlays`, foto melayang (`layerRole === 'object'`),
 * dan `shapes` dekoratif sambil menjaga sinkronisasi grup serta menghindari zona subtitle & batas layar.
 */
export function resolveSceneLayoutCollisions(
  scene: ComicScene,
  aspectRatio: AspectRatioMode,
  hints: PairingHint[] = []
): ComicScene {
  const boxedArranged = applySmartBoxedTextLayout(scene, aspectRatio);
  const synced = syncSceneShapesWithTargets(boxedArranged, aspectRatio, hints);
  const dur = Math.max(0.5, synced.durationSec || 7);
  const band = getSafeVerticalBand(synced, aspectRatio);

  const layers = (synced.layers || []).map((l) => ({
    ...l,
    keyframes: Array.isArray(l.keyframes) ? l.keyframes.map((k) => ({ ...k })) : [],
  }));
  const texts = (synced.textOverlays || []).map((t) => ({
    ...t,
    keyframes: Array.isArray(t.keyframes) ? t.keyframes.map((k) => ({ ...k })) : [],
  }));
  const shapes = (synced.shapes || []).map((s) => ({
    ...s,
    keyframes: Array.isArray(s.keyframes) ? s.keyframes.map((k) => ({ ...k })) : [],
  }));

  const applyUnitShift = (unit: LayoutUnit, dx: number, dy: number, scaleMul = 1) => {
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01 && scaleMul === 1) return;
    const pivotX = unit.box.cx;
    const pivotY = unit.box.cy;
    const isMultiTextCluster = unit.textIndices.length > 1;
    for (const li of unit.layerIndices) {
      const layer = layers[li];
      layer.keyframes = shiftKeyframes(layer.keyframes, dx, dy, scaleMul) || [];
    }
    for (const ti of unit.textIndices) {
      const tx = texts[ti];
      const oldX = tx.xPct;
      const oldY = tx.yPct;
      const relX = isMultiTextCluster && scaleMul !== 1 ? pivotX + (oldX - pivotX) * scaleMul : oldX;
      const relY = isMultiTextCluster && scaleMul !== 1 ? pivotY + (oldY - pivotY) * scaleMul : oldY;
      const nextX = round2(clamp(relX + dx, band.safeLeft + 4, band.safeRight - 4));
      const nextY = round2(clamp(relY + dy, band.safeTop + 2, band.safeBottom - 2));
      tx.xPct = nextX;
      tx.yPct = nextY;
      if (scaleMul !== 1) {
        tx.fontSize = Math.max(11, Math.round(tx.fontSize * scaleMul));
        tx.widthPct = round2(clamp(tx.widthPct * scaleMul, isMultiTextCluster ? 18 : 26, 86));
        if (typeof tx.minHeightPct === 'number' && tx.minHeightPct > 0) {
          tx.minHeightPct = round2(Math.max(4, tx.minHeightPct * scaleMul));
        }
      }
      tx.keyframes = shiftKeyframes(tx.keyframes, nextX - oldX, nextY - oldY) || [];
    }
    for (const si of unit.shapeIndices) {
      const sh = shapes[si];
      if (sh.linkedLayerId || sh.linkedTextId) {
        sh.xPct = round2(sh.xPct + dx);
        sh.yPct = round2(sh.yPct + dy);
      } else {
        sh.xPct = round2(clamp(sh.xPct + dx, band.safeLeft + 2, band.safeRight - 2));
        sh.yPct = round2(clamp(sh.yPct + dy, band.safeTop + 2, band.safeBottom - 2));
      }
      if (scaleMul !== 1) {
        sh.widthPct = round2(Math.max(4, sh.widthPct * scaleMul));
        sh.heightPct = round2(Math.max(1.2, sh.heightPct * scaleMul));
      }
      sh.keyframes = shiftKeyframes(sh.keyframes, dx, dy) || [];
    }
    const recomputed: LayoutBoxPct[] = [
      ...unit.layerIndices.map((li) => estimateFloatingLayerBox(layers[li], aspectRatio)),
      ...unit.textIndices.map((ti) => estimateTextOverlayBox(texts[ti], aspectRatio)),
    ];
    if (recomputed.length > 0) {
      unit.box = unionBoxes(recomputed);
    } else if (unit.shapeIndices.length > 0) {
      unit.box = unionBoxes(unit.shapeIndices.map((si) => estimateShapeBox(shapes[si])));
    } else {
      unit.box = makeBox(unit.box.cx + dx, unit.box.cy + dy, unit.box.w * scaleMul, unit.box.h * scaleMul);
    }
  };

  // Kumpulkan unit layout (grup digabung sebagai satu kesatuan agar bingkai+foto tidak terpisah)
  const unitsByGroup = new Map<string, LayoutUnit>();
  const soloUnits: LayoutUnit[] = [];

  layers.forEach((l, li) => {
    if (!l.visible || !isFloatingObjectLayer(l)) return;
    const box = estimateFloatingLayerBox(l, aspectRatio);
    const win = getTimeWindow(l, dur);
    if (l.groupId) {
      const existing = unitsByGroup.get(l.groupId);
      if (existing) {
        existing.layerIndices.push(li);
        existing.box = unionBoxes([existing.box, box]);
        existing.timeWindow = {
          from: Math.min(existing.timeWindow.from, win.from),
          to: Math.max(existing.timeWindow.to, win.to),
        };
        return;
      }
      unitsByGroup.set(l.groupId, {
        id: `grp-${l.groupId}`,
        priority: 2,
        kind: 'floating-group',
        timeWindow: win,
        box,
        layerIndices: [li],
        textIndices: [],
        shapeIndices: [],
      });
      return;
    }
    soloUnits.push({
      id: `layer-${l.id}`,
      priority: 2,
      kind: 'floating-solo',
      timeWindow: win,
      box,
      layerIndices: [li],
      textIndices: [],
      shapeIndices: [],
    });
  });

  // Satukan klaster sisipan teks berkotak yang tampil bersamaan (baris/grid/tumpukan)
  // agar resolver tabrakan memindahkannya secara utuh tanpa merusak kesejajaran atau tinggi seragam.
  const ungroupedBoxedItems = texts
    .map((tx, ti) => ({ tx, ti, win: getTimeWindow(tx, dur) }))
    .filter(({ tx }) => !tx.groupId && isBoxedTextInsertOverlay(tx));
  const boxedClusterByTextIdx = new Map<number, string>();
  const boxedVisited = new Set<number>();
  for (let i = 0; i < ungroupedBoxedItems.length; i++) {
    if (boxedVisited.has(i)) continue;
    const queue = [i];
    boxedVisited.add(i);
    const members: number[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      members.push(ungroupedBoxedItems[cur].ti);
      for (let j = 0; j < ungroupedBoxedItems.length; j++) {
        if (boxedVisited.has(j)) continue;
        if (windowsOverlap(ungroupedBoxedItems[cur].win, ungroupedBoxedItems[j].win)) {
          boxedVisited.add(j);
          queue.push(j);
        }
      }
    }
    if (members.length >= 2) {
      const clusterKey = `__boxed_cluster_${members.join('_')}`;
      members.forEach((ti) => boxedClusterByTextIdx.set(ti, clusterKey));
    }
  }

  texts.forEach((tx, ti) => {
    if (tx.enabled === false) return;
    const box = estimateTextOverlayBox(tx, aspectRatio);
    const win = getTimeWindow(tx, dur);
    const isTitle = tx.id === '__title_card__';
    const clusterKey = tx.groupId || boxedClusterByTextIdx.get(ti);
    if (clusterKey) {
      const existing = unitsByGroup.get(clusterKey);
      if (existing) {
        existing.textIndices.push(ti);
        existing.box = unionBoxes([existing.box, box]);
        existing.priority = Math.min(existing.priority, isTitle ? 1 : 3);
        existing.timeWindow = {
          from: Math.min(existing.timeWindow.from, win.from),
          to: Math.max(existing.timeWindow.to, win.to),
        };
        return;
      }
      unitsByGroup.set(clusterKey, {
        id: `grp-${clusterKey}`,
        priority: isTitle ? 1 : 3,
        kind: isTitle ? 'title' : 'text',
        timeWindow: win,
        box,
        layerIndices: [],
        textIndices: [ti],
        shapeIndices: [],
      });
      return;
    }
    soloUnits.push({
      id: `text-${tx.id}`,
      priority: isTitle ? 1 : 3,
      kind: isTitle ? 'title' : 'text',
      timeWindow: win,
      box,
      layerIndices: [],
      textIndices: [ti],
      shapeIndices: [],
    });
  });

  shapes.forEach((sh, si) => {
    const box = estimateShapeBox(sh);
    const win = getTimeWindow(sh, dur);
    if (sh.groupId) {
      const existing = unitsByGroup.get(sh.groupId);
      if (existing) {
        existing.shapeIndices.push(si);
        // Untuk bingkai foto atau panel teks terikat, kotak utama mengikuti foto/teks agar tidak membengkak berlebih
        if (existing.layerIndices.length === 0 && existing.textIndices.length === 0) {
          existing.box = unionBoxes([existing.box, box]);
        }
        return;
      }
      unitsByGroup.set(sh.groupId, {
        id: `grp-${sh.groupId}`,
        priority: 4,
        kind: 'shape',
        timeWindow: win,
        box,
        layerIndices: [],
        textIndices: [],
        shapeIndices: [si],
      });
      return;
    }
    soloUnits.push({
      id: `shape-${sh.id}`,
      priority: 4,
      kind: 'shape',
      timeWindow: win,
      box,
      layerIndices: [],
      textIndices: [],
      shapeIndices: [si],
    });
  });

  const allUnits = [...unitsByGroup.values(), ...soloUnits].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.timeWindow.from - b.timeWindow.from;
  });

  const maxBandH = Math.max(18, band.safeBottom - band.safeTop);
  const placed: LayoutUnit[] = [];

  for (const unit of allUnits) {
    // Pastikan unit tunggal tidak terlalu tinggi melebihi zona aman
    if (unit.box.h > maxBandH * 0.72 && unit.kind !== 'floating-group' && unit.kind !== 'floating-solo') {
      const shrink = clamp((maxBandH * 0.62) / unit.box.h, 0.72, 1);
      applyUnitShift(unit, 0, 0, shrink);
    }

    // Clamp awal ke dalam safe zone
    const initialClamp = clampBoxToSafeBand(unit.box, band);
    applyUnitShift(unit, initialClamp.dx, initialClamp.dy);

    const isUnitText = unit.textIndices.length > 0;
    const isUnitFloating = unit.layerIndices.length > 0 && !isUnitText;

    const unitsCollideAtBox = (candidateBox: LayoutBoxPct, other: LayoutUnit): boolean => {
      if (!windowsOverlap(unit.timeWindow, other.timeWindow)) return false;
      const isOtherText = other.textIndices.length > 0;
      const isOtherFloating = other.layerIndices.length > 0 && !isOtherText;

      // Gambar/ilustrasi vs Gambar/ilustrasi: izinkan tumpukan estetis kolase ringan (<=24% tepi),
      // tolak hanya bila menumpuk berat atau menutup satu sama lain.
      if (isUnitFloating && isOtherFloating) {
        return floatingImagesHeavilyCollide(candidateBox, other.box);
      }

      // Tulisan (title / textOverlay) TIDAK PERNAH boleh tumpang tindih dengan gambar, tulisan lain, ataupun shape!
      if (isUnitText || isOtherText) {
        return boxesOverlap(candidateBox, other.box, 2.0, 2.4);
      }

      // Shape mandiri terhadap gambar/shape lain tetap diberi jarak aman
      return boxesOverlap(candidateBox, other.box, 1.5, 1.8);
    };

    const hasCollision = (candidateBox: LayoutBoxPct) =>
      (band.subtitleBox ? boxesOverlap(candidateBox, band.subtitleBox, 2.0, 2.4) : false) ||
      placed.some((other) => unitsCollideAtBox(candidateBox, other));

    if (hasCollision(unit.box)) {
      const origCx = unit.box.cx;
      const origCy = unit.box.cy;
      const candidates: Array<{ cx: number; cy: number; scaleMul: number }> = [];

      const pushCandidate = (cx: number, cy: number, scaleMul = 1) => {
        const halfW = (unit.box.w * scaleMul) / 2;
        const halfH = (unit.box.h * scaleMul) / 2;
        const clampedCx = clamp(cx, band.safeLeft + halfW, band.safeRight - halfW);
        const clampedCy = clamp(cy, band.safeTop + halfH, band.safeBottom - halfH);
        const box = makeBox(clampedCx, clampedCy, unit.box.w * scaleMul, unit.box.h * scaleMul);
        if (box.top >= band.safeTop - 0.1 && box.bottom <= band.safeBottom + 0.1) {
          candidates.push({ cx: clampedCx, cy: clampedCy, scaleMul });
        }
      };

      // Scan vertikal pada x yang sama, lalu kolom kiri/tengah/kanan pada slot bersih
      const minY = band.safeTop + unit.box.h / 2;
      const maxY = band.safeBottom - unit.box.h / 2;
      for (let delta = 2; delta <= band.safeBottom - band.safeTop; delta += 2.5) {
        if (origCy + delta <= maxY) pushCandidate(origCx, origCy + delta, 1);
        if (origCy - delta >= minY) pushCandidate(origCx, origCy - delta, 1);
      }

      // Coba slot kolom terstruktur (kiri/tengah/kanan + tepi aman) pada zona atas, tengah, dan bawah-aman
      const leftEdgeCx = band.safeLeft + unit.box.w / 2;
      const rightEdgeCx = band.safeRight - unit.box.w / 2;
      const xSlots =
        unit.box.w <= 44
          ? [origCx, 28, 72, leftEdgeCx, rightEdgeCx, 50]
          : unit.box.w <= 62
            ? [origCx, 50, 36, 64, leftEdgeCx, rightEdgeCx]
            : [origCx, 50, leftEdgeCx, rightEdgeCx];
      const yAnchors = [14, 19, 25, 34, 42, 50, 58, 63, 72, 80];
      for (const ya of yAnchors) {
        for (const xa of xSlots) {
          pushCandidate(xa, ya, 1);
        }
      }

      // Jika semua slot ukuran penuh masih bertabrakan, coba perkecil bertahap hingga pas tanpa tumpang tindih
      for (const sMul of [0.86, 0.74, 0.62, 0.5, 0.4]) {
        const scaledW = unit.box.w * sMul;
        const scaledH = unit.box.h * sMul;
        const sLeftEdge = band.safeLeft + scaledW / 2;
        const sRightEdge = band.safeRight - scaledW / 2;
        const xs =
          scaledW <= 44
            ? [origCx, 28, 72, sLeftEdge, sRightEdge, 50]
            : [origCx, 50, sLeftEdge, sRightEdge];
        for (let y = band.safeTop + scaledH / 2; y <= band.safeBottom - scaledH / 2; y += 2) {
          for (const x of xs) {
            pushCandidate(x, y, sMul);
          }
        }
      }

      let best: { cx: number; cy: number; scaleMul: number; cost: number } | null = null;
      for (const c of candidates) {
        const candBox = makeBox(c.cx, c.cy, unit.box.w * c.scaleMul, unit.box.h * c.scaleMul);
        if (hasCollision(candBox)) continue;
        // Preferensi: ubah skala seminimal mungkin, geser sedekat mungkin dengan koordinat awal
        const cost =
          Math.hypot(c.cx - origCx, (c.cy - origCy) * 1.15) +
          (1 - c.scaleMul) * 45;
        if (!best || cost < best.cost) {
          best = { ...c, cost };
        }
      }

      if (best) {
        applyUnitShift(unit, best.cx - unit.box.cx, best.cy - unit.box.cy, best.scaleMul);
      } else if (isUnitText) {
        // Jaminan mutlak: tulisan TIDAK BOLEH tumpang tindih dengan gambar/ilustrasi maupun shape.
        for (let pass = 0; pass < 4; pass++) {
          let movedAny = false;
          for (const other of placed) {
            if (other.textIndices.length > 0) continue;
            if (!windowsOverlap(unit.timeWindow, other.timeWindow)) continue;
            if (!boxesOverlap(unit.box, other.box, 2.0, 2.4)) continue;
            const spaceAbove = unit.box.top - band.safeTop;
            const spaceBelow = band.safeBottom - unit.box.bottom;
            const pushDy =
              other.box.cy < unit.box.cy
                ? spaceAbove >= 6
                  ? -6
                  : 8
                : spaceBelow >= 6
                  ? 6
                  : -8;
            const pushDx =
              Math.abs(other.box.cx - unit.box.cx) < 12
                ? other.box.cx <= 50
                  ? -4
                  : 4
                : 0;
            applyUnitShift(other, pushDx, pushDy, 0.78);
            const otherClamp = clampBoxToSafeBand(other.box, band);
            applyUnitShift(other, otherClamp.dx, otherClamp.dy);
            movedAny = true;
          }
          if (!movedAny || !hasCollision(unit.box)) break;
        }
      }
    }

    placed.push(unit);
  }

  return {
    ...synced,
    layers,
    ...(texts.length > 0 || synced.textOverlays ? { textOverlays: texts } : {}),
    ...(shapes.length > 0 || synced.shapes ? { shapes } : {}),
  };
}

/**
 * Menentukan apakah layer objek melayang berada di koordinat kanvas panggung
 * (di luar pan/zoom kamera latar belakang) agar tetap selaras dengan teks dan shape.
 */
export function isCameraIsolatedFloatingObject(
  layer: SceneLayer,
  scene: ComicScene
): boolean {
  if (layer.layerRole === 'object') return true;
  if (layer.layerRole === undefined && layer.fitMode === 'contain') {
    return Boolean(
      layer.groupId ||
        layer.shotId ||
        layer.cueId ||
        (scene.shots && scene.shots.length > 0) ||
        (scene.shapes && scene.shapes.some((sh) => sh.linkedLayerId === layer.id))
    );
  }
  return false;
}

export interface ResolvedLinkedShapeFrame {
  inRange: boolean;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  baseWidthPct: number;
  baseHeightPct: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  opacity: number;
  clipInset: [number, number, number, number] | null;
}

/**
 * Menghitung posisi, ukuran (mengikuti rasio asli foto jika tersedia), skala, rotasi,
 * opasitas, dan transisi shape yang terhubung ke layer foto (`linkedLayerId`) pada waktu `timeSec`.
 */
export function resolveLinkedShapeFrame(opts: {
  shape: SceneShapeOverlay;
  scene: ComicScene;
  timeSec: number;
  sceneDurationSec: number;
  aspectRatio: AspectRatioMode;
  mediaAspect?: number;
}): ResolvedLinkedShapeFrame | null {
  const { shape, scene, timeSec, sceneDurationSec, aspectRatio, mediaAspect } = opts;
  if (!shape.linkedLayerId) return null;
  const linkedLayer = (scene.layers || []).find(
    (l) => l.id === shape.linkedLayerId && l.visible
  );
  if (!linkedLayer) return null;
  // Jika pengguna memisahkan grup secara manual, lepas kuncian otomatis
  if (shape.groupId && linkedLayer.groupId !== shape.groupId) {
    return null;
  }

  const from = typeof linkedLayer.visibleFromSec === 'number' ? linkedLayer.visibleFromSec : 0;
  const to = typeof linkedLayer.visibleToSec === 'number' ? linkedLayer.visibleToSec : null;
  const inRange = timeSec >= from && (to === null || timeSec <= to);

  const tr = evaluateLayerAtTime(linkedLayer, scene, timeSec, sceneDurationSec);
  const objTr = evaluateObjectTransitionAtTime({
    timeSec,
    visibleFromSec: linkedLayer.visibleFromSec,
    visibleToSec: linkedLayer.visibleToSec,
    sceneDurationSec,
    transitionIn: linkedLayer.transitionIn,
    transitionOut: linkedLayer.transitionOut,
  });

  const isPortrait = aspectRatio !== '16:9';
  const boxAspect = isPortrait ? 9 / 16 : 16 / 9;
  const base = linkedLayer.fitMode === 'cover' ? 100 : 78;
  const settledLayer = getSettledTransform(linkedLayer.keyframes, {
    x: 50,
    y: 42,
    scale: isPortrait ? 0.48 : 0.44,
    rotation: 0,
  });

  let wAt1: number;
  let hAt1: number;
  if (typeof mediaAspect === 'number' && Number.isFinite(mediaAspect) && mediaAspect > 0) {
    if (linkedLayer.fitMode === 'cover') {
      if (mediaAspect >= boxAspect) {
        hAt1 = base;
        wAt1 = base * (mediaAspect / boxAspect);
      } else {
        wAt1 = base;
        hAt1 = base * (boxAspect / mediaAspect);
      }
    } else if (mediaAspect >= boxAspect) {
      wAt1 = base;
      hAt1 = base * (boxAspect / mediaAspect);
    } else {
      hAt1 = base;
      wAt1 = base * (mediaAspect / boxAspect);
    }
  } else {
    const safeSettledScale = Math.max(0.1, settledLayer.scale);
    wAt1 = (shape.widthPct || 38) / safeSettledScale;
    hAt1 = (shape.heightPct || 24) / safeSettledScale;
  }

  // Padding seragam secara piksel di keempat sisi
  const padW = isPortrait ? 2.4 : 1.4;
  const padH = isPortrait ? padW * (9 / 16) : padW * (16 / 9);
  const overscan =
    linkedLayer.fitMode === 'cover' && !resolveObjectBorder(linkedLayer, 1).hasFrameEffect
      ? 1.3
      : 1;
  const settledScale = Math.max(0.05, settledLayer.scale * overscan);
  const liveScale = Math.max(0, tr.scale * overscan);
  const baseWidthPct = Math.max(1, (wAt1 + padW) * settledScale);
  const baseHeightPct = Math.max(1, (hAt1 + padH) * settledScale);
  const widthPct = Math.max(1, (wAt1 + padW) * liveScale * (tr.scaleX ?? 1));
  const heightPct = Math.max(1, (hAt1 + padH) * liveScale * (tr.scaleY ?? 1));

  return {
    inRange,
    xPct: tr.xPct + objTr.offsetXPct,
    yPct: tr.yPct + objTr.offsetYPct,
    widthPct,
    heightPct,
    baseWidthPct,
    baseHeightPct,
    scale: Math.max(0, objTr.scale),
    scaleX: Math.max(0, (liveScale * (tr.scaleX ?? 1) * objTr.scale) / settledScale),
    scaleY: Math.max(0, (liveScale * (tr.scaleY ?? 1) * objTr.scale) / settledScale),
    rotationDeg: tr.rotationDeg,
    opacity: Math.max(0, Math.min(1, tr.opacity * objTr.opacity)),
    clipInset: objTr.clipInset,
  };
}

