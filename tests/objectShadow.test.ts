import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FLOATING_IMAGE_SHADOW,
  DEFAULT_OBJECT_SHADOW,
  applyCanvasShadow,
  clearCanvasShadow,
  computeShadowPadPx,
  formatCssDropShadow,
  getShadowScaleUnit,
  normalizeHexColor,
  normalizeOptionalObjectShadow,
  resolveObjectShadow,
  serializeObjectShadowKey,
  type CanvasShadowTarget,
} from '../src/shared/objectShadow.ts';
import { resolveLinkedShapeFrame } from '../src/shared/sceneLayoutSolver.ts';
import type { ComicScene, SceneShapeOverlay } from '../src/shared/comicTypes.ts';

test('resolveObjectShadow returns floating defaults for floating layers and clamps inputs', () => {
  const regular = resolveObjectShadow(undefined);
  assert.deepEqual(regular, DEFAULT_OBJECT_SHADOW);
  assert.equal(regular.enabled, false);

  const floating = resolveObjectShadow(undefined, { isFloatingLayer: true });
  assert.deepEqual(floating, DEFAULT_FLOATING_IMAGE_SHADOW);
  assert.equal(floating.enabled, true);

  const clamped = resolveObjectShadow({
    enabled: true,
    color: '#abc',
    opacity: 2.5,
    blur: 140,
    offsetX: -100,
    offsetY: 99,
  });
  assert.deepEqual(clamped, {
    enabled: true,
    color: '#AABBCC',
    opacity: 1,
    blur: 80,
    offsetX: -60,
    offsetY: 60,
  });

  assert.equal(normalizeHexColor('invalid', '#123456'), '#123456');
  assert.equal(normalizeOptionalObjectShadow(undefined), undefined);
  assert.equal(normalizeOptionalObjectShadow(null), undefined);
});

test('formatCssDropShadow, computeShadowPadPx, and serializeObjectShadowKey scale consistently', () => {
  assert.equal(getShadowScaleUnit(1920, 1080), 1);
  assert.equal(getShadowScaleUnit(540, 960), 0.5);
  assert.equal(formatCssDropShadow({ enabled: false }, 1), undefined);

  const filter = formatCssDropShadow(
    { enabled: true, color: '#020617', opacity: 0.5, blur: 20, offsetX: 4, offsetY: 8 },
    0.5
  );
  assert.equal(filter, 'drop-shadow(2px 4px 10px rgba(2, 6, 23, 0.5))');

  const pad = computeShadowPadPx(
    { enabled: true, color: '#020617', opacity: 0.8, blur: 20, offsetX: 4, offsetY: 12 },
    0.5
  );
  assert.equal(pad, Math.ceil(10 * 2 + 6 + 4));

  const keyDisabled = serializeObjectShadowKey({ enabled: false });
  const keyEnabled = serializeObjectShadowKey({
    enabled: true,
    color: '#000000',
    opacity: 0.7,
    blur: 18,
    offsetX: -4,
    offsetY: 10,
  });
  assert.equal(keyDisabled, 'none');
  assert.equal(keyEnabled, '1:#000000:0.70:18.0:-4.0:10.0');
});

test('applyCanvasShadow and clearCanvasShadow configure Canvas 2D shadow state', () => {
  const ctx: CanvasShadowTarget = {
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  };

  const applied = applyCanvasShadow(
    ctx,
    { enabled: true, color: '#1e293b', opacity: 0.75, blur: 24, offsetX: 6, offsetY: -8 },
    0.5
  );
  assert.equal(applied, true);
  assert.equal(ctx.shadowColor, 'rgba(30, 41, 59, 0.75)');
  assert.equal(ctx.shadowBlur, 12);
  assert.equal(ctx.shadowOffsetX, 3);
  assert.equal(ctx.shadowOffsetY, -4);

  clearCanvasShadow(ctx);
  assert.equal(ctx.shadowColor, 'transparent');
  assert.equal(ctx.shadowBlur, 0);
  assert.equal(ctx.shadowOffsetX, 0);
  assert.equal(ctx.shadowOffsetY, 0);
});

test('resolveLinkedShapeFrame returns constant baseWidthPct/baseHeightPct with transform-ready scaleX/scaleY', () => {
  const scene: ComicScene = {
    id: 'scene-1',
    title: 'Scene 1',
    yearLocation: '1945',
    durationSec: 6,
    narrationText: 'Test',
    cameraSweepX: 0,
    cameraSweepY: 0,
    audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
    layers: [
      {
        id: 'layer-1',
        name: 'Floating Photo',
        imageSrc: '/placeholder.png',
        fitMode: 'contain',
        layerRole: 'object',
        blendMode: 'normal',
        motionPreset: 'none',
        motionIntensity: 1,
        visible: true,
        keyframes: [
          { id: 'k0', time: 0, x: 50, y: 45, scale: 0.25, rotation: 0, opacity: 1, easing: 'linear' },
          { id: 'k1', time: 2, x: 50, y: 45, scale: 0.5, rotation: 0, opacity: 1, easing: 'linear' },
        ],
      },
    ],
    subtitle: {
      enabled: false,
      text: '',
      titleTag: '',
      showTitleTag: false,
      xPct: 50,
      yPct: 84,
      widthPct: 86,
      heightPct: 0,
      fontSize: 32,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F1F5F9',
      bgColor: '#0F172A',
      bgOpacity: 0.78,
    },
    cameraKeyframes: [{ id: 'c0', time: 0, panX: 0, panY: 0, zoom: 1, tilt: 0, easing: 'linear' }],
    vignetteIntensity: 0,
    atmosphere: 'none',
  };

  const shape: SceneShapeOverlay = {
    id: 'shape-1',
    name: 'Photo Frame',
    shape: 'rectangle',
    xPct: 50,
    yPct: 45,
    widthPct: 40,
    heightPct: 30,
    rotationDeg: 0,
    scale: 1,
    fillColor: '#0F172A',
    fillOpacity: 0,
    strokeColor: '#F59E0B',
    strokeWidth: 4,
    strokeOpacity: 1,
    borderRadius: 12,
    linkedLayerId: 'layer-1',
  };

  const f0 = resolveLinkedShapeFrame({
    shape,
    scene,
    timeSec: 0,
    sceneDurationSec: 6,
    aspectRatio: '16:9',
    mediaAspect: 4 / 3,
  });
  const f2 = resolveLinkedShapeFrame({
    shape,
    scene,
    timeSec: 2,
    sceneDurationSec: 6,
    aspectRatio: '16:9',
    mediaAspect: 4 / 3,
  });

  assert.ok(f0 && f2);
  // Base DOM layout box stays constant across frames while transform scaleX/scaleY animates
  assert.equal(f0.baseWidthPct, f2.baseWidthPct);
  assert.equal(f0.baseHeightPct, f2.baseHeightPct);
  assert.ok(Math.abs(f2.scaleX - 1) < 1e-6);
  assert.ok(Math.abs(f0.scaleX - 0.5) < 1e-6);
  assert.ok(Math.abs(f0.baseWidthPct * f0.scaleX - f0.widthPct) < 1e-6);
  assert.ok(Math.abs(f2.baseHeightPct * f2.scaleY - f2.heightPct) < 1e-6);
});
