import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Flag,
  GripVertical,
  Magnet,
  Maximize2,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CameraKeyframe,
  ComicScene,
  LayerKeyframe,
  ObjectTransitionConfig,
  SceneLayer,
  SceneMarker,
} from '../../shared/comicTypes';
import {
  OBJECT_TRANSITION_OPTIONS,
  getEffectiveObjectTransitionDurations,
  resolveObjectTransition,
  resolveSceneTransition,
} from '../../shared/sceneTransitions';
import { useAudioWaveform } from '../../utils/audioWaveform';
import type { SceneTimelineSpan } from '../../utils/gaplessAudioScheduler';
import {
  collectTimelineSnapTargets,
  snapTimelineClipRange,
  snapTimelinePoint,
} from '../../shared/objectTimeline';
import { registerSingleAudioElement } from '../../utils/singleAudioPreview';

function AudioClipWaveform({ src }: { src?: string }) {
  const peaks = useAudioWaveform(src, 72);
  if (!peaks || peaks.length === 0) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-2 inset-y-1 flex items-center gap-[1.5px] overflow-hidden opacity-45"
    >
      {peaks.map((peak, idx) => (
        <span
          key={idx}
          className="min-w-[1.5px] flex-1 rounded-full bg-emerald-200"
          style={{ height: `${Math.round(peak * 100)}%` }}
        />
      ))}
    </div>
  );
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

interface TimelinePanelProps {
  scenes: ComicScene[];
  spans: SceneTimelineSpan[];
  totalDurationSec: number;
  globalTimeSec: number;
  activeSceneIndex: number;
  localTimeSec: number;
  activeSceneDuration: number;
  isPlaying: boolean;
  loopMode: 'off' | 'scene' | 'all';
  playbackRate?: number;
  onChangePlaybackRate?: (rate: number) => void;
  selectedLayer: SceneLayer | null;
  selectedTextId?: string | null;
  selectedShapeId?: string | null;
  selectedKeyframeId: string | null;
  onSelectLayerId?: (layerId: string) => void;
  onSelectTextId?: (textId: string) => void;
  onSelectShapeId?: (shapeId: string) => void;
  onSelectGroupId?: (groupId: string) => void;
  onSelectAudioId?: (audioId: string) => void;
  onUpdateAudioObject?: (audioId: string, patch: { startSec?: number; durationSec?: number }) => void;
  onUpdateObjectVisibility?: (objectId: string, type: 'layer' | 'text' | 'shape', patch: { visibleFromSec?: number; visibleToSec?: number | null }) => void;
  onToggleObjectVisible?: (type: 'layer' | 'text', id: string) => void;
  onToggleAudioMute?: (id: string) => void;
  onDeleteObject?: (type: 'layer' | 'text' | 'audio' | 'shape', id: string) => void;
  onTogglePlay: () => void;
  onReplayScene?: () => void;
  onReorderObject?: (
    type: 'layer' | 'text' | 'shape' | 'audio',
    fromId: string,
    toId: string
  ) => void;
  onChangeLoopMode: (mode: 'off' | 'scene' | 'all') => void;
  onScrubGlobal: (globalSec: number) => void;
  onScrubLocal: (localSec: number) => void;
  onSelectScene: (index: number) => void;
  onAddKeyframeAtCurrent: () => void;
  onAddKeyframeAtTime?: (objectId: string, timeSec: number) => void;
  onUpdateKeyframeTime?: (layerId: string, keyframeId: string, timeSec: number) => void;
  onResetKeyframes: () => void;
  onClearKeyframes?: () => void;
  onSelectKeyframe: (kf: LayerKeyframe) => void;
  onKeyframeSelect?: () => void;
  onDeleteKeyframe: (kfId: string) => void;
  onUpdateSubtitleCues?: (cues: SubtitleCue[]) => void;
  /** Patokan waktu (momentum/shot atau potongan subtitle) di dalam adegan. */
  markers?: SceneMarker[];
  onAddMarkerAtTime?: (timeSec: number, kind?: 'shot' | 'subtitle') => void;
  onAddMarkersBatch?: (items: Array<{ timeSec: number; kind?: 'shot' | 'subtitle'; label?: string }>) => void;
  onUpdateMarker?: (id: string, patch: Partial<SceneMarker>) => void;
  onDeleteMarker?: (id: string) => void;
  onJumpStop?: (direction: -1 | 1) => void;
  /** Keyframe animasi kamera adegan. */
  isCameraSelected?: boolean;
  selectedCameraKfId?: string | null;
  onSelectCamera?: () => void;
  onAddCameraKeyframeAtTime?: (timeSec: number) => void;
  onUpdateCameraKeyframeTime?: (kfId: string, timeSec: number) => void;
  onSelectCameraKeyframe?: (kf: CameraKeyframe) => void;
  onDeleteCameraKeyframe?: (kfId: string) => void;
  onClearCameraKeyframes?: () => void;
  /** Ubah durasi transisi adegan aktif lewat zona transisi di timeline. */
  onUpdateTransitionDuration?: (durationSec: number) => void;
  autoKeyframe?: boolean;
  onToggleAutoKeyframe?: () => void;
  onToggleGroupCollapsed?: (groupId: string) => void;
  onAddGroupKeyframeAtTime?: (groupId: string, timeSec: number) => void;
  onUpdateGroupKeyframeTime?: (groupId: string, oldTime: number, newTime: number) => void;
  onDeleteGroupKeyframeAtTime?: (groupId: string, timeSec: number) => void;
  /** Mode fokus subtitle: tampilkan hanya ruler, patokan, Narasi VO, dan track Subtitle Cue. */
  subtitleOnly?: boolean;
  /** Mode fokus timeline aktif ('all' | 'subtitle' | 'animation'). */
  focusMode?: 'all' | 'subtitle' | 'animation';
  /** Jenis fokus workspace saat ini agar tombol "Tampilkan Semua" tetap muncul. */
  workspaceFocusKind?: 'subtitle' | 'animation' | null;
  showAllTracks?: boolean;
  onToggleShowAllTracks?: () => void;
  snapEnabled?: boolean;
  onToggleSnap?: () => void;
}

const MIN_PX_PER_SEC = 8;
const MAX_PX_PER_SEC = 640;
const RULER_HEIGHT = 28;
const LAYER_TRACK_HEIGHT = 44;
const GROUP_ROW_HEIGHT = 26;
const MARKER_LANE_HEIGHT = 28;
const VO_TRACK_HEIGHT = 34;
const SUBTITLE_TRACK_HEIGHT = 54;
const MARKER_COLOR_OPTIONS = ['#F59E0B', '#38BDF8', '#34D399', '#FB7185', '#A78BFA'];

function formatTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function formatRulerLabel(sec: number, step: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  if (step < 1) {
    return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
  }
  return `${mins}:${String(Math.round(rem)).padStart(2, '0')}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundTime(value: number, step: number): number {
  return Math.round(value / step) * step;
}

type DragState =
  | { kind: 'scrub' }
  | { kind: 'marker'; markerId: string; grabOffset: number }
  | { kind: 'keyframe'; layerId: string; keyframeId: string }
  | { kind: 'camera-keyframe'; keyframeId: string }
  | { kind: 'group-keyframe'; groupId: string; time: number; current: number }
  | { kind: 'cue-move'; cueId: string; grabOffset: number; length: number }
  | { kind: 'cue-start'; cueId: string }
  | { kind: 'cue-end'; cueId: string }
  | { kind: 'audio-move'; audioId: string; grabOffset: number; length: number }
  | { kind: 'audio-start'; audioId: string }
  | { kind: 'audio-end'; audioId: string }
  | { kind: 'vis-move'; objectId: string; objType: 'layer' | 'text' | 'shape'; grabOffset: number; length: number }
  | { kind: 'vis-start'; objectId: string; objType: 'layer' | 'text' | 'shape' }
  | { kind: 'vis-end'; objectId: string; objType: 'layer' | 'text' | 'shape' };

export function TimelinePanel({
  scenes,
  spans,
  totalDurationSec,
  globalTimeSec,
  activeSceneIndex,
  localTimeSec,
  activeSceneDuration,
  isPlaying,
  loopMode,
  playbackRate = 1,
  onChangePlaybackRate,
  selectedLayer,
  selectedTextId,
  selectedShapeId,
  selectedKeyframeId,
  onSelectLayerId,
  onSelectTextId,
  onSelectShapeId,
  onSelectGroupId,
  onSelectAudioId,
  onUpdateAudioObject,
  onUpdateObjectVisibility,
  onToggleObjectVisible,
  onToggleAudioMute,
  onDeleteObject,
  onTogglePlay,
  onReplayScene,
  onReorderObject,
  onChangeLoopMode,
  onScrubGlobal,
  onScrubLocal,
  onSelectScene,
  onAddKeyframeAtCurrent,
  onAddKeyframeAtTime,
  onUpdateKeyframeTime,
  onResetKeyframes,
  onClearKeyframes,
  onSelectKeyframe,
  onDeleteKeyframe,
  onUpdateSubtitleCues,
  markers = [],
  onAddMarkerAtTime,
  onAddMarkersBatch,
  onUpdateMarker,
  onDeleteMarker,
  onJumpStop,
  isCameraSelected = false,
  selectedCameraKfId = null,
  onSelectCamera,
  onAddCameraKeyframeAtTime,
  onUpdateCameraKeyframeTime,
  onSelectCameraKeyframe,
  onDeleteCameraKeyframe,
  onClearCameraKeyframes,
  onUpdateTransitionDuration,
  autoKeyframe = true,
  onToggleAutoKeyframe,
  onToggleGroupCollapsed,
  onAddGroupKeyframeAtTime,
  onUpdateGroupKeyframeTime,
  onDeleteGroupKeyframeAtTime,
  onKeyframeSelect,
  subtitleOnly = false,
  focusMode,
  workspaceFocusKind = null,
  showAllTracks = false,
  onToggleShowAllTracks,
  snapEnabled = true,
  onToggleSnap,
}: TimelinePanelProps) {
  const activeScene = scenes[activeSceneIndex];
  const duration = Math.max(0.2, activeSceneDuration);
  const effectiveFocusMode: 'all' | 'subtitle' | 'animation' =
    focusMode ?? (subtitleOnly ? 'subtitle' : 'all');
  const isSubtitleFocus = effectiveFocusMode === 'subtitle';
  const isAnimationFocus = effectiveFocusMode === 'animation';

  const shotMarkers = useMemo(
    () => markers.filter((m) => m.kind !== 'subtitle'),
    [markers]
  );
  const subtitleMarkers = useMemo(
    () => markers.filter((m) => m.kind === 'subtitle'),
    [markers]
  );

  const showShotMarkerLane = !isSubtitleFocus;
  const showSubtitleMarkerLane =
    isSubtitleFocus || effectiveFocusMode === 'all' || subtitleMarkers.length > 0;
  const showCameraTrack = !isSubtitleFocus;
  const showObjectRows = !isSubtitleFocus;
  const showSubtitleTrack = !isAnimationFocus;
  const visibleMarkers = useMemo(
    () =>
      markers.filter((m) =>
        m.kind === 'subtitle' ? showSubtitleMarkerLane : showShotMarkerLane
      ),
    [markers, showSubtitleMarkerLane, showShotMarkerLane]
  );

  const manualSubtitle = activeScene?.subtitle?.timelineMode === 'manual';
  const cues = activeScene?.subtitle?.cues ?? [];
  const cameraKeyframes = activeScene?.cameraKeyframes ?? [];
  const subtitleRowHeight = isSubtitleFocus ? 74 : SUBTITLE_TRACK_HEIGHT;

  const [pxPerSec, setPxPerSec] = useState(110);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [snapMarkerId, setSnapMarkerId] = useState<string | null>(null);
  const [snapGuideTimeSec, setSnapGuideTimeSec] = useState<number | null>(null);
  const [markerEditor, setMarkerEditor] = useState<{
    id: string;
    label: string;
    timeSec: number;
    color: string;
    kind: 'shot' | 'subtitle';
  } | null>(null);
  const [cueEditor, setCueEditor] = useState<{
    mode: 'new' | 'edit';
    id: string;
    text: string;
    start: number;
    end: number;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const cueTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const mainNarrationRef = useRef<HTMLAudioElement | null>(null);
  const [mainNarrationPlaying, setMainNarrationPlaying] = useState(false);
  const [narrationLoop, setNarrationLoop] = useState(false);
  const [narrationRate, setNarrationRate] = useState(1);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const rowDragRef = useRef<{
    type: 'layer' | 'text' | 'shape' | 'audio';
    id: string;
    groupId: string | null;
  } | null>(null);
  const [narrationPlaying, setNarrationPlaying] = useState(false);
  const [narrationSelection, setNarrationSelection] = useState('');
  const narrationText = activeScene?.narrationText ?? '';
  const cuesRef = useRef<SubtitleCue[]>(cues);
  const localTimeRef = useRef(localTimeSec);
  localTimeRef.current = localTimeSec;

  useEffect(() => {
    cuesRef.current = cues;
  }, [cues]);

  // Pemutar narasi mandiri: reset saat adegan/audio berganti.
  useEffect(() => {
    const audio = mainNarrationRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audio.playbackRate = narrationRate;
    }
    setMainNarrationPlaying(false);
    // narrationRate sengaja tidak masuk agar pergantian kecepatan tidak me-reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScene?.id, activeScene?.audio?.src]);

  useEffect(() => {
    if (mainNarrationRef.current) {
      mainNarrationRef.current.playbackRate = narrationRate;
    }
  }, [narrationRate]);

  // Jangan mainkan narasi mandiri bersamaan dengan pemutaran adegan.
  useEffect(() => {
    if (!isPlaying) return;
    const audio = mainNarrationRef.current;
    if (audio) {
      audio.pause();
      setMainNarrationPlaying(false);
    }
  }, [isPlaying]);

  const toggleMainNarration = () => {
    const audio = mainNarrationRef.current;
    if (!audio) return;
    if (mainNarrationPlaying) {
      audio.pause();
      return;
    }
    if (isPlaying) onTogglePlay();
    const startAt = localTimeSec >= duration - 0.05 ? 0 : clamp(localTimeSec, 0, duration);
    if (Math.abs(audio.currentTime - startAt) > 0.15) audio.currentTime = startAt;
    audio.playbackRate = narrationRate;
    void audio.play().catch(() => setMainNarrationPlaying(false));
  };

  const replayMainNarration = () => {
    const audio = mainNarrationRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    audio.playbackRate = narrationRate;
    if (isPlaying) onTogglePlay();
    void audio.play().catch(() => setMainNarrationPlaying(false));
  };

  // Saat mendengarkan narasi mandiri, playhead ikut bergerak agar patokan (M)
  // tercatat pada waktu narasi yang sedang terdengar.
  useEffect(() => {
    if (!mainNarrationPlaying) return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 33) return;
      last = now;
      const audio = mainNarrationRef.current;
      if (!audio) return;
      onScrubLocal(clamp(audio.currentTime, 0, duration));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mainNarrationPlaying, onScrubLocal, duration]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      // Kurangi lebar kolom label kiri (sticky) agar "Fit" pas dengan area timeline.
      const labelCol = el.firstElementChild as HTMLElement | null;
      const labelWidth = labelCol ? labelCol.getBoundingClientRect().width : 176;
      setViewportWidth(Math.max(0, el.clientWidth - labelWidth));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Jaga playhead tetap terlihat: gulir timeline otomatis saat garis playhead
  // mencapai tepi box timeline, agar scrollbar ikut bergeser.
  // Hanya bereaksi terhadap perubahan waktu, jadi scroll manual tidak dilawan.
  useEffect(() => {
    const container = containerRef.current;
    const scroll = scrollRef.current;
    if (!container || !scroll) return;
    // Saat menggeser objek/patokan, jangan auto-scroll: posisi konten yang
    // bergeser membuat waktu hasil hitungan pointer meloncat.
    if (dragRef.current) return;
    // Posisi kiri konten timeline relatif terhadap container (setelah kolom label).
    // Diukur langsung karena offsetLeft elemen tidak stabil (offsetParent bukan container).
    const baseLeft = scroll.getBoundingClientRect().left - container.getBoundingClientRect().left + container.scrollLeft;
    const viewportWidth = Math.max(0, container.clientWidth - baseLeft);
    const playheadX = baseLeft + localTimeRef.current * pxPerSec;
    const screenX = playheadX - container.scrollLeft;
    const rightEdge = container.clientWidth - 8;
    const leftEdge = baseLeft + 8;
    if (screenX > rightEdge || screenX < leftEdge) {
      container.scrollLeft = Math.max(0, playheadX - (baseLeft + viewportWidth * 0.3));
    }
  }, [localTimeSec, pxPerSec]);

  const userZoomedRef = useRef(false);

  const contentWidth = Math.max(320, duration * pxPerSec);

  const tickSteps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  const majorStep = useMemo(
    () => tickSteps.find((step) => step * pxPerSec >= 72) ?? 120,
    [pxPerSec]
  );
  const minorStep = majorStep / 5;

  const ticks = useMemo(() => {
    const list: number[] = [];
    const total = Math.ceil(duration / minorStep) + 1;
    for (let i = 0; i <= total; i++) {
      const t = Math.round(i * minorStep * 1000) / 1000;
      if (t > duration + 0.0001) break;
      list.push(t);
    }
    return list;
  }, [duration, minorStep]);

  const isMajorTick = (t: number) =>
    Math.abs(t / majorStep - Math.round(t / majorStep)) < 1e-6;

  const getTimeFromClientX = useCallback(
    (clientX: number, snapStep = 0): number => {
      const rect = contentRef.current?.getBoundingClientRect();
      if (!rect) return 0;
      const raw = clamp((clientX - rect.left) / pxPerSec, 0, duration);
      return snapStep > 0 ? roundTime(raw, snapStep) : raw;
    },
    [duration, pxPerSec]
  );

  // Snap ke patokan, playhead, tepi objek, keyframe, klip audio, dan cue subtitle.
  // Tahan Alt atau matikan magnet snap untuk bebas tanpa snap (0.01s).
  const snapDragTime = useCallback(
    (
      raw: number,
      fine: boolean,
      options?: {
        excludeMarkerId?: string;
        excludeObjectId?: string;
        excludeAudioId?: string;
        excludeCueId?: string;
        excludeKeyframeId?: string;
        includePlayhead?: boolean;
      }
    ) => {
      const useMagnet = snapEnabled && !fine;
      const targets = useMagnet
        ? collectTimelineSnapTargets({
            scene: activeScene,
            durationSec: duration,
            visibleMarkers,
            playheadSec: localTimeRef.current,
            includePlayhead: options?.includePlayhead ?? true,
            excludeMarkerId: options?.excludeMarkerId,
            excludeObjectId: options?.excludeObjectId,
            excludeAudioId: options?.excludeAudioId,
            excludeCueId: options?.excludeCueId,
            excludeKeyframeId: options?.excludeKeyframeId,
          })
        : [];
      const res = snapTimelinePoint(
        raw,
        targets,
        8 / pxPerSec,
        useMagnet,
        fine ? 0.01 : 0.05
      );
      setSnapMarkerId(res.snappedTarget?.markerId ?? null);
      setSnapGuideTimeSec(res.guideTimeSec);
      return res.timeSec;
    },
    [snapEnabled, activeScene, duration, visibleMarkers, pxPerSec]
  );

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (Math.abs(e.clientX - dragStartXRef.current) > 3) dragMovedRef.current = true;
      const rawTime = getTimeFromClientX(e.clientX);
      const fine = e.altKey;
      const useMagnet = snapEnabled && !fine;
      const thresholdSec = 8 / pxPerSec;

      if (drag.kind === 'scrub') {
        onScrubLocal(
          clamp(
            snapDragTime(rawTime, fine, { includePlayhead: false }),
            0,
            duration
          )
        );
        return;
      }

      if (drag.kind === 'marker') {
        const snapped = clamp(
          snapDragTime(rawTime + drag.grabOffset, fine, { excludeMarkerId: drag.markerId }),
          0,
          duration
        );
        onScrubLocal(snapped);
        onUpdateMarker?.(drag.markerId, { timeSec: roundTime(snapped, 0.01) });
        return;
      }

      if (drag.kind === 'keyframe') {
        const snapped = clamp(
          snapDragTime(rawTime, fine, { excludeKeyframeId: drag.keyframeId }),
          0,
          duration
        );
        onScrubLocal(snapped);
        onUpdateKeyframeTime?.(drag.layerId, drag.keyframeId, snapped);
        return;
      }

      if (drag.kind === 'camera-keyframe') {
        const snapped = clamp(
          snapDragTime(rawTime, fine, { excludeKeyframeId: drag.keyframeId }),
          0,
          duration
        );
        onScrubLocal(snapped);
        onUpdateCameraKeyframeTime?.(drag.keyframeId, snapped);
        return;
      }

      if (drag.kind === 'group-keyframe') {
        const snapped = clamp(snapDragTime(rawTime, fine), 0, duration);
        if (Math.abs(snapped - drag.current) > 0.001) {
          onScrubLocal(snapped);
          onUpdateGroupKeyframeTime?.(drag.groupId, drag.current, snapped);
          drag.current = snapped;
        }
        return;
      }

      if (drag.kind === 'audio-move' || drag.kind === 'audio-start' || drag.kind === 'audio-end') {
        const audio = (activeSceneForObjects?.audioObjects || []).find((a: any) => a.id === drag.audioId);
        if (audio && onUpdateAudioObject) {
          const start0 = Number(audio.startSec ?? 0);
          const len0 = Math.max(0.2, Number(audio.durationSec ?? 2));
          const end0 = start0 + len0;
          if (drag.kind === 'audio-move') {
            const targets = useMagnet
              ? collectTimelineSnapTargets({
                  scene: activeScene,
                  durationSec: duration,
                  visibleMarkers,
                  playheadSec: localTimeRef.current,
                  includePlayhead: true,
                  excludeAudioId: drag.audioId,
                })
              : [];
            const clipRes = snapTimelineClipRange(
              rawTime - drag.grabOffset,
              drag.length,
              duration,
              targets,
              thresholdSec,
              useMagnet,
              fine ? 0.01 : 0.05
            );
            setSnapMarkerId(clipRes.snappedTarget?.markerId ?? null);
            setSnapGuideTimeSec(clipRes.guideTimeSec);
            onScrubLocal(clipRes.startSec);
            onUpdateAudioObject(drag.audioId, {
              startSec: roundTime(clipRes.startSec, 0.01),
              durationSec: roundTime(drag.length, 0.01),
            });
          } else if (drag.kind === 'audio-start') {
            const snapped = clamp(snapDragTime(rawTime, fine, { excludeAudioId: drag.audioId }), 0, duration);
            const start = clamp(snapped, 0, Math.max(0, end0 - 0.1));
            onScrubLocal(start);
            onUpdateAudioObject(drag.audioId, {
              startSec: roundTime(start, 0.01),
              durationSec: roundTime(Math.max(0.1, end0 - start), 0.01),
            });
          } else {
            const snapped = clamp(snapDragTime(rawTime, fine, { excludeAudioId: drag.audioId }), 0, duration);
            const end = clamp(snapped, Math.min(duration, start0 + 0.1), duration);
            onUpdateAudioObject(drag.audioId, {
              durationSec: roundTime(Math.max(0.1, end - start0), 0.01),
            });
          }
        }
        return;
      }

      if (drag.kind === 'vis-move' || drag.kind === 'vis-start' || drag.kind === 'vis-end') {
        const obj = trackObjects.find(
          (o) =>
            o.id === drag.objectId &&
            (o.type === 'layer' || o.type === 'text' || o.type === 'shape')
        );
        if (obj && onUpdateObjectVisibility) {
          const from0 = Number(obj.visibleFromSec ?? 0);
          const to0 = obj.visibleToSec == null ? duration : Number(obj.visibleToSec);
          if (drag.kind === 'vis-move') {
            const targets = useMagnet
              ? collectTimelineSnapTargets({
                  scene: activeScene,
                  durationSec: duration,
                  visibleMarkers,
                  playheadSec: localTimeRef.current,
                  includePlayhead: true,
                  excludeObjectId: drag.objectId,
                })
              : [];
            const clipRes = snapTimelineClipRange(
              rawTime - drag.grabOffset,
              drag.length,
              duration,
              targets,
              thresholdSec,
              useMagnet,
              fine ? 0.01 : 0.05
            );
            setSnapMarkerId(clipRes.snappedTarget?.markerId ?? null);
            setSnapGuideTimeSec(clipRes.guideTimeSec);
            const end = Math.min(duration, clipRes.startSec + drag.length);
            onScrubLocal(clipRes.startSec);
            onUpdateObjectVisibility(drag.objectId, drag.objType, {
              visibleFromSec: roundTime(clipRes.startSec, 0.01),
              visibleToSec: roundTime(end, 0.01),
            });
          } else if (drag.kind === 'vis-start') {
            const snapped = clamp(snapDragTime(rawTime, fine, { excludeObjectId: drag.objectId }), 0, duration);
            const start = clamp(snapped, 0, Math.max(0, to0 - 0.1));
            onScrubLocal(start);
            onUpdateObjectVisibility(drag.objectId, drag.objType, { visibleFromSec: roundTime(start, 0.01) });
          } else {
            const snapped = clamp(snapDragTime(rawTime, fine, { excludeObjectId: drag.objectId }), 0, duration);
            const end = clamp(snapped, Math.min(duration, from0 + 0.1), duration);
            onUpdateObjectVisibility(drag.objectId, drag.objType, { visibleToSec: roundTime(end, 0.01) });
          }
        }
        return;
      }

      const current = cuesRef.current;
      const cue = current.find((c) => c.id === drag.cueId);
      if (!cue) return;

      let next = current;
      if (drag.kind === 'cue-move') {
        const targets = useMagnet
          ? collectTimelineSnapTargets({
              scene: activeScene,
              durationSec: duration,
              visibleMarkers,
              playheadSec: localTimeRef.current,
              includePlayhead: true,
              excludeCueId: drag.cueId,
            })
          : [];
        const clipRes = snapTimelineClipRange(
          rawTime - drag.grabOffset,
          drag.length,
          duration,
          targets,
          thresholdSec,
          useMagnet,
          fine ? 0.01 : 0.05
        );
        setSnapMarkerId(clipRes.snappedTarget?.markerId ?? null);
        setSnapGuideTimeSec(clipRes.guideTimeSec);
        const start = clipRes.startSec;
        const end = clamp(start + drag.length, 0.05, duration);
        onScrubLocal(start);
        next = current.map((c) =>
          c.id === drag.cueId ? { ...c, start: roundTime(start, 0.01), end: roundTime(end, 0.01) } : c
        );
      } else if (drag.kind === 'cue-start') {
        const snapped = clamp(snapDragTime(rawTime, fine, { excludeCueId: drag.cueId }), 0, duration);
        const start = clamp(snapped, 0, Math.max(0, cue.end - 0.05));
        onScrubLocal(start);
        next = current.map((c) =>
          c.id === drag.cueId ? { ...c, start: roundTime(start, 0.01) } : c
        );
      } else {
        const snapped = clamp(snapDragTime(rawTime, fine, { excludeCueId: drag.cueId }), 0, duration);
        const end = clamp(snapped, Math.min(duration, cue.start + 0.05), duration);
        onScrubLocal(end);
        next = current.map((c) =>
          c.id === drag.cueId ? { ...c, end: roundTime(end, 0.01) } : c
        );
      }

      onUpdateSubtitleCues?.([...next].sort((a, b) => a.start - b.start));
    };

    const handleUp = () => {
      const drag = dragRef.current;
      // Klik singkat (tanpa geser) pada blok cue membuka popup editor subtitle.
      if (drag?.kind === 'cue-move' && !dragMovedRef.current) {
        const cue = cuesRef.current.find((c) => c.id === drag.cueId);
        if (cue) {
          setNarrationSelection('');
          setCueEditor({
            mode: 'edit',
            id: cue.id,
            text: cue.text,
            start: cue.start,
            end: cue.end,
          });
        }
      }
      dragRef.current = null;
      dragMovedRef.current = false;
      setSnapMarkerId(null);
      setSnapGuideTimeSec(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [
    duration,
    getTimeFromClientX,
    onScrubLocal,
    onUpdateKeyframeTime,
    onUpdateCameraKeyframeTime,
    onUpdateSubtitleCues,
    snapDragTime,
    onUpdateMarker,
    snapEnabled,
    pxPerSec,
    activeScene,
    visibleMarkers,
  ]);

  const beginScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = { kind: 'scrub' };
    onScrubLocal(clamp(snapDragTime(getTimeFromClientX(e.clientX), false), 0, duration));
  };

  // Buka popup untuk cue baru pada waktu tertentu (default: posisi playhead).
  const openNewCueEditor = (atSec: number) => {
    if (!onUpdateSubtitleCues) return;
    const start = clamp(atSec, 0, Math.max(0, duration - 0.2));
    const end = clamp(start + 2, start + 0.2, duration);
    setNarrationSelection('');
    setCueEditor({
      mode: 'new',
      id: `cue-${Date.now()}`,
      text: '',
      start: roundTime(start, 0.01),
      end: roundTime(end, 0.01),
    });
  };

  const addCueAtPlayhead = () => openNewCueEditor(localTimeSec);

  /** Bagi teks secara proporsional mengikuti batas kata terdekat. */
  const splitTextAtRatio = (text: string, ratio: number): [string, string] => {
    const clean = text.trim();
    if (!clean) return ['', ''];
    const words = clean.split(/\s+/);
    if (words.length <= 1) return [clean, ''];
    const cutWords = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
    return [words.slice(0, cutWords).join(' '), words.slice(cutWords).join(' ')];
  };

  const canSplitCueAtPlayhead = useMemo(
    () => cues.some((c) => localTimeSec > c.start + 0.08 && localTimeSec < c.end - 0.08),
    [cues, localTimeSec]
  );

  const splitCueAtTime = (cutSec: number) => {
    if (!onUpdateSubtitleCues) return;
    const target = cuesRef.current.find((c) => cutSec > c.start + 0.08 && cutSec < c.end - 0.08);
    if (!target) return;
    const splitT = roundTime(cutSec, 0.01);
    const ratio = (splitT - target.start) / Math.max(0.01, target.end - target.start);
    const [leftText, rightText] = splitTextAtRatio(target.text, ratio);
    const first: SubtitleCue = {
      id: target.id,
      start: target.start,
      end: splitT,
      text: leftText,
    };
    const second: SubtitleCue = {
      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      start: splitT,
      end: target.end,
      text: rightText,
    };
    const next = cuesRef.current
      .flatMap((c) => (c.id === target.id ? [first, second] : [c]))
      .sort((a, b) => a.start - b.start);
    onUpdateSubtitleCues(next);
    setSelectedCueId(second.id);
  };

  const splitOrGenerateCuesFromSubtitleMarkers = () => {
    if (!onUpdateSubtitleCues || subtitleMarkers.length === 0) return;
    const cutTimes = Array.from(
      new Set(
        subtitleMarkers
          .map((m) => roundTime(clamp(m.timeSec, 0, duration), 0.01))
          .filter((t) => t > 0.05 && t < duration - 0.05)
      )
    ).sort((a, b) => a - b);
    if (cutTimes.length === 0) return;

    const existing = cuesRef.current;
    if (existing.length > 0) {
      const nextList: SubtitleCue[] = [];
      for (const cue of existing) {
        const innerCuts = cutTimes.filter((t) => t > cue.start + 0.08 && t < cue.end - 0.08);
        if (innerCuts.length === 0) {
          nextList.push(cue);
          continue;
        }
        const boundaries = [cue.start, ...innerCuts, cue.end];
        const totalSpan = Math.max(0.01, cue.end - cue.start);
        const words = cue.text.trim().split(/\s+/).filter(Boolean);
        let wordCursor = 0;
        for (let i = 0; i < boundaries.length - 1; i++) {
          const segStart = roundTime(boundaries[i], 0.01);
          const segEnd = roundTime(boundaries[i + 1], 0.01);
          let segText = '';
          if (words.length > 0) {
            if (i === boundaries.length - 2) {
              segText = words.slice(wordCursor).join(' ');
            } else {
              const cumRatio = (segEnd - cue.start) / totalSpan;
              const targetWordEnd = Math.min(words.length, Math.max(wordCursor, Math.round(words.length * cumRatio)));
              segText = words.slice(wordCursor, targetWordEnd).join(' ');
              wordCursor = targetWordEnd;
            }
          }
          nextList.push({
            id: i === 0 ? cue.id : `cue-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
            start: segStart,
            end: segEnd,
            text: segText,
          });
        }
      }
      onUpdateSubtitleCues(nextList.sort((a, b) => a.start - b.start));
      return;
    }

    // Jika belum ada cue, buat segmen otomatis antar patokan subtitle dari teks subtitle/narasi
    const boundaries = [0, ...cutTimes, roundTime(duration, 0.01)];
    const sourceText = (activeScene?.subtitle?.text || narrationText || '').trim();
    const words = sourceText.split(/\s+/).filter(Boolean);
    let wordCursor = 0;
    const generated: SubtitleCue[] = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const start = boundaries[i];
      const end = boundaries[i + 1];
      if (end - start < 0.08) continue;
      let text = '';
      if (words.length > 0) {
        if (i === boundaries.length - 2) {
          text = words.slice(wordCursor).join(' ');
        } else {
          const cumRatio = end / Math.max(0.01, duration);
          const targetWordEnd = Math.min(words.length, Math.max(wordCursor, Math.round(words.length * cumRatio)));
          text = words.slice(wordCursor, targetWordEnd).join(' ');
          wordCursor = targetWordEnd;
        }
      }
      generated.push({
        id: `cue-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        start,
        end,
        text,
      });
    }
    if (generated.length > 0) {
      onUpdateSubtitleCues(generated);
      setSelectedCueId(generated[0].id);
    }
  };

  const saveCueEditor = () => {
    if (!cueEditor || !onUpdateSubtitleCues) return;
    const start = clamp(cueEditor.start, 0, Math.max(0, duration - 0.05));
    const end = clamp(cueEditor.end, start + 0.05, duration);
    const next: SubtitleCue[] =
      cueEditor.mode === 'new'
        ? [
            ...cuesRef.current,
            { id: cueEditor.id, start, end, text: cueEditor.text },
          ]
        : cuesRef.current.map((cue) =>
            cue.id === cueEditor.id ? { ...cue, start, end, text: cueEditor.text } : cue
          );
    onUpdateSubtitleCues([...next].sort((a, b) => a.start - b.start));
    setSelectedCueId(cueEditor.id);
    onScrubLocal(start);
    setCueEditor(null);
  };

  const deleteCueFromEditor = () => {
    if (!cueEditor || !onUpdateSubtitleCues) return;
    if (cueEditor.mode === 'edit') {
      onUpdateSubtitleCues(cuesRef.current.filter((cue) => cue.id !== cueEditor.id));
    }
    setSelectedCueId(null);
    setCueEditor(null);
  };

  // "Blok" teks narasi dengan kursor lalu terapkan ke teks cue.
  const applyNarrationSelection = (append: boolean) => {
    const picked = narrationSelection.trim();
    if (!picked) return;
    setCueEditor((ed) => {
      if (!ed) return ed;
      const joined = append && ed.text.trim() ? `${ed.text.trimEnd()} ${picked}` : picked;
      return { ...ed, text: joined };
    });
    setNarrationSelection('');
    cueTextareaRef.current?.focus();
  };

  const updateEditorStart = (value: number) => {
    setCueEditor((ed) => {
      if (!ed) return ed;
      const start = clamp(value, 0, Math.max(0, duration - 0.05));
      return {
        ...ed,
        start,
        end: clamp(Math.max(ed.end, start + 0.05), start + 0.05, duration),
      };
    });
  };

  const updateEditorEnd = (value: number) => {
    setCueEditor((ed) => {
      if (!ed) return ed;
      return { ...ed, end: clamp(value, ed.start + 0.05, duration) };
    });
  };

  useEffect(() => {
    if (!cueEditor) {
      narrationAudioRef.current?.pause();
      if (narrationAudioRef.current) narrationAudioRef.current.currentTime = 0;
      setNarrationPlaying(false);
      return;
    }
    // Saat popup dibuka, siapkan audio di waktu mulai cue.
    const audio = narrationAudioRef.current;
    if (audio && cueEditor) {
      audio.currentTime = Math.max(0, cueEditor.start);
    }
  }, [cueEditor]);

  useEffect(() => {
    if (!cueEditor) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setCueEditor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const timer = window.setTimeout(() => cueTextareaRef.current?.focus(), 30);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
    };
  }, [cueEditor]);

  const zoomBy = (factor: number) => {
    userZoomedRef.current = true;
    setPxPerSec((value) =>
      clamp(value * factor, MIN_PX_PER_SEC, MAX_PX_PER_SEC)
    );
  };

  // Gulir horizontal dengan roda mouse (dan zoom dengan Ctrl/Cmd+roda)
  // agar timeline lebih mudah diposisikan.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
        return;
      }
      // Hanya geser horizontal jika pengguna memang meminta scroll horizontal
      // (Shift+roda atau roda horizontal). Scroll biasa tetap vertikal/default.
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        el.scrollLeft += e.deltaX || e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const fitToWidth = () => {
    if (viewportWidth <= 0) return;
    userZoomedRef.current = false;
    const next = clamp(viewportWidth / duration, MIN_PX_PER_SEC, MAX_PX_PER_SEC);
    setPxPerSec(next);
    const container = containerRef.current;
    const scroll = scrollRef.current;
    if (container && scroll) {
      const baseLeft = scroll.getBoundingClientRect().left - container.getBoundingClientRect().left + container.scrollLeft;
      const viewportWidth = Math.max(0, container.clientWidth - baseLeft);
      const playheadX = baseLeft + localTimeRef.current * next;
      container.scrollLeft = Math.max(0, playheadX - (baseLeft + viewportWidth * 0.3));
    }
  };

  const rulerLine = (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{
        backgroundImage: `repeating-linear-gradient(to right, rgba(255,255,255,0.055) 0, rgba(255,255,255,0.055) 1px, transparent 1px, transparent ${majorStep * pxPerSec}px)`,
      }}
    />
  );

  const activeSceneForObjects = scenes[activeSceneIndex];
  const allTrackObjects: Array<{
    type: 'layer' | 'text' | 'audio' | 'shape';
    id: string;
    name: string;
    keyframes: any[];
    groupId?: string | null;
    startSec?: number;
    durationSec?: number | null;
    src?: string;
    visibleFromSec?: number;
    visibleToSec?: number | null;
    transitionIn?: ObjectTransitionConfig;
    transitionOut?: ObjectTransitionConfig;
    motionPreset?: string;
    enabled?: boolean;
  }> = [
    ...(activeSceneForObjects?.layers || []).map((l: any) => ({
      type: 'layer' as const,
      id: l.id,
      name: l.name || 'Layer',
      keyframes: l.keyframes || [],
      groupId: l.groupId ?? null,
      visibleFromSec: l.visibleFromSec ?? 0,
      visibleToSec: l.visibleToSec ?? null,
      transitionIn: l.transitionIn,
      transitionOut: l.transitionOut,
      motionPreset: l.motionPreset ?? 'none',
      enabled: l.visible !== false,
    })),
    ...(activeSceneForObjects?.textOverlays || []).map((t: any) => ({
      type: 'text' as const,
      id: t.id,
      name: t.name || t.text || 'Teks',
      keyframes: t.keyframes || [],
      groupId: t.groupId ?? null,
      visibleFromSec: t.visibleFromSec ?? 0,
      visibleToSec: t.visibleToSec ?? null,
      transitionIn: t.transitionIn,
      transitionOut: t.transitionOut,
      motionPreset: 'none',
      enabled: t.enabled !== false,
    })),
    ...(activeSceneForObjects?.shapes || []).map((sh: any) => ({
      type: 'shape' as const,
      id: sh.id,
      name: sh.name || 'Bentuk',
      keyframes: sh.keyframes || [],
      groupId: sh.groupId ?? null,
      visibleFromSec: sh.visibleFromSec ?? 0,
      visibleToSec: sh.visibleToSec ?? null,
      transitionIn: sh.transitionIn,
      transitionOut: sh.transitionOut,
      motionPreset: 'none',
      enabled: true,
    })),
    ...(activeSceneForObjects?.audioObjects || []).map((a: any) => ({
      type: 'audio' as const,
      id: a.id,
      name: a.name || 'Audio',
      keyframes: [],
      groupId: null,
      startSec: a.startSec ?? 0,
      durationSec: a.durationSec ?? null,
      src: a.src,
      motionPreset: 'none',
      enabled: !a.muted,
    })),
  ];

  // Filter objek sesuai mode fokus Animasi: hanya tampilkan objek animasi relevan
  // (terpilih, punya >=2 keyframe, preset gerak aktif, transisi in/out, atau rentang tampil khusus),
  // kecuali user memilih "Tampilkan Semua".
  const trackObjects = useMemo(() => {
    if (!isAnimationFocus) return allTrackObjects;
    const animatable = allTrackObjects.filter((obj) => obj.type !== 'audio');
    const relevant = animatable.filter((obj) => {
      const isSelected =
        (obj.type === 'layer' && selectedLayer?.id === obj.id) ||
        (obj.type === 'text' && selectedTextId === obj.id) ||
        (obj.type === 'shape' && selectedShapeId === obj.id);
      if (isSelected) return true;
      const hasMultiKf = (obj.keyframes?.length ?? 0) > 1;
      const hasPreset = Boolean(obj.motionPreset && obj.motionPreset !== 'none');
      const hasCustomRange =
        Number(obj.visibleFromSec ?? 0) > 0.01 || obj.visibleToSec != null;
      const hasTransition =
        resolveObjectTransition(obj.transitionIn).mode !== 'none' ||
        resolveObjectTransition(obj.transitionOut).mode !== 'none';
      return hasMultiKf || hasPreset || hasCustomRange || hasTransition;
    });
    if (relevant.length > 0) return relevant;
    const enabledFallback = animatable.filter((obj) => obj.enabled !== false);
    return enabledFallback.length > 0 ? enabledFallback : animatable;
  }, [
    isAnimationFocus,
    allTrackObjects,
    selectedLayer?.id,
    selectedTextId,
    selectedShapeId,
  ]);

  // Susun baris timeline: grup (dapat dilipat) + objek anggotanya; objek tanpa
  // grup tampil sebagai baris biasa.
  const sceneGroups: any[] = activeSceneForObjects?.groups || [];
  type TimelineRow =
    | { kind: 'group'; group: any }
    | { kind: 'object'; obj: (typeof allTrackObjects)[number]; indent: boolean };
  const timelineRows: TimelineRow[] = [];
  for (const group of sceneGroups) {
    const membersInView = trackObjects.filter((o) => o.groupId === group.id);
    const hasAnyMembersInScene = allTrackObjects.some((o) => o.groupId === group.id);
    if (isAnimationFocus && membersInView.length === 0 && hasAnyMembersInScene) {
      continue;
    }
    timelineRows.push({ kind: 'group', group });
    if (!group.collapsed) {
      for (const obj of membersInView) {
        timelineRows.push({ kind: 'object', obj, indent: true });
      }
    }
  }
  for (const obj of trackObjects) {
    if (!obj.groupId || !sceneGroups.some((g) => g.id === obj.groupId)) {
      timelineRows.push({ kind: 'object', obj, indent: false });
    }
  }
  const hasSceneVo = Boolean(activeScene?.audio?.src);
  const showVoTrack = hasSceneVo && !isAnimationFocus;
  const voDurationSec = Math.max(0.2, Math.min(duration, activeScene?.audio?.durationSec || duration));
  const voWaveformPeaks = useAudioWaveform(
    showVoTrack ? activeScene?.audio?.src : null,
    140
  );

  const { speechPauseCandidates, totalSpeechPauses } = useMemo(() => {
    const words = activeScene?.audio?.wordTimings;
    if (!words || words.length < 2) {
      return { speechPauseCandidates: [] as number[], totalSpeechPauses: 0 };
    }
    const raw: number[] = [];
    const results: number[] = [];
    for (let i = 1; i < words.length; i++) {
      const prev = words[i - 1];
      const curr = words[i];
      const gap = curr.start - prev.end;
      const endsSentence = /[.!?…]$/.test((prev.word || '').trim());
      if (gap >= 0.28 || (endsSentence && gap >= 0.14)) {
        const mid = roundTime(clamp((prev.end + curr.start) / 2, 0.15, duration - 0.15), 0.01);
        if (!raw.some((t) => Math.abs(t - mid) < 0.25)) {
          raw.push(mid);
          if (!subtitleMarkers.some((m) => Math.abs(m.timeSec - mid) < 0.25)) {
            results.push(mid);
          }
        }
      }
    }
    return { speechPauseCandidates: results, totalSpeechPauses: raw.length };
  }, [activeScene?.audio?.wordTimings, duration, subtitleMarkers]);

  const totalVisibleTracksCount =
    (showShotMarkerLane ? 1 : 0) +
    (showSubtitleMarkerLane ? 1 : 0) +
    (showCameraTrack ? 1 : 0) +
    (showVoTrack ? 1 : 0) +
    (showObjectRows ? Math.max(1, timelineRows.length) : 0) +
    (showSubtitleTrack ? 1 : 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 bg-[#11141C] px-3 py-2 text-slate-200">
      {/* Master Sequence Overview Strip (All Scenes + Global Scrub) */}
      {totalDurationSec > 0 && spans.length > 0 && (
        <div className="flex shrink-0 items-center gap-2">
          <span className="shrink-0 font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            Sekuen
          </span>
          <div
            className="relative flex h-6 min-w-0 flex-1 cursor-pointer overflow-hidden rounded border border-[#242938] bg-[#090B10]"
            title="Klik atau geser untuk melompat di seluruh proyek"
            onPointerDown={(e) => {
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const scrub = (clientX: number) => {
                const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
                onScrubGlobal(ratio * totalDurationSec);
              };
              scrub(e.clientX);
              const onMove = (me: PointerEvent) => scrub(me.clientX);
              const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
            }}
          >
            {spans.map((sp, i) => {
              const sc = scenes[i];
              const isAct = i === activeSceneIndex;
              const widthPct = (sp.durationSec / Math.max(0.01, totalDurationSec)) * 100;
              const tr = resolveSceneTransition(sc?.transition);
              return (
                <div
                  key={sp.sceneId}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelectScene(i);
                  }}
                  style={{ width: `${widthPct}%` }}
                  className={`relative flex h-full min-w-[14px] items-center gap-1 overflow-hidden border-r border-[#242938] px-1.5 text-[9px] transition-colors ${
                    isAct
                      ? 'bg-[#6366F1]/25 text-indigo-100 ring-1 ring-inset ring-[#6366F1]/70'
                      : 'bg-[#181C27]/70 text-slate-400 hover:bg-[#1E2433] hover:text-slate-200'
                  }`}
                  title={`#${String(i + 1).padStart(2, '0')} ${sc?.title ?? ''} · ${sp.durationSec.toFixed(1)}s`}
                >
                  <span className="shrink-0 font-mono font-semibold text-indigo-300 tabular-nums">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 truncate">{sc?.title ?? ''}</span>
                  {tr.mode !== 'none' && i > 0 && (
                    <span className="ml-auto shrink-0 font-mono text-[8px] text-amber-300/80">
                      ⇄
                    </span>
                  )}
                </div>
              );
            })}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]"
              style={{
                left: `${clamp((globalTimeSec / Math.max(0.01, totalDurationSec)) * 100, 0, 100)}%`,
              }}
            />
          </div>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
            {formatTimecode(globalTimeSec)} / {formatTimecode(totalDurationSec)}
          </span>
        </div>
      )}

      {/* Zoomable local timeline editor */}
      <div className="flex min-h-0 flex-1 flex-col pt-0.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-300">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              Adegan #{String(activeSceneIndex + 1).padStart(2, '0')}
            </span>
            <span className="max-w-[160px] truncate text-[11px] font-medium text-slate-200">
              {activeScene?.title ?? ''}
            </span>
            <span className="border-l border-[#242938] pl-1.5 font-mono text-[10px] tabular-nums text-amber-300">
              {localTimeSec.toFixed(2)}s / {duration.toFixed(2)}s
            </span>
            {onJumpStop && (
              <div className="ml-0.5 flex items-center overflow-hidden rounded border border-[#242938] bg-[#181C27]">
                <button
                  type="button"
                  onClick={() => onJumpStop(-1)}
                  title="Lompat ke patokan / keyframe sebelumnya (Alt+[)"
                  aria-label="Lompat ke titik sebelumnya"
                  className="inline-flex h-6 w-6 items-center justify-center text-slate-300 hover:bg-[#1E2433] hover:text-amber-300"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onJumpStop(1)}
                  title="Lompat ke patokan / keyframe berikutnya (Alt+])"
                  aria-label="Lompat ke titik berikutnya"
                  className="inline-flex h-6 w-6 items-center justify-center border-l border-[#242938] text-slate-300 hover:bg-[#1E2433] hover:text-amber-300"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {workspaceFocusKind && onToggleShowAllTracks && (
              <button
                type="button"
                onClick={onToggleShowAllTracks}
                aria-pressed={showAllTracks}
                title={
                  showAllTracks
                    ? `Kembali fokus ke track ${workspaceFocusKind === 'subtitle' ? 'Subtitle' : 'Animasi'}`
                    : 'Tampilkan seluruh track objek di timeline'
                }
                className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  showAllTracks
                    ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-100 hover:bg-indigo-500/30'
                    : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                }`}
              >
                {showAllTracks ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                <span>
                  {showAllTracks
                    ? `Fokus ${workspaceFocusKind === 'subtitle' ? 'Subtitle' : 'Animasi'}`
                    : 'Tampilkan Semua'}
                </span>
              </button>
            )}
            {!isAnimationFocus && onUpdateSubtitleCues && (
              <button
                type="button"
                onClick={addCueAtPlayhead}
                title="Tambah cue subtitle pada posisi playhead"
                className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-semibold text-indigo-200 hover:border-[#6366F1]/60 hover:bg-[#6366F1]/15 whitespace-nowrap"
              >
                <Plus className="h-3 w-3" />
                Cue
              </button>
            )}
            {!isAnimationFocus && onUpdateSubtitleCues && (
              <button
                type="button"
                disabled={!canSplitCueAtPlayhead}
                onClick={() => splitCueAtTime(localTimeSec)}
                title="Potong cue subtitle di posisi playhead"
                className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-semibold text-cyan-200 hover:border-cyan-500/60 hover:bg-cyan-500/15 disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap"
              >
                <Scissors className="h-3 w-3" />
                Potong Cue
              </button>
            )}
            {!isAnimationFocus && onUpdateSubtitleCues && subtitleMarkers.length > 0 && (
              <button
                type="button"
                onClick={splitOrGenerateCuesFromSubtitleMarkers}
                title="Potong atau buat cue subtitle otomatis mengikuti seluruh Patokan Sub"
                className="inline-flex h-7 items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/25 whitespace-nowrap"
              >
                <Scissors className="h-3 w-3" />
                Cue dari Patokan
              </button>
            )}
            {onAddMarkerAtTime && showShotMarkerLane && (
              <button
                type="button"
                onClick={() => onAddMarkerAtTime(localTimeSec, 'shot')}
                title="Tambah patokan shot di playhead (M)"
                className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-semibold text-amber-200 hover:border-amber-500/60 hover:bg-amber-500/15 whitespace-nowrap"
              >
                <Flag className="h-3 w-3" />
                Patokan Shot
              </button>
            )}
            {onAddMarkerAtTime && showSubtitleMarkerLane && (
              <button
                type="button"
                onClick={() => onAddMarkerAtTime(localTimeSec, 'subtitle')}
                title="Tambah patokan potongan subtitle di playhead (Shift+M)"
                className="inline-flex h-7 items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 text-[10px] font-semibold text-cyan-200 hover:border-cyan-400/70 hover:bg-cyan-500/20 whitespace-nowrap"
              >
                <Scissors className="h-3 w-3" />
                Patokan Sub
              </button>
            )}
            {!isAnimationFocus &&
              showSubtitleMarkerLane &&
              (onAddMarkersBatch || onAddMarkerAtTime) && (
                <button
                  type="button"
                  disabled={speechPauseCandidates.length === 0}
                  onClick={() => {
                    if (speechPauseCandidates.length === 0) return;
                    if (onAddMarkersBatch) {
                      onAddMarkersBatch(
                        speechPauseCandidates.map((t) => ({ timeSec: t, kind: 'subtitle' }))
                      );
                    } else {
                      speechPauseCandidates.forEach((t) => onAddMarkerAtTime?.(t, 'subtitle'));
                    }
                  }}
                  title={
                    speechPauseCandidates.length > 0
                      ? `Deteksi otomatis ${speechPauseCandidates.length} jeda suara TTS menjadi Patokan Sub`
                      : (activeScene?.audio?.wordTimings?.length ?? 0) < 2
                        ? 'Deteksi jeda otomatis memerlukan audio Edge Neural TTS (timing kata belum tersedia)'
                        : totalSpeechPauses > 0
                          ? 'Semua jeda suara TTS sudah ditandai sebagai Patokan Sub'
                          : 'Tidak ada jeda suara yang terdeteksi pada audio adegan ini'
                  }
                  className="inline-flex h-7 items-center gap-1 rounded border border-cyan-400/50 bg-cyan-500/15 px-2 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:border-[#242938] disabled:bg-[#181C27] disabled:text-slate-500 disabled:opacity-60 whitespace-nowrap"
                >
                  <Sparkles className="h-3 w-3" />
                  Auto Jeda{speechPauseCandidates.length > 0 ? ` (${speechPauseCandidates.length})` : ''}
                </button>
              )}
            {!isSubtitleFocus &&
              (selectedLayer || selectedTextId || selectedShapeId || isCameraSelected) &&
              (isCameraSelected ? onAddCameraKeyframeAtTime : onAddKeyframeAtCurrent) && (
                <button
                  type="button"
                  onClick={() => {
                    if (isCameraSelected && onAddCameraKeyframeAtTime) {
                      onAddCameraKeyframeAtTime(localTimeSec);
                    } else {
                      onAddKeyframeAtCurrent();
                    }
                  }}
                  title={
                    isCameraSelected
                      ? 'Tambah keyframe kamera pada posisi playhead (K)'
                      : 'Tambah keyframe pada posisi playhead (K)'
                  }
                  className="inline-flex h-7 items-center gap-1 rounded border border-[#6366F1]/50 bg-[#6366F1]/15 px-2 text-[10px] font-semibold text-indigo-200 hover:bg-[#6366F1]/25 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  {isCameraSelected ? `KF Kamera ${localTimeSec.toFixed(1)}s` : `KF ${localTimeSec.toFixed(1)}s`}
                </button>
              )}
            {onToggleSnap && (
              <button
                type="button"
                onClick={onToggleSnap}
                aria-pressed={snapEnabled}
                title="Aktifkan / matikan snap timeline ke objek, patokan & keyframe (tahan Alt untuk abaikan sementara)"
                className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  snapEnabled
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                    : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Magnet className="h-3 w-3" />
                Snap
              </button>
            )}
            {!isSubtitleFocus && onToggleAutoKeyframe && (
              <button
                type="button"
                onClick={onToggleAutoKeyframe}
                title="Saklar auto-keyframe: saat ON, perubahan transform membuat keyframe otomatis di waktu aktif"
                className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  autoKeyframe
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                }`}
              >
                Auto KF: {autoKeyframe ? 'ON' : 'OFF'}
              </button>
            )}

            {/* Standalone Narration Audio Audition */}
            <div className="flex items-center gap-1 border-l border-[#242938] pl-1.5">
              <audio
                ref={mainNarrationRef}
                src={activeScene?.audio?.src ?? undefined}
                loop={narrationLoop}
                preload="metadata"
                className="hidden"
                onPlay={(e) => {
                  registerSingleAudioElement('timeline-main-narration', e.currentTarget, () =>
                    setMainNarrationPlaying(false)
                  );
                  setMainNarrationPlaying(true);
                }}
                onPause={() => setMainNarrationPlaying(false)}
                onEnded={() => setMainNarrationPlaying(false)}
              />
              {activeScene?.audio?.src ? (
                <>
                  <button
                    type="button"
                    onClick={toggleMainNarration}
                    title={mainNarrationPlaying ? 'Jeda narasi' : 'Dengarkan narasi saja untuk pasang patokan'}
                    className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-semibold whitespace-nowrap ${
                      mainNarrationPlaying
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                        : 'border-[#242938] bg-[#181C27] text-emerald-300 hover:border-emerald-500/50'
                    }`}
                  >
                    {mainNarrationPlaying ? (
                      <Pause className="h-3 w-3" />
                    ) : (
                      <Volume2 className="h-3 w-3" />
                    )}
                    {mainNarrationPlaying ? 'Jeda VO' : 'Narasi'}
                  </button>
                  <button
                    type="button"
                    onClick={replayMainNarration}
                    title="Putar ulang narasi dari awal"
                    aria-label="Putar ulang narasi"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-[#1E2433]"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setNarrationLoop((v) => !v)}
                    aria-pressed={narrationLoop}
                    title={narrationLoop ? 'Matikan loop narasi' : 'Loop narasi'}
                    aria-label="Loop narasi"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded border ${
                      narrationLoop
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                        : 'border-[#242938] bg-[#181C27] text-slate-400 hover:bg-[#1E2433]'
                    }`}
                  >
                    <Repeat className="h-3 w-3" />
                  </button>
                  <select
                    value={String(narrationRate)}
                    onChange={(e) => setNarrationRate(Number(e.target.value))}
                    title="Kecepatan narasi"
                    aria-label="Kecepatan narasi"
                    className="h-7 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[10px] font-semibold text-slate-200 outline-none"
                  >
                    <option value="0.5" className="bg-[#11141C]">0.5x</option>
                    <option value="0.75" className="bg-[#11141C]">0.75x</option>
                    <option value="1" className="bg-[#11141C]">1x</option>
                    <option value="1.25" className="bg-[#11141C]">1.25x</option>
                    <option value="1.5" className="bg-[#11141C]">1.5x</option>
                    <option value="2" className="bg-[#11141C]">2x</option>
                  </select>
                </>
              ) : null}
            </div>

            <div className="ml-0.5 flex items-center overflow-hidden rounded border border-[#242938] bg-[#181C27]">
              <button
                type="button"
                onClick={() => zoomBy(1 / 1.2)}
                disabled={pxPerSec <= MIN_PX_PER_SEC}
                aria-label="Perkecil timeline"
                className="inline-flex h-7 w-7 items-center justify-center text-slate-300 hover:bg-[#1E2433] disabled:opacity-30"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-12 text-center font-mono text-[10px] tabular-nums text-slate-400">
                {Math.round(pxPerSec)}px
              </span>
              <button
                type="button"
                onClick={() => zoomBy(1.2)}
                disabled={pxPerSec >= MAX_PX_PER_SEC}
                aria-label="Perbesar timeline"
                className="inline-flex h-7 w-7 items-center justify-center text-slate-300 hover:bg-[#1E2433] disabled:opacity-30"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={fitToWidth}
                disabled={viewportWidth <= 0}
                title="Sesuaikan zoom dengan lebar timeline"
                className="inline-flex h-7 items-center gap-1 border-l border-[#242938] px-2 text-[10px] font-medium text-slate-300 hover:bg-[#1E2433] disabled:opacity-30"
              >
                <Maximize2 className="h-3 w-3" />
                Fit
              </button>
            </div>
          </div>
        </div>

        <div ref={containerRef} className="studio-scroll flex min-h-0 flex-1 overflow-auto rounded border border-[#242938] bg-[#090B10]">
          {/* Track labels */}
          <div className="sticky left-0 z-40 w-44 shrink-0 border-r border-[#242938] bg-[#11141C] shadow-[2px_0_8px_rgba(0,0,0,0.45)]">
            <div
              className="sticky top-0 z-30 flex items-center justify-between border-b border-[#242938] bg-[#11141C] px-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500"
              style={{ height: RULER_HEIGHT }}
            >
              <span>Track</span>
              <span className="font-mono text-slate-600">{totalVisibleTracksCount}</span>
            </div>
            {showShotMarkerLane && (
              <div
                className="flex items-center gap-1 border-b border-[#242938] bg-amber-500/[0.04] px-2"
                style={{ height: MARKER_LANE_HEIGHT }}
              >
                <Flag className="h-3 w-3 shrink-0 text-amber-400" />
                <span className="truncate text-[10px] font-semibold text-amber-200/90">Patokan Shot</span>
                <span className="ml-auto font-mono text-[9px] tabular-nums text-slate-500">
                  {shotMarkers.length}
                </span>
              </div>
            )}
            {showSubtitleMarkerLane && (
              <div
                className="flex items-center gap-1 border-b border-[#242938] bg-cyan-500/[0.05] px-2"
                style={{ height: MARKER_LANE_HEIGHT }}
              >
                <Scissors className="h-3 w-3 shrink-0 text-cyan-400" />
                <span className="truncate text-[10px] font-semibold text-cyan-200/90">Patokan Sub</span>
                <span className="ml-auto font-mono text-[9px] tabular-nums text-slate-500">
                  {subtitleMarkers.length}
                </span>
              </div>
            )}
            {showVoTrack && (
              <div
                className="flex items-center gap-1.5 border-b border-[#242938] bg-emerald-500/[0.04] px-2"
                style={{ height: VO_TRACK_HEIGHT }}
              >
                <Volume2 className="h-3 w-3 shrink-0 text-emerald-400" />
                <span className="truncate text-[10px] font-semibold text-emerald-200">Narasi VO</span>
                <span className="ml-auto font-mono text-[9px] uppercase text-emerald-400/80">
                  {activeScene?.audio?.sourceType === 'tts' ? 'TTS' : 'VO'}
                </span>
              </div>
            )}
            {showCameraTrack && (
              <button
                type="button"
                onClick={() => onSelectCamera?.()}
                className={`flex w-full items-center gap-1.5 border-b border-[#242938] px-2 text-left transition-colors ${
                  isCameraSelected
                    ? 'bg-sky-500/15 text-sky-100'
                    : 'bg-[#11141C] text-slate-300 hover:bg-slate-800/60'
                }`}
                style={{ height: LAYER_TRACK_HEIGHT }}
                title="Pilih kamera virtual untuk mengatur animasi Pan/Zoom/Tilt"
              >
                <Camera className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[10px] font-semibold">Kamera</span>
                  <span className="truncate font-mono text-[9px] text-slate-400">
                    {cameraKeyframes.length > 0
                      ? `${cameraKeyframes.length} KF`
                      : (activeScene?.cameraMotionPreset ?? 'none') !== 'none'
                        ? activeScene?.cameraMotionPreset
                        : 'Statis'}
                  </span>
                </div>
              </button>
            )}
            {showObjectRows && (timelineRows.length === 0 ? (
              <div
                className="flex flex-col justify-center border-b border-slate-800 px-2"
                style={{ height: LAYER_TRACK_HEIGHT }}
              >
                <span className="text-[10px] font-semibold text-slate-300">Objek</span>
                <span className="truncate text-[9px] text-slate-500">
                  {isAnimationFocus ? 'Tidak ada objek animasi' : 'Belum ada'}
                </span>
              </div>
            ) : (
              timelineRows.map((row) => {
                if (row.kind === 'group') {
                  const group = row.group;
                  const collapsed = !!group.collapsed;
                  const memberCount = trackObjects.filter((o) => o.groupId === group.id).length;
                  return (
                    <div
                      key={`group-${group.id}`}
                      className="flex w-full items-center gap-1 border-b border-slate-800 bg-slate-900/40 px-2"
                      style={{ height: LAYER_TRACK_HEIGHT }}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleGroupCollapsed?.(group.id)}
                        className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                        title={collapsed ? 'Bentangkan grup' : 'Ciutkan grup'}
                      >
                        {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      </button>
                      <span className="truncate text-[10px] font-semibold text-slate-300">
                        {group.name || 'Grup'}
                      </span>
                      <span className="ml-auto text-[9px] text-slate-500">{memberCount}</span>
                    </div>
                  );
                }
                const obj = row.obj;
                const indent = row.indent;
                const selected =
                  (obj.type === 'layer' && selectedLayer?.id === obj.id) ||
                  (obj.type === 'text' && selectedTextId === obj.id) ||
                  (obj.type === 'shape' && selectedShapeId === obj.id);
                const rowKey = `${obj.type}-${obj.id}`;
                return (
                    <div
                      key={rowKey}
                      onDragOver={(e) => {
                        const source = rowDragRef.current;
                        if (!source || !onReorderObject) return;
                        if (source.id === obj.id || source.type !== obj.type) return;
                        if ((source.groupId ?? null) !== (obj.groupId ?? null)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropTargetKey(rowKey);
                      }}
                      onDragLeave={() =>
                        setDropTargetKey((prev) => (prev === rowKey ? null : prev))
                      }
                      onDrop={(e) => {
                        e.preventDefault();
                        const source = rowDragRef.current;
                        rowDragRef.current = null;
                        setDropTargetKey(null);
                        if (!source || source.id === obj.id || source.type !== obj.type) return;
                        if ((source.groupId ?? null) !== (obj.groupId ?? null)) return;
                        onReorderObject?.(source.type, source.id, obj.id);
                      }}
                      className={`flex w-full flex-col justify-center border-b border-slate-800 px-2 text-left transition-colors ${
                        selected ? 'bg-indigo-500/15 text-indigo-200' : 'hover:bg-slate-800/60'
                      } ${
                        dropTargetKey === rowKey ? 'ring-1 ring-inset ring-indigo-400/80' : ''
                      } ${indent ? 'pl-5' : ''}`}
                      style={{ height: LAYER_TRACK_HEIGHT }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (obj.type === 'layer') onSelectLayerId?.(obj.id);
                          if (obj.type === 'text') onSelectTextId?.(obj.id);
                          if (obj.type === 'shape') onSelectShapeId?.(obj.id);
                          if (obj.type === 'audio') onSelectAudioId?.(obj.id);
                        }}
                        className="flex w-full flex-col text-left"
                      >
                        <span className="truncate text-[10px] font-semibold text-slate-300">
                          {obj.type === 'layer'
                            ? 'Gambar'
                            : obj.type === 'text'
                              ? 'Teks'
                              : obj.type === 'shape'
                                ? 'Bentuk'
                                : 'Audio'}
                        </span>
                        <span className="truncate text-[9px] text-slate-500">{obj.name}</span>
                      </button>
                      <div className="mt-0.5 flex items-center gap-0.5">
                        {onReorderObject && (
                          <span
                            draggable
                            onDragStart={(e) => {
                              rowDragRef.current = {
                                type: obj.type,
                                id: obj.id,
                                groupId: obj.groupId ?? null,
                              };
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', obj.id);
                              e.stopPropagation();
                            }}
                            onDragEnd={() => {
                              rowDragRef.current = null;
                              setDropTargetKey(null);
                            }}
                            title="Tarik untuk mengurutkan objek"
                            className="inline-flex h-4 w-4 cursor-grab items-center justify-center rounded text-slate-500 hover:bg-slate-700 hover:text-slate-200 active:cursor-grabbing"
                          >
                            <GripVertical className="h-3 w-3" />
                          </span>
                        )}
                        {(obj.type === 'layer' || obj.type === 'text' || obj.type === 'shape') && (() => {
                          const src: any = obj.type === 'layer' ? activeSceneForObjects?.layers?.find((l: any) => l.id === obj.id) : activeSceneForObjects?.textOverlays?.find((t: any) => t.id === obj.id);
                          const hidden = obj.type === 'layer' ? src?.visible === false : src?.enabled === false;
                          return (
                            <button
                              type="button"
                              onClick={() => onToggleObjectVisible?.(obj.type as 'layer' | 'text', obj.id)}
                              className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                              title={hidden ? 'Tampilkan' : 'Sembunyikan'}
                            >
                              {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                            </button>
                          );
                        })()}
                        {obj.type === 'audio' && (() => {
                          const a: any = (activeSceneForObjects?.audioObjects || []).find((x: any) => x.id === obj.id);
                          const muted = !!a?.muted;
                          return (
                            <button
                              type="button"
                              onClick={() => onToggleAudioMute?.(obj.id)}
                              className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                              title={muted ? 'Unmute' : 'Mute'}
                            >
                              {muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => onDeleteObject?.(obj.type as any, obj.id)}
                          className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-500 hover:bg-rose-900/60 hover:text-rose-200"
                          title="Hapus"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
              })
            ))}
            {showSubtitleTrack && (
              <div
                className="flex flex-col justify-center px-2"
                style={{ height: subtitleRowHeight }}
              >
                <span className="text-[10px] font-semibold text-slate-300">Subtitle</span>
                <span className="truncate font-mono text-[9px] tabular-nums text-slate-500">
                  {cues.length} cue
                </span>
              </div>
            )}
          </div>

          {/* Scrollable timeline content */}
          <div
            ref={scrollRef}
            className="relative shrink-0"
          >
            <div
              ref={contentRef}
              className="relative select-none"
              style={{ width: `${contentWidth}px` }}
            >
              {/* Ruler */}
              <div
                data-timeline-ruler
                onPointerDown={beginScrub}
                className="sticky top-0 z-20 cursor-ew-resize border-b border-slate-800 bg-slate-900/80"
                style={{ height: RULER_HEIGHT }}
                title="Klik atau geser untuk memindahkan playhead"
              >
                {ticks.map((t) => {
                  const major = isMajorTick(t);
                  return (
                    <div
                      key={t}
                      aria-hidden="true"
                      className="absolute bottom-0"
                      style={{ left: `${t * pxPerSec}px` }}
                    >
                      <div
                        className={major ? 'w-px bg-slate-500' : 'w-px bg-slate-700'}
                        style={{ height: major ? 12 : 5 }}
                      />
                      {major && (
                        <span className="absolute bottom-[13px] left-1 whitespace-nowrap font-mono text-[9px] tabular-nums text-slate-400">
                          {formatRulerLabel(t, majorStep)}
                        </span>
                      )}
                    </div>
                  );
                })}

                {/* Zona transisi di batas adegan: tarik tepi kanan untuk durasi. */}
                {onUpdateTransitionDuration &&
                  (() => {
                    const tr = resolveSceneTransition(activeScene?.transition);
                    if (tr.mode === 'none' || tr.durationSec <= 0) return null;
                    const zoneWidth = Math.max(10, tr.durationSec * pxPerSec);
                    return (
                      <div
                        className="absolute inset-y-0 left-0 z-10 rounded-r bg-indigo-500/20 ring-1 ring-inset ring-indigo-500/40"
                        style={{ width: zoneWidth }}
                        title={`Transisi ${tr.mode} · ${tr.durationSec.toFixed(2)} dtk — tarik untuk mengubah`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={(e) => {
                          if (!(e.buttons & 1)) return;
                          e.stopPropagation();
                          const t = clamp(getTimeFromClientX(e.clientX), 0.2, Math.min(2.5, duration));
                          onUpdateTransitionDuration(t);
                        }}
                      >
                        <span className="pointer-events-none absolute left-1 top-0.5 whitespace-nowrap font-mono text-[8px] font-semibold uppercase text-indigo-200/90">
                          {tr.mode} · {tr.durationSec.toFixed(2)}s
                        </span>
                        <span className="absolute inset-y-0 right-0 w-2 cursor-ew-resize border-r-2 border-indigo-400 bg-indigo-400/20" />
                      </div>
                    );
                  })()}
              </div>

              {/* Marker lane: patokan potongan shot */}
              {showShotMarkerLane && (
                <div
                  onPointerDown={beginScrub}
                  onDoubleClick={(e) => {
                    if (!onAddMarkerAtTime) return;
                    e.preventDefault();
                    const t = roundTime(
                      clamp(getTimeFromClientX(e.clientX), 0, duration),
                      0.05
                    );
                    onScrubLocal(t);
                    onAddMarkerAtTime(t, 'shot');
                  }}
                  className="relative border-b border-slate-800 bg-amber-500/[0.04]"
                  style={{ height: MARKER_LANE_HEIGHT }}
                  title="Klik untuk pindah waktu · klik dua kali untuk membuat patokan shot · geser untuk mengubah waktu · klik dua kali penanda untuk mengedit"
                >
                  {shotMarkers.length === 0 && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-amber-200/40">
                      Tekan M atau klik dua kali untuk patokan potongan shot
                    </span>
                  )}
                  {shotMarkers.map((marker) => (
                    <button
                      key={marker.id}
                      type="button"
                      data-marker-id={marker.id}
                      style={{
                        left: `${marker.timeSec * pxPerSec}px`,
                        color: marker.color,
                        borderLeftColor: marker.color,
                      }}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        dragStartXRef.current = e.clientX;
                        dragMovedRef.current = false;
                        onScrubLocal(clamp(marker.timeSec, 0, duration));
                        dragRef.current = {
                          kind: 'marker',
                          markerId: marker.id,
                          grabOffset: marker.timeSec - getTimeFromClientX(e.clientX),
                        };
                      }}
                      onDoubleClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMarkerEditor({
                          id: marker.id,
                          label: marker.label,
                          timeSec: marker.timeSec,
                          color: marker.color,
                          kind: marker.kind === 'subtitle' ? 'subtitle' : 'shot',
                        });
                      }}
                      title={`${marker.label} · ${marker.timeSec.toFixed(2)}s`}
                      className={`absolute top-1 z-10 flex h-[22px] max-w-[150px] cursor-ew-resize touch-none items-center gap-1 overflow-hidden rounded-r border-l-2 bg-slate-900/90 pl-1.5 pr-1.5 text-left text-[9px] font-semibold hover:bg-slate-800 ${
                        snapMarkerId === marker.id ? 'ring-1 ring-white/70' : ''
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: marker.color }}
                      />
                      <span className="truncate">{marker.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Marker lane: patokan potongan subtitle */}
              {showSubtitleMarkerLane && (
                <div
                  onPointerDown={beginScrub}
                  onDoubleClick={(e) => {
                    if (!onAddMarkerAtTime) return;
                    e.preventDefault();
                    const t = roundTime(
                      clamp(getTimeFromClientX(e.clientX), 0, duration),
                      0.05
                    );
                    onScrubLocal(t);
                    onAddMarkerAtTime(t, 'subtitle');
                  }}
                  className="relative border-b border-slate-800 bg-cyan-500/[0.04]"
                  style={{ height: MARKER_LANE_HEIGHT }}
                  title="Klik untuk pindah waktu · klik dua kali untuk patokan potongan subtitle · geser untuk mengubah waktu · klik dua kali penanda untuk mengedit"
                >
                  {subtitleMarkers.length === 0 && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-cyan-200/45">
                      Tekan Shift+M atau klik dua kali untuk patokan potongan subtitle
                    </span>
                  )}
                  {subtitleMarkers.map((marker) => (
                    <button
                      key={marker.id}
                      type="button"
                      data-marker-id={marker.id}
                      style={{
                        left: `${marker.timeSec * pxPerSec}px`,
                        color: marker.color,
                        borderLeftColor: marker.color,
                      }}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        dragStartXRef.current = e.clientX;
                        dragMovedRef.current = false;
                        onScrubLocal(clamp(marker.timeSec, 0, duration));
                        dragRef.current = {
                          kind: 'marker',
                          markerId: marker.id,
                          grabOffset: marker.timeSec - getTimeFromClientX(e.clientX),
                        };
                      }}
                      onDoubleClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMarkerEditor({
                          id: marker.id,
                          label: marker.label,
                          timeSec: marker.timeSec,
                          color: marker.color,
                          kind: 'subtitle',
                        });
                      }}
                      title={`${marker.label} · ${marker.timeSec.toFixed(2)}s`}
                      className={`absolute top-1 z-10 flex h-[22px] max-w-[150px] cursor-ew-resize touch-none items-center gap-1 overflow-hidden rounded-r border-l-2 bg-slate-900/90 pl-1.5 pr-1.5 text-left text-[9px] font-semibold hover:bg-slate-800 ${
                        snapMarkerId === marker.id ? 'ring-1 ring-white/70' : ''
                      }`}
                    >
                      <Scissors className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{marker.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Visual VO / Narasi Utama track */}
              {showVoTrack && (
                <div
                  onPointerDown={beginScrub}
                  className="relative cursor-ew-resize border-b border-[#242938] bg-emerald-500/[0.03]"
                  style={{ height: VO_TRACK_HEIGHT }}
                  title={`Narasi utama · ${voDurationSec.toFixed(2)}s`}
                >
                  {rulerLine}
                  <div
                    style={{
                      left: 0,
                      width: `${Math.max(18, voDurationSec * pxPerSec)}px`,
                    }}
                    className="absolute bottom-1 top-1 flex items-center gap-1.5 overflow-hidden rounded border border-emerald-500/40 bg-emerald-500/20 px-2"
                  >
                    <span className="shrink-0 font-mono text-[9px] font-semibold text-emerald-200">
                      {voDurationSec.toFixed(1)}s
                    </span>
                    <div
                      aria-hidden="true"
                      className="flex h-4 flex-1 items-center gap-[1.5px] overflow-hidden opacity-80"
                    >
                      {(voWaveformPeaks ?? Array.from({ length: 48 }).map((_, idx) => 0.25 + ((idx * 37 + 13) % 10) * 0.06)).map(
                        (peak, idx) => (
                          <span
                            key={idx}
                            className={`min-w-[1.5px] flex-1 rounded-full ${
                              voWaveformPeaks ? 'bg-emerald-300' : 'bg-emerald-300/35'
                            }`}
                            style={{ height: `${Math.round(peak * 100)}%` }}
                          />
                        )
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Camera keyframe track */}
              {showCameraTrack && (
                <div
                  onPointerDown={(e) => {
                    beginScrub(e);
                    onSelectCamera?.();
                  }}
                  onDoubleClick={(e) => {
                    if (!onAddCameraKeyframeAtTime) return;
                    e.preventDefault();
                    const t = clamp(snapDragTime(getTimeFromClientX(e.clientX), false), 0, duration);
                    onScrubLocal(t);
                    onSelectCamera?.();
                    onAddCameraKeyframeAtTime(t);
                  }}
                  className={`relative cursor-ew-resize border-b border-slate-800 bg-slate-950/70 ${
                    isCameraSelected ? 'bg-sky-950/35' : ''
                  }`}
                  style={{ height: LAYER_TRACK_HEIGHT }}
                  title="Klik untuk memilih kamera · klik dua kali untuk membuat keyframe animasi kamera · geser diamond untuk ubah waktu"
                >
                  {rulerLine}
                  {cameraKeyframes.length === 0 && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-sky-200/35">
                      Klik dua kali untuk membuat keyframe animasi kamera (Pan/Zoom/Tilt)
                    </span>
                  )}
                  {cameraKeyframes.map((kf) => {
                    const isKfSelected = kf.id === selectedCameraKfId && isCameraSelected;
                    return (
                      <button
                        key={kf.id}
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectCamera?.();
                          onSelectCameraKeyframe?.(kf);
                          onScrubLocal(clamp(kf.time, 0, duration));
                          if (onUpdateCameraKeyframeTime) {
                            dragRef.current = {
                              kind: 'camera-keyframe',
                              keyframeId: kf.id,
                            };
                          }
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          onDeleteCameraKeyframe?.(kf.id);
                        }}
                        data-camera-keyframe-id={kf.id}
                        style={{ left: `${kf.time * pxPerSec}px` }}
                        title={`Kamera KF t=${kf.time.toFixed(2)}s · Pan (${kf.panX.toFixed(0)}%, ${kf.panY.toFixed(0)}%) · Zoom ${kf.zoom.toFixed(2)}x · Tilt ${kf.tilt.toFixed(1)}°`}
                        className={`absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 touch-none border transition-transform ${
                          isKfSelected
                            ? 'scale-125 border-white bg-sky-300'
                            : 'border-sky-300 bg-sky-500 hover:scale-125'
                        }`}
                      />
                    );
                  })}
                </div>
              )}

              {/* Object keyframe tracks */}
              {showObjectRows && (timelineRows.length === 0 ? (
                <div
                  className="relative cursor-ew-resize border-b border-slate-800 bg-slate-950/70"
                  style={{ height: LAYER_TRACK_HEIGHT }}
                  onPointerDown={beginScrub}
                >
                  {rulerLine}
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] text-slate-500">
                    {isAnimationFocus ? 'Belum ada objek animasi relevan' : 'Belum ada objek'}
                  </span>
                </div>
              ) : (
                timelineRows.map((row) => {
                  if (row.kind === 'group') {
                    const group = row.group;
                    const memberObjs = trackObjects.filter((o) => o.groupId === group.id);
                    const groupKfTimes = Array.from(
                      new Set(memberObjs.flatMap((o) => (o.keyframes || []).map((k: any) => k.time)))
                    ).sort((a: number, b: number) => a - b);
                    return (
                      <div
                        key={`group-${group.id}`}
                        onPointerDown={beginScrub}
                        onDoubleClick={(e) => {
                          if (!onAddGroupKeyframeAtTime) return;
                          e.preventDefault();
                          const t = clamp(snapDragTime(getTimeFromClientX(e.clientX), false), 0, duration);
                          onScrubLocal(t);
                          onAddGroupKeyframeAtTime(group.id, t);
                        }}
                        className="relative cursor-ew-resize border-b border-slate-800 bg-slate-900/40"
                        style={{ height: LAYER_TRACK_HEIGHT }}
                        title="Klik untuk pindah waktu · klik dua kali untuk menambah keyframe grup"
                      >
                        {rulerLine}
                        {groupKfTimes.map((t: number) => (
                          <button
                            key={t}
                            type="button"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onSelectKeyframe({ id: `group-${group.id}-${t}`, time: t } as any);
                              onScrubLocal(clamp(t, 0, duration));
                              onSelectGroupId?.(group.id);
                              onKeyframeSelect?.();
                              if (onUpdateGroupKeyframeTime) {
                                dragRef.current = {
                                  kind: 'group-keyframe',
                                  groupId: group.id,
                                  time: t,
                                  current: t,
                                } as any;
                              }
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              if (groupKfTimes.length > 1) {
                                onDeleteGroupKeyframeAtTime?.(group.id, t);
                              }
                            }}
                            data-keyframe-id={`group-${group.id}-${t}`}
                            style={{ left: `${t * pxPerSec}px` }}
                            title={`Keyframe grup t=${t.toFixed(2)}s`}
                            className="absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 touch-none border border-indigo-300 bg-[#4F46E5] hover:scale-125"
                          />
                        ))}
                      </div>
                    );
                  }
                  const obj = row.obj;
                  const isKeyframeable =
                    obj.type === 'layer' || obj.type === 'text' || obj.type === 'shape';
                  const isSelected =
                    (obj.type === 'layer' && selectedLayer?.id === obj.id) ||
                    (obj.type === 'text' && selectedTextId === obj.id) ||
                    (obj.type === 'shape' && selectedShapeId === obj.id);
                  return (
                    <div
                      key={`${obj.type}-${obj.id}`}
                      onPointerDown={(e) => {
                        beginScrub(e);
                        if (obj.type === 'layer') onSelectLayerId?.(obj.id);
                        if (obj.type === 'text') onSelectTextId?.(obj.id);
                        if (obj.type === 'shape') onSelectShapeId?.(obj.id);
                        if (obj.type === 'audio') onSelectAudioId?.(obj.id);
                      }}
                      onDoubleClick={(e) => {
                        if (!isKeyframeable || !onAddKeyframeAtTime) return;
                        e.preventDefault();
                        const t = clamp(snapDragTime(getTimeFromClientX(e.clientX), false), 0, duration);
                        onScrubLocal(t);
                        onAddKeyframeAtTime(obj.id, t);
                      }}
                      className={`relative cursor-ew-resize border-b border-slate-800 bg-slate-950/70 ${
                        isSelected ? 'bg-indigo-950/40' : ''
                      }`}
                      style={{ height: LAYER_TRACK_HEIGHT }}
                      title={
                        isKeyframeable
                          ? 'Klik untuk pilih/pindah waktu · geser diamond untuk mengubah waktu keyframe · klik dua kali untuk menambah keyframe'
                          : 'Objek audio'
                      }
                    >
                      {rulerLine}
                      {(obj.type === 'layer' || obj.type === 'text' || obj.type === 'shape') && (() => {
                        const from = Number(obj.visibleFromSec ?? 0);
                        const to = obj.visibleToSec == null ? duration : Number(obj.visibleToSec);
                        const len = Math.max(0.2, to - from);
                        const width = Math.max(18, len * pxPerSec);
                        const inCfg = resolveObjectTransition(obj.transitionIn);
                        const outCfg = resolveObjectTransition(obj.transitionOut);
                        const { inDur, outDur } = getEffectiveObjectTransitionDurations({
                          visibleFromSec: obj.visibleFromSec,
                          visibleToSec: obj.visibleToSec,
                          sceneDurationSec: duration,
                          transitionIn: obj.transitionIn,
                          transitionOut: obj.transitionOut,
                        });
                        const inPx = inDur > 0.01 ? Math.max(6, Math.min(width * 0.48, inDur * pxPerSec)) : 0;
                        const outPx = outDur > 0.01 ? Math.max(6, Math.min(width * 0.48, outDur * pxPerSec)) : 0;
                        const inLabel = OBJECT_TRANSITION_OPTIONS.find((o) => o.id === inCfg.mode)?.label;
                        const outLabel = OBJECT_TRANSITION_OPTIONS.find((o) => o.id === outCfg.mode)?.label;
                        const tipParts = [`Tampil ${from.toFixed(2)}s → ${to.toFixed(2)}s`];
                        if (inDur > 0.01 && inLabel) tipParts.push(`Masuk: ${inLabel} (${inDur.toFixed(1)}s)`);
                        if (outDur > 0.01 && outLabel) tipParts.push(`Keluar: ${outLabel} (${outDur.toFixed(1)}s)`);
                        return (
                          <div
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              dragStartXRef.current = e.clientX;
                              dragMovedRef.current = false;
                              const grab = clamp(getTimeFromClientX(e.clientX) - from, 0, Math.max(0.01, len));
                              dragRef.current = {
                                kind: 'vis-move',
                                objectId: obj.id,
                                objType: obj.type as 'layer' | 'text' | 'shape',
                                grabOffset: grab,
                                length: len,
                              };
                            }}
                            data-vis-id={obj.id}
                            style={{
                              left: `${from * pxPerSec}px`,
                              width: `${width}px`,
                            }}
                            className="absolute top-1 bottom-1 z-0 touch-none overflow-hidden rounded border border-sky-500/30 bg-sky-500/15 text-sky-50 hover:bg-sky-500/25"
                            title={tipParts.join(' · ')}
                          >
                            {inPx > 0 && (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 left-0 border-r border-amber-300/60 bg-gradient-to-r from-amber-400/40 to-amber-400/5"
                                style={{ width: `${inPx}px` }}
                              />
                            )}
                            {outPx > 0 && (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 right-0 border-l border-emerald-300/60 bg-gradient-to-l from-emerald-400/40 to-emerald-400/5"
                                style={{ width: `${outPx}px` }}
                              />
                            )}
                            <div className="pointer-events-none relative z-10 flex h-full items-center gap-1 px-2">
                              {(obj.type === 'text' || obj.type === 'shape') && (
                                <span className="truncate text-[9px] font-semibold text-sky-100">{obj.name}</span>
                              )}
                              <span className="truncate text-[9px] font-medium">{from.toFixed(1)}–{to.toFixed(1)}s</span>
                            </div>
                            <div
                              role="presentation"
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                dragRef.current = { kind: 'vis-start', objectId: obj.id, objType: obj.type as 'layer' | 'text' | 'shape' };
                              }}
                              className="absolute inset-y-0 left-0 z-20 w-2 cursor-ew-resize border-l-2 border-sky-200/70 bg-sky-200/10 hover:bg-sky-200/25"
                            />
                            <div
                              role="presentation"
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                dragRef.current = { kind: 'vis-end', objectId: obj.id, objType: obj.type as 'layer' | 'text' | 'shape' };
                              }}
                              className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize border-r-2 border-sky-200/70 bg-sky-200/10 hover:bg-sky-200/25"
                            />
                          </div>
                        );
                      })()}
                      {obj.type === 'audio'
                        ? (() => {
                            const start = Number(obj.startSec ?? 0);
                            const len = Math.max(0.2, Number(obj.durationSec ?? 2));
                            const width = Math.max(18, len * pxPerSec);
                            return (
                              <div
                                onPointerDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  dragStartXRef.current = e.clientX;
                                  dragMovedRef.current = false;
                                  const grab = clamp(
                                    getTimeFromClientX(e.clientX) - start,
                                    0,
                                    Math.max(0.01, len)
                                  );
                                  dragRef.current = {
                                    kind: 'audio-move',
                                    audioId: obj.id,
                                    grabOffset: grab,
                                    length: len,
                                  };
                                }}
                                data-audio-id={obj.id}
                                style={{
                                  left: `${start * pxPerSec}px`,
                                  width: `${width}px`,
                                }}
                                className="absolute top-1.5 bottom-1.5 z-10 touch-none overflow-hidden rounded border border-emerald-500/40 bg-emerald-500/25 text-emerald-50 hover:bg-emerald-500/35"
                                title={`${start.toFixed(2)}s → ${(start + len).toFixed(2)}s`}
                              >
                                <AudioClipWaveform src={obj.src} />
                                <div className="pointer-events-none relative z-10 flex h-full flex-col justify-center px-2">
                                  <span className="truncate text-[10px] font-medium leading-tight drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">{obj.name}</span>
                                  <span className="truncate font-mono text-[9px] tabular-nums text-emerald-200/85 drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">{start.toFixed(2)}–{(start + len).toFixed(2)}s</span>
                                </div>
                                <div
                                  role="presentation"
                                  onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    dragRef.current = { kind: 'audio-start', audioId: obj.id };
                                  }}
                                  className="absolute inset-y-0 left-0 z-20 w-2 cursor-ew-resize border-l-2 border-emerald-200/70 bg-emerald-200/10 hover:bg-emerald-200/25"
                                />
                                <div
                                  role="presentation"
                                  onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    dragRef.current = { kind: 'audio-end', audioId: obj.id };
                                  }}
                                  className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize border-r-2 border-emerald-200/70 bg-emerald-200/10 hover:bg-emerald-200/25"
                                />
                              </div>
                            );
                          })()
                        : isKeyframeable
                        ? obj.keyframes.map((kf: any) => {
                            const isKfSelected = kf.id === selectedKeyframeId && isSelected;
                            return (
                              <button
                                key={kf.id}
                                type="button"
                                                                  onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onSelectKeyframe(kf);
                                    onScrubLocal(clamp(kf.time, 0, duration));
                                    if (obj.type === 'layer') onSelectLayerId?.(obj.id);
                                    if (obj.type === 'text') onSelectTextId?.(obj.id);
                                    if (obj.type === 'shape') onSelectShapeId?.(obj.id);
                                    onKeyframeSelect?.();
                                    if (onUpdateKeyframeTime) {
                                      dragRef.current = {
                                        kind: 'keyframe',
                                        layerId: obj.id,
                                        keyframeId: kf.id,
                                      };
                                    }
                                  }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  if ((obj.keyframes || []).length > 1) {
                                    onDeleteKeyframe(kf.id);
                                  }
                                }}
                                data-keyframe-id={kf.id}
                                style={{ left: `${kf.time * pxPerSec}px` }}
                                title={`Keyframe t=${kf.time.toFixed(2)}s · X ${kf.x.toFixed(1)}% · Y ${kf.y.toFixed(1)}% · Skala ${kf.scale.toFixed(2)}x`}
                                className={`absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 touch-none border transition-transform ${
                                  isKfSelected
                                    ? 'scale-125 border-white bg-indigo-400'
                                    : 'border-indigo-300 bg-[#4F46E5] hover:scale-125'
                                }`}
                              />
                            );
                          })
                        : null}
                    </div>
                  );
                })
              ))}

              {/* Subtitle cue track */}
              {showSubtitleTrack && (
                <div
                onPointerDown={beginScrub}
                onDoubleClick={(e) => {
                  if (!onUpdateSubtitleCues) return;
                  e.preventDefault();
                  openNewCueEditor(
                    clamp(snapDragTime(getTimeFromClientX(e.clientX), false), 0, duration)
                  );
                }}
                className="relative cursor-ew-resize bg-slate-950/70"
                style={{ height: subtitleRowHeight }}
                title="Klik untuk pindah waktu · klik blok cue untuk membuka popup edit · geser blok untuk memindahkan · tarik tepi untuk durasi · klik dua kali untuk cue baru"
              >
                {rulerLine}

                {cues.length === 0 ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-slate-500">
                    {manualSubtitle
                      ? 'Belum ada cue subtitle. Gunakan tombol Buat Cue dari Teks di atas.'
                      : 'Aktifkan timeline subtitle untuk mengatur cue per waktu.'}
                  </div>
                ) : (
                  cues.map((cue) => {
                    const width = Math.max(18, (cue.end - cue.start) * pxPerSec);
                    const isSelected = cue.id === selectedCueId;
                    return (
                      <div
                        key={cue.id}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setSelectedCueId(cue.id);
                          dragStartXRef.current = e.clientX;
                          dragMovedRef.current = false;
                          const grab = clamp(
                            getTimeFromClientX(e.clientX) - cue.start,
                            0,
                            Math.max(0.01, cue.end - cue.start)
                          );
                          dragRef.current = {
                            kind: 'cue-move',
                            cueId: cue.id,
                            grabOffset: grab,
                            length: Math.max(0.05, cue.end - cue.start),
                          };
                        }}
                        data-cue-id={cue.id}
                        style={{
                          left: `${cue.start * pxPerSec}px`,
                          width: `${width}px`,
                        }}
                        title={`${cue.start.toFixed(2)}s → ${cue.end.toFixed(2)}s\n${cue.text || '(kosong)'}`}
                        className={`absolute top-1.5 bottom-1.5 z-10 touch-none overflow-hidden rounded border text-indigo-50 ${
                          isSelected
                            ? 'border-indigo-300 bg-indigo-500/45 ring-1 ring-indigo-300/60'
                            : 'border-indigo-500/40 bg-indigo-500/30 hover:bg-indigo-500/40'
                        }`}
                      >
                        <div className="pointer-events-none flex h-full flex-col justify-center px-2">
                          <span className="truncate text-[10px] font-medium leading-tight">
                            {cue.text || '(kosong)'}
                          </span>
                          <span className="truncate font-mono text-[9px] tabular-nums text-indigo-200/75">
                            {cue.start.toFixed(2)}–{cue.end.toFixed(2)}s
                          </span>
                        </div>

                        <div
                          role="presentation"
                          data-cue-handle="start"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedCueId(cue.id);
                            dragRef.current = { kind: 'cue-start', cueId: cue.id };
                          }}
                          className="absolute inset-y-0 left-0 z-20 w-2 cursor-ew-resize border-l-2 border-indigo-200/70 bg-indigo-200/10 hover:bg-indigo-200/25"
                        />
                        <div
                          role="presentation"
                          data-cue-handle="end"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedCueId(cue.id);
                            dragRef.current = { kind: 'cue-end', cueId: cue.id };
                          }}
                          className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize border-r-2 border-indigo-200/70 bg-indigo-200/10 hover:bg-indigo-200/25"
                        />
                      </div>
                    );
                  })
                )}
              </div>
              )}

              {/* Garis vertikal patokan */}
              {visibleMarkers.map((marker) => (
                <div
                  key={`marker-line-${marker.id}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 z-[6] border-l border-dashed"
                  style={{
                    left: `${marker.timeSec * pxPerSec}px`,
                    borderLeftColor: marker.color,
                    opacity: snapMarkerId === marker.id ? 1 : 0.45,
                  }}
                />
              ))}

              {/* Garis pandu snap saat menggeser objek/keyframe/klip */}
              {snapGuideTimeSec !== null && (
                <div
                  aria-hidden="true"
                  data-timeline-snap-guide
                  className="pointer-events-none absolute top-0 bottom-0 z-25 w-px bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]"
                  style={{ left: `${clamp(snapGuideTimeSec, 0, duration) * pxPerSec}px` }}
                />
              )}

              {/* Playhead */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-30"
                style={{ left: `${clamp(localTimeSec, 0, duration) * pxPerSec}px` }}
              >
                <div className="absolute top-0 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]" />
                <div className="absolute top-2.5 bottom-0 left-1/2 w-px -translate-x-1/2 bg-amber-400" />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
          {isSubtitleFocus ? (
            <span>
              Fokus Subtitle · klik dua kali jalur Patokan Sub atau tekan{' '}
              <kbd className="rounded border border-slate-700 px-1">M</kbd> /{' '}
              <kbd className="rounded border border-slate-700 px-1">Shift+M</kbd> untuk patokan subtitle · klik blok cue untuk edit · gunakan{' '}
              <strong className="font-semibold text-slate-300">Potong Cue</strong> /{' '}
              <strong className="font-semibold text-slate-300">Cue dari Patokan</strong>.
            </span>
          ) : isAnimationFocus ? (
            <span>
              Fokus Animasi · menampilkan Kamera dan objek animasi relevan · klik dua kali jalur Kamera untuk keyframe kamera · tahan{' '}
              <kbd className="rounded border border-slate-700 px-1">Alt</kbd> untuk snap 0.01s · klik{' '}
              <strong className="font-semibold text-slate-300">Tampilkan Semua</strong> bila perlu track lain.
            </span>
          ) : (
            <span>
              Klik/geser penggaris untuk playhead · tarik diamond untuk waktu objek/kamera ·{' '}
              <strong className="font-semibold text-slate-300">klik blok cue untuk popup edit</strong>{' '}
              · tahan <kbd className="rounded border border-slate-700 px-1">Alt</kbd> untuk snap 0.01s ·{' '}
              <kbd className="rounded border border-slate-700 px-1">M</kbd> patokan shot ·{' '}
              <kbd className="rounded border border-slate-700 px-1">Shift+M</kbd> patokan subtitle.
            </span>
          )}
          <div className="flex items-center gap-2">
            {!isSubtitleFocus && isCameraSelected && cameraKeyframes.length > 0 && (
              <>
                {onClearCameraKeyframes && (
                  <button
                    type="button"
                    onClick={onClearCameraKeyframes}
                    title="Hapus semua keyframe kamera adegan ini"
                    className="inline-flex min-h-[28px] items-center gap-1 rounded border border-red-800 bg-red-950/40 px-2 py-0.5 text-[10px] font-medium text-red-300 hover:border-red-500 hover:text-red-200"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus KF Kamera
                  </button>
                )}
                {selectedCameraKfId && onDeleteCameraKeyframe && (
                  <button
                    type="button"
                    onClick={() => onDeleteCameraKeyframe(selectedCameraKfId)}
                    title="Hapus keyframe kamera terpilih"
                    className="inline-flex min-h-[28px] items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-red-500 hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus Titik KF
                  </button>
                )}
              </>
            )}
            {!isSubtitleFocus && !isCameraSelected && (() => {
              const selectedTrack = allTrackObjects.find(
                (o) =>
                  (o.type === 'layer' && selectedLayer?.id === o.id) ||
                  (o.type === 'text' && selectedTextId === o.id) ||
                  (o.type === 'shape' && selectedShapeId === o.id)
              );
              const canReset = selectedTrack && (selectedTrack.type === 'layer' || selectedTrack.type === 'text' || selectedTrack.type === 'shape');
              const canDeleteKf =
                !!selectedTrack &&
                !!selectedKeyframeId &&
                (selectedTrack.type === 'layer' || selectedTrack.type === 'text' || selectedTrack.type === 'shape') &&
                selectedTrack.keyframes.some((k: any) => k.id === selectedKeyframeId) &&
                selectedTrack.keyframes.length > 1;
              if (!canReset) return null;
              return (
                <>
                  {selectedTrack.type === 'layer' && (
                    <button
                      type="button"
                      onClick={onResetKeyframes}
                      title="Reset semua keyframe objek ini ke posisi awal"
                      className="inline-flex min-h-[28px] items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                  {selectedTrack.keyframes.length > 0 && onClearKeyframes && (
                    <button
                      type="button"
                      onClick={onClearKeyframes}
                      title="Ratakan animasi objek ini menjadi 1 keyframe di posisi saat ini"
                      className="inline-flex min-h-[28px] items-center gap-1 rounded border border-red-800 bg-red-950/40 px-2 py-0.5 text-[10px] font-medium text-red-300 hover:border-red-500 hover:text-red-200"
                    >
                      <Trash2 className="h-3 w-3" />
                      1 Keyframe
                    </button>
                  )}
                  {canDeleteKf && (
                    <button
                      type="button"
                      onClick={() => onDeleteKeyframe(selectedKeyframeId!)}
                      aria-label="Hapus keyframe terpilih"
                      title="Hapus titik keyframe terpilih"
                      className="inline-flex min-h-[28px] items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-red-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus Keyframe
                    </button>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </div>
      {markerEditor &&
        createPortal(
          <div
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMarkerEditor(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Edit patokan waktu"
              className="w-full max-w-xs rounded-lg border border-[#242938] bg-[#11141C] p-4 text-slate-100 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Edit Patokan</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">
                    {activeScene?.title ?? 'Adegan'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMarkerEditor(null)}
                  aria-label="Tutup editor patokan"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <label htmlFor="marker-label" className="mb-1 block text-[10px] text-slate-400">
                Nama patokan
              </label>
              <input
                id="marker-label"
                autoFocus
                value={markerEditor.label}
                maxLength={80}
                onChange={(e) =>
                  setMarkerEditor((ed) => (ed ? { ...ed, label: e.target.value } : ed))
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-500/70"
              />

              <label htmlFor="marker-time" className="mb-1 mt-3 block text-[10px] text-slate-400">
                Waktu (detik)
              </label>
              <input
                id="marker-time"
                type="number"
                min={0}
                max={duration}
                step={0.01}
                value={Number(markerEditor.timeSec.toFixed(2))}
                onChange={(e) =>
                  setMarkerEditor((ed) =>
                    ed ? { ...ed, timeSec: Number(e.target.value) || 0 } : ed
                  )
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-100 outline-none focus:border-amber-500/70"
              />

              <label htmlFor="marker-kind" className="mb-1 mt-3 block text-[10px] text-slate-400">
                Jenis patokan
              </label>
              <select
                id="marker-kind"
                value={markerEditor.kind}
                onChange={(e) => {
                  const nextKind = e.target.value === 'subtitle' ? 'subtitle' : 'shot';
                  setMarkerEditor((ed) =>
                    ed
                      ? {
                          ...ed,
                          kind: nextKind,
                          color: nextKind === 'subtitle' && ed.color === '#F59E0B'
                            ? '#38BDF8'
                            : nextKind === 'shot' && ed.color === '#38BDF8'
                              ? '#F59E0B'
                              : ed.color,
                        }
                      : ed
                  );
                }}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-500/70"
              >
                <option value="shot">Potongan Shot</option>
                <option value="subtitle">Potongan Subtitle</option>
              </select>

              <span className="mb-1 mt-3 block text-[10px] text-slate-400">Warna</span>
              <div className="flex items-center gap-1.5">
                {MARKER_COLOR_OPTIONS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() =>
                      setMarkerEditor((ed) => (ed ? { ...ed, color } : ed))
                    }
                    aria-label={`Warna ${color}`}
                    className={`h-6 w-6 rounded-full border-2 ${
                      markerEditor.color.toLowerCase() === color.toLowerCase()
                        ? 'border-white'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
                <input
                  type="color"
                  value={markerEditor.color}
                  onChange={(e) =>
                    setMarkerEditor((ed) => (ed ? { ...ed, color: e.target.value } : ed))
                  }
                  aria-label="Warna kustom"
                  className="ml-auto h-6 w-8 cursor-pointer rounded border border-slate-700 bg-slate-900"
                />
              </div>

              <div className="mt-4 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteMarker?.(markerEditor.id);
                    setMarkerEditor(null);
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded border border-red-900/70 bg-red-950/40 px-2.5 text-[11px] font-semibold text-red-300 hover:bg-red-950/70"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMarkerEditor(null)}
                    className="min-h-[32px] rounded border border-slate-700 px-3 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateMarker?.(markerEditor.id, {
                        label: markerEditor.label.trim() || (markerEditor.kind === 'subtitle' ? 'Patokan Sub' : 'Patokan'),
                        timeSec:
                          Math.round(
                            Math.max(0, Math.min(duration, markerEditor.timeSec)) * 100
                          ) / 100,
                        color: markerEditor.color,
                        kind: markerEditor.kind,
                      });
                      setMarkerEditor(null);
                    }}
                    className="min-h-[32px] rounded bg-[#4F46E5] px-3 text-[11px] font-semibold text-white hover:bg-[#3730A3]"
                  >
                    Simpan
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
      {cueEditor &&
        createPortal(
        <div
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCueEditor(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-3 sm:p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              cueEditor.mode === 'new' ? 'Tambah cue subtitle' : 'Edit cue subtitle'
            }
            className="studio-scroll my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-lg border border-[#242938] bg-[#11141C] p-4 text-slate-100 shadow-2xl sm:max-h-[calc(100dvh-2rem)]"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className="font-serif text-lg font-semibold">
                  {cueEditor.mode === 'new' ? 'Cue Subtitle Baru' : 'Edit Cue Subtitle'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {activeScene?.title ?? 'Adegan'} · {cues.length} cue ·{' '}
                  {cueEditor.end > cueEditor.start
                    ? `${(cueEditor.end - cueEditor.start).toFixed(2)}s`
                    : '0.00s'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCueEditor(null)}
                aria-label="Tutup popup cue"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {activeScene?.audio?.src && (
              <div className="mt-3 rounded border border-slate-700 bg-slate-900/60 p-2.5">
                <audio
                  ref={narrationAudioRef}
                  src={activeScene.audio.src}
                  loop
                  onEnded={() => setNarrationPlaying(false)}
                  onPlay={() => setNarrationPlaying(true)}
                  onPause={() => setNarrationPlaying(false)}
                  preload="metadata"
                  className="hidden"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const audio = narrationAudioRef.current;
                      if (!audio) return;
                      if (narrationPlaying) {
                        audio.pause();
                      } else {
                        if (cueEditor) audio.currentTime = Math.max(0, cueEditor.start);
                        void audio.play().catch(() => setNarrationPlaying(false));
                      }
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                    aria-label={narrationPlaying ? 'Jeda narasi' : 'Putar narasi'}
                  >
                    {narrationPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                      Dengarkan narasi adegan
                    </p>
                    <p className="font-mono text-[10px] text-slate-500">
                      Mulai dari {cueEditor ? cueEditor.start.toFixed(2) : '0.00'}s
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const audio = narrationAudioRef.current;
                      if (!audio || !cueEditor) return;
                      audio.pause();
                      audio.currentTime = Math.max(0, cueEditor.start);
                      setNarrationPlaying(false);
                    }}
                    className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800"
                    title="Kembali ke waktu mulai cue"
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}

            <div className="mt-3 rounded border border-slate-700 bg-slate-900/60">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                  Narasi lengkap adegan
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {narrationText.length} karakter
                </span>
              </div>
              <div
                data-cue-narration
                onMouseUp={() => {
                  const picked = window.getSelection()?.toString().trim() ?? '';
                  setNarrationSelection(picked);
                }}
                className="studio-scroll max-h-40 cursor-text select-text overflow-y-auto whitespace-pre-wrap px-2.5 py-2 text-xs leading-relaxed text-slate-300"
              >
                {narrationText || 'Adegan ini belum memiliki narasi.'}
              </div>
              <div className="border-t border-slate-800 px-2.5 py-1.5">
                {narrationSelection ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-auto truncate text-[10px] text-indigo-200/90">
                      {narrationSelection.length} karakter terpilih
                    </span>
                    <button
                      type="button"
                      onClick={() => applyNarrationSelection(false)}
                      className="rounded border border-indigo-500/60 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/25"
                    >
                      Ganti Teks Cue
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNarrationSelection(true)}
                      className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                    >
                      Tambah ke Akhir
                    </button>
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-500">
                    Blok sebagian teks dengan kursor, lalu pilih “Ganti Teks Cue”.
                  </span>
                )}
              </div>
            </div>

            <label htmlFor="cue-text" className="mb-1 mt-3 block text-[11px] text-slate-400">
              Teks subtitle
            </label>
            <textarea
              id="cue-text"
              ref={cueTextareaRef}
              rows={3}
              value={cueEditor.text}
              onChange={(e) =>
                setCueEditor((ed) => (ed ? { ...ed, text: e.target.value } : ed))
              }
              placeholder="Tulis teks yang tampil pada rentang waktu ini…"
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500/70"
            />

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="cue-start" className="mb-1 block text-[10px] text-slate-400">
                  Mulai (s)
                </label>
                <input
                  id="cue-start"
                  type="number"
                  min={0}
                  max={duration}
                  step={0.1}
                  value={Number(cueEditor.start.toFixed(2))}
                  onChange={(e) => updateEditorStart(Number(e.target.value) || 0)}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs tabular-nums text-slate-100 outline-none focus:border-indigo-500/70"
                />
              </div>
              <div>
                <label htmlFor="cue-end" className="mb-1 block text-[10px] text-slate-400">
                  Selesai (s)
                </label>
                <input
                  id="cue-end"
                  type="number"
                  min={0}
                  max={duration}
                  step={0.1}
                  value={Number(cueEditor.end.toFixed(2))}
                  onChange={(e) => updateEditorEnd(Number(e.target.value) || 0)}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs tabular-nums text-slate-100 outline-none focus:border-indigo-500/70"
                />
              </div>
              <div>
                <span className="mb-1 block text-[10px] text-slate-400">Durasi</span>
                <div className="rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-xs tabular-nums text-indigo-300">
                  {Math.max(0, cueEditor.end - cueEditor.start).toFixed(2)}s
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              {cueEditor.mode === 'edit' ? (
                <button
                  type="button"
                  onClick={deleteCueFromEditor}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-red-900/70 bg-red-950/40 px-3 text-xs font-semibold text-red-300 hover:bg-red-950/70"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Cue
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCueEditor(null)}
                  className="min-h-[34px] rounded border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={saveCueEditor}
                  className="min-h-[34px] rounded bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-[#3730A3]"
                >
                  {cueEditor.mode === 'new' ? 'Tambah Cue' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>

            <p className="mt-2 text-[10px] text-slate-500">
              Esc atau klik di luar popup untuk menutup · perubahan langsung tampil di kanvas.
            </p>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
