import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlankScene } from '../src/shared/defaultProject.ts';
import {
  evaluateCameraAtTime,
  evaluateLayerAtTime,
  evaluateMotionPresetDelta,
  normalizeMotionPresetId,
} from '../src/shared/motionEngine.ts';
import {
  collectTimelineSnapTargets,
  resolveObjectFirstVisibleTimeSec,
  snapTimelineClipRange,
  snapTimelinePoint,
} from '../src/shared/objectTimeline.ts';
import {
  drawObjectFrameEffect,
  FRAME_EFFECT_PRESETS,
  hasActiveFrameEffect,
  normalizeOptionalFrameEffect,
  resolveObjectFrameEffect,
} from '../src/shared/frameEffects.ts';
import {
  createShapeOverlayFromPreset,
  drawPresentationShapeOnCanvas,
  getPresentationShapePresetMeta,
  getShapeCustomPropertySchema,
  isAnimatedPresentationShape,
  isBasicShapeKind,
  isPresentationShapeKind,
  PRESENTATION_SHAPE_PRESETS,
  resolveShapeCustomProps,
} from '../src/shared/presentationShapes.ts';
import {
  ATMOSPHERE_STYLE_OPTIONS,
  atmosphereParticleCount,
  createAtmosphereParticles,
  drawAtmosphere,
  normalizeAtmosphereIntensity,
} from '../src/shared/atmosphere.ts';
import { normalizeAtmosphere } from '../src/shared/storyBlueprint.ts';

function createMockCanvas2dContext() {
  const calls: string[] = [];
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx: Record<string, any> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    shadowColor: '',
    shadowBlur: 0,
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    fill: () => calls.push('fill'),
    stroke: () => calls.push('stroke'),
    fillRect: () => calls.push('fillRect'),
    strokeRect: noop,
    clearRect: noop,
    fillText: (txt: string) => calls.push(`text:${txt}`),
    measureText: (txt: string) => ({ width: String(txt || '').length * 8 }),
    setLineDash: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
  };
  return { ctx, calls };
}

test('Scene cameraMotionPreset & cameraMotionIntensity update evaluated camera transform regardless of layer presets', () => {
  const sc = createBlankScene(0, 'MotionCheck');
  sc.durationSec = 6;
  sc.camera = { panX: 0, panY: 0, zoom: 1, tilt: 0 };
  sc.cameraMotionPreset = 'ken-zoom-in';
  sc.cameraMotionIntensity = 1.2;
  sc.layers = [
    {
      id: 'layer-1',
      name: 'Bg',
      imageSrc: '/img.png',
      mediaType: 'image',
      visible: true,
      fitMode: 'cover',
      blendMode: 'normal',
      motionPreset: 'pan-left',
      motionIntensity: 1,
      keyframes: [{ id: 'kf0', time: 0, x: 50, y: 50, scale: 1, rotation: 0, opacity: 1, easing: 'linear' }],
    },
  ];

  const camStart = evaluateCameraAtTime(sc, 0, 6);
  const camMid = evaluateCameraAtTime(sc, 3, 6);
  assert.equal(camStart.zoom, 1);
  assert.ok(camMid.zoom > 1.05, `Expected zoom > 1.05, got ${camMid.zoom}`);
  assert.ok(camMid.panX < 0);

  // Changing preset to ken-zoom-out at low intensity (0.5) must never shrink below 1.0
  sc.cameraMotionPreset = 'ken-zoom-out';
  sc.cameraMotionIntensity = 0.5;
  const camOutStart = evaluateCameraAtTime(sc, 0, 6);
  const camOutEnd = evaluateCameraAtTime(sc, 6, 6);
  assert.ok(camOutStart.zoom >= 1.05, `Expected start zoom >= 1.05, got ${camOutStart.zoom}`);
  assert.ok(camOutEnd.zoom >= 0.999, `Expected end zoom >= 1, got ${camOutEnd.zoom}`);

  // Sway changes tilt and panX
  sc.cameraMotionPreset = 'sway';
  sc.cameraMotionIntensity = 1;
  const camQuarter = evaluateCameraAtTime(sc, 1.5, 6);
  assert.ok(Math.abs(camQuarter.tilt) > 1);
  assert.ok(camQuarter.zoom > 1.04);

  // Layer does not double-apply scene.cameraMotionPreset
  sc.cameraMotionPreset = 'ken-zoom-in';
  sc.layers[0]!.motionPreset = 'none';
  const layerEval = evaluateLayerAtTime(sc.layers[0]!, sc, 3, 6);
  assert.equal(layerEval.scale, sc.layers[0]!.keyframes[0]!.scale);
  assert.equal(normalizeMotionPresetId('slow-zoom-in'), 'ken-zoom-in');
  const d = evaluateMotionPresetDelta('pan-right', 1, 3, 6);
  assert.ok(d.scale >= 1.06);
});

test('resolveObjectFirstVisibleTimeSec resolves layer, text, shape, audio, group, keyframe fade & transitionIn', () => {
  const sc = createBlankScene(0, 'AutoSeek');
  sc.durationSec = 10;

  // Layer 1 with visibleFromSec = 3.2 and opacity=0 until 4.0
  sc.layers.push({
    id: 'layer-fade',
    name: 'Fade Layer',
    imageSrc: '/img.png',
    mediaType: 'image',
    visible: true,
    fitMode: 'contain',
    blendMode: 'normal',
    motionPreset: 'none',
    motionIntensity: 1,
    visibleFromSec: 3.2,
    visibleToSec: 8,
    keyframes: [
      { id: 'k1', time: 3.2, x: 50, y: 50, scale: 0.6, rotation: 0, opacity: 0, easing: 'linear' },
      { id: 'k2', time: 4.2, x: 50, y: 50, scale: 0.6, rotation: 0, opacity: 1, easing: 'linear' },
    ],
  });

  // Text with transitionIn fade starting at 2.0
  sc.textOverlays = [
    {
      id: 'txt-1',
      enabled: true,
      kicker: 'TAG',
      text: 'Halo',
      xPct: 50,
      yPct: 40,
      widthPct: 40,
      fontSize: 24,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#FFF',
      accentColor: '#38BDF8',
      bgColor: '#000',
      bgOpacity: 0.8,
      visibleFromSec: 2.0,
      visibleToSec: 6.0,
      transitionIn: { mode: 'fade', durationSec: 0.4 },
      groupId: 'grp-1',
    },
  ];

  // Shape at 5.5
  sc.shapes = [
    createShapeOverlayFromPreset('counter', {
      id: 'shp-1',
      visibleFromSec: 5.5,
      visibleToSec: 9.0,
      groupId: 'grp-1',
    }),
  ];

  // Audio clip at 4.75
  sc.audioObjects = [
    {
      id: 'aud-1',
      name: 'SFX',
      kind: 'sfx',
      src: '/uploads/sfx.mp3',
      startSec: 4.75,
      durationSec: 2,
      volume: 1,
      fadeInSec: 0,
      fadeOutSec: 0,
      loop: false,
      muted: false,
    },
  ];

  const layerT = resolveObjectFirstVisibleTimeSec(sc, { kind: 'layer', id: 'layer-fade' }, 10);
  assert.ok(layerT >= 3.2 && layerT <= 3.6, `Expected near 3.2-3.6 when opacity crosses >0.05, got ${layerT}`);

  const textT = resolveObjectFirstVisibleTimeSec(sc, { kind: 'text', id: 'txt-1' }, 10);
  assert.ok(textT > 2.0 && textT <= 2.2, `Expected nudged slightly into transitionIn fade, got ${textT}`);

  const shapeT = resolveObjectFirstVisibleTimeSec(sc, { kind: 'shape', id: 'shp-1' }, 10);
  assert.equal(shapeT, 5.5);

  const audioT = resolveObjectFirstVisibleTimeSec(sc, { kind: 'audio', id: 'aud-1' }, 10);
  assert.equal(audioT, 4.75);

  const groupT = resolveObjectFirstVisibleTimeSec(sc, { kind: 'group', id: 'grp-1' }, 10);
  assert.equal(groupT, textT);
});

test('Timeline snapping aligns points and clip edges to markers, playhead, objects, audio, and cues', () => {
  const sc = createBlankScene(0, 'Snap');
  sc.durationSec = 10;
  sc.textOverlays = [
    {
      id: 'tx-target',
      enabled: true,
      kicker: '',
      text: 'Target',
      xPct: 50,
      yPct: 50,
      widthPct: 40,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#FFF',
      accentColor: '#6366F1',
      bgColor: '#000',
      bgOpacity: 0.7,
      visibleFromSec: 2.5,
      visibleToSec: 5.0,
    },
  ];
  sc.audioObjects = [
    {
      id: 'aud-target',
      name: 'Boom',
      kind: 'sfx',
      src: '/sfx.mp3',
      startSec: 6.2,
      durationSec: 1.5,
      volume: 1,
      fadeInSec: 0,
      fadeOutSec: 0,
      loop: false,
      muted: false,
    },
  ];
  sc.subtitle.cues = [{ id: 'c1', start: 7.8, end: 9.1, text: 'Cue' }];

  const targets = collectTimelineSnapTargets({
    scene: sc,
    durationSec: 10,
    visibleMarkers: [{ id: 'm1', timeSec: 4.0, label: 'Beat', color: '#38BDF8' }],
    playheadSec: 1.25,
    excludeObjectId: 'shp-drag',
  });

  // Point snaps to marker and object edge
  const snapObj = snapTimelinePoint(2.56, targets, 0.12, true);
  assert.equal(snapObj.timeSec, 2.5);
  assert.equal(snapObj.snappedTarget?.kind, 'object-edge');

  const snapMarker = snapTimelinePoint(3.94, targets, 0.12, true);
  assert.equal(snapMarker.timeSec, 4.0);
  assert.equal(snapMarker.snappedTarget?.kind, 'marker');

  // When snapEnabled is false, snaps only to gridStepSec
  const noSnap = snapTimelinePoint(3.94, targets, 0.12, false, 0.05);
  assert.equal(noSnap.timeSec, 3.95);
  assert.equal(noSnap.snappedTarget, null);

  // Clip range snap via trailing edge: clip length = 2.0, dragged near end=6.2 -> start=4.2
  const clipSnap = snapTimelineClipRange(4.15, 2.0, 10, targets, 0.12, true);
  assert.equal(clipSnap.startSec, 4.2);
  assert.equal(clipSnap.guideTimeSec, 6.2);
  assert.equal(clipSnap.snappedTarget?.kind, 'audio-edge');
});

test('Frame effect presets include 12 animated effects and render safely on Canvas2D across shapes', () => {
  assert.equal(FRAME_EFFECT_PRESETS.length, 13); // none + 12 animated effects
  const activePresets = FRAME_EFFECT_PRESETS.filter((p) => p.preset !== 'none');
  assert.equal(activePresets.length, 12);

  assert.equal(normalizeOptionalFrameEffect({ preset: 'none' }), undefined);
  assert.equal(hasActiveFrameEffect(undefined), false);
  const normFire = normalizeOptionalFrameEffect({ preset: 'fire', intensity: 1.5, speed: 1.2, thickness: 10 });
  assert.ok(normFire && hasActiveFrameEffect(normFire));

  const resolvedDefault = resolveObjectFrameEffect({ preset: 'aurora' });
  assert.equal(resolvedDefault.preset, 'aurora');
  assert.equal(resolvedDefault.color, '#2DD4BF');

  for (const meta of activePresets) {
    for (const shapeKind of ['rect', 'ellipse', 'triangle'] as const) {
      const { ctx, calls } = createMockCanvas2dContext();
      drawObjectFrameEffect(
        ctx,
        { x: -100, y: -60, width: 200, height: 120, radiusPx: 14, shape: shapeKind },
        1.35,
        1,
        { preset: meta.preset, intensity: 1, speed: 1, thickness: 8 }
      );
      assert.ok(calls.length > 0, `Expected draw calls for ${meta.preset} (${shapeKind})`);
    }
  }
});

test('Presentation shape presets library exposes rich assets, custom property schemas, and renders cleanly on Canvas2D', () => {
  assert.ok(PRESENTATION_SHAPE_PRESETS.length >= 30, `Expected >= 30 presets, got ${PRESENTATION_SHAPE_PRESETS.length}`);
  assert.equal(isBasicShapeKind('rectangle'), true);
  assert.equal(isBasicShapeKind('counter'), false);
  assert.equal(isPresentationShapeKind('counter'), true);
  assert.equal(isPresentationShapeKind('donut-chart'), true);
  assert.equal(isPresentationShapeKind('rectangle'), false);

  const counterSchema = getShapeCustomPropertySchema('counter');
  assert.ok(counterSchema.some((f) => f.key === 'endValue' && f.type === 'number'));
  assert.ok(counterSchema.some((f) => f.key === 'suffix' && f.type === 'text'));

  const donutSchema = getShapeCustomPropertySchema('donut-chart');
  assert.ok(donutSchema.some((f) => f.key === 'items' && f.type === 'series'));
  assert.ok(donutSchema.some((f) => f.key === 'innerRatio' && f.type === 'number'));

  const counterShape = createShapeOverlayFromPreset('counter', {
    customProps: { startValue: 0, endValue: 500, prefix: '$', suffix: 'K', animateDurationSec: 1.0 },
  });
  assert.equal(isAnimatedPresentationShape(counterShape), true);
  const resolvedProps = resolveShapeCustomProps(counterShape);
  assert.equal(resolvedProps.endValue, 500);
  assert.equal(resolvedProps.title, 'TOTAL PENGGUNA'); // default inherited cleanly

  // Mid-animation at 0.5s should draw an interpolated counter value
  const { ctx: cMid, calls: midCalls } = createMockCanvas2dContext();
  drawPresentationShapeOnCanvas(cMid, counterShape, 360, 220, 0.5, 6);
  const numberTexts = midCalls.filter((c) => c.startsWith('text:$') && c.endsWith('K'));
  assert.equal(numberTexts.length, 1);
  assert.notEqual(numberTexts[0], 'text:$0K');
  assert.notEqual(numberTexts[0], 'text:$500K');

  // Smoke render ALL presentation shape presets at t=0.8s
  for (const preset of PRESENTATION_SHAPE_PRESETS) {
    if (isBasicShapeKind(preset.kind)) continue;
    const shp = createShapeOverlayFromPreset(preset.kind);
    const meta = getPresentationShapePresetMeta(preset.kind);
    assert.equal(meta.kind, preset.kind);
    const { ctx, calls } = createMockCanvas2dContext();
    drawPresentationShapeOnCanvas(ctx, shp, 420, 300, 0.8, 6);
    assert.ok(calls.length > 0, `Expected canvas draw calls for preset "${preset.kind}"`);
  }
});

test('Atmosphere particle styles include 19 distinct active effects and intensity scales count & draw calls cleanly', () => {
  const activeStyles = ATMOSPHERE_STYLE_OPTIONS.filter((s) => s.id !== 'none');
  assert.ok(activeStyles.length >= 19, `Expected >= 19 active atmosphere styles, got ${activeStyles.length}`);

  assert.equal(normalizeAtmosphereIntensity(undefined, 1), 1);
  assert.equal(normalizeAtmosphereIntensity(0.01, 1), 0.1);
  assert.equal(normalizeAtmosphereIntensity(9.9, 1), 2.5);
  assert.equal(normalizeAtmosphereIntensity(1.65, 1), 1.65);

  assert.equal(normalizeAtmosphere('sakura'), 'sakura');
  assert.equal(normalizeAtmosphere('thunder'), 'lightning-storm');
  assert.equal(normalizeAtmosphere('fog'), 'mist');

  const baseCount = atmosphereParticleCount('fireflies', 1);
  const lowCount = atmosphereParticleCount('fireflies', 0.4);
  const highCount = atmosphereParticleCount('fireflies', 2.2);
  assert.ok(lowCount < baseCount && highCount > baseCount);

  for (const style of activeStyles) {
    const particles = createAtmosphereParticles(style.id);
    assert.ok(particles.length >= atmosphereParticleCount(style.id, 1));

    const { ctx: lowCtx, calls: lowCalls } = createMockCanvas2dContext();
    drawAtmosphere(lowCtx, {
      atmosphere: style.id,
      timeSec: 1.25,
      width: 540,
      height: 960,
      particles,
      intensity: 0.4,
    });
    assert.ok(lowCalls.length > 0, `Expected draw calls for ${style.id} at low intensity`);

    const { ctx: highCtx, calls: highCalls } = createMockCanvas2dContext();
    drawAtmosphere(highCtx, {
      atmosphere: style.id,
      timeSec: 1.25,
      width: 540,
      height: 960,
      particles,
      intensity: 2.2,
    });
    assert.ok(
      highCalls.length > lowCalls.length,
      `Expected more draw calls at intensity 2.2 (${highCalls.length}) than 0.4 (${lowCalls.length}) for ${style.id}`
    );
  }
});
