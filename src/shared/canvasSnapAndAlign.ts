export type AlignMode =
  | 'left'
  | 'center-x'
  | 'right'
  | 'top'
  | 'center-y'
  | 'bottom'
  | 'center-both'
  | 'dist-x'
  | 'dist-y';

export type AlignScope = 'canvas' | 'selection';

export type StageZoomValue = 'fit' | number;

export const MIN_STAGE_ZOOM = 0.25;
export const MAX_STAGE_ZOOM = 4;
export const STAGE_ZOOM_PRESETS: readonly number[] = [
  0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4,
];

export function clampStageZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_STAGE_ZOOM, Math.min(MAX_STAGE_ZOOM, Math.round(zoom * 100) / 100));
}

/** Step zoom ke preset terdekat berikutnya/sebelumnya. */
export function stepStageZoom(current: StageZoomValue, direction: 1 | -1): number {
  const numeric = current === 'fit' ? 1 : current;
  if (direction > 0) {
    const next = STAGE_ZOOM_PRESETS.find((z) => z > numeric + 0.01);
    return next ?? MAX_STAGE_ZOOM;
  }
  for (let i = STAGE_ZOOM_PRESETS.length - 1; i >= 0; i--) {
    if (STAGE_ZOOM_PRESETS[i] < numeric - 0.01) {
      return STAGE_ZOOM_PRESETS[i];
    }
  }
  return MIN_STAGE_ZOOM;
}

export function formatStageZoomLabel(zoom: StageZoomValue): string {
  if (zoom === 'fit') return 'Fit';
  return `${Math.round(zoom * 100)}%`;
}

export interface SnapResizeInput {
  baseX: number;
  baseY: number;
  baseHalfW: number;
  baseHalfH: number;
  rawHalfW: number;
  rawHalfH: number;
  minHalfW: number;
  minHalfH: number;
  maxHalfW: number;
  maxHalfH: number;
  sx: number;
  sy: number;
  centerAnchored: boolean;
  lockAspect: boolean;
  linesX: number[];
  linesY: number[];
  thresholdX: number;
  thresholdY: number;
  rotationDeg?: number;
  stageAspect?: number;
}

export interface SnapResizeResult {
  halfW: number;
  halfH: number;
  centerX: number;
  centerY: number;
  guideX: number | null;
  guideY: number | null;
}

function findNearestSnapLine(
  target: number,
  lines: number[],
  threshold: number
): { line: number; dist: number } | null {
  let bestLine: number | null = null;
  let bestDist = threshold + 1e-9;
  for (const line of lines) {
    const d = Math.abs(target - line);
    if (d <= bestDist) {
      bestDist = d;
      bestLine = line;
    }
  }
  return bestLine !== null ? { line: bestLine, dist: bestDist } : null;
}

/**
 * Hitung snap tepi/sudut objek saat proses resize agar menempel presisi ke
 * garis kanvas (tepi, sepertiga, tengah) maupun tepi/pusat objek lain.
 */
export function snapResizeBounds(input: SnapResizeInput): SnapResizeResult {
  const {
    baseX,
    baseY,
    baseHalfW,
    baseHalfH,
    rawHalfW,
    rawHalfH,
    minHalfW,
    minHalfH,
    maxHalfW,
    maxHalfH,
    sx,
    sy,
    centerAnchored,
    lockAspect,
    linesX,
    linesY,
    thresholdX,
    thresholdY,
    rotationDeg = 0,
    stageAspect = 16 / 9,
  } = input;

  const clampW = (w: number) => Math.max(minHalfW, Math.min(maxHalfW, w));
  const clampH = (h: number) => Math.max(minHalfH, Math.min(maxHalfH, h));

  // Jika objek diputar signifikan, hitung posisi sudut/pegangan terputar lalu
  // proyeksikan snap secara proporsional.
  if (Math.abs(rotationDeg) >= 0.01) {
    const rad = (rotationDeg * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const rotToStage = (lxPct: number, lyPct: number) => {
      const lx = lxPct * stageAspect;
      const ly = lyPct;
      return {
        x: (lx * cosR - ly * sinR) / stageAspect,
        y: lx * sinR + ly * cosR,
      };
    };

    const deltaW = rawHalfW - baseHalfW;
    const deltaH = rawHalfH - baseHalfH;
    const shiftRaw = centerAnchored
      ? { x: 0, y: 0 }
      : rotToStage(sx !== 0 ? sx * deltaW : 0, sy !== 0 ? sy * deltaH : 0);
    const cxRaw = baseX + shiftRaw.x;
    const cyRaw = baseY + shiftRaw.y;
    const handleOffRaw = rotToStage(sx * rawHalfW, sy * rawHalfH);
    const handleX = cxRaw + handleOffRaw.x;
    const handleY = cyRaw + handleOffRaw.y;

    const snapX = sx !== 0 || Math.abs(handleOffRaw.x) > 0.01 ? findNearestSnapLine(handleX, linesX, thresholdX) : null;
    const snapY = sy !== 0 || Math.abs(handleOffRaw.y) > 0.01 ? findNearestSnapLine(handleY, linesY, thresholdY) : null;

    if (!snapX && !snapY) {
      return {
        halfW: rawHalfW,
        halfH: rawHalfH,
        centerX: cxRaw,
        centerY: cyRaw,
        guideX: null,
        guideY: null,
      };
    }

    const oppOff = centerAnchored ? { x: 0, y: 0 } : rotToStage(-sx * baseHalfW, -sy * baseHalfH);
    const anchorX = baseX + oppOff.x;
    const anchorY = baseY + oppOff.y;
    const spanX = handleX - anchorX;
    const spanY = handleY - anchorY;

    let factor = 1;
    let guideX: number | null = null;
    let guideY: number | null = null;
    const pickX =
      snapX && (!snapY || snapX.dist <= snapY.dist) && Math.abs(spanX) > 0.2;
    const pickY = !pickX && snapY && Math.abs(spanY) > 0.2;

    if (pickX && snapX) {
      factor = (snapX.line - anchorX) / spanX;
      guideX = snapX.line;
    } else if (pickY && snapY) {
      factor = (snapY.line - anchorY) / spanY;
      guideY = snapY.line;
    }

    if (!Number.isFinite(factor) || factor <= 0.05) {
      return {
        halfW: rawHalfW,
        halfH: rawHalfH,
        centerX: cxRaw,
        centerY: cyRaw,
        guideX: null,
        guideY: null,
      };
    }

    const nextW = sx !== 0 ? clampW(rawHalfW * factor) : rawHalfW;
    const nextH = sy !== 0 ? clampH(rawHalfH * factor) : rawHalfH;
    const shiftSnapped = centerAnchored
      ? { x: 0, y: 0 }
      : rotToStage(sx !== 0 ? sx * (nextW - baseHalfW) : 0, sy !== 0 ? sy * (nextH - baseHalfH) : 0);

    return {
      halfW: nextW,
      halfH: nextH,
      centerX: baseX + shiftSnapped.x,
      centerY: baseY + shiftSnapped.y,
      guideX,
      guideY,
    };
  }

  // Kasus standar (tidak diputar): tepi berlawanan tetap diam saat !centerAnchored.
  const anchorX = centerAnchored ? baseX : baseX - sx * baseHalfW;
  const anchorY = centerAnchored ? baseY : baseY - sy * baseHalfH;

  const rawEdgeX = centerAnchored
    ? baseX + sx * rawHalfW
    : anchorX + sx * 2 * rawHalfW;
  const rawEdgeY = centerAnchored
    ? baseY + sy * rawHalfH
    : anchorY + sy * 2 * rawHalfH;

  const snapX = sx !== 0 ? findNearestSnapLine(rawEdgeX, linesX, thresholdX) : null;
  const snapY = sy !== 0 ? findNearestSnapLine(rawEdgeY, linesY, thresholdY) : null;

  const candidateWFromX = snapX
    ? centerAnchored
      ? sx * (snapX.line - baseX)
      : (sx * (snapX.line - anchorX)) / 2
    : null;
  const candidateHFromY = snapY
    ? centerAnchored
      ? sy * (snapY.line - baseY)
      : (sy * (snapY.line - anchorY)) / 2
    : null;

  const validX =
    snapX !== null &&
    candidateWFromX !== null &&
    candidateWFromX >= minHalfW &&
    candidateWFromX <= maxHalfW;
  const validY =
    snapY !== null &&
    candidateHFromY !== null &&
    candidateHFromY >= minHalfH &&
    candidateHFromY <= maxHalfH;

  let finalHalfW = rawHalfW;
  let finalHalfH = rawHalfH;
  let guideX: number | null = null;
  let guideY: number | null = null;

  if (lockAspect && sx !== 0 && sy !== 0) {
    const useX = validX && (!validY || (snapX!.dist <= snapY!.dist));
    const useY = validY && !useX;
    if (useX && candidateWFromX !== null && rawHalfW > 0) {
      const f = candidateWFromX / rawHalfW;
      const coupledH = rawHalfH * f;
      if (coupledH >= minHalfH && coupledH <= maxHalfH) {
        finalHalfW = candidateWFromX;
        finalHalfH = coupledH;
        guideX = snapX!.line;
        const resultingEdgeY = centerAnchored
          ? baseY + sy * finalHalfH
          : anchorY + sy * 2 * finalHalfH;
        const hitY = findNearestSnapLine(resultingEdgeY, linesY, 0.08);
        if (hitY) guideY = hitY.line;
      }
    } else if (useY && candidateHFromY !== null && rawHalfH > 0) {
      const f = candidateHFromY / rawHalfH;
      const coupledW = rawHalfW * f;
      if (coupledW >= minHalfW && coupledW <= maxHalfW) {
        finalHalfH = candidateHFromY;
        finalHalfW = coupledW;
        guideY = snapY!.line;
        const resultingEdgeX = centerAnchored
          ? baseX + sx * finalHalfW
          : anchorX + sx * 2 * finalHalfW;
        const hitX = findNearestSnapLine(resultingEdgeX, linesX, 0.08);
        if (hitX) guideX = hitX.line;
      }
    }
  } else {
    if (validX && candidateWFromX !== null) {
      finalHalfW = clampW(candidateWFromX);
      guideX = snapX!.line;
    }
    if (validY && candidateHFromY !== null) {
      finalHalfH = clampH(candidateHFromY);
      guideY = snapY!.line;
    }
  }

  const finalCenterX =
    sx === 0 || centerAnchored ? baseX : anchorX + sx * finalHalfW;
  const finalCenterY =
    sy === 0 || centerAnchored ? baseY : anchorY + sy * finalHalfH;

  return {
    halfW: finalHalfW,
    halfH: finalHalfH,
    centerX: finalCenterX,
    centerY: finalCenterY,
    guideX,
    guideY,
  };
}

export interface AlignBoxItem {
  kind: 'layer' | 'text' | 'shape' | 'subtitle';
  id: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}

export interface AlignedPositionPatch {
  kind: AlignBoxItem['kind'];
  id: string;
  xPct: number;
  yPct: number;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Hitung posisi baru objek-objek saat perintah Align / Distribute dijalankan.
 * - scope = 'canvas': rata terhadap tepi/pusat kanvas (0%..100%)
 * - scope = 'selection': rata terhadap bounding box gabungan objek-objek terpilih
 */
export function computeObjectAlignPatches(
  items: AlignBoxItem[],
  mode: AlignMode,
  scope: AlignScope = items.length > 1 ? 'selection' : 'canvas'
): AlignedPositionPatch[] {
  if (items.length === 0) return [];

  const effectiveScope: AlignScope = items.length <= 1 ? 'canvas' : scope;

  if (mode === 'dist-x') {
    if (items.length < 2) return [];
    const sorted = [...items].sort((a, b) => a.cx - b.cx);
    if (effectiveScope === 'canvas' && items.length === 2) {
      // 2 objek terhadap kanvas: beri jarak seimbang dari kiri ke kanan (0..100).
      const totalW = sorted.reduce((acc, it) => acc + it.halfW * 2, 0);
      const gap = Math.max(0, (100 - totalW) / (sorted.length + 1));
      let cursor = gap;
      return sorted.map((it) => {
        const cx = round1(cursor + it.halfW);
        cursor += it.halfW * 2 + gap;
        return { kind: it.kind, id: it.id, xPct: cx, yPct: round1(it.cy) };
      });
    }
    if (sorted.length < 3) {
      return sorted.map((it) => ({
        kind: it.kind,
        id: it.id,
        xPct: round1(it.cx),
        yPct: round1(it.cy),
      }));
    }
    const minLeft =
      effectiveScope === 'canvas' ? 0 : Math.min(...sorted.map((it) => it.cx - it.halfW));
    const maxRight =
      effectiveScope === 'canvas' ? 100 : Math.max(...sorted.map((it) => it.cx + it.halfW));
    const totalWidths = sorted.reduce((acc, it) => acc + it.halfW * 2, 0);
    const totalSpan = maxRight - minLeft;
    if (totalSpan >= totalWidths && sorted.length > 1) {
      const gap = (totalSpan - totalWidths) / (sorted.length - 1);
      let cursor = minLeft;
      return sorted.map((it) => {
        const cx = round1(cursor + it.halfW);
        cursor += it.halfW * 2 + gap;
        return { kind: it.kind, id: it.id, xPct: cx, yPct: round1(it.cy) };
      });
    }
    const firstCx = sorted[0].cx;
    const lastCx = sorted[sorted.length - 1].cx;
    const step = (lastCx - firstCx) / (sorted.length - 1);
    return sorted.map((it, idx) => ({
      kind: it.kind,
      id: it.id,
      xPct: round1(firstCx + idx * step),
      yPct: round1(it.cy),
    }));
  }

  if (mode === 'dist-y') {
    if (items.length < 2) return [];
    const sorted = [...items].sort((a, b) => a.cy - b.cy);
    if (effectiveScope === 'canvas' && items.length === 2) {
      const totalH = sorted.reduce((acc, it) => acc + it.halfH * 2, 0);
      const gap = Math.max(0, (100 - totalH) / (sorted.length + 1));
      let cursor = gap;
      return sorted.map((it) => {
        const cy = round1(cursor + it.halfH);
        cursor += it.halfH * 2 + gap;
        return { kind: it.kind, id: it.id, xPct: round1(it.cx), yPct: cy };
      });
    }
    if (sorted.length < 3) {
      return sorted.map((it) => ({
        kind: it.kind,
        id: it.id,
        xPct: round1(it.cx),
        yPct: round1(it.cy),
      }));
    }
    const minTop =
      effectiveScope === 'canvas' ? 0 : Math.min(...sorted.map((it) => it.cy - it.halfH));
    const maxBottom =
      effectiveScope === 'canvas' ? 100 : Math.max(...sorted.map((it) => it.cy + it.halfH));
    const totalHeights = sorted.reduce((acc, it) => acc + it.halfH * 2, 0);
    const totalSpan = maxBottom - minTop;
    if (totalSpan >= totalHeights && sorted.length > 1) {
      const gap = (totalSpan - totalHeights) / (sorted.length - 1);
      let cursor = minTop;
      return sorted.map((it) => {
        const cy = round1(cursor + it.halfH);
        cursor += it.halfH * 2 + gap;
        return { kind: it.kind, id: it.id, xPct: round1(it.cx), yPct: cy };
      });
    }
    const firstCy = sorted[0].cy;
    const lastCy = sorted[sorted.length - 1].cy;
    const step = (lastCy - firstCy) / (sorted.length - 1);
    return sorted.map((it, idx) => ({
      kind: it.kind,
      id: it.id,
      xPct: round1(it.cx),
      yPct: round1(firstCy + idx * step),
    }));
  }

  const refLeft =
    effectiveScope === 'canvas' ? 0 : Math.min(...items.map((it) => it.cx - it.halfW));
  const refRight =
    effectiveScope === 'canvas' ? 100 : Math.max(...items.map((it) => it.cx + it.halfW));
  const refTop =
    effectiveScope === 'canvas' ? 0 : Math.min(...items.map((it) => it.cy - it.halfH));
  const refBottom =
    effectiveScope === 'canvas' ? 100 : Math.max(...items.map((it) => it.cy + it.halfH));
  const refCenterX = (refLeft + refRight) / 2;
  const refCenterY = (refTop + refBottom) / 2;

  return items.map((it) => {
    let xPct = it.cx;
    let yPct = it.cy;
    switch (mode) {
      case 'left':
        xPct = refLeft + it.halfW;
        break;
      case 'center-x':
        xPct = refCenterX;
        break;
      case 'right':
        xPct = refRight - it.halfW;
        break;
      case 'top':
        yPct = refTop + it.halfH;
        break;
      case 'center-y':
        yPct = refCenterY;
        break;
      case 'bottom':
        yPct = refBottom - it.halfH;
        break;
      case 'center-both':
        xPct = refCenterX;
        yPct = refCenterY;
        break;
    }
    return {
      kind: it.kind,
      id: it.id,
      xPct: round1(xPct),
      yPct: round1(yPct),
    };
  });
}

/** Hitung setengah ukuran layer dalam persen panggung sesuai fitMode, mediaAspect, dan skala. */
export function computeLayerHalfSizePct(params: {
  fitMode?: 'cover' | 'contain';
  boxAspect: number;
  mediaAspect?: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
}): { halfW: number; halfH: number } {
  const { fitMode = 'contain', boxAspect, mediaAspect, scale, scaleX = 1, scaleY = 1 } = params;
  const base = fitMode === 'cover' ? 100 : 78;
  let w = base;
  let h = base;
  if (mediaAspect && Number.isFinite(mediaAspect) && mediaAspect > 0) {
    if (fitMode === 'cover') {
      if (mediaAspect >= boxAspect) w = base * (mediaAspect / boxAspect);
      else h = base * (boxAspect / mediaAspect);
    } else if (mediaAspect >= boxAspect) {
      h = base * (boxAspect / mediaAspect);
    } else {
      w = base * (mediaAspect / boxAspect);
    }
  }
  const s = Math.max(0.001, scale);
  return {
    halfW: (w * s * scaleX) / 2,
    halfH: (h * s * scaleY) / 2,
  };
}
