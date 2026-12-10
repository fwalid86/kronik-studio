import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Camera, Image as ImageIcon, Move } from 'lucide-react';
import type { AspectRatioMode, CameraRig, ComicScene, SceneShapeOverlay } from '../../shared/comicTypes';
import { resolveLayerMediaType, isVideoSrc } from '../../shared/layerMedia';
import { evaluateCameraAtTime, evaluateKeyframesAtTime, evaluateLayerAtTime } from '../../shared/motionEngine';
import {
  computeTransitionFrame,
  evaluateObjectTransitionAtTime,
  resolveSceneTransition,
  type TransitionFrameStyle,
} from '../../shared/sceneTransitions';
import {
  DEFAULT_SUBTITLE_ACTIVE_WORD_COLOR,
  layoutSubtitle,
  getSubtitleDisplayDurationSec,
  resolveVoiceoverStartSec,
  SUBTITLE_TITLE_TAG_COLOR,
  type SubtitleLayout,
} from '../../shared/subtitleLayout';
import { layoutTitleCard, type TitleLayout } from '../../shared/titleLayout';
import { resolveFrameCamera } from '../../shared/cameraFrame';
import {
  isCameraIsolatedFloatingObject,
  resolveLinkedShapeFrame,
} from '../../shared/sceneLayoutSolver';
import { formatCssDropShadow, getShadowScaleUnit } from '../../shared/objectShadow';
import {
  formatCssBorder,
  getBorderScaleUnit,
  getSvgStrokeDasharray,
  normalizeObjectBorderStyle,
  resolveObjectBorder,
} from '../../shared/objectBorder';
import { hasActiveFrameEffect } from '../../shared/frameEffects';
import { isPresentationShapeKind } from '../../shared/presentationShapes';
import { measureTextBrowser } from '../../utils/canvasTextMeasure';
import {
  clampStageZoom,
  computeLayerHalfSizePct,
  snapResizeBounds,
  type StageZoomValue,
} from '../../shared/canvasSnapAndAlign';
import { AtmosphereCanvas } from '../AtmosphereCanvas';
import { FrameEffectCanvas } from './FrameEffectCanvas';
import { PresentationShapeCanvas } from './PresentationShapeCanvas';

/** Ubah warna hex (#rgb / #rrggbb) menjadi rgba dengan opasitas 0..1. */
function withAlpha(color: string | undefined, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const hex = (color || '#000000').trim();
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!match) return hex;
  const raw = match[1];
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export type CanvasGroupMember = {
  type: 'layer' | 'text' | 'shape';
  id: string;
  xPct: number;
  yPct: number;
  widthPct?: number;
  heightPct?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
};

interface StageViewportProps {
  scene: ComicScene;
  previousScene: ComicScene | null;
  previousSceneLocalTimeSec: number;
  aspectRatio: AspectRatioMode;
  localTimeSec: number;
  isPlaying: boolean;
  playbackRate: number;
  globalTimeRef?: React.RefObject<number>;
  sceneStartSec?: number;
  sceneDurationSec?: number;
  selectedLayerId: string | null;
  selectedTextId: string | null;
  selectedShapeId?: string | null;
  selectedGroupId?: string | null;
  multiSelection?: { type: 'layer' | 'text' | 'shape'; id: string }[];
  onToggleCanvasSelection?: (type: 'layer' | 'text' | 'shape', id: string) => void;
  activeTab: 'layers' | 'scene' | 'narration' | 'subtitle' | 'text' | 'audio' | 'shape' | 'group';
  onSelectLayer: (layerId: string) => void;
  onSelectText: (textId: string) => void;
  onSelectShape?: (shapeId: string) => void;
  onSelectSubtitle?: () => void;
  onClearSelection?: () => void;
  onDragLayerPosition: (layerId: string, xPct: number, yPct: number) => void;
  onDragTextPosition: (textId: string, xPct: number, yPct: number) => void;
  onDragShapePosition?: (shapeId: string, xPct: number, yPct: number) => void;
  onResizeShape?: (shapeId: string, patch: Partial<SceneShapeOverlay>) => void;
  onResizeText?: (textId: string, patch: { widthPct: number; xPct?: number }) => void;
  onResizeTextScale?: (textId: string, scale: number) => void;
  onResizeTextScaleRatios?: (
    textId: string,
    scale: number,
    scaleX: number,
    scaleY: number,
    xPct: number,
    yPct: number
  ) => void;
  onResizeSubtitle?: (patch: {
    widthPct: number;
    heightPct: number;
    xPct?: number;
    yPct?: number;
  }) => void;
  onResizeLayerScale?: (layerId: string, scale: number) => void;
  onResizeLayerScaleRatios?: (
    layerId: string,
    scale: number,
    scaleX: number,
    scaleY: number,
    xPct: number,
    yPct: number
  ) => void;
  onDragGroupMembers?: (members: CanvasGroupMember[], dxPct: number, dyPct: number) => void;
  onResizeGroupMembers?: (
    members: CanvasGroupMember[],
    factorX: number,
    factorY: number
  ) => void;
  onDragSubtitlePosition: (xPct: number, yPct: number) => void;
  onDragTitlePosition: (xPct: number, yPct: number) => void;
  stageZoom?: StageZoomValue;
  onChangeStageZoom?: (zoom: StageZoomValue) => void;
  snapEnabled?: boolean;
  panMode?: boolean;
  onMediaAspectsChange?: (aspects: Record<string, number>) => void;
  showGuides?: boolean;
  showSafeZones?: boolean;
  /** Mode fokus subtitle: hanya kotak subtitle & handle-nya yang interaktif di kanvas. */
  subtitleFocus?: boolean;
  /** Mode framing kamera langsung di monitor (drag = pan, scroll = zoom). */
  cameraEditMode?: boolean;
  onUpdateCameraDirect?: (patch: Partial<CameraRig>) => void;
  /** Mode preview ringkas (mis. Buat Cepat): penuh ke tepi bingkai tanpa padding kanvas kosong di luarnya. */
  compactPreview?: boolean;
}

const HANDLE_DIRS: readonly [number, number][] = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

export function StageViewport({
  scene,
  previousScene,
  previousSceneLocalTimeSec,
  aspectRatio,
  localTimeSec: localTimeSecProp,
  isPlaying,
  playbackRate,
  globalTimeRef,
  sceneStartSec = 0,
  sceneDurationSec,
  selectedLayerId,
  selectedTextId,
  selectedShapeId,
  selectedGroupId,
  multiSelection,
  onToggleCanvasSelection,
  activeTab,
  onSelectLayer,
  onSelectText,
  onSelectShape,
  onSelectSubtitle,
  onClearSelection,
  onDragLayerPosition,
  onDragTextPosition,
  onDragShapePosition,
  onResizeShape,
  onResizeText,
  onResizeTextScale,
  onResizeTextScaleRatios,
  onResizeSubtitle,
  onResizeLayerScale,
  onResizeLayerScaleRatios,
  onDragGroupMembers,
  onResizeGroupMembers,
  onDragSubtitlePosition,
  onDragTitlePosition,
  stageZoom = 'fit',
  onChangeStageZoom,
  snapEnabled = true,
  panMode = false,
  onMediaAspectsChange,
  showGuides = false,
  showSafeZones = false,
  subtitleFocus = false,
  cameraEditMode = false,
  onUpdateCameraDirect,
  compactPreview = false,
}: StageViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cameraOverlayRef = useRef<HTMLDivElement | null>(null);
  const frameWrapRef = useRef<HTMLDivElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const zoomAnchorRef = useRef<{
    ratioX: number;
    ratioY: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const layerRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const textRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const shapeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const titleRef = useRef<HTMLDivElement | null>(null);
  const sceneCameraWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasDrawersRef = useRef<Map<string, (localTimeSec: number) => void>>(new Map());
  const registerCanvasDrawer = useCallback(
    (id: string, fn: ((localTimeSec: number) => void) | null) => {
      if (fn) canvasDrawersRef.current.set(id, fn);
      else canvasDrawersRef.current.delete(id);
    },
    []
  );
  const lastUiSyncRef = useRef<number>(0);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;

  const cameraDragRef = useRef<{
    startX: number;
    startY: number;
    basePanX: number;
    basePanY: number;
    zoom: number;
  } | null>(null);
  const cameraEvalNow = evaluateCameraAtTime(scene, localTimeSecProp, sceneDurationSec ?? scene.durationSec);
  const cameraEvalRef = useRef(cameraEvalNow);
  cameraEvalRef.current = cameraEvalNow;
  const onUpdateCameraDirectRef = useRef(onUpdateCameraDirect);
  onUpdateCameraDirectRef.current = onUpdateCameraDirect;

  useEffect(() => {
    if (!cameraEditMode || subtitleFocus) return;
    const handleMove = (e: PointerEvent) => {
      const drag = cameraDragRef.current;
      if (!drag || !onUpdateCameraDirectRef.current) return;
      const rect = containerRef.current?.getBoundingClientRect();
      const w = rect?.width || stageSizeRef.current.width || 1;
      const h = rect?.height || stageSizeRef.current.height || 1;
      const dxPct = ((e.clientX - drag.startX) / w) * 100;
      const dyPct = ((e.clientY - drag.startY) / h) * 100;
      const factor = Math.max(0.5, drag.zoom);
      const nextPanX = Math.max(
        -100,
        Math.min(100, Math.round((drag.basePanX + dxPct / factor) * 2) / 2)
      );
      const nextPanY = Math.max(
        -100,
        Math.min(100, Math.round((drag.basePanY + dyPct / factor) * 2) / 2)
      );
      onUpdateCameraDirectRef.current({ panX: nextPanX, panY: nextPanY });
    };
    const handleUp = () => {
      cameraDragRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [cameraEditMode, subtitleFocus]);

  useEffect(() => {
    const el = cameraOverlayRef.current;
    if (!el || !cameraEditMode || subtitleFocus) return;
    const onWheel = (e: WheelEvent) => {
      if (!onUpdateCameraDirectRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      const cam = cameraEvalRef.current;
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      const nextZoom = Math.max(
        0.5,
        Math.min(2, Math.round((cam.zoom + delta) * 100) / 100)
      );
      onUpdateCameraDirectRef.current({ zoom: nextZoom });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [cameraEditMode, subtitleFocus]);
  // Ukuran bingkai dihitung dari ruang yang tersedia agar kanvas selalu pas
  // (responsif, tanpa perlu menggulir).
  const [frameBox, setFrameBox] = useState({ width: 0, height: 0 });
  // Rasio aspek media asli per layer, agar border seleksi bisa mengikuti ukuran objek.
  const [mediaAspectById, setMediaAspectById] = useState<Record<string, number>>({});
  const mediaAspectByIdRef = useRef(mediaAspectById);
  mediaAspectByIdRef.current = mediaAspectById;
  const onMediaAspectsChangeRef = useRef(onMediaAspectsChange);
  onMediaAspectsChangeRef.current = onMediaAspectsChange;
  useEffect(() => {
    onMediaAspectsChangeRef.current?.(mediaAspectById);
  }, [mediaAspectById]);
  // Preload gambar adegan aktif dan adegan sebelumnya agar resolusi penuh tersedia
  // sebelum render & transisi tidak pernah berkedip gambar kosong.
  useEffect(() => {
    const sources = new Set<string>();
    for (const layer of scene.layers || []) {
      if (layer.imageSrc && !isVideoSrc(layer.imageSrc)) sources.add(layer.imageSrc);
    }
    for (const layer of previousScene?.layers || []) {
      if (layer.imageSrc && !isVideoSrc(layer.imageSrc)) sources.add(layer.imageSrc);
    }
    const images: HTMLImageElement[] = [];
    for (const src of sources) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'sync';
      img.src = src;
      images.push(img);
    }
    return () => {
      images.forEach((img) => {
        img.src = '';
      });
    };
  }, [scene, previousScene]);
  const [dragTarget, setDragTarget] = useState<
    | {
        type: 'layer';
        layerId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'subtitle';
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        clampHalfW?: number;
        clampHalfH?: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'title';
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        clampHalfW?: number;
        clampHalfH?: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'text';
        textId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        clampHalfW?: number;
        clampHalfH?: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'shape';
        shapeId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        groupBase?: CanvasGroupMember[];
      }
    | null
  >(null);
  // Snap: garis bantu dari viewport + objek lain, dihitung sekali saat drag mulai.
  const snapDataRef = useRef<{
    halfW: number;
    halfH: number;
    linesX: number[];
    linesY: number[];
  } | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  });
  // Tarik sudut/tepi objek terpilih untuk mengatur lebar/tinggi/skala.
  const [resizeTarget, setResizeTarget] = useState<
    | {
        type: 'shape';
        id: string;
        baseW: number;
        baseH: number;
        baseX: number;
        baseY: number;
        baseScale: number;
        baseRotation: number;
        startX: number;
        startY: number;
        axis?: 'x' | 'y' | 'both';
        sx?: number;
        sy?: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'text';
        id: string;
        baseW: number;
        baseX: number;
        baseY: number;
        baseHalfW: number;
        baseHalfH: number;
        baseScale: number;
        baseScaleX: number;
        baseRotation: number;
        startX: number;
        startY: number;
        sx?: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'textScale';
        id: string;
        baseScale: number;
        baseScaleX: number;
        baseScaleY: number;
        baseHalfW: number;
        baseHalfH: number;
        baseRotation: number;
        baseX: number;
        baseY: number;
        startX: number;
        startY: number;
        centerX: number;
        centerY: number;
        oppX: number;
        oppY: number;
        baseDist: number;
        axis?: 'x' | 'y' | 'both';
        sx?: number;
        sy?: number;
        groupBase?: CanvasGroupMember[];
      }
    | {
        type: 'subtitle';
        baseW: number;
        baseH: number;
        baseX: number;
        baseY: number;
        startX: number;
        startY: number;
        axis?: 'x' | 'y' | 'both';
        sx?: number;
        sy?: number;
      }
    | {
        type: 'layer';
        id: string;
        startX: number;
        startY: number;
        baseScale: number;
        baseScaleX: number;
        baseScaleY: number;
        baseHalfW: number;
        baseHalfH: number;
        baseRotation: number;
        baseX: number;
        baseY: number;
        axis?: 'x' | 'y' | 'both';
        sx?: number;
        sy?: number;
        centerX: number;
        centerY: number;
        oppX: number;
        oppY: number;
        baseDist: number;
        groupBase?: CanvasGroupMember[];
      }
    | null
  >(null);

  const isPortrait = aspectRatio === '9:16';

  // Smooth playback time: update the stage every animation frame without
  // forcing the whole application to re-render.
  const [displayLocalTime, setDisplayLocalTime] = useState(localTimeSecProp);
  const displayTimeRef = useRef(localTimeSecProp);
  const prevSceneIdRef = useRef(scene.id);
  const effectiveSceneDuration = sceneDurationSec ?? scene.durationSec;
  const previousSceneEffectiveDuration = previousScene
    ? Math.max(0.05, previousSceneLocalTimeSec || previousScene.durationSec || 0.05)
    : 0;
  // Waktu dari props hanya diperbarui setiap ~100 ms (throttle UI). Simpan di ref
  // agar loop animasi tidak di-restart tiap kali props berubah (penyebab patah-patah).
  const localTimePropRef = useRef(localTimeSecProp);
  localTimePropRef.current = localTimeSecProp;
  // Sync only when paused/scrubbing. During playback, do NOT reset from the
  // throttled prop, otherwise the animation snaps every ~100 ms.
  useEffect(() => {
    if (isPlaying) return;
    const global = globalTimeRef?.current ?? localTimeSecProp + sceneStartSec;
    const dur = sceneDurationSec ?? Math.max(0.1, localTimeSecProp || 1);
    const local = Math.max(0, Math.min(dur, global - sceneStartSec));
    displayTimeRef.current = local;
    setDisplayLocalTime(local);
  }, [isPlaying, localTimeSecProp, globalTimeRef, sceneStartSec, sceneDurationSec]);
  useLayoutEffect(() => {
    prevSceneIdRef.current = scene.id;
  }, [scene.id]);
  useLayoutEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let transitionWasAnimating = false;
    let lastUiSync = 0;
    const scDur = sceneDurationSec ?? scene.durationSec;
    const updateLayers = (local: number) => {
      for (const layer of scene.layers) {
        if (!layer.visible) continue;
        const el = layerRefs.current.get(layer.id);
        if (!el) continue;
        const from = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
        const to = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
        if (local < from || (to !== null && local > to)) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = '';
        const tr = evaluateLayerAtTime(layer, scene, local, scDur);
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: local,
          visibleFromSec: layer.visibleFromSec,
          visibleToSec: layer.visibleToSec,
          sceneDurationSec: scDur,
          transitionIn: layer.transitionIn,
          transitionOut: layer.transitionOut,
        });
        const hasBorderFrame =
          resolveObjectBorder(layer, 1).hasFrameEffect || hasActiveFrameEffect(layer.frameEffect);
        const overscan = layer.fitMode === 'cover' && !hasBorderFrame ? 1.3 : 1;
        const posK = layer.fitMode === 'cover' ? 1 : 100 / 78;
        const xPct = tr.xPct + objTr.offsetXPct;
        const yPct = tr.yPct + objTr.offsetYPct;
        const scale = Math.max(0, tr.scale * overscan * objTr.scale);
        const opacity = Math.max(0, Math.min(1, tr.opacity * objTr.opacity));
        el.style.left = '0';
        el.style.top = '0';
        el.style.opacity = `${opacity}`;
        el.style.clipPath = objTr.clipInset
          ? `inset(${objTr.clipInset[0].toFixed(2)}% ${objTr.clipInset[1].toFixed(2)}% ${objTr.clipInset[2].toFixed(2)}% ${objTr.clipInset[3].toFixed(2)}%)`
          : '';
        el.style.transform = `translate3d(${(xPct * posK - 50).toFixed(3)}%, ${(
          yPct * posK -
          50
        ).toFixed(3)}%, 0) rotate(${tr.rotationDeg}deg) scale(${(scale * tr.scaleX).toFixed(
          5
        )}, ${(scale * tr.scaleY).toFixed(5)})`;
      }
    };
    const updateTexts = (local: number) => {
      const ss = stageSizeRef.current;
      if (!(ss.width > 0) || !(ss.height > 0)) return;
      for (const t of scene.textOverlays || []) {
        const el = textRefs.current.get(t.id);
        if (!el) continue;
        const from = typeof t.visibleFromSec === 'number' ? t.visibleFromSec : 0;
        const to = typeof t.visibleToSec === 'number' ? t.visibleToSec : null;
        if (local < from || (to !== null && local > to)) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = '';
        const kf =
          t.keyframes && t.keyframes.length > 0
            ? evaluateKeyframesAtTime(t.keyframes, local)
            : null;
        const effective = kf
          ? ({ ...t, xPct: kf.xPct, yPct: kf.yPct } as any)
          : (t as any);
        const layout = layoutTitleCard(effective, ss, measureTextBrowser);
        if (!layout) continue;
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: local,
          visibleFromSec: t.visibleFromSec,
          visibleToSec: t.visibleToSec,
          sceneDurationSec: scDur,
          transitionIn: t.transitionIn,
          transitionOut: t.transitionOut,
        });
        el.style.left = '0';
        el.style.top = '0';
        const dxPx = (objTr.offsetXPct / 100) * ss.width;
        const dyPx = (objTr.offsetYPct / 100) * ss.height;
        const scale = Math.max(0, (kf?.scale ?? 1) * objTr.scale);
        const scaleXRatio = kf?.scaleX ?? 1;
        const scaleYRatio = kf?.scaleY ?? 1;
        const rotation = kf?.rotationDeg ?? 0;
        const kfOpacity = Math.max(0, Math.min(1, (kf?.opacity ?? 1) * objTr.opacity));
        el.style.clipPath = objTr.clipInset
          ? `inset(${objTr.clipInset[0].toFixed(2)}% ${objTr.clipInset[1].toFixed(2)}% ${objTr.clipInset[2].toFixed(2)}% ${objTr.clipInset[3].toFixed(2)}%)`
          : '';
        el.style.transform = `translate3d(${(layout.boxX + dxPx).toFixed(2)}px, ${(layout.boxY + dyPx).toFixed(2)}px, 0) rotate(${rotation}deg) scale(${(scale * scaleXRatio).toFixed(4)}, ${(scale * scaleYRatio).toFixed(4)})`;
        el.style.opacity = `${kfOpacity}`;
      }
    };
    const updateTitle = (local: number) => {
      const el = titleRef.current;
      if (!el) return;
      const title = scene.titleCard;
      if (!title || !title.enabled) {
        el.style.display = 'none';
        return;
      }
      el.style.display = '';
      const ss = stageSizeRef.current;
      if (!(ss.width > 0) || !(ss.height > 0)) return;
      const kf =
        title.keyframes && title.keyframes.length > 0
          ? evaluateKeyframesAtTime(title.keyframes, local)
          : null;
      const effective = kf ? ({ ...title, xPct: kf.xPct, yPct: kf.yPct } as any) : (title as any);
      const layout = layoutTitleCard(effective, ss, measureTextBrowser);
      if (!layout) return;
      el.style.left = '0';
      el.style.top = '0';
      const scale = Math.max(0, kf?.scale ?? 1);
      const scaleXRatio = kf?.scaleX ?? 1;
      const scaleYRatio = kf?.scaleY ?? 1;
      const rotation = kf?.rotationDeg ?? 0;
      const kfOpacity = kf?.opacity ?? 1;
      el.style.transform = `translate3d(${layout.boxX.toFixed(2)}px, ${layout.boxY.toFixed(2)}px, 0) rotate(${rotation}deg) scale(${(scale * scaleXRatio).toFixed(4)}, ${(scale * scaleYRatio).toFixed(4)})`;
      el.style.opacity = `${kfOpacity}`;
    };
    const updateShapes = (local: number) => {
      const ss = stageSizeRef.current;
      const hasStagePx = ss.width > 0 && ss.height > 0;
      for (const s of scene.shapes || []) {
        const el = shapeRefs.current.get(s.id);
        if (!el) continue;
        const linked = resolveLinkedShapeFrame({
          shape: s,
          scene,
          timeSec: local,
          sceneDurationSec: scDur,
          aspectRatio,
          mediaAspect: s.linkedLayerId ? mediaAspectByIdRef.current[s.linkedLayerId] : undefined,
        });
        if (linked) {
          if (!linked.inRange) {
            el.style.display = 'none';
            continue;
          }
          el.style.display = '';
          el.style.opacity = `${linked.opacity}`;
          el.style.clipPath = linked.clipInset
            ? `inset(${linked.clipInset[0].toFixed(2)}% ${linked.clipInset[1].toFixed(2)}% ${linked.clipInset[2].toFixed(2)}% ${linked.clipInset[3].toFixed(2)}%)`
            : '';
          if (hasStagePx) {
            const txPx = (linked.xPct / 100) * ss.width;
            const tyPx = (linked.yPct / 100) * ss.height;
            el.style.left = '0';
            el.style.top = '0';
            el.style.width = `${linked.baseWidthPct}%`;
            el.style.height = `${linked.baseHeightPct}%`;
            el.style.transform = `translate3d(${txPx.toFixed(2)}px, ${tyPx.toFixed(2)}px, 0) translate3d(-50%, -50%, 0) rotate(${linked.rotationDeg}deg) scale(${linked.scaleX.toFixed(5)}, ${linked.scaleY.toFixed(5)})`;
          } else {
            el.style.left = `${linked.xPct}%`;
            el.style.top = `${linked.yPct}%`;
            el.style.width = `${linked.widthPct}%`;
            el.style.height = `${linked.heightPct}%`;
            el.style.transform = `translate3d(-50%, -50%, 0) rotate(${linked.rotationDeg}deg) scale(${linked.scale})`;
          }
          continue;
        }
        const from = typeof s.visibleFromSec === 'number' ? s.visibleFromSec : 0;
        const to = typeof s.visibleToSec === 'number' ? s.visibleToSec : null;
        if (local < from || (to !== null && local > to)) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = '';
        const kfs = s.keyframes || [];
        const kf =
          kfs.length > 0 ? evaluateKeyframesAtTime(kfs, local) : null;
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: local,
          visibleFromSec: s.visibleFromSec,
          visibleToSec: s.visibleToSec,
          sceneDurationSec: scDur,
          transitionIn: s.transitionIn,
          transitionOut: s.transitionOut,
        });
        const x = (kf?.xPct ?? s.xPct) + objTr.offsetXPct;
        const y = (kf?.yPct ?? s.yPct) + objTr.offsetYPct;
        const scale = Math.max(0, (s.scale ?? 1) * (kf?.scale ?? 1) * objTr.scale);
        const rotation = (s.rotationDeg || 0) + (kf?.rotationDeg ?? 0);
        const opacity = Math.max(0, Math.min(1, (kf?.opacity ?? 1) * objTr.opacity));
        el.style.width = `${s.widthPct}%`;
        el.style.height = `${s.heightPct}%`;
        el.style.opacity = `${opacity}`;
        el.style.clipPath = objTr.clipInset
          ? `inset(${objTr.clipInset[0].toFixed(2)}% ${objTr.clipInset[1].toFixed(2)}% ${objTr.clipInset[2].toFixed(2)}% ${objTr.clipInset[3].toFixed(2)}%)`
          : '';
        if (hasStagePx) {
          const txPx = (x / 100) * ss.width;
          const tyPx = (y / 100) * ss.height;
          el.style.left = '0';
          el.style.top = '0';
          el.style.transform = `translate3d(${txPx.toFixed(2)}px, ${tyPx.toFixed(2)}px, 0) translate3d(-50%, -50%, 0) rotate(${rotation}deg) scale(${scale.toFixed(5)})`;
        } else {
          el.style.left = `${x}%`;
          el.style.top = `${y}%`;
          el.style.transform = `translate3d(-50%, -50%, 0) rotate(${rotation}deg) scale(${scale})`;
        }
      }
    };
    const updateCamera = (local: number) => {
      const el = sceneCameraWrapRef.current;
      if (!el) return;
      const ss = stageSizeRef.current;
      const frameWidth = ss.width > 0 ? ss.width : isPortrait ? 9 : 16;
      const frameHeight = ss.height > 0 ? ss.height : isPortrait ? 16 : 9;
      const cam = resolveFrameCamera(evaluateCameraAtTime(scene, local, scDur), frameWidth, frameHeight);
      el.style.transform = `scale(${cam.zoom}) rotate(${cam.tilt}deg) translate3d(${cam.panX}%, ${cam.panY}%, 0)`;
    };
    const transCfg = resolveSceneTransition(scene.transition);
    const transDur = previousScene
      ? Math.min(
          transCfg.durationSec,
          Math.max(0.05, scDur),
          previousSceneEffectiveDuration
        )
      : 0;
    const tick = (now: number) => {
      const global = globalTimeRef?.current ?? localTimePropRef.current + sceneStartSec;
      const dur = sceneDurationSec ?? Math.max(0.1, localTimePropRef.current || 1);
      const local = Math.max(0, Math.min(dur, global - sceneStartSec));
      displayTimeRef.current = local;
      updateCamera(local);
      updateLayers(local);
      updateTexts(local);
      updateShapes(local);
      updateTitle(local);
      canvasDrawersRef.current.forEach((drawFn) => drawFn(local));

      // Transisi harus ikut beranimasi tiap frame. State waktu normalnya hanya
      // diperbarui saat pause, jadi selama jendela transisi kita dorong state
      // agar React menghitung ulang frame transisi dengan mulus.
      const inTransitionWindow =
        Boolean(previousScene) && transCfg.mode !== 'none' && transDur > 0 && local < transDur;
      if (inTransitionWindow) {
        transitionWasAnimating = true;
        setDisplayLocalTime(local);
        lastUiSync = now;
      } else if (transitionWasAnimating) {
        transitionWasAnimating = false;
        setDisplayLocalTime(local);
        lastUiSync = now;
      } else if (
        now - lastUiSync >=
        (scene.subtitle?.enabled || (scene.audio?.wordTimings?.length ?? 0) > 0 ? 25 : 100)
      ) {
        // Subtitle/cue dirender oleh React dan mengikuti waktu lokal, jadi
        // state waktu tetap disinkronkan berkala saat play (tanpa memengaruhi
        // animasi layer yang sudah digerakkan langsung oleh rAF).
        lastUiSync = now;
        setDisplayLocalTime(local);
      }

      raf = requestAnimationFrame(tick);
    };
    // Apply first frame synchronously to avoid an initial jump or 1-frame flash.
    const initialGlobal = globalTimeRef?.current ?? localTimePropRef.current + sceneStartSec;
    const initialDur = sceneDurationSec ?? Math.max(0.1, localTimePropRef.current || 1);
    const initialLocal = Math.max(0, Math.min(initialDur, initialGlobal - sceneStartSec));
    displayTimeRef.current = initialLocal;
    setDisplayLocalTime(initialLocal);
    updateCamera(initialLocal);
    updateLayers(initialLocal);
    updateTexts(initialLocal);
    updateShapes(initialLocal);
    updateTitle(initialLocal);
    canvasDrawersRef.current.forEach((drawFn) => drawFn(initialLocal));
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    isPlaying,
    globalTimeRef,
    sceneStartSec,
    sceneDurationSec,
    scene,
    previousScene,
    previousSceneEffectiveDuration,
    isPortrait,
  ]);
  const localTimeSec =
    prevSceneIdRef.current !== scene.id
      ? Math.max(
          0,
          Math.min(
            effectiveSceneDuration,
            (globalTimeRef?.current ?? localTimeSecProp + sceneStartSec) - sceneStartSec
          )
        )
      : displayLocalTime;

  // Video layer mengikuti kecepatan putar editor.
  useEffect(() => {
    const rate = Math.max(0.25, Math.min(4, playbackRate || 1));
    frameWrapRef.current?.querySelectorAll('video').forEach((video) => {
      video.playbackRate = rate;
    });
  }, [playbackRate, scene]);

  useLayoutEffect(() => {
    if (compactPreview) {
      setFrameBox({ width: 0, height: 0 });
      return;
    }
    const el = frameWrapRef.current;
    if (!el) return;
    const ratio = isPortrait ? 9 / 16 : 16 / 9;
    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      const pad = window.innerWidth >= 640 ? 48 : 32;
      if (!desktopQuery.matches) {
        if (stageZoom === 'fit') {
          setFrameBox({ width: 0, height: 0 });
          return;
        }
        const availWidth = Math.max(160, el.clientWidth - pad);
        const maxMobileH = isPortrait ? 520 : 360;
        const fitWidth = Math.floor(Math.min(availWidth, maxMobileH * ratio));
        const width = Math.max(120, Math.floor(fitWidth * stageZoom));
        setFrameBox({ width, height: Math.floor(width / ratio) });
        return;
      }
      const availWidth = Math.max(0, el.clientWidth - pad);
      const availHeight = Math.max(0, el.clientHeight - pad);
      if (availWidth <= 0 || availHeight <= 0) {
        setFrameBox({ width: 0, height: 0 });
        return;
      }
      const fitWidth = Math.floor(Math.min(availWidth, availHeight * ratio));
      const scaleFactor = stageZoom === 'fit' ? 1 : stageZoom;
      const width = Math.max(120, Math.floor(fitWidth * scaleFactor));
      setFrameBox({ width, height: Math.floor(width / ratio) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    desktopQuery.addEventListener('change', update);
    return () => {
      observer.disconnect();
      desktopQuery.removeEventListener('change', update);
    };
  }, [isPortrait, stageZoom, compactPreview]);

  // Pertahankan posisi titik kursor saat zoom dengan Ctrl/Cmd + Scroll, dan reset saat Fit.
  useLayoutEffect(() => {
    const vp = scrollViewportRef.current;
    const stageEl = containerRef.current;
    if (!vp || !stageEl) return;
    const anchor = zoomAnchorRef.current;
    if (anchor) {
      zoomAnchorRef.current = null;
      const vpRect = vp.getBoundingClientRect();
      const stageRect = stageEl.getBoundingClientRect();
      const targetStageX = anchor.ratioX * stageRect.width;
      const targetStageY = anchor.ratioY * stageRect.height;
      const stageLeftInContent = stageRect.left - vpRect.left + vp.scrollLeft;
      const stageTopInContent = stageRect.top - vpRect.top + vp.scrollTop;
      const nextScrollLeft = stageLeftInContent + targetStageX - (anchor.clientX - vpRect.left);
      const nextScrollTop = stageTopInContent + targetStageY - (anchor.clientY - vpRect.top);
      vp.scrollLeft = Math.max(0, nextScrollLeft);
      vp.scrollTop = Math.max(0, nextScrollTop);
      return;
    }
    if (stageZoom === 'fit') {
      vp.scrollLeft = 0;
      vp.scrollTop = 0;
    }
  }, [frameBox.width, frameBox.height, stageZoom]);

  // Ctrl/Cmd + Scroll (dan pinch trackpad) untuk zoom in/out langsung di area kanvas.
  const stageZoomRef = useRef(stageZoom);
  stageZoomRef.current = stageZoom;
  const onChangeStageZoomRef = useRef(onChangeStageZoom);
  onChangeStageZoomRef.current = onChangeStageZoom;
  useEffect(() => {
    const vp = scrollViewportRef.current;
    if (!vp || compactPreview) return;
    const onWheel = (e: WheelEvent) => {
      if (cameraEditMode) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const setter = onChangeStageZoomRef.current;
      if (!setter) return;
      e.preventDefault();
      e.stopPropagation();
      const stageEl = containerRef.current;
      if (stageEl) {
        const rect = stageEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          zoomAnchorRef.current = {
            ratioX: (e.clientX - rect.left) / rect.width,
            ratioY: (e.clientY - rect.top) / rect.height,
            clientX: e.clientX,
            clientY: e.clientY,
          };
        }
      }
      const cur = stageZoomRef.current === 'fit' ? 1 : stageZoomRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      setter(clampStageZoom(cur * factor));
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [cameraEditMode, compactPreview]);

  // Geser (pan) kanvas yang di-zoom dengan tombol tengah mouse atau mode Pan aktif.
  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e: PointerEvent) => {
      const pan = panDragRef.current;
      const vp = scrollViewportRef.current;
      if (!pan || !vp) return;
      vp.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
      vp.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
    };
    const onEnd = () => {
      panDragRef.current = null;
      setIsPanning(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [isPanning]);

  // Measure the stage in CSS pixels so the subtitle can use the same
  // proportional layout as the video renderer.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const transition = resolveSceneTransition(scene.transition);
  const effectiveTransitionDuration = previousScene
    ? Math.min(
        transition.durationSec,
        Math.max(0.05, effectiveSceneDuration),
        previousSceneEffectiveDuration
      )
    : 0;
  const transitionActive = Boolean(
    previousScene &&
      transition.mode !== 'none' &&
      effectiveTransitionDuration > 0 &&
      localTimeSec < effectiveTransitionDuration &&
      // Saat editor diam di awal adegan, tampilkan adegan aktif (bukan adegan
      // sebelumnya) agar pengeditan tidak membingungkan. Transisi tetap tampil
      // saat diputar atau saat playhead digeser ke dalam jendela transisi.
      (isPlaying || localTimeSec > 0.001)
  );
  const transitionProgress = transitionActive
    ? Math.max(0, Math.min(1, localTimeSec / effectiveTransitionDuration))
    : 1;
  const transitionFrame = computeTransitionFrame(transition.mode, transitionProgress);

  const colorGradingFilter = (sc: ComicScene) => {
    const cg = sc.colorGrading ?? {
      brightness: 1,
      contrast: 1,
      saturation: 1,
      temperature: 0,
      tint: 0,
    };
    return `brightness(${cg.brightness}) contrast(${cg.contrast}) saturate(${cg.saturation}) hue-rotate(${(
      -cg.temperature * 12 + cg.tint * 8
    ).toFixed(1)}deg)`;
  };

  const shadowScaleUnit = getShadowScaleUnit(
    stageSize.width > 0 ? stageSize.width : isPortrait ? 360 : 640,
    stageSize.height > 0 ? stageSize.height : isPortrait ? 640 : 360
  );
  const borderScaleUnit = getBorderScaleUnit(
    stageSize.width > 0 ? stageSize.width : isPortrait ? 360 : 640,
    stageSize.height > 0 ? stageSize.height : isPortrait ? 640 : 360
  );

  const cameraTransform = (sc: ComicScene, timeSec = localTimeSec) => {
    const frameWidth = stageSize.width > 0 ? stageSize.width : isPortrait ? 9 : 16;
    const frameHeight = stageSize.height > 0 ? stageSize.height : isPortrait ? 16 : 9;
    const dur = sc.id === scene.id ? effectiveSceneDuration : sc.durationSec;
    const cam = resolveFrameCamera(evaluateCameraAtTime(sc, timeSec, dur), frameWidth, frameHeight);
    return `scale(${cam.zoom}) rotate(${cam.tilt}deg) translate3d(${cam.panX}%, ${cam.panY}%, 0)`;
  };

  const transitionWrapStyle = (
    frame: TransitionFrameStyle,
    irisRadiusRatio?: number
  ): CSSProperties => ({
    opacity: frame.opacity,
    transform: `translate3d(${frame.translateX * 100}%, ${frame.translateY * 100}%, 0) scale(${frame.scale})`,
    clipPath:
      typeof irisRadiusRatio === 'number'
        ? `circle(${(Math.max(0, Math.min(1, irisRadiusRatio)) * 78).toFixed(2)}% at 50% 50%)`
        : undefined,
  });

  // Jarak snap dalam piksel layar; dikonversi ke persen panggung per sumbu.
  const SNAP_THRESHOLD_PX = 7;

  /** Setengah ukuran (dalam persen panggung) sebuah layer, mengikuti fitMode & skala. */
  const layerHalfSizePct = (
    layer: ComicScene['layers'][number],
    scale: number,
    ratioX = 1,
    ratioY = 1
  ) =>
    computeLayerHalfSizePct({
      fitMode: layer.fitMode,
      boxAspect: isPortrait ? 9 / 16 : 16 / 9,
      mediaAspect: mediaAspectById[layer.id],
      scale,
      scaleX: ratioX,
      scaleY: ratioY,
    });

  /**
   * Garis snap: tengah & sepertiga viewport, zona aman (jika aktif), ditambah
   * pusat/tepi semua objek lain yang sedang tampil di adegan.
   */
  const collectSnapLines = (
    excludeType: 'layer' | 'text' | 'shape' | 'subtitle' | 'title',
    excludeId?: string,
    excludeGroupId?: string | null
  ) => {
    const third = 100 / 3;
    const linesX = [0, third, 50, 100 - third, 100];
    const linesY = [0, third, 50, 100 - third, 100];
    if (showSafeZones) {
      if (isPortrait) {
        linesX.push(6, 86);
        linesY.push(12, 82);
      } else {
        linesX.push(5, 95);
        linesY.push(6, 92);
      }
    }
    const pushBox = (cx: number, cy: number, halfW: number, halfH: number) => {
      linesX.push(cx, cx - halfW, cx + halfW);
      linesY.push(cy, cy - halfH, cy + halfH);
    };
    if (stageSize.width <= 0 || stageSize.height <= 0) return { linesX, linesY };

    const dur = sceneDurationSec ?? scene.durationSec;
    for (const layer of scene.layers) {
      if (!layer.visible) continue;
      if (excludeType === 'layer' && layer.id === excludeId) continue;
      if (excludeGroupId && layer.groupId === excludeGroupId) continue;
      const from = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
      const to = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
      if (localTimeSec < from || (to !== null && localTimeSec > to)) continue;
      const tr = evaluateLayerAtTime(layer, scene, localTimeSec, dur);
      const hasBorderFrame = resolveObjectBorder(layer, 1).hasFrameEffect;
      const overscan = layer.fitMode === 'cover' && !hasBorderFrame ? 1.3 : 1;
      const { halfW, halfH } = layerHalfSizePct(layer, tr.scale * overscan, tr.scaleX, tr.scaleY);
      pushBox(tr.xPct, tr.yPct, halfW, halfH);
    }

    for (const shape of scene.shapes || []) {
      if (excludeType === 'shape' && shape.id === excludeId) continue;
      if (excludeGroupId && shape.groupId === excludeGroupId) continue;
      const linked = resolveLinkedShapeFrame({
        shape,
        scene,
        timeSec: localTimeSec,
        sceneDurationSec: dur,
        aspectRatio,
        mediaAspect: shape.linkedLayerId ? mediaAspectById[shape.linkedLayerId] : undefined,
      });
      if (linked) {
        if (!linked.inRange) continue;
        pushBox(linked.xPct, linked.yPct, (linked.widthPct * linked.scale) / 2, (linked.heightPct * linked.scale) / 2);
        continue;
      }
      const from = typeof shape.visibleFromSec === 'number' ? shape.visibleFromSec : 0;
      const to = typeof shape.visibleToSec === 'number' ? shape.visibleToSec : null;
      if (localTimeSec < from || (to !== null && localTimeSec > to)) continue;
      const shapeKfs = shape.keyframes || [];
      const shapeKf =
        shapeKfs.length > 0 ? evaluateKeyframesAtTime(shapeKfs, localTimeSec) : null;
      const shapeX = shapeKf?.xPct ?? shape.xPct;
      const shapeY = shapeKf?.yPct ?? shape.yPct;
      const shapeScale = (shape.scale ?? 1) * (shapeKf?.scale ?? 1);
      pushBox(shapeX, shapeY, (shape.widthPct * shapeScale) / 2, (shape.heightPct * shapeScale) / 2);
    }

    for (const t of scene.textOverlays || []) {
      if (excludeType === 'text' && t.id === excludeId) continue;
      if (excludeGroupId && t.groupId === excludeGroupId) continue;
      const from = typeof t.visibleFromSec === 'number' ? t.visibleFromSec : 0;
      const to = typeof t.visibleToSec === 'number' ? t.visibleToSec : null;
      if (localTimeSec < from || (to !== null && localTimeSec > to)) continue;
      const kf =
        t.keyframes && t.keyframes.length > 0
          ? evaluateKeyframesAtTime(t.keyframes, localTimeSec)
          : null;
      const effective = kf ? ({ ...t, xPct: kf.xPct, yPct: kf.yPct } as typeof t) : t;
      const layout = layoutTitleCard(effective, stageSize, measureTextBrowser);
      if (!layout) continue;
      const sc = Math.max(0, kf?.scale ?? 1);
      const sx = kf?.scaleX ?? 1;
      const sy = kf?.scaleY ?? 1;
      pushBox(
        ((layout.boxX + layout.boxWidth / 2) / stageSize.width) * 100,
        ((layout.boxY + layout.boxHeight / 2) / stageSize.height) * 100,
        ((layout.boxWidth * sc * sx) / 2 / stageSize.width) * 100,
        ((layout.boxHeight * sc * sy) / 2 / stageSize.height) * 100
      );
    }

    if (excludeType !== 'title' && scene.titleCard?.enabled) {
      const tc = scene.titleCard;
      const kf =
        tc.keyframes && tc.keyframes.length > 0
          ? evaluateKeyframesAtTime(tc.keyframes, localTimeSec)
          : null;
      const effective = kf ? ({ ...tc, xPct: kf.xPct, yPct: kf.yPct } as typeof tc) : tc;
      const layout = layoutTitleCard(effective, stageSize, measureTextBrowser);
      if (layout) {
        pushBox(
          ((layout.boxX + layout.boxWidth / 2) / stageSize.width) * 100,
          ((layout.boxY + layout.boxHeight / 2) / stageSize.height) * 100,
          (layout.boxWidth / 2 / stageSize.width) * 100,
          (layout.boxHeight / 2 / stageSize.height) * 100
        );
      }
    }

    if (excludeType !== 'subtitle') {
      const layout = layoutSubtitle(
        scene.subtitle,
        stageSize,
        measureTextBrowser,
        localTimeSec,
        getSubtitleDisplayDurationSec(scene.durationSec, scene.audio?.durationSec),
        scene.narrationText,
        scene.audio?.wordTimings,
        resolveVoiceoverStartSec(scene)
      );
      if (layout) {
        pushBox(
          ((layout.boxX + layout.boxWidth / 2) / stageSize.width) * 100,
          ((layout.boxY + layout.boxHeight / 2) / stageSize.height) * 100,
          (layout.boxWidth / 2 / stageSize.width) * 100,
          (layout.boxHeight / 2 / stageSize.height) * 100
        );
      }
    }

    return { linesX, linesY };
  };

  const beginSnap = (
    type: 'layer' | 'text' | 'shape' | 'subtitle' | 'title',
    excludeId: string | undefined,
    halfW: number,
    halfH: number,
    excludeGroupId?: string | null
  ) => {
    if (stageSize.width <= 0 || stageSize.height <= 0) {
      snapDataRef.current = null;
      return;
    }
    const { linesX, linesY } = collectSnapLines(type, excludeId, excludeGroupId);
    snapDataRef.current = { halfW, halfH, linesX, linesY };
    setSnapGuides({ x: null, y: null });
  };

  /** Cari garis terdekat untuk pusat/tepi objek yang sedang digeser. */
  const snapAxis = (
    value: number,
    half: number,
    lines: number[],
    thresholdPct: number
  ): { value: number; guide: number | null } => {
    let bestValue = value;
    let bestGuide: number | null = null;
    let bestDist = thresholdPct + 1e-9;
    for (const line of lines) {
      for (const candidate of [line, line + half, line - half]) {
        const dist = Math.abs(candidate - value);
        if (dist <= bestDist) {
          bestDist = dist;
          bestValue = candidate;
          bestGuide = line;
        }
      }
    }
    return { value: bestValue, guide: bestGuide };
  };

  /** Snapshot posisi/ukuran semua anggota grup untuk drag/resize bersama. */
  const collectGroupMembers = (groupId: string): CanvasGroupMember[] => {
    const members: CanvasGroupMember[] = [];
    const dur = sceneDurationSec ?? scene.durationSec;
    for (const layer of scene.layers) {
      if (layer.groupId !== groupId || !layer.visible) continue;
      const tr = evaluateLayerAtTime(layer, scene, localTimeSec, dur);
      members.push({
        type: 'layer',
        id: layer.id,
        xPct: tr.xPct,
        yPct: tr.yPct,
        scale: tr.scale,
        scaleX: tr.scaleX,
        scaleY: tr.scaleY,
      });
    }
    for (const t of scene.textOverlays || []) {
      if (t.groupId !== groupId) continue;
      const kf =
        t.keyframes && t.keyframes.length > 0
          ? evaluateKeyframesAtTime(t.keyframes, localTimeSec)
          : null;
      members.push({
        type: 'text',
        id: t.id,
        xPct: kf?.xPct ?? t.xPct,
        yPct: kf?.yPct ?? t.yPct,
        widthPct: t.widthPct ?? 86,
        scale: kf?.scale ?? 1,
        scaleX: kf?.scaleX ?? 1,
        scaleY: kf?.scaleY ?? 1,
      });
    }
    for (const s of scene.shapes || []) {
      if (s.groupId !== groupId) continue;
      const shapeKfs = s.keyframes || [];
      const shapeKf =
        shapeKfs.length > 0 ? evaluateKeyframesAtTime(shapeKfs, localTimeSec) : null;
      members.push({
        type: 'shape',
        id: s.id,
        xPct: shapeKf?.xPct ?? s.xPct,
        yPct: shapeKf?.yPct ?? s.yPct,
        widthPct: s.widthPct,
        heightPct: s.heightPct,
        scale: (s.scale ?? 1) * (shapeKf?.scale ?? 1),
      });
    }
    return members;
  };

  const isMultiSelected = (type: 'layer' | 'text' | 'shape', id: string) =>
    !!multiSelection?.some((m) => m.type === type && m.id === id);
  const multiActive = !!multiSelection && multiSelection.length > 0;

  /**
   * Render kotak seleksi & pegangan 8 titik di luar overflow-hidden agar
   * tidak pernah terpotong di tepi kanvas dan selalu mengikuti rotasi/skala objek.
   */
  const renderUnclippedBoxHandles = (params: {
    keyPrefix: string;
    cxPct: number;
    cyPct: number;
    halfW: number;
    halfH: number;
    rotationDeg: number;
    color: 'indigo' | 'cyan';
    widthOnly?: boolean;
    showRing?: boolean;
    titleForAxis: (axis: 'x' | 'y' | 'both') => string;
    colorForAxis?: (axis: 'x' | 'y' | 'both') => 'indigo' | 'cyan';
    onStart: (
      e: React.PointerEvent<HTMLSpanElement>,
      axis: 'x' | 'y' | 'both',
      sx: number,
      sy: number
    ) => void;
  }) => {
    const {
      keyPrefix,
      cxPct,
      cyPct,
      halfW,
      halfH,
      rotationDeg,
      color,
      widthOnly,
      showRing = false,
      titleForAxis,
      colorForAxis,
      onStart,
    } = params;
    const W = stageSize.width > 0 ? stageSize.width : 1;
    const H = stageSize.height > 0 ? stageSize.height : 1;
    const rad = (rotationDeg * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const edgePoint = (dxPct: number, dyPct: number) => {
      const dx = (dxPct / 100) * W;
      const dy = (dyPct / 100) * H;
      return {
        x: cxPct + ((dx * cosR - dy * sinR) / W) * 100,
        y: cyPct + ((dx * sinR + dy * cosR) / H) * 100,
      };
    };
    const cursorFor = (dxPct: number, dyPct: number) => {
      const dx = (dxPct / 100) * W;
      const dy = (dyPct / 100) * H;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI + rotationDeg;
      const deg = ((angle % 180) + 180) % 180;
      if (deg < 22.5 || deg >= 157.5) return 'cursor-ew-resize';
      if (deg < 67.5) return 'cursor-nwse-resize';
      if (deg < 112.5) return 'cursor-ns-resize';
      return 'cursor-nesw-resize';
    };

    const corners = HANDLE_DIRS.filter(([dx, dy]) => {
      const axis: 'x' | 'y' | 'both' = dx === 0 ? 'y' : dy === 0 ? 'x' : 'both';
      return !(widthOnly && axis === 'y');
    }).map(([dx, dy]) => {
      const offX = dx * halfW;
      const offY = dy * halfH;
      const p = edgePoint(offX, offY);
      const axis: 'x' | 'y' | 'both' = dx === 0 ? 'y' : dy === 0 ? 'x' : 'both';
      return {
        x: p.x,
        y: p.y,
        cursor: cursorFor(offX, offY),
        axis,
        sx: dx,
        sy: dy,
      };
    });

    const boxWpx = Math.max(4, (halfW * 2 / 100) * W);
    const boxHpx = Math.max(4, (halfH * 2 / 100) * H);

    return (
      <div key={keyPrefix} className="pointer-events-none absolute inset-0 z-30">
        {showRing && (
          <div
            aria-hidden="true"
            className={`absolute border-2 ${
              color === 'cyan' ? 'border-cyan-400/90' : 'border-indigo-400/95'
            }`}
            style={{
              left: `${cxPct}%`,
              top: `${cyPct}%`,
              width: `${boxWpx}px`,
              height: `${boxHpx}px`,
              transform: `translate(-50%, -50%) rotate(${rotationDeg}deg)`,
            }}
          />
        )}
        {corners.map((corner, cornerIdx) => {
          const handleColor = colorForAxis ? colorForAxis(corner.axis) : color;
          return (
            <span
              key={`${keyPrefix}-h-${cornerIdx}`}
              role="presentation"
              title={titleForAxis(corner.axis)}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                try {
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                } catch {
                  /* pointer sintetis / sudah dilepas */
                }
                onStart(e, corner.axis, corner.sx, corner.sy);
              }}
              className={`pointer-events-auto absolute z-30 h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-slate-950 shadow-md ${corner.cursor} ${
                handleColor === 'cyan' ? 'bg-cyan-300' : 'bg-indigo-300'
              }`}
              style={{ left: `${corner.x}%`, top: `${corner.y}%` }}
            />
          );
        })}
      </div>
    );
  };

  const handlePointerMoveImpl = (clientX: number, clientY: number, altKey: boolean, shiftKey: boolean) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const round1 = (v: number) => Math.round(v * 10) / 10;
    const clamp = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, round1(v)));
    const clampRatio = (v: number) =>
      Math.max(0, Math.min(10, Math.round(v * 100) / 100));

    const rotateLocalPctToStage = (
      localPctX: number,
      localPctY: number,
      rotDeg: number
    ) => {
      if (Math.abs(rotDeg) < 0.01) {
        return { x: localPctX, y: localPctY };
      }
      const rad = (rotDeg * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const lxPx = (localPctX / 100) * rect.width;
      const lyPx = (localPctY / 100) * rect.height;
      return {
        x: ((lxPx * cosR - lyPx * sinR) / rect.width) * 100,
        y: ((lxPx * sinR + lyPx * cosR) / rect.height) * 100,
      };
    };

    const screenDeltaToLocalPct = (
      dPxX: number,
      dPxY: number,
      rotDeg: number
    ) => {
      if (Math.abs(rotDeg) < 0.01) {
        return {
          dxPct: (dPxX / rect.width) * 100,
          dyPct: (dPxY / rect.height) * 100,
        };
      }
      const rad = (rotDeg * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const lxPx = dPxX * cosR + dPxY * sinR;
      const lyPx = -dPxX * sinR + dPxY * cosR;
      return {
        dxPct: (lxPx / rect.width) * 100,
        dyPct: (lyPx / rect.height) * 100,
      };
    };

    const projectScaleFactor = (
      anchorX: number,
      anchorY: number,
      startX: number,
      startY: number,
      curX: number,
      curY: number,
      fallbackDist: number
    ) => {
      const v0x = startX - anchorX;
      const v0y = startY - anchorY;
      const vx = curX - anchorX;
      const vy = curY - anchorY;
      const dot0 = v0x * v0x + v0y * v0y;
      const raw =
        dot0 > 16
          ? (vx * v0x + vy * v0y) / dot0
          : Math.hypot(vx, vy) / Math.max(8, fallbackDist);
      return Math.max(0, Math.min(10, raw));
    };

    if (resizeTarget) {
      const snap = snapDataRef.current;
      const canSnap = Boolean(snap && snapEnabled);
      const thresholdX = (SNAP_THRESHOLD_PX / rect.width) * 100;
      const thresholdY = (SNAP_THRESHOLD_PX / rect.height) * 100;
      const stageAspect = rect.width / Math.max(1, rect.height);
      let resizeGuideX: number | null = null;
      let resizeGuideY: number | null = null;

      if (resizeTarget.type === 'layer') {
        const axis = resizeTarget.axis ?? 'both';
        const sx = resizeTarget.sx ?? 1;
        const sy = resizeTarget.sy ?? 1;
        const isCoverLayer =
          scene.layers.find((l) => l.id === resizeTarget.id)?.fitMode === 'cover';
        const centerAnchored = altKey || isCoverLayer;

        if (axis === 'both') {
          const factor = centerAnchored
            ? projectScaleFactor(
                resizeTarget.centerX,
                resizeTarget.centerY,
                resizeTarget.startX,
                resizeTarget.startY,
                clientX,
                clientY,
                resizeTarget.baseDist
              )
            : projectScaleFactor(
                resizeTarget.oppX,
                resizeTarget.oppY,
                resizeTarget.startX,
                resizeTarget.startY,
                clientX,
                clientY,
                resizeTarget.baseDist * 2
              );
          if (
            resizeTarget.groupBase &&
            resizeTarget.groupBase.length > 0 &&
            resizeTarget.baseScale > 0
          ) {
            onResizeGroupMembers?.(resizeTarget.groupBase, factor, factor);
          } else {
            let nextScale = clampRatio(resizeTarget.baseScale * factor);
            let appliedFactor = resizeTarget.baseScale > 0 ? nextScale / resizeTarget.baseScale : 1;
            if (canSnap && snap && resizeTarget.baseScale > 0) {
              const unitHalfW = resizeTarget.baseHalfW / resizeTarget.baseScale;
              const unitHalfH = resizeTarget.baseHalfH / resizeTarget.baseScale;
              const snapped = snapResizeBounds({
                baseX: resizeTarget.baseX,
                baseY: resizeTarget.baseY,
                baseHalfW: resizeTarget.baseHalfW,
                baseHalfH: resizeTarget.baseHalfH,
                rawHalfW: resizeTarget.baseHalfW * appliedFactor,
                rawHalfH: resizeTarget.baseHalfH * appliedFactor,
                minHalfW: 0.25,
                minHalfH: 0.25,
                maxHalfW: unitHalfW * 10,
                maxHalfH: unitHalfH * 10,
                sx,
                sy,
                centerAnchored,
                lockAspect: true,
                linesX: snap.linesX,
                linesY: snap.linesY,
                thresholdX,
                thresholdY,
                rotationDeg: resizeTarget.baseRotation,
                stageAspect,
              });
              if (snapped.guideX !== null || snapped.guideY !== null) {
                const snapFactor =
                  resizeTarget.baseHalfW > 0 ? snapped.halfW / resizeTarget.baseHalfW : appliedFactor;
                nextScale = Math.max(0, Math.min(10, Math.round(resizeTarget.baseScale * snapFactor * 1000) / 1000));
                appliedFactor = nextScale / resizeTarget.baseScale;
                resizeGuideX = snapped.guideX;
                resizeGuideY = snapped.guideY;
              }
            }
            const shift = centerAnchored
              ? { x: 0, y: 0 }
              : rotateLocalPctToStage(
                  resizeTarget.baseHalfW * (appliedFactor - 1) * sx,
                  resizeTarget.baseHalfH * (appliedFactor - 1) * sy,
                  resizeTarget.baseRotation
                );
            onResizeLayerScaleRatios?.(
              resizeTarget.id,
              nextScale,
              resizeTarget.baseScaleX,
              resizeTarget.baseScaleY,
              round1(resizeTarget.baseX + shift.x),
              round1(resizeTarget.baseY + shift.y)
            );
          }
        } else {
          const { dxPct: localDx, dyPct: localDy } = screenDeltaToLocalPct(
            clientX - resizeTarget.startX,
            clientY - resizeTarget.startY,
            resizeTarget.baseRotation
          );
          const halfDelta =
            axis === 'x'
              ? centerAnchored
                ? sx * localDx
                : (sx * localDx) / 2
              : centerAnchored
                ? sy * localDy
                : (sy * localDy) / 2;
          const baseHalf = axis === 'x' ? resizeTarget.baseHalfW : resizeTarget.baseHalfH;
          if (baseHalf > 0) {
            const factor = Math.max(0, Math.min(10, (baseHalf + halfDelta) / baseHalf));
            if (
              resizeTarget.groupBase &&
              resizeTarget.groupBase.length > 0 &&
              resizeTarget.baseScale > 0
            ) {
              onResizeGroupMembers?.(
                resizeTarget.groupBase,
                axis === 'y' ? 1 : factor,
                axis === 'x' ? 1 : factor
              );
            } else {
              let nextRx =
                axis === 'x'
                  ? clampRatio(resizeTarget.baseScaleX * factor)
                  : resizeTarget.baseScaleX;
              let nextRy =
                axis === 'y'
                  ? clampRatio(resizeTarget.baseScaleY * factor)
                  : resizeTarget.baseScaleY;
              if (canSnap && snap) {
                const rawHalfW =
                  axis === 'x' && resizeTarget.baseScaleX > 0
                    ? resizeTarget.baseHalfW * (nextRx / resizeTarget.baseScaleX)
                    : resizeTarget.baseHalfW;
                const rawHalfH =
                  axis === 'y' && resizeTarget.baseScaleY > 0
                    ? resizeTarget.baseHalfH * (nextRy / resizeTarget.baseScaleY)
                    : resizeTarget.baseHalfH;
                const snapped = snapResizeBounds({
                  baseX: resizeTarget.baseX,
                  baseY: resizeTarget.baseY,
                  baseHalfW: resizeTarget.baseHalfW,
                  baseHalfH: resizeTarget.baseHalfH,
                  rawHalfW,
                  rawHalfH,
                  minHalfW: 0.25,
                  minHalfH: 0.25,
                  maxHalfW: axis === 'x' && resizeTarget.baseScaleX > 0 ? (resizeTarget.baseHalfW / resizeTarget.baseScaleX) * 10 : resizeTarget.baseHalfW,
                  maxHalfH: axis === 'y' && resizeTarget.baseScaleY > 0 ? (resizeTarget.baseHalfH / resizeTarget.baseScaleY) * 10 : resizeTarget.baseHalfH,
                  sx: axis === 'x' ? sx : 0,
                  sy: axis === 'y' ? sy : 0,
                  centerAnchored,
                  lockAspect: false,
                  linesX: snap.linesX,
                  linesY: snap.linesY,
                  thresholdX,
                  thresholdY,
                  rotationDeg: resizeTarget.baseRotation,
                  stageAspect,
                });
                if (axis === 'x' && snapped.guideX !== null && resizeTarget.baseHalfW > 0) {
                  nextRx = Math.max(0, Math.min(10, Math.round(resizeTarget.baseScaleX * (snapped.halfW / resizeTarget.baseHalfW) * 1000) / 1000));
                  resizeGuideX = snapped.guideX;
                }
                if (axis === 'y' && snapped.guideY !== null && resizeTarget.baseHalfH > 0) {
                  nextRy = Math.max(0, Math.min(10, Math.round(resizeTarget.baseScaleY * (snapped.halfH / resizeTarget.baseHalfH) * 1000) / 1000));
                  resizeGuideY = snapped.guideY;
                }
              }
              const shift = centerAnchored
                ? { x: 0, y: 0 }
                : rotateLocalPctToStage(
                    axis === 'x'
                      ? resizeTarget.baseHalfW * (resizeTarget.baseScaleX > 0 ? nextRx / resizeTarget.baseScaleX - 1 : 0) * sx
                      : 0,
                    axis === 'y'
                      ? resizeTarget.baseHalfH * (resizeTarget.baseScaleY > 0 ? nextRy / resizeTarget.baseScaleY - 1 : 0) * sy
                      : 0,
                    resizeTarget.baseRotation
                  );
              onResizeLayerScaleRatios?.(
                resizeTarget.id,
                resizeTarget.baseScale,
                nextRx,
                nextRy,
                round1(resizeTarget.baseX + shift.x),
                round1(resizeTarget.baseY + shift.y)
              );
            }
          }
        }
      } else if (resizeTarget.type === 'shape') {
        const sx = resizeTarget.sx ?? 1;
        const sy = resizeTarget.sy ?? 1;
        const resizeAxis = resizeTarget.axis ?? 'both';
        const scaleFactor = Math.max(0.05, Number.isFinite(resizeTarget.baseScale) ? resizeTarget.baseScale : 1);
        const { dxPct: localDx, dyPct: localDy } = screenDeltaToLocalPct(
          clientX - resizeTarget.startX,
          clientY - resizeTarget.startY,
          resizeTarget.baseRotation
        );
        const uDx = localDx / scaleFactor;
        const uDy = localDy / scaleFactor;
        const mult = altKey ? 2 : 1;
        let nextW = clamp(
          resizeTarget.baseW + (resizeAxis === 'y' ? 0 : uDx * sx * mult),
          1,
          150
        );
        let nextH = clamp(
          resizeTarget.baseH + (resizeAxis === 'x' ? 0 : uDy * sy * mult),
          1,
          150
        );
        const lockRatio = !altKey && shiftKey && resizeAxis === 'both' && resizeTarget.baseW > 0 && resizeTarget.baseH > 0;
        if (lockRatio) {
          if (Math.abs(uDx) >= Math.abs(uDy)) {
            nextH = clamp((resizeTarget.baseH * nextW) / resizeTarget.baseW, 1, 150);
          } else {
            nextW = clamp((resizeTarget.baseW * nextH) / resizeTarget.baseH, 1, 150);
          }
        }
        const hasGroup = Boolean(
          resizeTarget.groupBase &&
            resizeTarget.groupBase.length > 0 &&
            resizeTarget.baseW > 0
        );
        if (canSnap && snap && !hasGroup) {
          const snapped = snapResizeBounds({
            baseX: resizeTarget.baseX,
            baseY: resizeTarget.baseY,
            baseHalfW: (resizeTarget.baseW * scaleFactor) / 2,
            baseHalfH: (resizeTarget.baseH * scaleFactor) / 2,
            rawHalfW: (nextW * scaleFactor) / 2,
            rawHalfH: (nextH * scaleFactor) / 2,
            minHalfW: (1 * scaleFactor) / 2,
            minHalfH: (1 * scaleFactor) / 2,
            maxHalfW: (150 * scaleFactor) / 2,
            maxHalfH: (150 * scaleFactor) / 2,
            sx: resizeAxis === 'y' ? 0 : sx,
            sy: resizeAxis === 'x' ? 0 : sy,
            centerAnchored: altKey,
            lockAspect: lockRatio,
            linesX: snap.linesX,
            linesY: snap.linesY,
            thresholdX,
            thresholdY,
            rotationDeg: resizeTarget.baseRotation,
            stageAspect,
          });
          if (snapped.guideX !== null) {
            nextW = clamp((snapped.halfW * 2) / scaleFactor, 1, 150);
            resizeGuideX = snapped.guideX;
          }
          if (snapped.guideY !== null) {
            nextH = clamp((snapped.halfH * 2) / scaleFactor, 1, 150);
            resizeGuideY = snapped.guideY;
          }
          if (lockRatio && (snapped.guideX !== null || snapped.guideY !== null)) {
            nextW = clamp((snapped.halfW * 2) / scaleFactor, 1, 150);
            nextH = clamp((snapped.halfH * 2) / scaleFactor, 1, 150);
          }
        }
        const shift = altKey
          ? { x: 0, y: 0 }
          : rotateLocalPctToStage(
              ((nextW - resizeTarget.baseW) * scaleFactor * sx) / 2,
              ((nextH - resizeTarget.baseH) * scaleFactor * sy) / 2,
              resizeTarget.baseRotation
            );
        if (hasGroup && resizeTarget.groupBase) {
          const factorX = resizeTarget.baseW > 0 ? nextW / resizeTarget.baseW : 1;
          const factorY = resizeTarget.baseH > 0 ? nextH / resizeTarget.baseH : 1;
          onResizeGroupMembers?.(resizeTarget.groupBase, factorX, factorY);
        } else {
          onResizeShape?.(resizeTarget.id, {
            widthPct: nextW,
            heightPct: nextH,
            xPct: round1(resizeTarget.baseX + shift.x),
            yPct: round1(resizeTarget.baseY + shift.y),
          });
        }
      } else if (resizeTarget.type === 'text') {
        const sx = resizeTarget.sx ?? 1;
        const { dxPct: localDx } = screenDeltaToLocalPct(
          clientX - resizeTarget.startX,
          clientY - resizeTarget.startY,
          resizeTarget.baseRotation
        );
        const visualScaleX = Math.max(0.05, resizeTarget.baseScale * resizeTarget.baseScaleX);
        const uDx = localDx / visualScaleX;
        let nextW = clamp(
          resizeTarget.baseW + uDx * sx * (altKey ? 2 : 1),
          2,
          100
        );
        const hasGroup = Boolean(
          resizeTarget.groupBase &&
            resizeTarget.groupBase.length > 0 &&
            resizeTarget.baseW > 0
        );
        if (canSnap && snap && !hasGroup) {
          const rawHalfW = resizeTarget.baseHalfW + ((nextW - resizeTarget.baseW) * visualScaleX) / 2;
          const minHalfW = Math.max(1, resizeTarget.baseHalfW + ((2 - resizeTarget.baseW) * visualScaleX) / 2);
          const maxHalfW = resizeTarget.baseHalfW + ((100 - resizeTarget.baseW) * visualScaleX) / 2;
          const snapped = snapResizeBounds({
            baseX: resizeTarget.baseX,
            baseY: resizeTarget.baseY,
            baseHalfW: resizeTarget.baseHalfW,
            baseHalfH: resizeTarget.baseHalfH,
            rawHalfW: Math.max(minHalfW, rawHalfW),
            rawHalfH: resizeTarget.baseHalfH,
            minHalfW,
            minHalfH: resizeTarget.baseHalfH,
            maxHalfW: Math.max(minHalfW, maxHalfW),
            maxHalfH: resizeTarget.baseHalfH,
            sx,
            sy: 0,
            centerAnchored: altKey,
            lockAspect: false,
            linesX: snap.linesX,
            linesY: snap.linesY,
            thresholdX,
            thresholdY,
            rotationDeg: resizeTarget.baseRotation,
            stageAspect,
          });
          if (snapped.guideX !== null) {
            nextW = clamp(
              resizeTarget.baseW + ((snapped.halfW - resizeTarget.baseHalfW) * 2) / visualScaleX,
              2,
              100
            );
            resizeGuideX = snapped.guideX;
          }
        }
        const shift = altKey
          ? { x: 0, y: 0 }
          : rotateLocalPctToStage(
              ((nextW - resizeTarget.baseW) * visualScaleX * sx) / 2,
              0,
              resizeTarget.baseRotation
            );
        if (hasGroup && resizeTarget.groupBase) {
          onResizeGroupMembers?.(
            resizeTarget.groupBase,
            nextW / resizeTarget.baseW,
            1
          );
        } else {
          onResizeText?.(resizeTarget.id, {
            widthPct: nextW,
            xPct: round1(resizeTarget.baseX + shift.x),
          });
        }
      } else if (resizeTarget.type === 'textScale') {
        const axis = resizeTarget.axis ?? 'both';
        const sx = resizeTarget.sx ?? 1;
        const sy = resizeTarget.sy ?? 1;
        if (axis === 'both') {
          const factor = altKey
            ? projectScaleFactor(
                resizeTarget.centerX,
                resizeTarget.centerY,
                resizeTarget.startX,
                resizeTarget.startY,
                clientX,
                clientY,
                resizeTarget.baseDist
              )
            : projectScaleFactor(
                resizeTarget.oppX,
                resizeTarget.oppY,
                resizeTarget.startX,
                resizeTarget.startY,
                clientX,
                clientY,
                resizeTarget.baseDist * 2
              );
          if (resizeTarget.groupBase && resizeTarget.groupBase.length > 0) {
            onResizeGroupMembers?.(resizeTarget.groupBase, factor, factor);
          } else {
            let nextScale = clampRatio(resizeTarget.baseScale * factor);
            let appliedFactor = resizeTarget.baseScale > 0 ? nextScale / resizeTarget.baseScale : 1;
            if (canSnap && snap && resizeTarget.baseScale > 0) {
              const unitHalfW = resizeTarget.baseHalfW / resizeTarget.baseScale;
              const unitHalfH = resizeTarget.baseHalfH / resizeTarget.baseScale;
              const snapped = snapResizeBounds({
                baseX: resizeTarget.baseX,
                baseY: resizeTarget.baseY,
                baseHalfW: resizeTarget.baseHalfW,
                baseHalfH: resizeTarget.baseHalfH,
                rawHalfW: resizeTarget.baseHalfW * appliedFactor,
                rawHalfH: resizeTarget.baseHalfH * appliedFactor,
                minHalfW: 0.25,
                minHalfH: 0.25,
                maxHalfW: unitHalfW * 10,
                maxHalfH: unitHalfH * 10,
                sx,
                sy,
                centerAnchored: altKey,
                lockAspect: true,
                linesX: snap.linesX,
                linesY: snap.linesY,
                thresholdX,
                thresholdY,
                rotationDeg: resizeTarget.baseRotation,
                stageAspect,
              });
              if (snapped.guideX !== null || snapped.guideY !== null) {
                const snapFactor =
                  resizeTarget.baseHalfW > 0 ? snapped.halfW / resizeTarget.baseHalfW : appliedFactor;
                nextScale = Math.max(0, Math.min(10, Math.round(resizeTarget.baseScale * snapFactor * 1000) / 1000));
                appliedFactor = nextScale / resizeTarget.baseScale;
                resizeGuideX = snapped.guideX;
                resizeGuideY = snapped.guideY;
              }
            }
            const shift = altKey
              ? { x: 0, y: 0 }
              : rotateLocalPctToStage(
                  resizeTarget.baseHalfW * (appliedFactor - 1) * sx,
                  resizeTarget.baseHalfH * (appliedFactor - 1) * sy,
                  resizeTarget.baseRotation
                );
            onResizeTextScaleRatios?.(
              resizeTarget.id,
              nextScale,
              resizeTarget.baseScaleX,
              resizeTarget.baseScaleY,
              round1(resizeTarget.baseX + shift.x),
              round1(resizeTarget.baseY + shift.y)
            );
          }
        } else {
          const { dyPct: localDy } = screenDeltaToLocalPct(
            clientX - resizeTarget.startX,
            clientY - resizeTarget.startY,
            resizeTarget.baseRotation
          );
          const halfDelta = altKey ? sy * localDy : (sy * localDy) / 2;
          const baseHalf = Math.max(0.5, resizeTarget.baseHalfH);
          const factor = Math.max(0, Math.min(10, (baseHalf + halfDelta) / baseHalf));
          if (resizeTarget.groupBase && resizeTarget.groupBase.length > 0) {
            onResizeGroupMembers?.(resizeTarget.groupBase, 1, factor);
          } else {
            let nextRy = clampRatio(resizeTarget.baseScaleY * factor);
            if (canSnap && snap && resizeTarget.baseScaleY > 0) {
              const rawHalfH = resizeTarget.baseHalfH * (nextRy / resizeTarget.baseScaleY);
              const snapped = snapResizeBounds({
                baseX: resizeTarget.baseX,
                baseY: resizeTarget.baseY,
                baseHalfW: resizeTarget.baseHalfW,
                baseHalfH: resizeTarget.baseHalfH,
                rawHalfW: resizeTarget.baseHalfW,
                rawHalfH,
                minHalfW: resizeTarget.baseHalfW,
                minHalfH: 0.25,
                maxHalfW: resizeTarget.baseHalfW,
                maxHalfH: (resizeTarget.baseHalfH / resizeTarget.baseScaleY) * 10,
                sx: 0,
                sy,
                centerAnchored: altKey,
                lockAspect: false,
                linesX: snap.linesX,
                linesY: snap.linesY,
                thresholdX,
                thresholdY,
                rotationDeg: resizeTarget.baseRotation,
                stageAspect,
              });
              if (snapped.guideY !== null && resizeTarget.baseHalfH > 0) {
                nextRy = Math.max(0, Math.min(10, Math.round(resizeTarget.baseScaleY * (snapped.halfH / resizeTarget.baseHalfH) * 1000) / 1000));
                resizeGuideY = snapped.guideY;
              }
            }
            const shift = altKey
              ? { x: 0, y: 0 }
              : rotateLocalPctToStage(
                  0,
                  resizeTarget.baseHalfH * (resizeTarget.baseScaleY > 0 ? nextRy / resizeTarget.baseScaleY - 1 : 0) * sy,
                  resizeTarget.baseRotation
                );
            onResizeTextScaleRatios?.(
              resizeTarget.id,
              resizeTarget.baseScale,
              resizeTarget.baseScaleX,
              nextRy,
              round1(resizeTarget.baseX + shift.x),
              round1(resizeTarget.baseY + shift.y)
            );
          }
        }
      } else {
        const dxPct = ((clientX - resizeTarget.startX) / rect.width) * 100;
        const dyPct = ((clientY - resizeTarget.startY) / rect.height) * 100;
        const sx = resizeTarget.sx ?? 1;
        const sy = resizeTarget.sy ?? 1;
        const resizeAxis = resizeTarget.axis ?? 'both';
        let nextW = clamp(
          resizeTarget.baseW + (resizeAxis === 'y' ? 0 : dxPct * sx * (altKey ? 2 : 1)),
          5,
          96
        );
        let nextH = clamp(
          resizeTarget.baseH + (resizeAxis === 'x' ? 0 : dyPct * sy * (altKey ? 2 : 1)),
          4,
          90
        );
        const lockRatio = !altKey && shiftKey && resizeAxis === 'both' && resizeTarget.baseW > 0 && resizeTarget.baseH > 0;
        if (lockRatio) {
          if (Math.abs(dxPct) >= Math.abs(dyPct)) {
            nextH = clamp((resizeTarget.baseH * nextW) / resizeTarget.baseW, 4, 90);
          } else {
            nextW = clamp((resizeTarget.baseW * nextH) / resizeTarget.baseH, 5, 96);
          }
        }
        if (canSnap && snap) {
          const snapped = snapResizeBounds({
            baseX: resizeTarget.baseX,
            baseY: resizeTarget.baseY,
            baseHalfW: resizeTarget.baseW / 2,
            baseHalfH: resizeTarget.baseH / 2,
            rawHalfW: nextW / 2,
            rawHalfH: nextH / 2,
            minHalfW: 2.5,
            minHalfH: 2,
            maxHalfW: 48,
            maxHalfH: 45,
            sx: resizeAxis === 'y' ? 0 : sx,
            sy: resizeAxis === 'x' ? 0 : sy,
            centerAnchored: altKey,
            lockAspect: lockRatio,
            linesX: snap.linesX,
            linesY: snap.linesY,
            thresholdX,
            thresholdY,
          });
          if (snapped.guideX !== null) {
            nextW = clamp(snapped.halfW * 2, 5, 96);
            resizeGuideX = snapped.guideX;
          }
          if (snapped.guideY !== null) {
            nextH = clamp(snapped.halfH * 2, 4, 90);
            resizeGuideY = snapped.guideY;
          }
          if (lockRatio && (snapped.guideX !== null || snapped.guideY !== null)) {
            nextW = clamp(snapped.halfW * 2, 5, 96);
            nextH = clamp(snapped.halfH * 2, 4, 90);
          }
        }
        const nextX = altKey
          ? resizeTarget.baseX
          : round1(resizeTarget.baseX + ((nextW - resizeTarget.baseW) * sx) / 2);
        const nextY = altKey
          ? resizeTarget.baseY
          : round1(resizeTarget.baseY + ((nextH - resizeTarget.baseH) * sy) / 2);
        onResizeSubtitle?.({
          widthPct: nextW,
          heightPct: nextH,
          xPct: nextX,
          yPct: nextY,
        });
      }
      setSnapGuides((prev) =>
        prev.x === resizeGuideX && prev.y === resizeGuideY
          ? prev
          : { x: resizeGuideX, y: resizeGuideY }
      );
      return;
    }

    if (dragTarget) {
      const dxPct = ((clientX - dragTarget.startX) / rect.width) * 100;
      const dyPct = ((clientY - dragTarget.startY) / rect.height) * 100;
      const clampPct = (v: number) => Math.max(5, Math.min(95, round1(v)));

      let nextX = dragTarget.origX + dxPct;
      let nextY = dragTarget.origY + dyPct;
      let guideX: number | null = null;
      let guideY: number | null = null;
      const snap = snapDataRef.current;
      if (snap && snapEnabled && !altKey) {
        const sx = snapAxis(
          nextX,
          snap.halfW,
          snap.linesX,
          (SNAP_THRESHOLD_PX / rect.width) * 100
        );
        const sy = snapAxis(
          nextY,
          snap.halfH,
          snap.linesY,
          (SNAP_THRESHOLD_PX / rect.height) * 100
        );
        nextX = sx.value;
        nextY = sy.value;
        guideX = sx.guide;
        guideY = sy.guide;
      }

      let outX: number;
      let outY: number;
      if (dragTarget.type === 'layer') {
        // Layer cover boleh digeser penuh tanpa mengubah ukurannya.
        outX = round1(nextX);
        outY = round1(nextY);
      } else if (
        (dragTarget.type === 'text' || dragTarget.type === 'title') &&
        dragTarget.clampHalfW !== undefined &&
        dragTarget.clampHalfH !== undefined
      ) {
        const minX = Math.min(50, Math.max(2, dragTarget.clampHalfW));
        const maxX = Math.max(50, Math.min(98, 100 - dragTarget.clampHalfW));
        const minY = Math.min(50, Math.max(2, dragTarget.clampHalfH));
        const maxY = Math.max(50, Math.min(98, 100 - dragTarget.clampHalfH));
        outX = Math.max(minX, Math.min(maxX, round1(nextX)));
        outY = Math.max(minY, Math.min(maxY, round1(nextY)));
        if (Math.abs(outX - nextX) > 0.06) guideX = null;
        if (Math.abs(outY - nextY) > 0.06) guideY = null;
      } else {
        outX = clampPct(nextX);
        outY = clampPct(nextY);
        // Garis bantu hanya ditampilkan bila posisi akhir benar-benar di garis snap.
        if (Math.abs(outX - nextX) > 0.06) guideX = null;
        if (Math.abs(outY - nextY) > 0.06) guideY = null;
      }
      setSnapGuides((prev) =>
        prev.x === guideX && prev.y === guideY ? prev : { x: guideX, y: guideY }
      );

      if (dragTarget.groupBase && dragTarget.groupBase.length > 0) {
        onDragGroupMembers?.(
          dragTarget.groupBase,
          outX - dragTarget.origX,
          outY - dragTarget.origY
        );
        return;
      }

      if (dragTarget.type === 'layer') {
        onDragLayerPosition(dragTarget.layerId, outX, outY);
      } else if (dragTarget.type === 'title') {
        onDragTitlePosition(outX, outY);
      } else if (dragTarget.type === 'text') {
        onDragTextPosition(dragTarget.textId, outX, outY);
      } else if (dragTarget.type === 'shape') {
        onDragShapePosition?.(dragTarget.shapeId, outX, outY);
      } else {
        onDragSubtitlePosition(outX, outY);
      }
      return;
    }
  };

  const pointerMoveRef = useRef(handlePointerMoveImpl);
  pointerMoveRef.current = handlePointerMoveImpl;

  const handlePointerUp = () => {
    setDragTarget(null);
    setResizeTarget(null);
    snapDataRef.current = null;
    setSnapGuides({ x: null, y: null });
  };

  // Pastikan drag/resize mulus dan berakhir tepat walau mouse keluar dari bingkai panggung.
  const isInteracting = Boolean(resizeTarget || dragTarget);
  useEffect(() => {
    if (!isInteracting) return;
    const onMove = (e: PointerEvent) => {
      pointerMoveRef.current(e.clientX, e.clientY, e.altKey, e.shiftKey);
    };
    const end = () => {
      setResizeTarget(null);
      setDragTarget(null);
      snapDataRef.current = null;
      setSnapGuides({ x: null, y: null });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [isInteracting]);

  const renderSubtitle = (sc: ComicScene, interactive: boolean, layout: SubtitleLayout) => {
    const sub = sc.subtitle;
    return (
      <div
        onPointerDown={(e) => {
          if (!interactive) return;
          e.preventDefault();
          e.stopPropagation();
          onSelectSubtitle?.();
          if (stageSize.width > 0 && stageSize.height > 0) {
            beginSnap(
              'subtitle',
              undefined,
              (layout.boxWidth / 2 / stageSize.width) * 100,
              (layout.boxHeight / 2 / stageSize.height) * 100
            );
          }
          setDragTarget({
            type: 'subtitle',
            startX: e.clientX,
            startY: e.clientY,
            origX: sub.xPct,
            origY: sub.yPct,
          });
        }}
        style={{
          left: 0,
          top: 0,
          width: `${layout.boxWidth}px`,
          height: `${layout.boxHeight}px`,
          borderRadius: `${layout.radiusPx}px`,
          transform: `translate3d(${layout.boxX.toFixed(2)}px, ${layout.boxY.toFixed(2)}px, 0)`,
        }}
        className={`group absolute flex touch-none flex-col justify-center ${
          interactive
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
            : 'pointer-events-none'
        } ${
          interactive && activeTab === 'subtitle'
            ? 'ring-1 ring-indigo-400'
            : interactive
              ? 'hover:ring-1 hover:ring-slate-300/60'
              : ''
        }`}
      >
        {(sub.bgOpacity > 0.01 || layout.borderPx > 0) &&
          (layout.bgStyle === 'line' ? (
            layout.lineBoxes.map((lb, idx) =>
              lb.width > 0 && lb.height > 0 ? (
                <div
                  key={`line-bg-${idx}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute"
                  style={{
                    left: `${lb.x - layout.boxX}px`,
                    top: `${lb.y - layout.boxY}px`,
                    width: `${lb.width}px`,
                    height: `${lb.height}px`,
                    backgroundColor:
                      sub.bgOpacity > 0.01
                        ? withAlpha(sub.bgColor || '#0F172A', sub.bgOpacity)
                        : 'transparent',
                    borderRadius: `${layout.radiusPx}px`,
                    border:
                      layout.borderPx > 0
                        ? formatCssBorder(layout.borderPx, layout.borderStyle, layout.borderColorCss)
                        : 'none',
                  }}
                />
              ) : null
            )
          ) : (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundColor:
                  sub.bgOpacity > 0.01
                    ? withAlpha(sub.bgColor || '#0F172A', sub.bgOpacity)
                    : 'transparent',
                borderRadius: `${layout.radiusPx}px`,
                border:
                  layout.borderPx > 0
                    ? formatCssBorder(layout.borderPx, layout.borderStyle, layout.borderColorCss)
                    : 'none',
              }}
            />
          ))}

        <div
          className="relative z-10"
          style={{
            padding: `${layout.padY}px ${layout.padX}px`,
            textAlign: layout.textAlign,
            color: sub.textColor,
            fontFamily: layout.fontFamilyCss,
            fontWeight: sub.bold ? 800 : undefined,
            fontStyle: sub.italic ? 'italic' : undefined,
            textDecorationLine:
              sub.underline && sub.strikethrough
                ? 'underline line-through'
                : sub.underline
                  ? 'underline'
                  : sub.strikethrough
                    ? 'line-through'
                    : undefined,
          }}
        >
          {layout.hasTag && (
            <p
              style={{
                margin: 0,
                marginBottom: `${layout.tagGapPx}px`,
                fontFamily: layout.tagFontFamilyCss,
                fontSize: `${layout.tagFontPx}px`,
                lineHeight: `${layout.tagLineHeightPx}px`,
                letterSpacing: `${layout.tagLetterSpacingPx}px`,
                fontWeight: 600,
                textTransform: 'uppercase',
                color: SUBTITLE_TITLE_TAG_COLOR,
              }}
            >
              {layout.tagText}
            </p>
          )}
          {layout.lines.map((line, index) => {
            const tokens = layout.wordByWordActive ? layout.lineTokens?.[index] : undefined;
            const highlightColor =
              layout.activeWordColor || DEFAULT_SUBTITLE_ACTIVE_WORD_COLOR;
            return (
              <p
                key={`${index}-${line}`}
                style={{
                  margin: 0,
                  fontSize: `${layout.fontPx}px`,
                  lineHeight: `${layout.lineHeightPx}px`,
                  whiteSpace: 'nowrap',
                }}
              >
                {tokens && tokens.length > 0
                  ? tokens.map((tok, ti) => (
                      <span key={`${ti}-${tok.text}`}>
                        {ti > 0 ? ' ' : ''}
                        <span
                          style={{
                            color: tok.isActive ? highlightColor : sub.textColor,
                            transition: 'color 80ms ease',
                          }}
                        >
                          {tok.text}
                        </span>
                      </span>
                    ))
                  : line}
              </p>
            );
          })}
        </div>

        {interactive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded bg-indigo-500 text-slate-950 group-hover:flex"
          >
            <Move className="h-3 w-3" />
          </span>
        )}
      </div>
    );
  };

  // Judul adegan: kotak sendiri, dapat digeser sendiri, tidak ikut rotasi layer.
  const renderTitle = (sc: ComicScene, interactive: boolean, layout: TitleLayout, kf: any) => {
    const title = sc.titleCard;
    if (!title) return null;
    const useRaf = isPlaying && interactive;
    const scale = Math.max(0, kf?.scale ?? 1);
    const scaleXRatio = kf?.scaleX ?? 1;
    const scaleYRatio = kf?.scaleY ?? 1;
    const rotation = kf?.rotationDeg ?? 0;
    const kfOpacity = kf?.opacity ?? 1;
    const titleShadowFilter = formatCssDropShadow(title.shadow, shadowScaleUnit);
    const useLegacyTitleShadow = title.shadow === undefined;
    const alignClass =
      layout.textAlign === 'center'
        ? 'items-center text-center'
        : layout.textAlign === 'right'
          ? 'items-end text-right'
          : 'items-start text-left';
    return (
      <div
        ref={titleRef}
        onPointerDown={(e) => {
          if (!interactive || subtitleFocus) return;
          e.preventDefault();
          e.stopPropagation();
          const halfW = stageSize.width > 0 ? (layout.boxWidth / 2 / stageSize.width) * 100 : 0;
          const halfH = stageSize.height > 0 ? (layout.boxHeight / 2 / stageSize.height) * 100 : 0;
          if (stageSize.width > 0 && stageSize.height > 0) {
            beginSnap('title', undefined, halfW, halfH);
          }
          const visualX =
            stageSize.width > 0
              ? ((layout.boxX + layout.boxWidth / 2) / stageSize.width) * 100
              : title.xPct;
          const visualY =
            stageSize.height > 0
              ? ((layout.boxY + layout.boxHeight / 2) / stageSize.height) * 100
              : title.yPct;
          setDragTarget({
            type: 'title',
            startX: e.clientX,
            startY: e.clientY,
            origX: visualX,
            origY: visualY,
            clampHalfW: stageSize.width > 0 ? halfW : undefined,
            clampHalfH: stageSize.height > 0 ? halfH : undefined,
          });
        }}
        style={{
          left: 0,
          top: 0,
          width: `${layout.boxWidth}px`,
          transform: useRaf
            ? undefined
            : `translate3d(${layout.boxX.toFixed(2)}px, ${layout.boxY.toFixed(2)}px, 0) rotate(${rotation}deg) scale(${(scale * scaleXRatio).toFixed(4)}, ${(scale * scaleYRatio).toFixed(4)})`,
          transformOrigin: 'center center',
          opacity: useRaf ? undefined : kfOpacity,
        }}
        className={`group absolute flex touch-none flex-col ${
          useRaf ? 'will-change-transform' : ''
        } ${
          interactive && !subtitleFocus
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing hover:ring-1 hover:ring-indigo-300/50'
            : 'pointer-events-none'
        }`}
      >
        <div
          className={`pointer-events-none flex w-full flex-col ${alignClass}`}
          style={{
            padding: layout.hasFrame ? `${layout.padY}px ${layout.padX}px` : undefined,
            minHeight:
              title.minHeightPct && title.minHeightPct > 0 && stageSize.height > 0
                ? `${((title.minHeightPct / 100) * stageSize.height).toFixed(2)}px`
                : undefined,
            justifyContent:
              title.minHeightPct && title.minHeightPct > 0 ? 'center' : undefined,
            boxSizing: 'border-box',
            backgroundColor:
              (title.bgOpacity ?? 0) > 0.01 ? layout.bgColorCss : undefined,
            border:
              layout.borderPx > 0
                ? formatCssBorder(layout.borderPx, layout.borderStyle, layout.borderColorCss)
                : undefined,
            borderRadius: layout.hasFrame ? `${layout.radiusPx}px` : undefined,
            ...(titleShadowFilter ? { filter: titleShadowFilter } : {}),
          }}
        >
          {layout.hasKicker && (
            <div
              className="flex flex-col"
              style={{
                alignItems:
                  layout.textAlign === 'center'
                    ? 'center'
                    : layout.textAlign === 'right'
                      ? 'flex-end'
                      : 'flex-start',
                marginBottom: `${layout.accentGapPx}px`,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: `${layout.accentWidth}px`,
                  height: `${layout.accentHeight}px`,
                  backgroundColor: title.accentColor,
                }}
              />
              <p
                style={{
                  margin: 0,
                  marginTop: `${layout.accentGapPx * 0.5}px`,
                  fontFamily: layout.kickerFontFamilyCss,
                  fontSize: `${layout.kickerFontPx}px`,
                  lineHeight: `${layout.kickerLineHeightPx}px`,
                  letterSpacing: `${layout.kickerLetterSpacingPx}px`,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  color: title.accentColor,
                  ...(useLegacyTitleShadow ? { textShadow: '0 1px 6px rgba(8, 7, 6, 0.75)' } : {}),
                }}
              >
                {layout.kickerText}
              </p>
            </div>
          )}
          {layout.lines.map((line, index) => (
            <p
              key={`${index}-${line}`}
              style={{
                margin: 0,
                fontFamily: layout.fontFamilyCss,
                fontSize: `${layout.fontPx}px`,
                lineHeight: `${layout.lineHeightPx}px`,
                fontWeight: title.bold ? 800 : 600,
                fontStyle: title.italic ? 'italic' : undefined,
                textDecorationLine:
                  title.underline && title.strikethrough
                    ? 'underline line-through'
                    : title.underline
                      ? 'underline'
                      : title.strikethrough
                        ? 'line-through'
                        : undefined,
                color: title.textColor,
                ...(useLegacyTitleShadow ? { textShadow: '0 2px 14px rgba(8, 7, 6, 0.78)' } : {}),
                whiteSpace: 'nowrap',
              }}
            >
              {line}
            </p>
          ))}
        </div>
        {hasActiveFrameEffect(title.frameEffect) && (
          <FrameEffectCanvas
            effectId={`title-fx-${sc.id}`}
            effect={title.frameEffect}
            widthPx={layout.boxWidth}
            heightPx={Math.max(
              layout.boxHeight,
              title.minHeightPct && title.minHeightPct > 0 && stageSize.height > 0
                ? (title.minHeightPct / 100) * stageSize.height
                : 0
            )}
            radiusPx={layout.hasFrame ? layout.radiusPx : 0}
            shape="rect"
            scaleUnit={borderScaleUnit}
            timeSec={interactive ? localTimeSec : previousSceneLocalTimeSec}
            registerDrawer={interactive ? registerCanvasDrawer : undefined}
          />
        )}
        {interactive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded bg-indigo-500 text-slate-950 group-hover:flex"
          >
            <Move className="h-3 w-3" />
          </span>
        )}
      </div>
    );
  };

  // Teks ditempatkan di luar transformasi kamera/layer supaya rotasi objek
  // tidak pernah ikut memiringkan judul maupun subtitle.
  const renderTextObject = (
    sc: ComicScene,
    text: any,
    raw: any,
    interactive: boolean,
    layout: TitleLayout,
    kf: any,
    tSec: number,
    scDuration: number,
    inRange: boolean
  ) => {
    const useRaf = isPlaying && interactive;
    const alignClass =
      layout.textAlign === 'center'
        ? 'items-center text-center'
        : layout.textAlign === 'right'
          ? 'items-end text-right'
          : 'items-start text-left';
    const isSelected =
      interactive &&
      !subtitleFocus &&
      ((text.id === selectedTextId && activeTab === 'text') ||
        (activeTab === 'group' && !!selectedGroupId && text.groupId === selectedGroupId) ||
        isMultiSelected('text', text.id));
    const objTr = evaluateObjectTransitionAtTime({
      timeSec: tSec,
      visibleFromSec: raw?.visibleFromSec,
      visibleToSec: raw?.visibleToSec,
      sceneDurationSec: scDuration,
      transitionIn: raw?.transitionIn,
      transitionOut: raw?.transitionOut,
    });
    const dxPx = (objTr.offsetXPct / 100) * Math.max(1, stageSize.width);
    const dyPx = (objTr.offsetYPct / 100) * Math.max(1, stageSize.height);
    const scale = Math.max(0, (kf?.scale ?? 1) * objTr.scale);
    const scaleXRatio = kf?.scaleX ?? 1;
    const scaleYRatio = kf?.scaleY ?? 1;
    const rotation = kf?.rotationDeg ?? 0;
    const kfOpacity = Math.max(0, Math.min(1, (kf?.opacity ?? 1) * objTr.opacity));
    const clipPathStr = objTr.clipInset
      ? `inset(${objTr.clipInset[0].toFixed(2)}% ${objTr.clipInset[1].toFixed(2)}% ${objTr.clipInset[2].toFixed(2)}% ${objTr.clipInset[3].toFixed(2)}%)`
      : undefined;
    const textShadowConfig = raw?.shadow !== undefined ? raw.shadow : text.shadow;
    const textShadowFilter = formatCssDropShadow(textShadowConfig, shadowScaleUnit);
    const useLegacyTextShadow = textShadowConfig === undefined;
    return (
      <div
        key={`${sc.id}-${text.id}`}
        ref={(el) => {
          if (!interactive) return;
          if (el) textRefs.current.set(text.id, el);
          else textRefs.current.delete(text.id);
        }}
        onPointerDown={(e) => {
          if (!interactive) return;
          e.preventDefault();
          e.stopPropagation();
          if ((e.ctrlKey || e.metaKey || e.shiftKey) && onToggleCanvasSelection) {
            onToggleCanvasSelection('text', text.id);
            return;
          }
          onSelectText(text.id);
          const halfW =
            stageSize.width > 0
              ? ((layout.boxWidth * scale * scaleXRatio) / 2 / stageSize.width) * 100
              : 0;
          const halfH =
            stageSize.height > 0
              ? ((layout.boxHeight * scale * scaleYRatio) / 2 / stageSize.height) * 100
              : 0;
          if (stageSize.width > 0 && stageSize.height > 0) {
            beginSnap('text', text.id, halfW, halfH, text.groupId);
          }
          const visualX =
            stageSize.width > 0
              ? ((layout.boxX + layout.boxWidth / 2) / stageSize.width) * 100
              : (kf?.xPct ?? raw?.xPct ?? text.xPct);
          const visualY =
            stageSize.height > 0
              ? ((layout.boxY + layout.boxHeight / 2) / stageSize.height) * 100
              : (kf?.yPct ?? raw?.yPct ?? text.yPct);
          setDragTarget({
            type: 'text',
            textId: text.id,
            startX: e.clientX,
            startY: e.clientY,
            origX: visualX,
            origY: visualY,
            clampHalfW:
              stageSize.width > 0
                ? (layout.boxWidth / 2 / stageSize.width) * 100
                : undefined,
            clampHalfH:
              stageSize.height > 0
                ? (layout.boxHeight / 2 / stageSize.height) * 100
                : undefined,
            groupBase: text.groupId ? collectGroupMembers(text.groupId) : undefined,
          });
        }}
        style={{
          display: inRange ? undefined : 'none',
          left: 0,
          top: 0,
          width: `${layout.boxWidth}px`,
          transform: useRaf
            ? undefined
            : `translate3d(${(layout.boxX + dxPx).toFixed(2)}px, ${(layout.boxY + dyPx).toFixed(2)}px, 0) rotate(${rotation}deg) scale(${(scale * scaleXRatio).toFixed(4)}, ${(scale * scaleYRatio).toFixed(4)})`,
          transformOrigin: 'center center',
          opacity: useRaf ? undefined : kfOpacity,
          clipPath: useRaf ? undefined : clipPathStr,
        }}
        className={`group absolute flex touch-none flex-col ${
          useRaf ? 'will-change-transform' : ''
        } ${
          interactive && !subtitleFocus
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing hover:ring-1 hover:ring-indigo-300/50'
            : 'pointer-events-none'
        } ${isSelected ? 'ring-2 ring-indigo-400' : ''}`}
      >
        <div
          className={`pointer-events-none flex w-full flex-col ${alignClass}`}
          style={{
            padding: layout.hasFrame ? `${layout.padY}px ${layout.padX}px` : undefined,
            minHeight:
              text.minHeightPct && text.minHeightPct > 0 && stageSize.height > 0
                ? `${((text.minHeightPct / 100) * stageSize.height).toFixed(2)}px`
                : undefined,
            justifyContent:
              text.minHeightPct && text.minHeightPct > 0 ? 'center' : undefined,
            boxSizing: 'border-box',
            backgroundColor:
              (text.bgOpacity ?? 0) > 0.01 ? layout.bgColorCss : undefined,
            border:
              layout.borderPx > 0
                ? formatCssBorder(layout.borderPx, layout.borderStyle, layout.borderColorCss)
                : undefined,
            borderRadius: layout.hasFrame ? `${layout.radiusPx}px` : undefined,
            ...(textShadowFilter ? { filter: textShadowFilter } : {}),
          }}
        >
          {layout.hasKicker && (
            <div
              className="flex flex-col"
              style={{
                alignItems:
                  layout.textAlign === 'center'
                    ? 'center'
                    : layout.textAlign === 'right'
                      ? 'flex-end'
                      : 'flex-start',
                marginBottom: `${layout.accentGapPx}px`,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: `${layout.accentWidth}px`,
                  height: `${layout.accentHeight}px`,
                  backgroundColor: text.accentColor,
                }}
              />
              <p
                style={{
                  margin: 0,
                  marginTop: `${layout.accentGapPx * 0.5}px`,
                  fontFamily: layout.kickerFontFamilyCss,
                  fontSize: `${layout.kickerFontPx}px`,
                  lineHeight: `${layout.kickerLineHeightPx}px`,
                  letterSpacing: `${layout.kickerLetterSpacingPx}px`,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  color: text.accentColor,
                  ...(useLegacyTextShadow ? { textShadow: '0 1px 6px rgba(8, 7, 6, 0.75)' } : {}),
                }}
              >
                {layout.kickerText}
              </p>
            </div>
          )}
          {layout.lines.map((line, index) => (
            <p
              key={`${index}-${line}`}
              style={{
                margin: 0,
                fontFamily: layout.fontFamilyCss,
                fontSize: `${layout.fontPx}px`,
                lineHeight: `${layout.lineHeightPx}px`,
                fontWeight: text.bold ? 800 : 600,
                fontStyle: text.italic ? 'italic' : undefined,
                textDecorationLine:
                  text.underline && text.strikethrough
                    ? 'underline line-through'
                    : text.underline
                      ? 'underline'
                      : text.strikethrough
                        ? 'line-through'
                        : undefined,
                color: text.textColor,
                ...(useLegacyTextShadow ? { textShadow: '0 2px 14px rgba(8, 7, 6, 0.78)' } : {}),
                whiteSpace: 'nowrap',
              }}
            >
              {line}
            </p>
          ))}
        </div>
        {hasActiveFrameEffect(raw?.frameEffect ?? text.frameEffect) && (
          <FrameEffectCanvas
            effectId={`text-fx-${sc.id}-${text.id}`}
            effect={raw?.frameEffect ?? text.frameEffect}
            widthPx={layout.boxWidth}
            heightPx={Math.max(
              layout.boxHeight,
              text.minHeightPct && text.minHeightPct > 0 && stageSize.height > 0
                ? (text.minHeightPct / 100) * stageSize.height
                : 0
            )}
            radiusPx={layout.hasFrame ? layout.radiusPx : 0}
            shape="rect"
            scaleUnit={borderScaleUnit}
            timeSec={tSec}
            registerDrawer={interactive ? registerCanvasDrawer : undefined}
          />
        )}
        {interactive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded bg-indigo-500 text-slate-950 group-hover:flex"
          >
            <Move className="h-3 w-3" />
          </span>
        )}
      </div>
    );
  };

  // Bentuk dekoratif: SVG agar bentuk segitiga/garis tetap tajam dan bisa
  // diberi garis luar. Posisi & ukuran memakai persen frame.
  const renderShape = (
    sc: ComicScene,
    shape: SceneShapeOverlay,
    interactive: boolean,
    tSec: number,
    scDuration: number,
    inRange: boolean
  ) => {
    const useRaf = isPlaying && interactive;
    const isSelected =
      interactive &&
      !subtitleFocus &&
      ((shape.id === selectedShapeId && activeTab === 'shape') ||
        (activeTab === 'group' && !!selectedGroupId && shape.groupId === selectedGroupId) ||
        isMultiSelected('shape', shape.id));
    const linked = resolveLinkedShapeFrame({
      shape,
      scene: sc,
      timeSec: tSec,
      sceneDurationSec: scDuration,
      aspectRatio,
      mediaAspect: shape.linkedLayerId ? mediaAspectById[shape.linkedLayerId] : undefined,
    });
    const shapeKfs = shape.keyframes || [];
    const shapeKf =
      !linked && shapeKfs.length > 0
        ? evaluateKeyframesAtTime(shapeKfs, tSec)
        : null;
    const objTr = !linked
      ? evaluateObjectTransitionAtTime({
          timeSec: tSec,
          visibleFromSec: shape.visibleFromSec,
          visibleToSec: shape.visibleToSec,
          sceneDurationSec: scDuration,
          transitionIn: shape.transitionIn,
          transitionOut: shape.transitionOut,
        })
      : null;
    const hasStagePx = stageSize.width > 0 && stageSize.height > 0;
    const shapeX = linked ? linked.xPct : (shapeKf?.xPct ?? shape.xPct) + objTr!.offsetXPct;
    const shapeY = linked ? linked.yPct : (shapeKf?.yPct ?? shape.yPct) + objTr!.offsetYPct;
    const shapeW = linked ? linked.widthPct : shape.widthPct;
    const shapeH = linked ? linked.heightPct : shape.heightPct;
    const shapeBoxW = linked ? (hasStagePx ? linked.baseWidthPct : linked.widthPct) : shape.widthPct;
    const shapeBoxH = linked ? (hasStagePx ? linked.baseHeightPct : linked.heightPct) : shape.heightPct;
    const shapeScale = linked
      ? linked.scale
      : Math.max(0, (shape.scale ?? 1) * (shapeKf?.scale ?? 1) * objTr!.scale);
    const shapeRotation = linked
      ? linked.rotationDeg
      : (shape.rotationDeg || 0) + (shapeKf?.rotationDeg ?? 0);
    const shapeOpacity = linked
      ? linked.opacity
      : Math.max(0, Math.min(1, (shapeKf?.opacity ?? 1) * objTr!.opacity));
    const clipInset = linked ? linked.clipInset : objTr!.clipInset;
    const clipPathStr = clipInset
      ? `inset(${clipInset[0].toFixed(2)}% ${clipInset[1].toFixed(2)}% ${clipInset[2].toFixed(2)}% ${clipInset[3].toFixed(2)}%)`
      : undefined;
    const shapeShadowFilter = formatCssDropShadow(shape.shadow, shadowScaleUnit);
    const shapeTransformStr = hasStagePx
      ? linked
        ? `translate3d(${((shapeX / 100) * stageSize.width).toFixed(2)}px, ${((shapeY / 100) * stageSize.height).toFixed(2)}px, 0) translate3d(-50%, -50%, 0) rotate(${shapeRotation}deg) scale(${linked.scaleX.toFixed(5)}, ${linked.scaleY.toFixed(5)})`
        : `translate3d(${((shapeX / 100) * stageSize.width).toFixed(2)}px, ${((shapeY / 100) * stageSize.height).toFixed(2)}px, 0) translate3d(-50%, -50%, 0) rotate(${shapeRotation}deg) scale(${shapeScale.toFixed(5)})`
      : `translate3d(-50%, -50%, 0) rotate(${shapeRotation}deg) scale(${shapeScale})`;
    const fillOpacity = Math.max(0, Math.min(1, shape.fillOpacity ?? 1));
    const strokeOpacity = Math.max(0, Math.min(1, shape.strokeOpacity ?? 1));
    const strokeWidth = Math.max(0, shape.strokeWidth || 0);
    const strokeStyle = normalizeObjectBorderStyle(shape.strokeStyle, 'solid');
    const shapePadPx = Math.max(0, (shape.padding ?? 0) * borderScaleUnit);
    const rectWpx = stageSize.width > 0 ? (shapeBoxW / 100) * stageSize.width : 120;
    const rectHpx = stageSize.height > 0 ? (shapeBoxH / 100) * stageSize.height : 120;
    const clampedPadX = Math.min(rectWpx * 0.35, shapePadPx);
    const clampedPadY = Math.min(rectHpx * 0.35, shapePadPx);
    const svgPadX = rectWpx > 0 ? Math.min(35, (clampedPadX / rectWpx) * 100) : 0;
    const svgPadY = rectHpx > 0 ? Math.min(35, (clampedPadY / rectHpx) * 100) : 0;
    // Garis harus tetap terlihat meski ketebalannya 0.
    const lineWidth = shape.shape === 'line' ? Math.max(2, strokeWidth) : strokeWidth;
    const svgDash = strokeStyle === 'double' ? undefined : getSvgStrokeDasharray(strokeStyle, lineWidth);
    const strokeProps =
      lineWidth > 0
        ? {
            stroke: shape.strokeColor || '#0F172A',
            strokeWidth: strokeStyle === 'double' && lineWidth >= 2.5 ? Math.max(1, lineWidth * 0.34) : lineWidth,
            strokeOpacity,
            ...(svgDash ? { strokeDasharray: svgDash } : {}),
            ...(strokeStyle === 'dotted' ? { strokeLinecap: 'round' as const } : {}),
            vectorEffect: 'non-scaling-stroke' as const,
          }
        : { stroke: 'none' as const };
    return (
      <div
        key={`${sc.id}-${shape.id}`}
        ref={(el) => {
          if (!interactive) return;
          if (el) shapeRefs.current.set(shape.id, el);
          else shapeRefs.current.delete(shape.id);
        }}
        onPointerDown={(e) => {
          if (!interactive) return;
          e.preventDefault();
          e.stopPropagation();
          if ((e.ctrlKey || e.metaKey || e.shiftKey) && onToggleCanvasSelection) {
            onToggleCanvasSelection('shape', shape.id);
            return;
          }
          onSelectShape?.(shape.id);
          if (stageSize.width > 0 && stageSize.height > 0) {
            beginSnap(
              'shape',
              shape.id,
              (shapeW * shapeScale) / 2,
              (shapeH * shapeScale) / 2,
              shape.groupId
            );
          }
          setDragTarget({
            type: 'shape',
            shapeId: shape.id,
            startX: e.clientX,
            startY: e.clientY,
            origX: shapeX,
            origY: shapeY,
            groupBase: shape.groupId ? collectGroupMembers(shape.groupId) : undefined,
          });
        }}
        style={{
          display: inRange ? undefined : 'none',
          left: hasStagePx || useRaf ? 0 : `${shapeX}%`,
          top: hasStagePx || useRaf ? 0 : `${shapeY}%`,
          width: `${shapeBoxW}%`,
          height: `${shapeBoxH}%`,
          opacity: useRaf ? undefined : shapeOpacity,
          clipPath: useRaf ? undefined : clipPathStr,
          transform: useRaf ? undefined : shapeTransformStr,
        }}
        className={`group absolute touch-none ${
          useRaf ? 'will-change-transform' : ''
        } ${
          interactive && !subtitleFocus
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing hover:ring-1 hover:ring-indigo-300/50'
            : 'pointer-events-none'
        } ${isSelected ? 'ring-2 ring-indigo-400' : ''}`}
      >
        {isPresentationShapeKind(shape.shape) ? (
          <PresentationShapeCanvas
            drawerId={`shape-pres-${sc.id}-${shape.id}`}
            shape={shape}
            widthPx={rectWpx}
            heightPx={rectHpx}
            timeSec={tSec}
            sceneDurationSec={scDuration}
            registerDrawer={interactive ? registerCanvasDrawer : undefined}
            style={shapeShadowFilter ? { filter: shapeShadowFilter } : undefined}
          />
        ) : shape.shape === 'rectangle' ? (
          // Kotak memakai div + CSS border-radius & padding agar sudut membulat serta jarak dalam presisi.
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              boxSizing: 'border-box',
              padding: shapePadPx > 0 ? `${clampedPadY.toFixed(2)}px ${clampedPadX.toFixed(2)}px` : undefined,
              border:
                strokeWidth > 0
                  ? formatCssBorder(strokeWidth, strokeStyle, withAlpha(shape.strokeColor, strokeOpacity))
                  : undefined,
              borderRadius: `${Math.max(0, shape.borderRadius || 0)}px`,
              ...(shapeShadowFilter ? { filter: shapeShadowFilter } : {}),
            }}
          >
            <div
              className="h-full w-full"
              style={{
                backgroundColor: withAlpha(shape.fillColor, fillOpacity),
                borderRadius: `${Math.max(0, (shape.borderRadius || 0) - Math.min(clampedPadX, clampedPadY))}px`,
              }}
            />
          </div>
        ) : (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none block h-full w-full overflow-visible"
            style={shapeShadowFilter ? { filter: shapeShadowFilter } : undefined}
          >
            {shape.shape === 'ellipse' ? (
              <>
                {fillOpacity > 0.001 && (
                  <ellipse
                    cx={50}
                    cy={50}
                    rx={Math.max(1, 50 - svgPadX)}
                    ry={Math.max(1, 50 - svgPadY)}
                    fill={shape.fillColor}
                    fillOpacity={fillOpacity}
                  />
                )}
                {lineWidth > 0 && strokeOpacity > 0.001 && (
                  <ellipse cx={50} cy={50} rx={50} ry={50} fill="none" {...strokeProps} />
                )}
                {strokeStyle === 'double' && lineWidth >= 2.5 && strokeOpacity > 0.001 && (
                  <ellipse cx={50} cy={50} rx={45} ry={45} fill="none" {...strokeProps} />
                )}
              </>
            ) : shape.shape === 'triangle' ? (
              <>
                {fillOpacity > 0.001 && (
                  <polygon
                    points={`${50},${1 + svgPadY * 0.9} ${99 - svgPadX * 0.9},${99 - svgPadY * 0.9} ${1 + svgPadX * 0.9},${99 - svgPadY * 0.9}`}
                    fill={shape.fillColor}
                    fillOpacity={fillOpacity}
                  />
                )}
                {lineWidth > 0 && strokeOpacity > 0.001 && (
                  <polygon
                    points="50,1 99,99 1,99"
                    fill="none"
                    strokeLinejoin="round"
                    {...strokeProps}
                  />
                )}
                {strokeStyle === 'double' && lineWidth >= 2.5 && strokeOpacity > 0.001 && (
                  <polygon
                    points="50,7 94,95 6,95"
                    fill="none"
                    strokeLinejoin="round"
                    {...strokeProps}
                  />
                )}
              </>
            ) : strokeStyle === 'double' && lineWidth >= 2.5 ? (
              <>
                <line x1={0} y1={46} x2={100} y2={46} {...strokeProps} />
                <line x1={0} y1={54} x2={100} y2={54} {...strokeProps} />
              </>
            ) : (
              <line
                x1={0}
                y1={50}
                x2={100}
                y2={50}
                strokeLinecap={strokeStyle === 'dotted' ? 'round' : 'round'}
                {...strokeProps}
              />
            )}
          </svg>
        )}
        {hasActiveFrameEffect(shape.frameEffect) && (
          <FrameEffectCanvas
            effectId={`shape-fx-${sc.id}-${shape.id}`}
            effect={shape.frameEffect}
            widthPx={rectWpx}
            heightPx={rectHpx}
            radiusPx={
              shape.shape === 'stat-pill'
                ? rectHpx / 2
                : shape.shape === 'ellipse' || shape.shape === 'triangle'
                  ? 0
                  : isPresentationShapeKind(shape.shape)
                    ? Math.max(
                        0,
                        Math.min(
                          Math.min(rectWpx, rectHpx) * 0.48,
                          (shape.borderRadius ?? 16) * (Math.min(rectWpx, rectHpx) / 240)
                        )
                      )
                    : Math.max(0, shape.borderRadius || 0)
            }
            shape={
              shape.shape === 'ellipse'
                ? 'ellipse'
                : shape.shape === 'triangle'
                  ? 'triangle'
                  : 'rect'
            }
            scaleUnit={borderScaleUnit}
            timeSec={tSec}
            registerDrawer={interactive ? registerCanvasDrawer : undefined}
          />
        )}
        {interactive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded bg-indigo-500 text-slate-950 group-hover:flex"
          >
            <Move className="h-3 w-3" />
          </span>
        )}
      </div>
    );
  };

  const renderShapes = (
    sc: ComicScene,
    tSec: number,
    interactive: boolean,
    opacity: number
  ) => {
    const useRaf = isPlaying && interactive;
    const scDur = sc.id === scene.id ? effectiveSceneDuration : sc.durationSec;
    const shapeEntries = (sc.shapes || [])
      .map((shape) => {
        const linked = resolveLinkedShapeFrame({
          shape,
          scene: sc,
          timeSec: tSec,
          sceneDurationSec: scDur,
          aspectRatio,
          mediaAspect: shape.linkedLayerId ? mediaAspectById[shape.linkedLayerId] : undefined,
        });
        if (linked) return { shape, inRange: linked.inRange };
        const from = typeof shape.visibleFromSec === 'number' ? shape.visibleFromSec : 0;
        const to = shape.visibleToSec ?? null;
        const inRange = tSec >= from && (to === null || tSec <= to);
        return { shape, inRange };
      })
      .filter(({ inRange }) => useRaf || inRange);
    if (shapeEntries.length === 0) return null;
    return (
      <div
        className="pointer-events-none absolute inset-0"
        style={{ opacity: Math.max(0, Math.min(1, opacity)) }}
      >
        {shapeEntries.map(({ shape, inRange }) =>
          renderShape(sc, shape, interactive, tSec, scDur, inRange)
        )}
      </div>
    );
  };

  const renderTextOverlays = (
    sc: ComicScene,
    tSec: number,
    interactive: boolean,
    opacity: number
  ) => {
    const useRaf = isPlaying && interactive;
    const scDur = sc.id === scene.id ? effectiveSceneDuration : sc.durationSec;
    const subtitleLayout = layoutSubtitle(
      sc.subtitle,
      stageSize,
      measureTextBrowser,
      tSec,
      getSubtitleDisplayDurationSec(sc.durationSec, sc.audio?.durationSec),
      sc.narrationText,
      sc.audio?.wordTimings,
      resolveVoiceoverStartSec(sc)
    );
    const textOverlays = (sc.textOverlays || []).map((t) => {
      const from = typeof t.visibleFromSec === 'number' ? t.visibleFromSec : 0;
      const to = typeof t.visibleToSec === 'number' ? t.visibleToSec : null;
      const inRange = tSec >= from && (to === null || tSec <= to);
      if (!inRange && !useRaf) {
        return { t, raw: t, layout: null, kf: null, inRange };
      }
      const kf = t.keyframes && t.keyframes.length > 0
        ? evaluateKeyframesAtTime(t.keyframes, tSec)
        : null;
      const effective = kf
        ? ({ ...t, xPct: kf.xPct, yPct: kf.yPct } as any)
        : (t as any);
      const layout = layoutTitleCard(effective, stageSize, measureTextBrowser);
      return { t: effective, raw: t, layout, kf, inRange };
    });
    if (!subtitleLayout && textOverlays.every((x) => !x.layout)) return null;
    return (
      <div
        className="pointer-events-none absolute inset-0"
        style={{ opacity: Math.max(0, Math.min(1, opacity)) }}
      >
        {textOverlays.map(({ t, raw, layout, kf, inRange }) =>
          layout ? renderTextObject(sc, t, raw, interactive, layout, kf, tSec, scDur, inRange) : null
        )}
        {subtitleLayout && renderSubtitle(sc, interactive, subtitleLayout)}
      </div>
    );
  };

  // Renders one scene's stage content (layers, particles, vignette).
  const renderSceneContent = (
    sc: ComicScene,
    tSec: number,
    interactive: boolean,
    layerScope: 'background' | 'object' | 'all' = 'all'
  ) => {
    const useRaf = isPlaying && interactive;
    const scDur = sc.id === scene.id ? effectiveSceneDuration : sc.durationSec;
    const includeAtmosphere = layerScope !== 'object';
    return (
      <>
        {/* Empty scene state */}
        {includeAtmosphere && sc.layers.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-400">
            <ImageIcon className="mb-3 h-9 w-9 text-slate-600" />
            <p className="font-serif text-xl text-slate-200">{sc.title}</p>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-400">
              Tambahkan gambar atau objek PNG berlapis di panel Layer, atau buat ilustrasi komik AI
              sesuai narasi.
            </p>
          </div>
        )}

        {/* Multi-layer keyframe stack */}
        {sc.layers.map((layer) => {
          if (!layer.visible) return null;
          const isIsolated = isCameraIsolatedFloatingObject(layer, sc);
          if (layerScope === 'background' && isIsolated) return null;
          if (layerScope === 'object' && !isIsolated) return null;
          const from = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
          const to = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
          const inRange = tSec >= from && (to === null || tSec <= to);
          if (!useRaf && !inRange) return null;
          const tr = evaluateLayerAtTime(
            layer,
            sc,
            tSec,
            scDur
          );
          const objTr = evaluateObjectTransitionAtTime({
            timeSec: tSec,
            visibleFromSec: layer.visibleFromSec,
            visibleToSec: layer.visibleToSec,
            sceneDurationSec: scDur,
            transitionIn: layer.transitionIn,
            transitionOut: layer.transitionOut,
          });
          const layerBorder = resolveObjectBorder(layer, borderScaleUnit);
          const layerHasFrameFx = hasActiveFrameEffect(layer.frameEffect);
          const layerOverscan =
            layer.fitMode === 'cover' && !layerBorder.hasFrameEffect && !layerHasFrameFx
              ? 1.3
              : 1;
          const layerSizePct = (layer.fitMode === 'cover' ? 100 : 78).toFixed(2);
          const layerPosK = layer.fitMode === 'cover' ? 1 : 100 / 78;
          const layerX = tr.xPct + objTr.offsetXPct;
          const layerY = tr.yPct + objTr.offsetYPct;
          const layerTx = (layerX * layerPosK - 50).toFixed(3);
          const layerTy = (layerY * layerPosK - 50).toFixed(3);
          const layerScale = tr.scale * layerOverscan * objTr.scale;
          const layerOpacity = Math.max(0, Math.min(1, tr.opacity * objTr.opacity));
          const clipPathStr = objTr.clipInset
            ? `inset(${objTr.clipInset[0].toFixed(2)}% ${objTr.clipInset[1].toFixed(2)}% ${objTr.clipInset[2].toFixed(2)}% ${objTr.clipInset[3].toFixed(2)}%)`
            : undefined;
          const isSelected =
            interactive &&
            !subtitleFocus &&
            ((layer.id === selectedLayerId && activeTab !== 'subtitle') ||
              (activeTab === 'group' && !!selectedGroupId && layer.groupId === selectedGroupId) ||
              isMultiSelected('layer', layer.id));
          const boxAspect = aspectRatio === '9:16' ? 9 / 16 : 16 / 9;
          const mediaAspect = mediaAspectById[layer.id];
          let containW = 100;
          let containH = 100;
          if (layer.fitMode === 'contain' && mediaAspect) {
            if (mediaAspect >= boxAspect) {
              containW = 100;
              containH = (100 / mediaAspect) * boxAspect;
            } else {
              containH = 100;
              containW = mediaAspect * (100 / boxAspect);
            }
          }
          const coverScale =
            layer.fitMode === 'cover' && mediaAspect
              ? Math.max(mediaAspect / boxAspect, boxAspect / mediaAspect)
              : 1;
          const mediaBoxW = mediaAspect
            ? (mediaAspect >= boxAspect ? 100 : (mediaAspect / boxAspect) * 100).toFixed(4)
            : '100';
          const mediaBoxH = mediaAspect
            ? (mediaAspect >= boxAspect ? (boxAspect / mediaAspect) * 100 : 100).toFixed(4)
            : '100';
          const isFloatingObject =
            layer.layerRole === 'object' ||
            (layer.layerRole === undefined && layer.fitMode === 'contain');
          const objectShadowFilter = formatCssDropShadow(layer.shadow, shadowScaleUnit, {
            isFloatingLayer: isFloatingObject,
          });
          const layerFrameBorder = formatCssBorder(
            layerBorder.widthPx,
            layerBorder.style,
            layerBorder.colorCss
          );
          const mediaStyle: CSSProperties = layerBorder.hasFrameEffect
            ? {
                width: '100%',
                height: '100%',
                objectFit: layer.fitMode === 'cover' ? 'cover' : 'fill',
                imageRendering: 'auto',
              }
            : layer.fitMode === 'cover'
              ? {
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: `${mediaBoxW}%`,
                  height: `${mediaBoxH}%`,
                  maxWidth: 'none',
                  maxHeight: 'none',
                  transform: `translate3d(-50%, -50%, 0) scale(${coverScale.toFixed(5)})`,
                  transformOrigin: 'center',
                  imageRendering: 'auto',
                  ...(objectShadowFilter ? { filter: objectShadowFilter } : {}),
                }
              : {
                  width: '100%',
                  height: '100%',
                  imageRendering: 'auto',
                  ...(objectShadowFilter ? { filter: objectShadowFilter } : {}),
                };

          const renderMediaNode = () =>
            resolveLayerMediaType(layer) === 'video' ? (
              <video
                src={layer.imageSrc}
                muted
                autoPlay
                loop
                playsInline
                preload="auto"
                draggable={false}
                onLoadedMetadata={(e) => {
                  e.currentTarget.playbackRate = Math.max(
                    0.25,
                    Math.min(4, playbackRate || 1)
                  );
                  const v = e.currentTarget;
                  if (v.videoWidth && v.videoHeight) {
                    setMediaAspectById((prev) => ({
                      ...prev,
                      [layer.id]: v.videoWidth / v.videoHeight,
                    }));
                  }
                }}
                className="block cursor-move object-contain"
                style={mediaStyle}
              />
            ) : (
              <img
                src={layer.imageSrc}
                alt={layer.name}
                draggable={false}
                referrerPolicy="no-referrer"
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="block cursor-move object-contain"
                style={mediaStyle}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setMediaAspectById((prev) => ({
                      ...prev,
                      [layer.id]: img.naturalWidth / img.naturalHeight,
                    }));
                  }
                }}
              />
            );

          return (
            <div
              key={`${sc.id}-${layer.id}`}
              ref={(el) => {
                if (!interactive) return;
                if (el) layerRefs.current.set(layer.id, el);
                else layerRefs.current.delete(layer.id);
              }}
              onPointerDown={(e) => {
                if (!interactive || subtitleFocus) return;
                e.preventDefault();
                e.stopPropagation();
                if ((e.ctrlKey || e.metaKey || e.shiftKey) && onToggleCanvasSelection) {
                  onToggleCanvasSelection('layer', layer.id);
                  return;
                }
                onSelectLayer(layer.id);
                const half = layerHalfSizePct(
                  layer,
                  tr.scale * layerOverscan,
                  tr.scaleX,
                  tr.scaleY
                );
                beginSnap('layer', layer.id, half.halfW, half.halfH, layer.groupId);
                setDragTarget({
                  type: 'layer',
                  layerId: layer.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: tr.xPct,
                  origY: tr.yPct,
                  groupBase: layer.groupId ? collectGroupMembers(layer.groupId) : undefined,
                });
              }}
              style={
                useRaf
                  ? {
                      display: inRange ? undefined : 'none',
                      left: 0,
                      top: 0,
                      width: `${layerSizePct}%`,
                      height: `${layerSizePct}%`,
                      mixBlendMode: layer.blendMode,
                    }
                  : {
                      display: inRange ? undefined : 'none',
                      left: 0,
                      top: 0,
                      width: `${layerSizePct}%`,
                      height: `${layerSizePct}%`,
                      opacity: layerOpacity,
                      mixBlendMode: layer.blendMode,
                      clipPath: clipPathStr,
                      transform: `translate3d(${layerTx}%, ${layerTy}%, 0) rotate(${tr.rotationDeg}deg) scale(${(
                        layerScale * tr.scaleX
                      ).toFixed(5)}, ${(layerScale * tr.scaleY).toFixed(5)})`,
                    }
              }
              className={`absolute touch-none ${
                subtitleFocus ? 'pointer-events-none' : 'cursor-move'
              } ${
                useRaf ? 'will-change-transform' : ''
              } ${
                isSelected && (layer.fitMode === 'cover' || !mediaAspect)
                  ? 'ring-2 ring-inset ring-indigo-400'
                  : ''
              }`}
            >
              {layerBorder.hasFrameEffect ? (
                <div
                  className="pointer-events-auto cursor-move overflow-hidden"
                  style={{
                    position: 'absolute',
                    left: layer.fitMode === 'contain' && mediaAspect ? `${(100 - containW) / 2}%` : 0,
                    top: layer.fitMode === 'contain' && mediaAspect ? `${(100 - containH) / 2}%` : 0,
                    width: layer.fitMode === 'contain' && mediaAspect ? `${containW}%` : '100%',
                    height: layer.fitMode === 'contain' && mediaAspect ? `${containH}%` : '100%',
                    boxSizing: 'border-box',
                    padding: layerBorder.paddingPx > 0 ? `${layerBorder.paddingPx}px` : undefined,
                    backgroundColor:
                      layerBorder.paddingBgOpacity > 0.01 ? layerBorder.paddingBgCss : undefined,
                    border: layerFrameBorder,
                    borderRadius: layerBorder.radiusPx > 0 ? `${layerBorder.radiusPx}px` : undefined,
                    ...(objectShadowFilter ? { filter: objectShadowFilter } : {}),
                  }}
                >
                  {renderMediaNode()}
                </div>
              ) : (
                renderMediaNode()
              )}
              {layerHasFrameFx && stageSize.width > 0 && stageSize.height > 0 && (() => {
                const frameWFrac = layer.fitMode === 'contain' && mediaAspect ? containW / 100 : 1;
                const frameHFrac = layer.fitMode === 'contain' && mediaAspect ? containH / 100 : 1;
                const boxPxW = ((layer.fitMode === 'cover' ? 100 : 78) / 100) * stageSize.width * frameWFrac;
                const boxPxH = ((layer.fitMode === 'cover' ? 100 : 78) / 100) * stageSize.height * frameHFrac;
                return (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute"
                    style={{
                      left: layer.fitMode === 'contain' && mediaAspect ? `${(100 - containW) / 2}%` : 0,
                      top: layer.fitMode === 'contain' && mediaAspect ? `${(100 - containH) / 2}%` : 0,
                      width: `${frameWFrac * 100}%`,
                      height: `${frameHFrac * 100}%`,
                    }}
                  >
                    <FrameEffectCanvas
                      effectId={`layer-fx-${sc.id}-${layer.id}`}
                      effect={layer.frameEffect}
                      widthPx={boxPxW}
                      heightPx={boxPxH}
                      radiusPx={layerBorder.hasFrameEffect ? layerBorder.radiusPx : 0}
                      shape="rect"
                      scaleUnit={borderScaleUnit}
                      timeSec={tSec}
                      registerDrawer={interactive ? registerCanvasDrawer : undefined}
                    />
                  </div>
                );
              })()}
              {isSelected && layer.fitMode === 'contain' && mediaAspect && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute ring-2 ring-inset ring-indigo-400"
                  style={{
                    left: `${(100 - containW) / 2}%`,
                    top: `${(100 - containH) / 2}%`,
                    width: `${containW}%`,
                    height: `${containH}%`,
                  }}
                />
              )}
            </div>
          );
        })}

        {/* Atmospheric particles */}
        {includeAtmosphere && (
          <AtmosphereCanvas
            atmosphere={sc.atmosphere}
            intensity={sc.atmosphereIntensity ?? 1}
            timeSec={tSec}
            isPaused={!isPlaying || !interactive}
          />
        )}

        {/* Radial vignette */}
        {includeAtmosphere && sc.vignetteIntensity > 0.01 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle, rgba(12,10,9,0) 42%, rgba(12,10,9,${(
                sc.vignetteIntensity * 0.72
              ).toFixed(2)}) 100%)`,
            }}
          />
        )}

      </>
    );
  };

  return (
    <div
      ref={frameWrapRef}
      className={
        compactPreview
          ? 'flex h-full w-full items-center justify-center overflow-hidden bg-[#0F172A]'
          : 'relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-[#020617] lg:h-full'
      }
    >
      <div
        ref={scrollViewportRef}
        data-testid="stage-scroll-viewport"
        onPointerDownCapture={(e) => {
          if (compactPreview || cameraEditMode) return;
          if (panMode || e.button === 1) {
            const vp = scrollViewportRef.current;
            if (!vp) return;
            e.preventDefault();
            e.stopPropagation();
            panDragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              scrollLeft: vp.scrollLeft,
              scrollTop: vp.scrollTop,
            };
            setIsPanning(true);
          }
        }}
        className={
          compactPreview
            ? 'flex h-full w-full items-center justify-center overflow-hidden'
            : `studio-scroll flex-1 min-h-0 w-full overflow-auto ${
                panMode ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
              }`
        }
      >
        <div
          className={
            compactPreview
              ? 'flex h-full w-full items-center justify-center'
              : 'flex min-h-full min-w-full p-4 sm:p-6'
          }
        >
      <div
        ref={containerRef}
        data-testid="stage-canvas"
        data-zoom={stageZoom}
        onPointerDown={() => {
          if (!subtitleFocus && !panMode) onClearSelection?.();
        }}
        onPointerUp={handlePointerUp}
        style={
          !compactPreview && frameBox.width > 0
            ? { width: frameBox.width, height: frameBox.height }
            : undefined
        }
        className={
          compactPreview
            ? 'relative h-full w-full bg-[#0F172A] select-none'
            : `relative m-auto shrink-0 border border-slate-700 bg-[#0F172A] shadow-2xl select-none ${
                frameBox.width > 0
                  ? ''
                  : isPortrait
                    ? 'aspect-[9/16] h-[520px] max-h-[68vh] w-auto'
                    : 'aspect-[16/9] w-full'
              }`
        }
      >
        {/* Semua isi kanvas dipotong di bingkai; handle seleksi dirender di
            luarnya agar tetap mengikuti tepi objek walau objek keluar frame. */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={transitionActive && transitionFrame.pageTurn ? { perspective: '1400px' } : undefined}
        >
          {/* Outgoing scene for standard transitions (drawn underneath incoming scene) */}
          {transitionActive && previousScene && !transitionFrame.pageTurn && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 will-change-transform"
              style={transitionWrapStyle(transitionFrame.outgoing)}
            >
              <div
                className="absolute inset-0"
                style={{
                  filter: colorGradingFilter(previousScene),
                  transform: cameraTransform(previousScene, previousSceneLocalTimeSec),
                }}
              >
                {renderSceneContent(previousScene, previousSceneLocalTimeSec, false, 'background')}
              </div>
              <div className="pointer-events-none absolute inset-0">
                {renderSceneContent(previousScene, previousSceneLocalTimeSec, false, 'object')}
              </div>
              {renderShapes(previousScene, previousSceneLocalTimeSec, false, 1)}
              {renderTextOverlays(previousScene, previousSceneLocalTimeSec, false, 1)}
            </div>
          )}

          {/* Active / incoming scene (scene transition wraps camera + shapes + texts + subtitle cohesively) */}
          <div
            className={`absolute inset-0 ${transitionActive ? 'will-change-transform' : ''}`}
            style={
              transitionActive
                ? transitionWrapStyle(transitionFrame.incoming, transitionFrame.irisRadiusRatio)
                : undefined
            }
          >
            <div
              ref={sceneCameraWrapRef}
              className="absolute inset-0 will-change-transform"
              style={{
                filter: colorGradingFilter(scene),
                transform: cameraTransform(scene, localTimeSec),
              }}
            >
              {renderSceneContent(scene, localTimeSec, true, 'background')}
            </div>

            {/* Objek foto melayang — di luar transformasi kamera agar sinkron dengan bentuk & teks */}
            <div className="pointer-events-none absolute inset-0">
              {renderSceneContent(scene, localTimeSec, true, 'object')}
            </div>

            {/* Bentuk dekoratif — di atas layer, di bawah teks */}
            {renderShapes(scene, localTimeSec, true, 1)}

            {/* Judul & subtitle — di luar transformasi kamera, dapat digeser terpisah */}
            {renderTextOverlays(scene, localTimeSec, true, 1)}
          </div>

          {/* Book page-turn: spine/cast shadow + turning outgoing page flipping left on top */}
          {transitionActive && previousScene && transitionFrame.pageTurn && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0"
                style={{
                  width: '3.6%',
                  background: `linear-gradient(to right, rgba(2, 6, 23, ${transitionFrame.pageTurn.spineShadowOpacity.toFixed(3)}), transparent)`,
                }}
              />
              {transitionFrame.pageTurn.castShadowOpacity > 0.01 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0"
                  style={{
                    left: `${transitionFrame.pageTurn.seamPct.toFixed(2)}%`,
                    width: '24%',
                    background: `linear-gradient(to right, rgba(2, 6, 23, ${transitionFrame.pageTurn.castShadowOpacity.toFixed(3)}), rgba(2, 6, 23, ${(transitionFrame.pageTurn.castShadowOpacity * 0.35).toFixed(3)}) 50%, transparent)`,
                  }}
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 will-change-transform"
                style={{
                  opacity: transitionFrame.outgoing.opacity,
                  transformOrigin: '0% 50%',
                  transform: `rotateY(-${transitionFrame.pageTurn.flipDeg.toFixed(2)}deg) scaleY(${transitionFrame.pageTurn.liftScaleY.toFixed(4)})`,
                  backfaceVisibility: 'hidden',
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{
                    filter: colorGradingFilter(previousScene),
                    transform: cameraTransform(previousScene, previousSceneLocalTimeSec),
                  }}
                >
                  {renderSceneContent(previousScene, previousSceneLocalTimeSec, false, 'background')}
                </div>
                <div className="pointer-events-none absolute inset-0">
                  {renderSceneContent(previousScene, previousSceneLocalTimeSec, false, 'object')}
                </div>
                {renderShapes(previousScene, previousSceneLocalTimeSec, false, 1)}
                {renderTextOverlays(previousScene, previousSceneLocalTimeSec, false, 1)}
                {transitionFrame.pageTurn.pageHighlightOpacity > 0.005 && (
                  <div
                    className="pointer-events-none absolute inset-y-0 right-0"
                    style={{
                      width: `${(transitionFrame.pageTurn.curlWidthPct * 1.4).toFixed(2)}%`,
                      background: `linear-gradient(to right, transparent, rgba(255, 255, 255, ${transitionFrame.pageTurn.pageHighlightOpacity.toFixed(3)}) 65%, rgba(15, 23, 42, 0.28))`,
                    }}
                  />
                )}
              </div>
            </>
          )}

          {/* Veil gelap untuk transisi fade-black */}
          {transitionActive && transitionFrame.veilOpacity > 0.001 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundColor: transitionFrame.veilColor,
                opacity: transitionFrame.veilOpacity,
              }}
            />
          )}
        </div>

        {/* Pegangan skala/ukuran di luar overflow-hidden untuk semua objek terpilih */}
        {(() => {
          if (multiActive) return null;
          const dur = sceneDurationSec ?? scene.durationSec;
          const rect = containerRef.current?.getBoundingClientRect();
          const W = stageSize.width > 0 ? stageSize.width : rect?.width || 1;
          const H = stageSize.height > 0 ? stageSize.height : rect?.height || 1;
          const computeOppositePx = (
            cxPct: number,
            cyPct: number,
            halfW: number,
            halfH: number,
            rotDeg: number,
            sx: number,
            sy: number
          ) => {
            const boxRect = containerRef.current?.getBoundingClientRect();
            const rW = boxRect?.width || W;
            const rH = boxRect?.height || H;
            const cx = (boxRect?.left ?? 0) + (cxPct / 100) * rW;
            const cy = (boxRect?.top ?? 0) + (cyPct / 100) * rH;
            const rad = (rotDeg * Math.PI) / 180;
            const cosR = Math.cos(rad);
            const sinR = Math.sin(rad);
            const hwPx = (halfW / 100) * rW;
            const hhPx = (halfH / 100) * rH;
            const hx = sx * hwPx * cosR - sy * hhPx * sinR;
            const hy = sx * hwPx * sinR + sy * hhPx * cosR;
            return { cx, cy, oppX: cx - hx, oppY: cy - hy };
          };

          const nodes: React.ReactNode[] = [];
          const isGroupMode = activeTab === 'group' && Boolean(selectedGroupId);

          // 1. Layer terpilih / anggota grup
          const handleLayers =
            activeTab === 'layers' && selectedLayerId
              ? scene.layers.filter((l) => l.id === selectedLayerId)
              : isGroupMode
                ? scene.layers.filter((l) => l.groupId === selectedGroupId)
                : [];
          for (const layer of handleLayers) {
            if (!layer.visible) continue;
            const from = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
            const to = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
            if (localTimeSec < from || (to !== null && localTimeSec > to)) continue;
            const tr = evaluateLayerAtTime(layer, scene, localTimeSec, dur);
            const hasBorderFrame =
              resolveObjectBorder(layer, 1).hasFrameEffect || hasActiveFrameEffect(layer.frameEffect);
            const overscan = layer.fitMode === 'cover' && !hasBorderFrame ? 1.3 : 1;
            const half = layerHalfSizePct(
              layer,
              tr.scale * overscan,
              tr.scaleX,
              tr.scaleY
            );
            nodes.push(
              renderUnclippedBoxHandles({
                keyPrefix: `layer-${layer.id}`,
                cxPct: tr.xPct,
                cyPct: tr.yPct,
                halfW: half.halfW,
                halfH: half.halfH,
                rotationDeg: tr.rotationDeg,
                color: 'cyan',
                titleForAxis: () => 'Tarik untuk mengubah skala layer (Alt = dari tengah)',
                onStart: (e, axis, sx, sy) => {
                  beginSnap('layer', layer.id, half.halfW, half.halfH);
                  const { cx, cy, oppX, oppY } = computeOppositePx(
                    tr.xPct,
                    tr.yPct,
                    half.halfW,
                    half.halfH,
                    tr.rotationDeg,
                    sx,
                    sy
                  );
                  setResizeTarget({
                    type: 'layer',
                    id: layer.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    baseScale: tr.scale,
                    baseScaleX: tr.scaleX,
                    baseScaleY: tr.scaleY,
                    baseHalfW: half.halfW,
                    baseHalfH: half.halfH,
                    baseRotation: tr.rotationDeg,
                    baseX: tr.xPct,
                    baseY: tr.yPct,
                    axis,
                    sx,
                    sy,
                    centerX: cx,
                    centerY: cy,
                    oppX,
                    oppY,
                    baseDist: Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy)),
                    groupBase: layer.groupId ? collectGroupMembers(layer.groupId) : undefined,
                  });
                },
              })
            );
          }

          // 2. Bentuk vektor terpilih / anggota grup
          const handleShapes =
            activeTab === 'shape' && selectedShapeId
              ? (scene.shapes || []).filter((s) => s.id === selectedShapeId)
              : isGroupMode
                ? (scene.shapes || []).filter((s) => s.groupId === selectedGroupId)
                : [];
          for (const shape of handleShapes) {
            const linked = resolveLinkedShapeFrame({
              shape,
              scene,
              timeSec: localTimeSec,
              sceneDurationSec: dur,
              aspectRatio,
              mediaAspect: shape.linkedLayerId ? mediaAspectById[shape.linkedLayerId] : undefined,
            });
            const from = typeof shape.visibleFromSec === 'number' ? shape.visibleFromSec : 0;
            const to = shape.visibleToSec ?? null;
            if (linked ? !linked.inRange : localTimeSec < from || (to !== null && localTimeSec > to)) continue;
            const kfs = shape.keyframes || [];
            const kf = !linked && kfs.length > 0 ? evaluateKeyframesAtTime(kfs, localTimeSec) : null;
            const shapeX = linked ? linked.xPct : (kf?.xPct ?? shape.xPct);
            const shapeY = linked ? linked.yPct : (kf?.yPct ?? shape.yPct);
            const shapeW = linked ? linked.widthPct : shape.widthPct;
            const shapeH = linked ? linked.heightPct : shape.heightPct;
            const shapeScale = linked ? linked.scale : Math.max(0, (shape.scale ?? 1) * (kf?.scale ?? 1));
            const shapeRotation = linked ? linked.rotationDeg : (shape.rotationDeg || 0) + (kf?.rotationDeg ?? 0);
            const halfW = (shapeW * shapeScale) / 2;
            const halfH = (shapeH * shapeScale) / 2;
            nodes.push(
              renderUnclippedBoxHandles({
                keyPrefix: `shape-${shape.id}`,
                cxPct: shapeX,
                cyPct: shapeY,
                halfW,
                halfH,
                rotationDeg: shapeRotation,
                color: 'indigo',
                titleForAxis: () => 'Tarik untuk mengatur lebar & tinggi (Shift = kunci rasio, Alt = dari tengah)',
                onStart: (e, axis, sx, sy) => {
                  beginSnap('shape', shape.id, halfW, halfH);
                  setResizeTarget({
                    type: 'shape',
                    id: shape.id,
                    baseW: shape.widthPct,
                    baseH: shape.heightPct,
                    baseX: shapeX,
                    baseY: shapeY,
                    baseScale: shapeScale,
                    baseRotation: shapeRotation,
                    startX: e.clientX,
                    startY: e.clientY,
                    axis,
                    sx,
                    sy,
                    groupBase: shape.groupId ? collectGroupMembers(shape.groupId) : undefined,
                  });
                },
              })
            );
          }

          // 3. Teks terpilih / anggota grup
          if (stageSize.width > 0 && stageSize.height > 0) {
            const handleTexts =
              activeTab === 'text' && selectedTextId
                ? (scene.textOverlays || []).filter((t) => t.id === selectedTextId)
                : isGroupMode
                  ? (scene.textOverlays || []).filter((t) => t.groupId === selectedGroupId)
                  : [];
            for (const textObj of handleTexts) {
              const from = typeof textObj.visibleFromSec === 'number' ? textObj.visibleFromSec : 0;
              const to = typeof textObj.visibleToSec === 'number' ? textObj.visibleToSec : null;
              if (localTimeSec < from || (to !== null && localTimeSec > to)) continue;
              const kf =
                textObj.keyframes && textObj.keyframes.length > 0
                  ? evaluateKeyframesAtTime(textObj.keyframes, localTimeSec)
                  : null;
              const effective = kf
                ? ({ ...textObj, xPct: kf.xPct, yPct: kf.yPct } as typeof textObj)
                : textObj;
              const layout = layoutTitleCard(effective, stageSize, measureTextBrowser);
              if (!layout) continue;
              const scale = Math.max(0, kf?.scale ?? 1);
              const scaleXRatio = kf?.scaleX ?? 1;
              const scaleYRatio = kf?.scaleY ?? 1;
              const rotation = kf?.rotationDeg ?? 0;
              const cxPct = ((layout.boxX + layout.boxWidth / 2) / stageSize.width) * 100;
              const cyPct = ((layout.boxY + layout.boxHeight / 2) / stageSize.height) * 100;
              const halfW = ((layout.boxWidth * scale * scaleXRatio) / 2 / stageSize.width) * 100;
              const halfH = ((layout.boxHeight * scale * scaleYRatio) / 2 / stageSize.height) * 100;
              nodes.push(
                renderUnclippedBoxHandles({
                  keyPrefix: `text-${textObj.id}`,
                  cxPct,
                  cyPct,
                  halfW,
                  halfH,
                  rotationDeg: rotation,
                  color: 'indigo',
                  colorForAxis: (axis) => (axis === 'x' ? 'indigo' : 'cyan'),
                  titleForAxis: (axis) =>
                    axis === 'x'
                      ? 'Tarik untuk mengatur lebar kotak teks'
                      : axis === 'y'
                        ? 'Tarik untuk mengatur skala tinggi teks'
                        : 'Tarik sudut untuk mengatur skala teks proporsional (Alt = dari tengah)',
                  onStart: (e, axis, sx, sy) => {
                    beginSnap('text', textObj.id, halfW, halfH);
                    if (axis === 'x') {
                      setResizeTarget({
                        type: 'text',
                        id: textObj.id,
                        baseW: textObj.widthPct ?? 86,
                        baseX: cxPct,
                        baseY: cyPct,
                        baseHalfW: halfW,
                        baseHalfH: halfH,
                        baseScale: scale,
                        baseScaleX: scaleXRatio,
                        baseRotation: rotation,
                        startX: e.clientX,
                        startY: e.clientY,
                        sx,
                        groupBase: textObj.groupId ? collectGroupMembers(textObj.groupId) : undefined,
                      });
                    } else {
                      const { cx, cy, oppX, oppY } = computeOppositePx(
                        cxPct,
                        cyPct,
                        halfW,
                        halfH,
                        rotation,
                        sx,
                        sy
                      );
                      setResizeTarget({
                        type: 'textScale',
                        id: textObj.id,
                        baseScale: scale,
                        baseScaleX: scaleXRatio,
                        baseScaleY: scaleYRatio,
                        baseHalfW: halfW,
                        baseHalfH: halfH,
                        baseRotation: rotation,
                        baseX: cxPct,
                        baseY: cyPct,
                        startX: e.clientX,
                        startY: e.clientY,
                        centerX: cx,
                        centerY: cy,
                        oppX,
                        oppY,
                        baseDist: Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy)),
                        axis,
                        sx,
                        sy,
                        groupBase: textObj.groupId ? collectGroupMembers(textObj.groupId) : undefined,
                      });
                    }
                  },
                })
              );
            }
          }

          // 4. Kotak subtitle terpilih
          if (activeTab === 'subtitle' && stageSize.width > 0 && stageSize.height > 0) {
            const subLayout = layoutSubtitle(
              scene.subtitle,
              stageSize,
              measureTextBrowser,
              localTimeSec,
              getSubtitleDisplayDurationSec(scene.durationSec, scene.audio?.durationSec),
              scene.narrationText,
              scene.audio?.wordTimings,
              resolveVoiceoverStartSec(scene)
            );
            if (subLayout) {
              const sub = scene.subtitle;
              const actualW = (subLayout.boxWidth / stageSize.width) * 100;
              const actualH = (subLayout.boxHeight / stageSize.height) * 100;
              const cxPct = ((subLayout.boxX + subLayout.boxWidth / 2) / stageSize.width) * 100;
              const cyPct = ((subLayout.boxY + subLayout.boxHeight / 2) / stageSize.height) * 100;
              nodes.push(
                renderUnclippedBoxHandles({
                  keyPrefix: 'subtitle-box',
                  cxPct,
                  cyPct,
                  halfW: actualW / 2,
                  halfH: actualH / 2,
                  rotationDeg: 0,
                  color: 'indigo',
                  titleForAxis: () => 'Tarik untuk mengatur lebar & tinggi kotak subtitle (Shift = kunci rasio)',
                  onStart: (e, axis, sx, sy) => {
                    beginSnap('subtitle', undefined, actualW / 2, actualH / 2);
                    setResizeTarget({
                      type: 'subtitle',
                      baseW: actualW,
                      baseH: actualH,
                      baseX: sub.xPct,
                      baseY: sub.yPct,
                      startX: e.clientX,
                      startY: e.clientY,
                      axis,
                      sx,
                      sy,
                    });
                  },
                })
              );
            }
          }

          return nodes.length > 0 ? <>{nodes}</> : null;
        })()}

        {/* Garis bantu snap saat objek digeser atau diubah ukurannya (Alt = nonaktifkan snap drag) */}
        {(dragTarget || resizeTarget) && (snapGuides.x !== null || snapGuides.y !== null) && (
          <div
            aria-hidden="true"
            data-testid="snap-guides"
            data-snap-x={snapGuides.x !== null ? String(snapGuides.x) : ''}
            data-snap-y={snapGuides.y !== null ? String(snapGuides.y) : ''}
            className="pointer-events-none absolute inset-0 z-30"
          >
            {snapGuides.x !== null && (
              <div
                className="absolute bottom-0 top-0 w-px bg-cyan-300 shadow-[0_0_4px_rgba(103,232,249,0.9)]"
                style={{ left: `${snapGuides.x}%` }}
              />
            )}
            {snapGuides.y !== null && (
              <div
                className="absolute left-0 right-0 h-px bg-cyan-300 shadow-[0_0_4px_rgba(103,232,249,0.9)]"
                style={{ top: `${snapGuides.y}%` }}
              />
            )}
          </div>
        )}

        {/* Rule-of-thirds & center crosshair guides */}
        {showGuides && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20">
            <div className="absolute inset-y-0 left-1/3 w-px bg-cyan-300/25" />
            <div className="absolute inset-y-0 left-2/3 w-px bg-cyan-300/25" />
            <div className="absolute inset-x-0 top-1/3 h-px bg-cyan-300/25" />
            <div className="absolute inset-x-0 top-2/3 h-px bg-cyan-300/25" />
            <div className="absolute inset-y-0 left-1/2 w-px border-l border-dashed border-white/25" />
            <div className="absolute inset-x-0 top-1/2 h-px border-t border-dashed border-white/25" />
            <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-300/50" />
          </div>
        )}

        {/* Safe Zone Overlay (Reels/Shorts/TikTok & Broadcast Action Safe) */}
        {showSafeZones && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20">
            <div
              className="absolute border border-dashed border-amber-400/55 bg-amber-400/[0.02]"
              style={{
                top: isPortrait ? '12%' : '6%',
                bottom: isPortrait ? '18%' : '8%',
                left: isPortrait ? '6%' : '5%',
                right: isPortrait ? '14%' : '5%',
              }}
            >
              <span className="absolute left-1.5 top-1 font-mono text-[8px] font-semibold uppercase tracking-wider text-amber-300/80">
                SAFE ZONE {isPortrait ? '9:16' : '16:9'}
              </span>
            </div>
            {isPortrait && (
              <>
                <div className="absolute inset-x-0 top-0 h-[12%] border-b border-amber-400/25 bg-black/25" />
                <div className="absolute inset-x-0 bottom-0 h-[18%] border-t border-amber-400/25 bg-black/25" />
                <div className="absolute bottom-[18%] right-0 top-[12%] w-[14%] border-l border-amber-400/25 bg-black/20" />
              </>
            )}
          </div>
        )}

        {/* Mid-transition veil (used by "Redup ke Hitam") */}
        {transitionActive && transitionFrame.veilOpacity > 0.001 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundColor: transitionFrame.veilColor,
              opacity: transitionFrame.veilOpacity,
            }}
          />
        )}

        {/* Interactive Camera Framing Overlay */}
        {cameraEditMode && !subtitleFocus && (
          <div
            ref={cameraOverlayRef}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const cam = evaluateCameraAtTime(scene, localTimeSec);
              cameraDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                basePanX: cam.panX,
                basePanY: cam.panY,
                zoom: cam.zoom,
              };
            }}
            className="absolute inset-0 z-40 cursor-grab touch-none border-2 border-dashed border-sky-400/75 bg-sky-500/[0.03] active:cursor-grabbing"
            title="Mode Kamera Kanvas: Seret untuk Pan X/Y · Scroll untuk Zoom"
          >
            <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1.5 rounded border border-sky-400/60 bg-[#090B10]/85 px-2 py-1 font-mono text-[10px] text-sky-200 shadow-lg backdrop-blur-xs">
              <Camera className="h-3 w-3 text-sky-400" />
              <span>
                Kamera · P {cameraEvalNow.panX.toFixed(0)}%,{cameraEvalNow.panY.toFixed(0)}% · Z{' '}
                {cameraEvalNow.zoom.toFixed(2)}x · {cameraEvalNow.tilt.toFixed(1)}°
              </span>
              <span className="hidden text-slate-400 sm:inline">· Seret Pan · Scroll Zoom</span>
            </div>
          </div>
        )}
      </div>
        </div>
      </div>
    </div>
  );
}
