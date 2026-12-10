import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlankScene } from '../src/shared/defaultProject.ts';
import { resolveObjectBorder, getSvgStrokeDasharray } from '../src/shared/objectBorder.ts';
import { computeTransitionFrame, BOOK_PAGE_TURN_PRESET } from '../src/shared/sceneTransitions.ts';
import { applySmartBoxedTextLayout, resolveSceneLayoutCollisions } from '../src/shared/sceneLayoutSolver.ts';
import { layoutTitleCard } from '../src/shared/titleLayout.ts';
import { layoutSubtitle } from '../src/shared/subtitleLayout.ts';
import { syncSubtitleStyleAcrossScenes, extractSubtitleStyleProps } from '../src/shared/subtitleSync.ts';
import { applyAiShotAndInsertPlanToScene } from '../src/shared/quickShotPlanner.ts';
import { MASTER_AI_PROMPT } from '../src/shared/masterPrompt.ts';
import { blueprintToProject } from '../src/shared/storyBlueprint.ts';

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

test('resolveSceneLayoutCollisions preserves horizontal boxed-text alignment & equal height even with floating photo layer', () => {
  const sc = createBlankScene(0, 'PairWithPhoto');
  sc.durationSec = 7;
  sc.layers = [
    {
      id: 'obj-photo-1',
      name: 'Foto Bukti',
      imageSrc: '/uploads/sample.jpg',
      mediaType: 'image',
      visible: true,
      layerRole: 'object',
      fitMode: 'contain',
      blendMode: 'normal',
      motionPreset: 'none',
      motionIntensity: 0.8,
      visibleFromSec: 0.5,
      visibleToSec: 5.5,
      keyframes: [
        { id: 'kf0', time: 0.5, x: 50, y: 42, scale: 0.44, rotation: 0, opacity: 1, easing: 'easeInOut' },
      ],
    },
  ];
  sc.textOverlays = [
    {
      id: 'tx-p1',
      enabled: true,
      kicker: 'TAHAP A',
      text: 'Data awal singkat',
      xPct: 50,
      yPct: 42,
      widthPct: 42,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#F59E0B',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      visibleFromSec: 0.5,
      visibleToSec: 5.5,
    },
    {
      id: 'tx-p2',
      enabled: true,
      kicker: 'TAHAP B',
      text: 'Data lanjutan dengan dua baris teks',
      xPct: 50,
      yPct: 42,
      widthPct: 42,
      fontSize: 22,
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#F8FAFC',
      accentColor: '#38BDF8',
      bgColor: '#0F172A',
      bgOpacity: 0.85,
      visibleFromSec: 0.5,
      visibleToSec: 5.5,
    },
  ];

  const solved = resolveSceneLayoutCollisions(sc, '16:9');
  const [b1, b2] = solved.textOverlays!;
  assert.equal(b1.yPct, b2.yPct, 'Horizontal pair must stay aligned on the same row');
  assert.equal(b1.minHeightPct, b2.minHeightPct, 'Horizontal pair must preserve equal height');
  assert.ok(Math.abs(b2.xPct - b1.xPct) > b1.widthPct, 'Horizontal pair must retain clear gap');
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
    enabled: false,
    fontSize: 26,
    bold: true,
    italic: true,
    borderEnabled: true,
    borderStyle: 'double',
    borderColor: '#FACC15',
    padding: 22,
    yPct: 80,
  });

  assert.equal(updated[0].subtitle.enabled, false);
  assert.equal(updated[1].subtitle.enabled, false);
  assert.equal(updated[0].subtitle.fontSize, 26);
  assert.equal(updated[1].subtitle.fontSize, 26);
  assert.equal(updated[1].subtitle.bold, true);
  assert.equal(updated[1].subtitle.italic, true);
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

test('Quick Shot Planner merges ultra-short shots and splits overly long shots strictly on cue boundaries', () => {
  const sc = createBlankScene(0, 'Pacing');
  sc.durationSec = 10.0;
  sc.subtitle.timelineMode = 'manual';
  sc.subtitle.cues = [
    { id: 'c0', start: 0.0, end: 0.7, text: 'Kilat pertama.' },
    { id: 'c1', start: 0.7, end: 3.1, text: 'Bagian kedua berlangsung cukup jelas.' },
    { id: 'c2', start: 3.1, end: 5.4, text: 'Bagian ketiga melanjutkan cerita.' },
    { id: 'c3', start: 5.4, end: 7.7, text: 'Bagian keempat menjelaskan detail.' },
    { id: 'c4', start: 7.7, end: 10.0, text: 'Bagian kelima menutup adegan.' },
  ];

  const planned = applyAiShotAndInsertPlanToScene({
    scene: sc,
    sceneIndex: 0,
    aspectRatio: '16:9',
    plan: {
      shots: [
        { startCueIndex: 0, endCueIndex: 0, visualPrompt: 'Shot terlalu singkat 0.7s' },
        { startCueIndex: 1, endCueIndex: 4, visualPrompt: 'Shot terlalu panjang 9.3s' },
      ],
    },
  });

  // Shot 0 (0.7s) merges with cue 1..end -> then long shot (>7.5s, >=4 cues) splits cleanly at cue boundary
  assert.ok(planned.shots!.length >= 2);
  for (const sh of planned.shots!) {
    const d = sh.endSec - sh.startSec;
    assert.ok(d >= 1.35, `Shot duration ${d}s should not race below 1.35s`);
    assert.ok(d <= 7.5, `Shot duration ${d}s should not stall over 7.5s`);
  }
});

test('MASTER_AI_PROMPT covers VO-first pipeline, border styles/padding, page-turn, smart boxed text, and uniform subtitle', () => {
  assert.match(MASTER_AI_PROMPT, /border_style/i);
  assert.match(MASTER_AI_PROMPT, /dashed.*dotted.*double|solid.*dashed/i);
  assert.match(MASTER_AI_PROMPT, /padding_bg_color/i);
  assert.match(MASTER_AI_PROMPT, /page-turn/i);
  assert.match(MASTER_AI_PROMPT, /Buka Halaman Buku/i);
  assert.match(MASTER_AI_PROMPT, /75%/i);
  assert.match(MASTER_AI_PROMPT, /min_height_pct/i);
  assert.match(MASTER_AI_PROMPT, /subtitle_settings/i);
  assert.match(MASTER_AI_PROMPT, /SERAGAM/i);
});

test('blueprintToProject parses border styles, padding, page-turn preset (0.9s default), and uniform subtitle styling across scenes', () => {
  const project = blueprintToProject({
    project: {
      title: 'Uji Prompt Eksternal',
      aspect_ratio: '9:16',
    },
    subtitle_settings: {
      font_style: 'sans bold',
      font_size: 26,
      border_enabled: true,
      border_style: 'dashed',
      border_color: '#38BDF8',
      border_width: 4,
      border_opacity: 0.85,
      border_radius: 14,
      padding: 20,
      y_pct: 82,
    },
    scenes: [
      {
        scene_id: 1,
        scene_title: 'Pembuka',
        duration: 6,
        transition: 'page-turn',
        shots: [
          {
            shot_id: 1,
            start: 0,
            end: 6,
            narration: 'Adegan pertama membuka kisah dengan jelas.',
            visual_description: 'Latar museum klasik',
          },
        ],
        overlay_objects: [
          {
            name: 'Kartu Arsip',
            visual_description: 'Foto dokumen sejarah',
            layer_role: 'object',
            border_enabled: true,
            border_style: 'double',
            border_color: '#F59E0B',
            border_width: 5,
            border_opacity: 0.9,
            border_radius: 16,
            padding: 18,
            padding_bg_color: '#0F172A',
            padding_bg_opacity: 0.85,
          },
        ],
        text_overlays: [
          {
            kicker: 'FAKTA A',
            text: 'Arsip Tahun 1911',
            border_enabled: true,
            border_style: 'dotted',
            border_color: '#FACC15',
            border_width: 3,
            border_opacity: 0.8,
            padding: 16,
            min_height_pct: 18,
          },
          {
            kicker: 'FAKTA B',
            text: 'Catatan Museum 1913',
            border_enabled: true,
            border_style: 'dotted',
            border_color: '#FACC15',
            border_width: 3,
            border_opacity: 0.8,
            padding: 16,
            min_height_pct: 18,
          },
        ],
        shapes: [
          {
            name: 'Penanda',
            purpose: 'focus_callout',
            shape: 'rectangle',
            stroke_style: 'dashed',
            stroke_opacity: 0.75,
            padding: 12,
          },
        ],
      },
      {
        scene_id: 2,
        scene_title: 'Lanjutan',
        duration: 5,
        transition: 'buka-halaman-buku',
        shots: [
          {
            shot_id: 1,
            start: 0,
            end: 5,
            narration: 'Adegan kedua melanjutkan cerita secara utuh.',
            visual_description: 'Ruang pameran Louvre',
          },
        ],
        text_overlays: [
          {
            kicker: 'SOROTAN',
            text: 'Kartu tunggal harus melebar hingga 75%',
            width_pct: 40,
            border_enabled: true,
            border_style: 'solid',
            padding: 14,
          },
        ],
      },
    ],
  });

  assert.equal(project.scenes.length, 2);
  const scene0 = project.scenes[0]!;
  const scene1 = project.scenes[1]!;
  assert.equal(scene0.transition?.mode, 'page-turn');
  assert.equal(scene0.transition?.durationSec, 0.9);
  assert.equal(scene1.transition?.mode, 'page-turn');
  assert.equal(scene1.transition?.durationSec, 0.9);

  const objLayer = scene0.layers.find((l) => l.name === 'Kartu Arsip');
  assert.ok(objLayer);
  assert.equal(objLayer.borderEnabled, true);
  assert.equal(objLayer.borderStyle, 'double');
  assert.equal(objLayer.borderColor, '#F59E0B');
  assert.equal(objLayer.borderOpacity, 0.9);
  assert.equal(objLayer.padding, 18);
  assert.equal(objLayer.paddingBgColor, '#0F172A');
  assert.equal(objLayer.paddingBgOpacity, 0.85);

  const tx0 = scene0.textOverlays?.[0];
  const tx1 = scene0.textOverlays?.[1];
  assert.ok(tx0 && tx1);
  assert.equal(tx0.borderStyle, 'dotted');
  assert.equal(tx0.borderOpacity, 0.8);
  assert.equal(tx0.padding, 16);
  assert.ok(typeof tx0.minHeightPct === 'number' && tx0.minHeightPct === tx1.minHeightPct);

  const soloTx = scene1.textOverlays?.[0];
  assert.ok(soloTx);
  assert.ok(soloTx.widthPct >= 68 && soloTx.widthPct <= 75, `Expected solo widthPct 68..75, got ${soloTx.widthPct}`);

  const shp = scene0.shapes?.[0];
  assert.ok(shp);
  assert.equal(shp.strokeStyle, 'dashed');
  assert.equal(shp.strokeOpacity, 0.75);
  assert.equal(shp.padding, 12);

  for (const sc of project.scenes) {
    assert.equal(sc.subtitle.fontSize, 26);
    assert.equal(sc.subtitle.bold, true);
    assert.equal(sc.subtitle.borderEnabled, true);
    assert.equal(sc.subtitle.borderStyle, 'dashed');
    assert.equal(sc.subtitle.borderOpacity, 0.85);
    assert.equal(sc.subtitle.padding, 20);
    assert.equal(sc.subtitle.yPct, 82);
  }
});
