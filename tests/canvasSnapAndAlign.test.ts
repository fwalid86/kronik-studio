import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampStageZoom,
  computeLayerHalfSizePct,
  computeObjectAlignPatches,
  formatStageZoomLabel,
  snapResizeBounds,
  stepStageZoom,
} from '../src/shared/canvasSnapAndAlign.ts';

test('snapResizeBounds snaps right edge to center line (50%) and keeps left anchor fixed', () => {
  // Object centered at x=30, width=20 (left=20, right=40). Dragging right handle near x=50.
  const res = snapResizeBounds({
    baseX: 30,
    baseY: 50,
    baseHalfW: 10,
    baseHalfH: 10,
    rawHalfW: 14.6, // right edge at 20 + 29.2 = 49.2 (within 1.5% of 50)
    rawHalfH: 10,
    minHalfW: 1,
    minHalfH: 1,
    maxHalfW: 75,
    maxHalfH: 75,
    sx: 1,
    sy: 0,
    centerAnchored: false,
    lockAspect: false,
    linesX: [0, 33.33, 50, 66.67, 100],
    linesY: [0, 33.33, 50, 66.67, 100],
    thresholdX: 1.5,
    thresholdY: 1.5,
  });

  assert.equal(res.guideX, 50);
  assert.equal(res.guideY, null);
  assert.equal(res.halfW, 15); // width 30 -> left=20, right=50
  assert.equal(res.centerX, 35);
  assert.equal(res.centerY, 50);
});

test('snapResizeBounds snaps both axes independently when lockAspect=false and preserves ratio when lockAspect=true', () => {
  // Free corner resize snapping both X to 80 and Y to 66.67
  const free = snapResizeBounds({
    baseX: 40,
    baseY: 40,
    baseHalfW: 10,
    baseHalfH: 10,
    rawHalfW: 24.5, // left=30, right = 30 + 49 = 79 (snap to 80)
    rawHalfH: 18.0, // top=30, bottom = 30 + 36 = 66 (snap to 66.67)
    minHalfW: 1,
    minHalfH: 1,
    maxHalfW: 75,
    maxHalfH: 75,
    sx: 1,
    sy: 1,
    centerAnchored: false,
    lockAspect: false,
    linesX: [0, 50, 80, 100],
    linesY: [0, 50, 66.67, 100],
    thresholdX: 1.5,
    thresholdY: 1.5,
  });
  assert.equal(free.guideX, 80);
  assert.equal(free.guideY, 66.67);
  assert.equal(free.halfW, 25);
  assert.ok(Math.abs(free.halfH - (66.67 - 30) / 2) < 0.001);

  // Aspect-locked corner resize: picks closest snap (X at 0.5 away vs Y at 0.8 away) and scales both
  const locked = snapResizeBounds({
    baseX: 40,
    baseY: 40,
    baseHalfW: 10,
    baseHalfH: 10,
    rawHalfW: 24.75, // edge=79.5, dist to 80 is 0.5
    rawHalfH: 24.75, // edge=79.5, dist to 80.3 is 0.8
    minHalfW: 1,
    minHalfH: 1,
    maxHalfW: 75,
    maxHalfH: 75,
    sx: 1,
    sy: 1,
    centerAnchored: false,
    lockAspect: true,
    linesX: [0, 50, 80, 100],
    linesY: [0, 50, 80.3, 100],
    thresholdX: 1.5,
    thresholdY: 1.5,
  });
  assert.equal(locked.guideX, 80);
  assert.equal(locked.halfW, 25);
  assert.equal(locked.halfH, 25); // aspect ratio 1:1 preserved
  assert.equal(locked.centerX, 55);
  assert.equal(locked.centerY, 55);
});

test('snapResizeBounds handles center-anchored resize symmetrically', () => {
  // Center fixed at 50, rawHalfW=24.3 -> right edge 74.3 -> snaps to 75
  const res = snapResizeBounds({
    baseX: 50,
    baseY: 50,
    baseHalfW: 15,
    baseHalfH: 15,
    rawHalfW: 24.3,
    rawHalfH: 15,
    minHalfW: 1,
    minHalfH: 1,
    maxHalfW: 80,
    maxHalfH: 80,
    sx: 1,
    sy: 0,
    centerAnchored: true,
    lockAspect: false,
    linesX: [25, 50, 75],
    linesY: [50],
    thresholdX: 1.5,
    thresholdY: 1.5,
  });
  assert.equal(res.guideX, 75);
  assert.equal(res.halfW, 25);
  assert.equal(res.centerX, 50);
});

test('computeObjectAlignPatches aligns single object to canvas edges & center accurately', () => {
  const item = { kind: 'shape' as const, id: 's1', cx: 37, cy: 62, halfW: 15, halfH: 10 };
  assert.deepEqual(computeObjectAlignPatches([item], 'left', 'canvas'), [
    { kind: 'shape', id: 's1', xPct: 15, yPct: 62 },
  ]);
  assert.deepEqual(computeObjectAlignPatches([item], 'right', 'canvas'), [
    { kind: 'shape', id: 's1', xPct: 85, yPct: 62 },
  ]);
  assert.deepEqual(computeObjectAlignPatches([item], 'top', 'canvas'), [
    { kind: 'shape', id: 's1', xPct: 37, yPct: 10 },
  ]);
  assert.deepEqual(computeObjectAlignPatches([item], 'bottom', 'canvas'), [
    { kind: 'shape', id: 's1', xPct: 37, yPct: 90 },
  ]);
  assert.deepEqual(computeObjectAlignPatches([item], 'center-both', 'canvas'), [
    { kind: 'shape', id: 's1', xPct: 50, yPct: 50 },
  ]);
});

test('computeObjectAlignPatches aligns & distributes multiple objects relative to selection bounds', () => {
  const items = [
    { kind: 'layer' as const, id: 'a', cx: 20, cy: 30, halfW: 10, halfH: 10 }, // left=10, right=30
    { kind: 'text' as const, id: 'b', cx: 50, cy: 50, halfW: 15, halfH: 5 }, // left=35, right=65
    { kind: 'shape' as const, id: 'c', cx: 80, cy: 70, halfW: 10, halfH: 10 }, // left=70, right=90
  ];

  // Align Left to selection minLeft (10)
  const leftPatches = computeObjectAlignPatches(items, 'left', 'selection');
  assert.deepEqual(leftPatches, [
    { kind: 'layer', id: 'a', xPct: 20, yPct: 30 },
    { kind: 'text', id: 'b', xPct: 25, yPct: 50 },
    { kind: 'shape', id: 'c', xPct: 20, yPct: 70 },
  ]);

  // Align Middle V to selection refCenterY = (20 + 80)/2 = 50
  const midPatches = computeObjectAlignPatches(items, 'center-y', 'selection');
  assert.deepEqual(midPatches.map((p) => p.yPct), [50, 50, 50]);

  // Distribute X evenly between minLeft=10 and maxRight=90 (span=80, widths=20+30+20=70 -> gap=5)
  const distPatches = computeObjectAlignPatches(items, 'dist-x', 'selection');
  // a: 10..30 -> cx=20; gap=5 -> b: 35..65 -> cx=50; gap=5 -> c: 70..90 -> cx=80
  assert.deepEqual(distPatches.map((p) => p.xPct), [20, 50, 80]);

  // Distribute Y when middle item is offset
  const itemsY = [
    { kind: 'shape' as const, id: 'a', cx: 50, cy: 20, halfW: 10, halfH: 10 }, // top=10, bottom=30
    { kind: 'shape' as const, id: 'b', cx: 50, cy: 38, halfW: 10, halfH: 5 }, // off-center
    { kind: 'shape' as const, id: 'c', cx: 50, cy: 80, halfW: 10, halfH: 10 }, // top=70, bottom=90
  ];
  // span=80, heights=20+10+20=50 -> gap=15 -> b starts at 30+15=45, center=50
  const distY = computeObjectAlignPatches(itemsY, 'dist-y', 'selection');
  assert.deepEqual(distY.map((p) => p.yPct), [20, 50, 80]);
});

test('Stage zoom helpers step across extended range (25%..400%) and clamp cleanly', () => {
  assert.equal(stepStageZoom('fit', 1), 1.25);
  assert.equal(stepStageZoom('fit', -1), 0.75);
  assert.equal(stepStageZoom(1.5, 1), 2);
  assert.equal(stepStageZoom(3, 1), 4);
  assert.equal(stepStageZoom(4, 1), 4);
  assert.equal(stepStageZoom(0.25, -1), 0.25);
  assert.equal(clampStageZoom(99), 4);
  assert.equal(clampStageZoom(0.05), 0.25);
  assert.equal(formatStageZoomLabel('fit'), 'Fit');
  assert.equal(formatStageZoomLabel(2.5), '250%');
});

test('computeLayerHalfSizePct computes accurate contain/cover half-bounds', () => {
  const contain = computeLayerHalfSizePct({
    fitMode: 'contain',
    boxAspect: 16 / 9,
    mediaAspect: 16 / 9,
    scale: 1,
  });
  assert.equal(contain.halfW, 39);
  assert.equal(contain.halfH, 39);
});
