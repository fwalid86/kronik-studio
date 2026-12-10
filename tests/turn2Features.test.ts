import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlankScene } from '../src/shared/defaultProject.ts';
import { resolveObjectBorder, getSvgStrokeDasharray } from '../src/shared/objectBorder.ts';
import { computeTransitionFrame, BOOK_PAGE_TURN_PRESET } from '../src/shared/sceneTransitions.ts';
import { applySmartBoxedTextLayout } from '../src/shared/sceneLayoutSolver.ts';
import { layoutTitleCard } from '../src/shared/titleLayout.ts';
import { layoutSubtitle } from '../src/shared/subtitleLayout.ts';
import { syncSubtitleStyleAcrossScenes, extractSubtitleStyleProps } from '../src/shared/subtitleSync.ts';
import { applyAiShotAndInsertPlanToScene } from '../src/shared/quickShotPlanner.ts';

const dummyMeasure = (text: string, _fontCss: string) => text.length * 14;

test('Object border & padding resolver supports solid/dashed/dotted/double & scaling', () => {
  const b = resolveObjectBorder(
    {
      borderEnabled: true,
      borderColor: '#f59e0b',
      borderWidth: 6,
      borderStyle: 'double',
      borderOpacity: 0.85,
      borderRadius: 16,
      padding: 20,
    },
    0.5
  );
  assert.equal(b.enabled, true);
  assert.equal(b.style, 'double');
  assert.equal(b.color, '#F59E0B');
  assert.equal(b.widthPx, 3);
  assert.equal(b.paddingPx, 10);
  assert.equal(b.radiusPx, 8);
  assert.ok(b.hasFrameEffect);
  assert.ok(getSvgStrokeDasharray('dashed', 4));
  assert.ok(getSvgStrokeDasharray('dotted', 4));
  assert.equal(getSvgStrokeDasharray('solid', 4), undefined);
});

test('titleLayout & subtitleLayout honor custom padding, borderStyle, and minHeightPct', () => {
  const titleLayout = layoutTitleCard(
    {
      enabled: true,
      kicker: 'FAKTA',
      text: 'Singkat',
      xPct: 50,
      yPct: 30,
      widthPct: 40,
      fontSize: 28,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#F59E0B',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      borderEnabled: true,
      borderWidth: 4,
      borderStyle: 'dashed',
      borderOpacity: 0.9,
      borderRadius: 14,
      padding: 24,
      minHeightPct: 30,
    },
    { width: 1080, height: 1920 },
    dummyMeasure
  );
  assert.ok(titleLayout);
  assert.equal(titleLayout.borderStyle, 'dashed');
  assert.equal(titleLayout.padX, 24);
  assert.ok(titleLayout.boxHeight >= 1920 * 0.3 - 0.5);

  const subLayout = layoutSubtitle(
    {
      enabled: true,
      text: 'Teks uji subtitle',
      titleTag: '',
      showTitleTag: false,
      xPct: 50,
      yPct: 83,
      widthPct: 0,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#FFFFFF',
      bgColor: '#000000',
      bgOpacity: 0.8,
      borderEnabled: true,
      borderColor: '#38BDF8',
      borderWidth: 4,
      borderStyle: 'double',
      borderOpacity: 0.9,
      borderRadius: 10,
      padding: 30,
    },
    { width: 1080, height: 1920 },
    dummyMeasure
  );
  assert.ok(subLayout);
  assert.equal(subLayout.borderStyle, 'double');
  assert.equal(subLayout.padX, 30);
});

test('Book page-turn transition produces 3D flip angle, seam progression, and shadows', () => {
  assert.equal(BOOK_PAGE_TURN_PRESET.mode, 'page-turn');
  const fStart = computeTransitionFrame('page-turn', 0);
  const fMid = computeTransitionFrame('page-turn', 0.45);
  const fEnd = computeTransitionFrame('page-turn', 1);

  assert.ok(fStart.pageTurn);
  assert.ok(fMid.pageTurn);
  assert.ok(fEnd.pageTurn);

  assert.equal(fStart.pageTurn.flipDeg, 0);
  assert.ok(fMid.pageTurn.flipDeg > 35 && fMid.pageTurn.flipDeg < 105);
  assert.ok(fMid.pageTurn.seamPct < 100 && fMid.pageTurn.seamPct > 0);
  assert.ok(fMid.pageTurn.castShadowOpacity > 0.2);
  assert.ok(fMid.pageTurn.pageHighlightOpacity > 0.1);
  assert.equal(fEnd.outgoing.opacity, 0);
  assert.equal(fEnd.incoming.opacity, 1);
});

test('Smart boxed text layout: single expands up to 75%, horizontal equalizes height & gap, 4 items form 2-row grid, mismatched height stacks or staggers with keyframes', () => {
  const sc1 = createBlankScene(0, 'Solo');
  sc1.textOverlays = [
    {
      id: 'tx-1',
      enabled: true,
      kicker: 'DATA',
      text: 'Satu fakta utama yang harus menonjol',
      xPct: 50,
      yPct: 30,
      widthPct: 38,
      fontSize: 24,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#F59E0B',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      borderWidth: 2,
      borderEnabled: true,
      visibleFromSec: 0,
      visibleToSec: 5,
    },
  ];
  const resSolo = applySmartBoxedTextLayout(sc1, '9:16');
  const soloBox = resSolo.textOverlays![0];
  assert.ok(soloBox.widthPct >= 70 && soloBox.widthPct <= 75, `Solo widthPct=${soloBox.widthPct}`);

  // 2 horizontal boxes with slightly different line lengths -> aligned side by side, non-touching gap, equal minHeightPct
  const sc2 = createBlankScene(0, 'Pair');
  sc2.textOverlays = [
    {
      id: 'tx-a',
      enabled: true,
      kicker: '1911',
      text: 'Judul pendek',
      xPct: 50,
      yPct: 35,
      widthPct: 50,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#F59E0B',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      visibleFromSec: 1,
      visibleToSec: 5,
    },
    {
      id: 'tx-b',
      enabled: true,
      kicker: '1913',
      text: 'Keterangan yang sedikit lebih panjang dua baris',
      xPct: 50,
      yPct: 35,
      widthPct: 50,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#38BDF8',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      visibleFromSec: 1,
      visibleToSec: 5,
    },
  ];
  const resPair = applySmartBoxedTextLayout(sc2, '16:9');
  const [boxA, boxB] = resPair.textOverlays!;
  assert.equal(boxA.yPct, boxB.yPct);
  assert.ok(boxA.xPct < boxB.xPct - boxA.widthPct);
  assert.ok(boxA.minHeightPct && boxA.minHeightPct === boxB.minHeightPct);

  // 4 boxes -> 2-row grid
  const sc4 = createBlankScene(0, 'Grid');
  sc4.textOverlays = ['A', 'B', 'C', 'D'].map((lbl, i) => ({
    id: `tx-g-${i}`,
    enabled: true,
    kicker: `POIN ${lbl}`,
    text: `Data penting ${lbl}`,
    xPct: 50,
    yPct: 30,
    widthPct: 40,
    fontSize: 20,
    fontFamily: 'sans',
    textAlign: 'center',
    textColor: '#F8FAFC',
    accentColor: '#F59E0B',
    bgColor: '#0F172A',
    bgOpacity: 0.85,
    visibleFromSec: 0,
    visibleToSec: 6,
  }));
  const resGrid = applySmartBoxedTextLayout(sc4, '9:16');
  const ys = new Set(resGrid.textOverlays!.map((t) => t.yPct));
  assert.equal(ys.size, 2, '4 boxed overlays must arrange into a 2-row grid');

  // Extreme height mismatch -> vertical stack or sequential staggered keyframes
  const scMismatch = createBlankScene(0, 'Mismatch');
  scMismatch.durationSec = 8;
  scMismatch.textOverlays = [
    {
      id: 'tx-short',
      enabled: true,
      kicker: 'A',
      text: 'Singkat',
      xPct: 50,
      yPct: 30,
      widthPct: 40,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#F59E0B',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      visibleFromSec: 0,
      visibleToSec: 6,
    },
    {
      id: 'tx-long',
      enabled: true,
      kicker: 'B',
      text: 'Ini adalah penjelasan yang sangat panjang sekali hingga membutuhkan banyak baris tambahan agar tinggi kotaknya jauh lebih tinggi dibandingkan kotak pertama di sebelahnya sehingga harus ditumpuk vertikal atau bergantian',
      xPct: 50,
      yPct: 30,
      widthPct: 40,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#38BDF8',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      visibleFromSec: 0,
      visibleToSec: 6,
    },
  ];
  const resMismatch = applySmartBoxedTextLayout(scMismatch, '9:16');
  const [m0, m1] = resMismatch.textOverlays!;
  const isVerticalStacked = Math.abs(m0.xPct - m1.xPct) < 1 && m0.yPct !== m1.yPct;
  const isStaggered = (m0.visibleToSec ?? 8) <= (m1.visibleFromSec ?? 0) + 0.05 && (m1.keyframes?.length ?? 0) >= 3;
  assert.ok(isVerticalStacked || isStaggered, 'Different heights must stack vertically or stagger with keyframes');
});

test('Subtitle style sync copies all visual properties across scenes while keeping per-scene text & cues intact', () => {
  const s1 = createBlankScene(0, 'Satu');
  const s2 = createBlankScene(1, 'Dua');
  s1.subtitle.text = 'Narasi adegan satu';
  s1.subtitle.cues = [{ id: 'c1', start: 0, end: 3, text: 'Narasi adegan satu' }];
  s2.subtitle.text = 'Narasi adegan dua';
  s2.subtitle.cues = [{ id: 'c2', start: 0, end: 4, text: 'Narasi adegan dua' }];

  const updated = syncSubtitleStyleAcrossScenes([s1, s2], {
    ...extractSubtitleStyleProps(s1.subtitle),
    fontSize: 26,
    borderEnabled: true,
    borderStyle: 'double',
    borderColor: '#FACC15',
    padding: 22,
    yPct: 80,
  });

  assert.equal(updated[0].subtitle.fontSize, 26);
  assert.equal(updated[1].subtitle.fontSize, 26);
  assert.equal(updated[1].subtitle.borderStyle, 'double');
  assert.equal(updated[1].subtitle.padding, 22);
  assert.equal(updated[1].subtitle.yPct, 80);
  // Per-scene text & cues untouched
  assert.equal(updated[0].subtitle.text, 'Narasi adegan satu');
  assert.equal(updated[1].subtitle.text, 'Narasi adegan dua');
  assert.equal(updated[1].subtitle.cues![0].id, 'c2');
});

test('Quick Shot Planner binds shots & contextual inserts directly to VO subtitle cues without mid-cue cuts', () => {
  const sc = createBlankScene(0, 'Berita');
  sc.durationSec = 9.0;
  sc.narrationText = 'Pada tahun 1911 lukisan Mona Lisa hilang dari Museum Louvre di Paris.';
  sc.subtitle.timelineMode = 'manual';
  sc.subtitle.cues = [
    { id: 'c0', start: 0.2, end: 2.8, text: 'Pada tahun 1911' },
    { id: 'c1', start: 2.8, end: 6.1, text: 'lukisan Mona Lisa hilang' },
    { id: 'c2', start: 6.1, end: 8.7, text: 'dari Museum Louvre di Paris.' },
  ];

  const planned = applyAiShotAndInsertPlanToScene({
    scene: sc,
    sceneIndex: 0,
    aspectRatio: '9:16',
    plan: {
      shots: [
        { startCueIndex: 0, endCueIndex: 1, visualPrompt: 'Galeri Louvre tahun 1911', visualType: 'archival_photo' },
        { startCueIndex: 2, endCueIndex: 2, visualPrompt: 'Eksterior Museum Louvre Paris', visualType: 'real_photo' },
      ],
      overlayObjects: [
        {
          cueIndex: 1,
          anchorPhrase: 'lukisan Mona Lisa',
          name: 'Potret Mona Lisa',
          visualPrompt: 'Lukisan Mona Lisa oleh Leonardo da Vinci',
          visualType: 'archival_photo',
        },
      ],
      textOverlays: [
        {
          cueIndex: 0,
          anchorPhrase: 'tahun 1911',
          kicker: 'KRONOLOGI',
          text: '1911 · Pencurian Louvre',
        },
      ],
    },
  });

  assert.equal(planned.shots!.length, 2);
  assert.equal(planned.shots![0].startSec, 0);
  assert.equal(planned.shots![0].endSec, 6.1); // Cuts cleanly after cue 1 ends / when cue 2 begins
  assert.equal(planned.shots![1].startSec, 6.1);
  assert.equal(planned.shots![1].endSec, 9.0);

  const objLayer = planned.layers.find((l) => l.layerRole === 'object');
  assert.ok(objLayer);
  assert.equal(objLayer.cueId, 'c1');
  assert.equal(objLayer.visibleFromSec, 2.8);
  assert.equal(objLayer.visibleToSec, 6.1);

  const ctxText = planned.textOverlays!.find((t) => t.id.startsWith('text-ctx-'));
  assert.ok(ctxText);
  assert.equal(ctxText.cueId, 'c0');
  assert.equal(ctxText.visibleFromSec, 0.2);
  assert.equal(ctxText.visibleToSec, 2.8);
});
