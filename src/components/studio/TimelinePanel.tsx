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
  Gauge,
  Maximize2,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ComicScene, LayerKeyframe, SceneLayer } from '../../shared/comicTypes';
import { resolveSceneTransition } from '../../shared/sceneTransitions';
import type { SceneTimelineSpan } from '../../utils/gaplessAudioScheduler';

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
  selectedKeyframeId: string | null;
  onTogglePlay: () => void;
  onChangeLoopMode: (mode: 'off' | 'scene' | 'all') => void;
  onScrubGlobal: (globalSec: number) => void;
  onScrubLocal: (localSec: number) => void;
  onSelectScene: (index: number) => void;
  onAddKeyframeAtCurrent: () => void;
  onAddKeyframeAtTime?: (timeSec: number) => void;
  onUpdateKeyframeTime?: (layerId: string, keyframeId: string, timeSec: number) => void;
  onResetKeyframes: () => void;
  onSelectKeyframe: (kf: LayerKeyframe) => void;
  onDeleteKeyframe: (kfId: string) => void;
  onUpdateSubtitleCues?: (cues: SubtitleCue[]) => void;
  /** Ubah durasi transisi adegan aktif lewat zona transisi di timeline. */
  onUpdateTransitionDuration?: (durationSec: number) => void;
}

const MIN_PX_PER_SEC = 8;
const MAX_PX_PER_SEC = 640;
const RULER_HEIGHT = 30;
const LAYER_TRACK_HEIGHT = 46;
const SUBTITLE_TRACK_HEIGHT = 58;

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
  | { kind: 'keyframe'; layerId: string; keyframeId: string }
  | { kind: 'cue-move'; cueId: string; grabOffset: number; length: number }
  | { kind: 'cue-start'; cueId: string }
  | { kind: 'cue-end'; cueId: string };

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
  selectedKeyframeId,
  onTogglePlay,
  onChangeLoopMode,
  onScrubGlobal,
  onScrubLocal,
  onSelectScene,
  onAddKeyframeAtCurrent,
  onAddKeyframeAtTime,
  onUpdateKeyframeTime,
  onResetKeyframes,
  onSelectKeyframe,
  onDeleteKeyframe,
  onUpdateSubtitleCues,
  onUpdateTransitionDuration,
}: TimelinePanelProps) {
  const activeScene = scenes[activeSceneIndex];
  const duration = Math.max(0.2, activeSceneDuration);
  const manualSubtitle = activeScene?.subtitle?.timelineMode === 'manual';
  const cues = activeScene?.subtitle?.cues ?? [];

  const [pxPerSec, setPxPerSec] = useState(110);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [cueEditor, setCueEditor] = useState<{
    mode: 'new' | 'edit';
    id: string;
    text: string;
    start: number;
    end: number;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragMovedRef = useRef(false);
  const dragStartXRef = useRef(0);
  const cueTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const [narrationPlaying, setNarrationPlaying] = useState(false);
  const [narrationSelection, setNarrationSelection] = useState('');
  const narrationText = activeScene?.narrationText ?? '';
  const cuesRef = useRef<SubtitleCue[]>(cues);
  const localTimeRef = useRef(localTimeSec);
  localTimeRef.current = localTimeSec;

  useEffect(() => {
    cuesRef.current = cues;
  }, [cues]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewportWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep the playhead in view when zooming, without fighting manual scrolling.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const playheadX = localTimeRef.current * pxPerSec;
    const padding = 90;
    if (
      playheadX < el.scrollLeft + padding ||
      playheadX > el.scrollLeft + el.clientWidth - padding
    ) {
      el.scrollLeft = Math.max(0, playheadX - el.clientWidth / 2);
    }
  }, [pxPerSec]);

  const userZoomedRef = useRef(false);
  useEffect(() => {
    if (userZoomedRef.current || viewportWidth <= 0) return;
    setPxPerSec(clamp(viewportWidth / duration, MIN_PX_PER_SEC, MAX_PX_PER_SEC));
  }, [duration, viewportWidth]);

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

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (Math.abs(e.clientX - dragStartXRef.current) > 3) dragMovedRef.current = true;
      const rawTime = getTimeFromClientX(e.clientX);
      const snapStep = e.altKey ? 0.01 : 0.05;

      if (drag.kind === 'scrub') {
        onScrubLocal(clamp(rawTime, 0, duration));
        return;
      }

      const snapped = clamp(roundTime(rawTime, snapStep), 0, duration);

      if (drag.kind === 'keyframe') {
        onScrubLocal(snapped);
        onUpdateKeyframeTime?.(drag.layerId, drag.keyframeId, snapped);
        return;
      }

      const current = cuesRef.current;
      const cue = current.find((c) => c.id === drag.cueId);
      if (!cue) return;

      let next = current;
      if (drag.kind === 'cue-move') {
        const start = clamp(
          snapped - drag.grabOffset,
          0,
          Math.max(0, duration - drag.length)
        );
        const end = clamp(start + drag.length, 0.05, duration);
        onScrubLocal(start);
        next = current.map((c) =>
          c.id === drag.cueId ? { ...c, start: roundTime(start, 0.01), end: roundTime(end, 0.01) } : c
        );
      } else if (drag.kind === 'cue-start') {
        const start = clamp(snapped, 0, Math.max(0, cue.end - 0.05));
        onScrubLocal(start);
        next = current.map((c) =>
          c.id === drag.cueId ? { ...c, start: roundTime(start, 0.01) } : c
        );
      } else {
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
    onUpdateSubtitleCues,
  ]);

  const beginScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = { kind: 'scrub' };
    onScrubLocal(clamp(getTimeFromClientX(e.clientX), 0, duration));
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

  const fitToWidth = () => {
    if (viewportWidth <= 0) return;
    userZoomedRef.current = false;
    setPxPerSec(clamp(viewportWidth / duration, MIN_PX_PER_SEC, MAX_PX_PER_SEC));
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

  return (
    <div className="min-w-0 space-y-3 rounded border border-slate-800 bg-[#1E293B] p-3 text-slate-200">
      {/* Transport Bar + Peta Adegan — menempel di atas dock agar selalu terlihat saat isi timeline digulir */}
      <div className="sticky top-0 z-50 -mx-3 -mt-3 space-y-2 rounded-t border-b border-slate-800 bg-[#1E293B] px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectScene(Math.max(0, activeSceneIndex - 1))}
            aria-label="Adegan Sebelumnya"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex min-h-[38px] items-center gap-2 rounded bg-[#4F46E5] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>
              {isPlaying
                ? 'Jeda'
                : loopMode === 'scene'
                  ? 'Putar Loop Adegan'
                  : loopMode === 'all'
                    ? 'Putar Loop Semua'
                    : 'Putar'}
            </span>
          </button>

          <select
            value={loopMode}
            onChange={(e) => onChangeLoopMode(e.target.value as 'off' | 'scene' | 'all')}
            title="Mode loop preview"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200"
          >
            <option value="off">Tanpa Loop</option>
            <option value="scene">Loop Adegan</option>
            <option value="all">Loop Semua</option>
          </select>

          {onChangePlaybackRate && (
            <label
              title="Kecepatan putar preview editor"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300"
            >
              <Gauge className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
              <span className="whitespace-nowrap text-[11px] text-slate-400">
                Kecepatan
              </span>
              <select
                value={playbackRate}
                onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
                aria-label="Kecepatan putar editor"
                className="min-h-[26px] rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono text-[11px] tabular-nums text-slate-100 outline-none focus:border-indigo-500/70"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            onClick={() => onSelectScene(Math.min(scenes.length - 1, activeSceneIndex + 1))}
            aria-label="Adegan Berikutnya"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-4 font-mono text-xs tabular-nums text-slate-300">
          <span>
            Lokal: {localTimeSec.toFixed(2)}s / {activeSceneDuration.toFixed(2)}s
          </span>
          <span className="text-slate-500">|</span>
          <span>
            Total: {formatTimecode(globalTimeSec)} / {formatTimecode(totalDurationSec)}
          </span>
        </div>
        </div>

        {/* Global Continuous Multi-Scene Scrub Bar */}
        <div>
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
          <span>Peta Adegan</span>
          <span className="font-mono tabular-nums">{scenes.length} adegan</span>
        </div>

        <div className="relative flex h-8 w-full overflow-hidden rounded border border-slate-800 bg-slate-950">
          {spans.map((sp, idx) => {
            const widthPct = (sp.durationSec / totalDurationSec) * 100;
            const sc = scenes[idx];
            const isCurrent = idx === activeSceneIndex;
            const hasAudio = Boolean(sc?.audio?.src);

            return (
              <button
                key={sp.sceneId}
                type="button"
                onClick={() => onScrubGlobal(sp.startSec)}
                style={{ width: `${widthPct}%` }}
                title={`${sc?.title} (${sp.durationSec.toFixed(1)}s)`}
                className={`relative flex h-full items-center justify-between border-r border-slate-800 px-2 text-left text-[11px] transition-colors last:border-r-0 ${
                  isCurrent
                    ? 'bg-slate-800 text-indigo-200'
                    : 'bg-slate-900/70 text-slate-400 hover:bg-slate-800/70'
                }`}
              >
                <span className="truncate font-medium">{idx + 1}. {sc?.title}</span>
                {hasAudio && <Volume2 className="h-3 w-3 shrink-0 text-emerald-400" />}
              </button>
            );
          })}

          <div
            aria-hidden="true"
            style={{
              left: `${Math.min(100, Math.max(0, (globalTimeSec / totalDurationSec) * 100))}%`,
            }}
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-indigo-400"
          />
        </div>
      </div>
      </div>

      {/* Zoomable local timeline editor */}
      <div className="border-t border-slate-800 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-semibold uppercase tracking-[0.08em] text-slate-400">
              Timeline Adegan
            </span>
            <span className="font-mono text-[11px] text-indigo-300">
              {activeScene?.title ?? ''}
            </span>
            <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
              t = {localTimeSec.toFixed(2)}s
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onUpdateSubtitleCues && (
              <button
                type="button"
                onClick={addCueAtPlayhead}
                title="Tambah cue subtitle pada posisi playhead"
                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-indigo-500/50 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/20"
              >
                <Plus className="h-3 w-3" />
                Tambah Cue
              </button>
            )}

            <div className="ml-1 flex items-center overflow-hidden rounded border border-slate-700 bg-slate-900">
              <button
                type="button"
                onClick={() => zoomBy(1 / 1.4)}
                disabled={pxPerSec <= MIN_PX_PER_SEC}
                aria-label="Perkecil timeline"
                className="inline-flex h-7 w-7 items-center justify-center text-slate-300 hover:bg-slate-800 disabled:opacity-30"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-14 text-center font-mono text-[10px] tabular-nums text-slate-400">
                {Math.round(pxPerSec)} px/s
              </span>
              <button
                type="button"
                onClick={() => zoomBy(1.4)}
                disabled={pxPerSec >= MAX_PX_PER_SEC}
                aria-label="Perbesar timeline"
                className="inline-flex h-7 w-7 items-center justify-center text-slate-300 hover:bg-slate-800 disabled:opacity-30"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={fitToWidth}
                disabled={viewportWidth <= 0}
                title="Sesuaikan zoom dengan lebar timeline"
                className="inline-flex h-7 items-center gap-1 border-l border-slate-700 px-2 text-[10px] font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-30"
              >
                <Maximize2 className="h-3 w-3" />
                Fit
              </button>
            </div>
          </div>
        </div>

        <div className="flex min-w-0 overflow-hidden rounded border border-slate-800 bg-slate-950">
          {/* Track labels */}
          <div className="w-24 shrink-0 border-r border-slate-800 bg-slate-900/60">
            <div
              className="flex items-center border-b border-slate-800 px-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500"
              style={{ height: RULER_HEIGHT }}
            >
              Waktu
            </div>
            <div
              className="flex flex-col justify-center border-b border-slate-800 px-2"
              style={{ height: LAYER_TRACK_HEIGHT }}
            >
              <span className="text-[10px] font-semibold text-slate-300">Objek</span>
              <span className="truncate text-[9px] text-slate-500">
                {selectedLayer ? selectedLayer.name : 'Belum dipilih'}
              </span>
            </div>
            <div
              className="flex flex-col justify-center px-2"
              style={{ height: SUBTITLE_TRACK_HEIGHT }}
            >
              <span className="text-[10px] font-semibold text-slate-300">Subtitle</span>
              <span className="truncate text-[9px] text-slate-500">
                {cues.length} cue
              </span>
            </div>
          </div>

          {/* Scrollable timeline content */}
          <div
            ref={scrollRef}
            className="studio-scroll relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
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
                className="relative cursor-ew-resize border-b border-slate-800 bg-slate-900/80"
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

              {/* Object keyframe track */}
              <div
                onPointerDown={beginScrub}
                onDoubleClick={(e) => {
                  if (!selectedLayer || !onAddKeyframeAtTime) return;
                  e.preventDefault();
                  const t = clamp(getTimeFromClientX(e.clientX, 0.05), 0, duration);
                  onScrubLocal(t);
                  onAddKeyframeAtTime(t);
                }}
                className="relative cursor-ew-resize border-b border-slate-800 bg-slate-950/70"
                style={{ height: LAYER_TRACK_HEIGHT }}
                title={
                  selectedLayer
                    ? 'Klik untuk pindah waktu · geser diamond untuk mengubah waktu keyframe · klik dua kali untuk menambah keyframe'
                    : 'Pilih layer di panel kanan untuk mengedit keyframe'
                }
              >
                {rulerLine}

                {selectedLayer ? (
                  selectedLayer.keyframes.map((kf) => {
                    const isSelected = kf.id === selectedKeyframeId;
                    return (
                      <button
                        key={kf.id}
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectKeyframe(kf);
                          onScrubLocal(clamp(kf.time, 0, duration));
                          if (onUpdateKeyframeTime) {
                            dragRef.current = {
                              kind: 'keyframe',
                              layerId: selectedLayer.id,
                              keyframeId: kf.id,
                            };
                          }
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        data-keyframe-id={kf.id}
                        style={{ left: `${kf.time * pxPerSec}px` }}
                        title={`Keyframe t=${kf.time.toFixed(2)}s · X ${kf.x.toFixed(1)}% · Y ${kf.y.toFixed(1)}% · Skala ${kf.scale.toFixed(2)}x`}
                        className={`absolute top-1/2 z-10 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 touch-none border transition-transform ${
                          isSelected
                            ? 'scale-125 border-white bg-indigo-400'
                            : 'border-indigo-300 bg-[#4F46E5] hover:scale-125'
                        }`}
                      />
                    );
                  })
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] text-slate-500">
                    Pilih layer untuk melihat keyframe
                  </span>
                )}
              </div>

              {/* Subtitle cue track */}
              <div
                onPointerDown={beginScrub}
                onDoubleClick={(e) => {
                  if (!onUpdateSubtitleCues) return;
                  e.preventDefault();
                  openNewCueEditor(
                    clamp(getTimeFromClientX(e.clientX, 0.05), 0, duration)
                  );
                }}
                className="relative cursor-ew-resize bg-slate-950/70"
                style={{ height: SUBTITLE_TRACK_HEIGHT }}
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

              {/* Playhead */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-30"
                style={{ left: `${clamp(localTimeSec, 0, duration) * pxPerSec}px` }}
              >
                <div className="absolute top-0 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-indigo-400" />
                <div className="absolute top-2.5 bottom-0 left-1/2 w-px -translate-x-1/2 bg-indigo-400" />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
          <span>
            Klik/geser penggaris untuk playhead · tarik diamond untuk waktu objek ·{' '}
            <strong className="font-semibold text-slate-300">klik blok cue untuk popup edit</strong>{' '}
            (tambah/hapus di dalamnya) · tarik blok atau tepinya untuk timing · tahan{' '}
            <kbd className="rounded border border-slate-700 px-1">Alt</kbd> untuk snap 0.01s.
          </span>
          <div className="flex items-center gap-2">
            {selectedLayer && (
              <>
                <button
                  type="button"
                  onClick={onAddKeyframeAtCurrent}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded border border-indigo-500/60 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/25"
                >
                  <Plus className="h-3 w-3" />
                  Keyframe di {localTimeSec.toFixed(1)}s
                </button>
                <button
                  type="button"
                  onClick={onResetKeyframes}
                  title="Reset semua keyframe layer ini ke posisi awal"
                  className="inline-flex min-h-[28px] items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
                {selectedKeyframeId && selectedLayer.keyframes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteKeyframe(selectedKeyframeId)}
                    aria-label="Hapus keyframe terpilih"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-700 text-slate-400 hover:border-red-500 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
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
            className="studio-scroll my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-700 bg-[#1E293B] p-4 text-slate-100 shadow-2xl sm:max-h-[calc(100dvh-2rem)]"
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
