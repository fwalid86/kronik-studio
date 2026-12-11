import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Check,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { ComicProject } from '../../shared/comicTypes';
import { useAudioWaveform } from '../../utils/audioWaveform';
import {
  detectAudioSilencesOnServer,
  fetchTtsCache,
  splitAudioForScenesOnServer,
  uploadProjectMedia,
  type AudioSilenceIntervalInfo,
  type BatchTtsSegmentResult,
  type TtsCacheEntryInfo,
} from '../../utils/studioApi';
import {
  registerSingleAudioElement,
  stopAllSingleAudioPreviews,
} from '../../utils/singleAudioPreview';

export interface ManualAudioSplitResult {
  masterAudioUrl: string;
  masterDurationSec: number;
  cacheKey?: string;
  segments: BatchTtsSegmentResult[];
}

interface EditableSplitSegment {
  sceneId: string;
  sceneIndex: number;
  title: string;
  text: string;
  startSec: number;
  endSec: number;
}

interface Props {
  isOpen: boolean;
  project: ComicProject;
  initialAudioUrl?: string | null;
  initialCacheKey?: string | null;
  onClose: () => void;
  onApplySplit: (result: ManualAudioSplitResult) => void;
}

const SEGMENT_PALETTE = [
  'bg-indigo-500/20 border-indigo-400/70 text-indigo-200',
  'bg-emerald-500/20 border-emerald-400/70 text-emerald-200',
  'bg-sky-500/20 border-sky-400/70 text-sky-200',
  'bg-amber-500/20 border-amber-400/70 text-amber-200',
  'bg-rose-500/20 border-rose-400/70 text-rose-200',
  'bg-violet-500/20 border-violet-400/70 text-violet-200',
];

function roundSec(n: number): number {
  return Math.round(Math.max(0, n) * 100) / 100;
}

function buildProportionalSegments(
  scenes: ComicProject['scenes'],
  totalDurationSec: number,
  includeEmpty: boolean
): EditableSplitSegment[] {
  const chosen = scenes
    .map((sc, idx) => ({ sc, idx }))
    .filter(({ sc }) => includeEmpty || Boolean(sc.narrationText?.trim()));
  const list = chosen.length > 0 ? chosen : scenes.map((sc, idx) => ({ sc, idx }));
  if (list.length === 0) return [];

  const dur = Math.max(0.5 * list.length, totalDurationSec || 1);
  const weights = list.map(({ sc }) => {
    const words = (sc.narrationText || sc.subtitle?.text || '').trim().split(/\s+/).filter(Boolean);
    return Math.max(1, words.length);
  });
  const totalW = weights.reduce((a, b) => a + b, 0) || list.length;

  let cursor = 0;
  return list.map(({ sc, idx }, i) => {
    const isLast = i === list.length - 1;
    const share = (weights[i] / totalW) * dur;
    const startSec = roundSec(cursor);
    const endSec = isLast ? roundSec(dur) : roundSec(Math.min(dur - 0.25 * (list.length - 1 - i), cursor + share));
    cursor = endSec;
    return {
      sceneId: sc.id,
      sceneIndex: idx,
      title: sc.title || `Adegan ${idx + 1}`,
      text: (sc.narrationText || sc.subtitle?.text || '').trim(),
      startSec,
      endSec: Math.max(roundSec(startSec + 0.25), endSec),
    };
  });
}

export function ManualAudioSplitModal({
  isOpen,
  project,
  initialAudioUrl,
  initialCacheKey,
  onClose,
  onApplySplit,
}: Props) {
  const [audioUrl, setAudioUrl] = useState<string>(
    initialAudioUrl || project.audioSettings?.masterVoSrc || ''
  );
  const [cacheKey, setCacheKey] = useState<string | undefined>(
    initialCacheKey ?? project.audioSettings?.masterVoBatchCacheKey ?? undefined
  );
  const [cacheEntries, setCacheEntries] = useState<TtsCacheEntryInfo[]>([]);
  const [loadingCache, setLoadingCache] = useState(false);
  const [includeEmptyScenes, setIncludeEmptyScenes] = useState(false);
  const [linkedBoundaries, setLinkedBoundaries] = useState(true);
  const [durationSec, setDurationSec] = useState<number>(
    project.audioSettings?.masterVoDurationSec || 0
  );
  const [silences, setSilences] = useState<AudioSilenceIntervalInfo[]>([]);
  const [segments, setSegments] = useState<EditableSplitSegment[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [previewSceneId, setPreviewSceneId] = useState<string | null>(null);
  const [draggingCutIndex, setDraggingCutIndex] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformBarRef = useRef<HTMLDivElement | null>(null);
  const previewStopAtRef = useRef<number | null>(null);
  const lastInitializedAudioRef = useRef<string>('');

  const peaks = useAudioWaveform(audioUrl || null, 160);

  const effectiveDuration = Math.max(
    durationSec,
    segments[segments.length - 1]?.endSec || 0,
    1
  );

  // Sinkronkan sumber awal setiap kali modal dibuka
  useEffect(() => {
    if (!isOpen) return;
    const nextUrl = initialAudioUrl || project.audioSettings?.masterVoSrc || '';
    const nextKey =
      initialCacheKey ?? project.audioSettings?.masterVoBatchCacheKey ?? undefined;
    setAudioUrl(nextUrl);
    setCacheKey(nextKey);
    setError(null);
    setIsPlaying(false);
    setPreviewSceneId(null);
    previewStopAtRef.current = null;
    lastInitializedAudioRef.current = '';

    setLoadingCache(true);
    void fetchTtsCache()
      .then((res) => {
        setCacheEntries(res.entries);
        // Jika proyek belum punya master VO, pilih otomatis batch cache terbaru bila ada
        if (!nextUrl && res.entries.length > 0) {
          const preferred =
            res.entries.find((e) => e.projectId === project.id && e.isBatch) ??
            res.entries.find((e) => e.isBatch) ??
            res.entries[0];
          if (preferred?.audioUrl) {
            setAudioUrl(preferred.audioUrl);
            setCacheKey(preferred.key);
            if (preferred.durationSec > 0) setDurationSec(preferred.durationSec);
          }
        }
      })
      .catch(() => {
        // Cache tetap opsional jika daftar gagal dimuat
      })
      .finally(() => setLoadingCache(false));
  }, [isOpen, initialAudioUrl, initialCacheKey, project.id, project.audioSettings?.masterVoSrc, project.audioSettings?.masterVoBatchCacheKey]);

  // Saat audioUrl berubah, deteksi durasi + jeda otomatis sekali
  useEffect(() => {
    if (!isOpen || !audioUrl) return;
    if (lastInitializedAudioRef.current === audioUrl) return;
    lastInitializedAudioRef.current = audioUrl;

    const targetScenes = project.scenes
      .filter((sc) => includeEmptyScenes || Boolean(sc.narrationText?.trim()))
      .map((sc) => ({
        sceneId: sc.id,
        title: sc.title,
        text: (sc.narrationText || sc.subtitle?.text || '').trim(),
      }));

    // Cek apakah entri cache yang dipilih sudah menyimpan batas segmen
    const matchedCache = cacheEntries.find(
      (e) => e.audioUrl === audioUrl || (cacheKey && e.key === cacheKey)
    );

    setDetecting(true);
    setError(null);
    void detectAudioSilencesOnServer({
      audioUrl,
      scenes: targetScenes.length > 0 ? targetScenes : project.scenes.map((sc) => ({
        sceneId: sc.id,
        title: sc.title,
        text: (sc.narrationText || sc.subtitle?.text || '').trim(),
      })),
    })
      .then((res) => {
        const dur = res.durationSec > 0 ? res.durationSec : project.audioSettings?.masterVoDurationSec || 10;
        setDurationSec(dur);
        setSilences(res.silences || []);

        const cachedBounds = matchedCache?.batchSegments;
        if (
          cachedBounds &&
          cachedBounds.length > 0 &&
          cachedBounds.length === targetScenes.length &&
          cachedBounds.every((b, idx) => b.sceneId === targetScenes[idx]?.sceneId)
        ) {
          setSegments(
            cachedBounds.map((b) => {
              const sIdx = project.scenes.findIndex((s) => s.id === b.sceneId);
              const sc = sIdx >= 0 ? project.scenes[sIdx] : undefined;
              return {
                sceneId: b.sceneId,
                sceneIndex: sIdx >= 0 ? sIdx : 0,
                title: sc?.title || b.title || `Adegan ${sIdx + 1}`,
                text: sc?.narrationText?.trim() || b.text || '',
                startSec: roundSec(b.startSec),
                endSec: roundSec(b.endSec),
              };
            })
          );
        } else if (res.boundaries && res.boundaries.length > 0) {
          setSegments(
            res.boundaries.map((b) => {
              const sIdx = project.scenes.findIndex((s) => s.id === b.sceneId);
              const sc = sIdx >= 0 ? project.scenes[sIdx] : undefined;
              return {
                sceneId: b.sceneId,
                sceneIndex: sIdx >= 0 ? sIdx : 0,
                title: sc?.title || `Adegan ${sIdx + 1}`,
                text: (sc?.narrationText || sc?.subtitle?.text || '').trim(),
                startSec: roundSec(b.startSec),
                endSec: roundSec(b.endSec),
              };
            })
          );
        } else {
          setSegments(buildProportionalSegments(project.scenes, dur, includeEmptyScenes));
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Gagal membaca audio untuk split.');
        const fallbackDur = project.audioSettings?.masterVoDurationSec || 12;
        setDurationSec(fallbackDur);
        setSegments(buildProportionalSegments(project.scenes, fallbackDur, includeEmptyScenes));
      })
      .finally(() => setDetecting(false));
  }, [isOpen, audioUrl, cacheKey, cacheEntries, includeEmptyScenes, project.scenes, project.audioSettings?.masterVoDurationSec]);

  // Update listener untuk audio preview & auto-stop slice preview
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    const onTimeUpdate = () => {
      const t = el.currentTime || 0;
      setPlayheadSec(t);
      if (previewStopAtRef.current !== null && t >= previewStopAtRef.current) {
        el.pause();
        previewStopAtRef.current = null;
        setPreviewSceneId(null);
        setIsPlaying(false);
      }
    };
    const onEnded = () => {
      setIsPlaying(false);
      setPreviewSceneId(null);
      previewStopAtRef.current = null;
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDurationSec((prev) => (prev > 0 ? prev : el.duration));
      }
    };

    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('ended', onEnded);
    el.addEventListener('loadedmetadata', onLoadedMetadata);
    return () => {
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
    };
  }, [audioUrl]);

  // Dragging handler pada garis batas waveform
  useEffect(() => {
    if (draggingCutIndex === null) return;
    const handleMove = (e: PointerEvent) => {
      const bar = waveformBarRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const nextTime = roundSec(ratio * effectiveDuration);

      setSegments((prev) => {
        const left = prev[draggingCutIndex];
        const right = prev[draggingCutIndex + 1];
        if (!left || !right) return prev;
        const minGap = 0.25;
        const clamped = roundSec(
          Math.max(left.startSec + minGap, Math.min(right.endSec - minGap, nextTime))
        );
        return prev.map((seg, idx) => {
          if (idx === draggingCutIndex) return { ...seg, endSec: clamped };
          if (idx === draggingCutIndex + 1) return { ...seg, startSec: clamped };
          return seg;
        });
      });
    };
    const handleUp = () => setDraggingCutIndex(null);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingCutIndex, effectiveDuration]);

  const sortedCacheChoices = useMemo(
    () =>
      [...cacheEntries].sort((a, b) => {
        if (Boolean(a.isBatch) !== Boolean(b.isBatch)) return a.isBatch ? -1 : 1;
        return b.lastUsedAt.localeCompare(a.lastUsedAt);
      }),
    [cacheEntries]
  );

  if (!isOpen) return null;

  const stopPlayback = () => {
    const el = audioRef.current;
    if (el) el.pause();
    previewStopAtRef.current = null;
    setPreviewSceneId(null);
    setIsPlaying(false);
    stopAllSingleAudioPreviews('manual-split-modal');
  };

  const togglePlayMaster = () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    previewStopAtRef.current = null;
    setPreviewSceneId(null);
    if (!el.paused) {
      el.pause();
      setIsPlaying(false);
    } else {
      registerSingleAudioElement('manual-split-modal', el, () => {
        setIsPlaying(false);
        setPreviewSceneId(null);
        previewStopAtRef.current = null;
      });
      void el.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  };

  const playSegmentSlice = (seg: EditableSplitSegment) => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (previewSceneId === seg.sceneId && !el.paused) {
      stopPlayback();
      return;
    }
    registerSingleAudioElement('manual-split-modal', el, () => {
      setIsPlaying(false);
      setPreviewSceneId(null);
      previewStopAtRef.current = null;
    });
    el.currentTime = Math.max(0, seg.startSec);
    previewStopAtRef.current = seg.endSec;
    setPreviewSceneId(seg.sceneId);
    void el.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const handleAutoDetectSilences = async () => {
    if (!audioUrl) return;
    setDetecting(true);
    setError(null);
    try {
      const res = await detectAudioSilencesOnServer({
        audioUrl,
        scenes: segments.map((s) => ({
          sceneId: s.sceneId,
          title: s.title,
          text: s.text,
        })),
      });
      const dur = res.durationSec > 0 ? res.durationSec : effectiveDuration;
      setDurationSec(dur);
      setSilences(res.silences || []);
      if (res.boundaries && res.boundaries.length === segments.length) {
        setSegments((prev) =>
          prev.map((seg, i) => ({
            ...seg,
            startSec: roundSec(res.boundaries![i].startSec),
            endSec: roundSec(res.boundaries![i].endSec),
          }))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendeteksi jeda otomatis.');
    } finally {
      setDetecting(false);
    }
  };

  const handleResetProportional = () => {
    setSegments(buildProportionalSegments(project.scenes, effectiveDuration, includeEmptyScenes));
  };

  const handleSnapBoundaryToNearestSilence = (cutIdx: number) => {
    const left = segments[cutIdx];
    const right = segments[cutIdx + 1];
    if (!left || !right || silences.length === 0) return;
    const minBound = left.startSec + 0.25;
    const maxBound = right.endSec - 0.25;
    const candidates = silences.filter((s) => s.mid >= minBound && s.mid <= maxBound);
    if (candidates.length === 0) return;
    candidates.sort((a, b) => Math.abs(a.mid - left.endSec) - Math.abs(b.mid - left.endSec));
    const snapTime = roundSec(candidates[0].mid);
    setSegments((prev) =>
      prev.map((seg, idx) => {
        if (idx === cutIdx) return { ...seg, endSec: snapTime };
        if (idx === cutIdx + 1) return { ...seg, startSec: snapTime };
        return seg;
      })
    );
  };

  const handleCutAtPlayhead = (cutIdx: number) => {
    const left = segments[cutIdx];
    const right = segments[cutIdx + 1];
    if (!left || !right) return;
    const clamped = roundSec(
      Math.max(left.startSec + 0.25, Math.min(right.endSec - 0.25, playheadSec))
    );
    setSegments((prev) =>
      prev.map((seg, idx) => {
        if (idx === cutIdx) return { ...seg, endSec: clamped };
        if (idx === cutIdx + 1) return { ...seg, startSec: clamped };
        return seg;
      })
    );
  };

  const handleUpdateStartEnd = (
    idx: number,
    field: 'startSec' | 'endSec',
    rawVal: number
  ) => {
    const val = roundSec(Math.max(0, Math.min(effectiveDuration, rawVal || 0)));
    setSegments((prev) =>
      prev.map((seg, i) => {
        if (linkedBoundaries) {
          if (field === 'endSec' && i === idx && idx < prev.length - 1) {
            const clamped = Math.max(seg.startSec + 0.2, Math.min(prev[idx + 1].endSec - 0.2, val));
            return { ...seg, endSec: roundSec(clamped) };
          }
          if (field === 'endSec' && i === idx + 1) {
            const clamped = Math.max(prev[idx].startSec + 0.2, Math.min(seg.endSec - 0.2, val));
            return { ...seg, startSec: roundSec(clamped) };
          }
          if (field === 'startSec' && i === idx && idx > 0) {
            const clamped = Math.max(prev[idx - 1].startSec + 0.2, Math.min(seg.endSec - 0.2, val));
            return { ...seg, startSec: roundSec(clamped) };
          }
          if (field === 'startSec' && i === idx - 1) {
            const clamped = Math.max(seg.startSec + 0.2, Math.min(prev[idx].endSec - 0.2, val));
            return { ...seg, endSec: roundSec(clamped) };
          }
        }
        if (i !== idx) return seg;
        if (field === 'startSec') {
          return { ...seg, startSec: Math.min(val, roundSec(seg.endSec - 0.2)) };
        }
        return { ...seg, endSec: Math.max(val, roundSec(seg.startSec + 0.2)) };
      })
    );
  };

  const handleUploadAudio = async (file: File) => {
    setUploading(true);
    setError(null);
    stopPlayback();
    try {
      const uploaded = await uploadProjectMedia(project.id, file);
      setCacheKey(undefined);
      setDurationSec(uploaded.durationSec || 0);
      lastInitializedAudioRef.current = '';
      setAudioUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah audio.');
    } finally {
      setUploading(false);
    }
  };

  const handleApply = async () => {
    if (!audioUrl || segments.length === 0) return;
    stopPlayback();
    setApplying(true);
    setError(null);
    try {
      const res = await splitAudioForScenesOnServer({
        projectId: project.id,
        audioUrl,
        cacheKey,
        segments: segments.map((s) => ({
          sceneId: s.sceneId,
          title: s.title,
          text: s.text,
          startSec: s.startSec,
          endSec: s.endSec,
        })),
      });
      onApplySplit({
        masterAudioUrl: res.masterAudioUrl,
        masterDurationSec: res.masterDurationSec,
        cacheKey,
        segments: res.segments,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memecah audio ke adegan.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-split-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#242938] bg-[#11141C] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#242938] bg-[#0B0D12] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Scissors className="h-4 w-4 text-indigo-400" />
            <div>
              <h2 id="manual-split-modal-title" className="text-sm font-semibold text-slate-100">
                Split Suara Manual &amp; Sinkron Subtitle
              </h2>
              <p className="text-[11px] text-slate-400">
                Potong ulang audio batch / cache server menjadi suara per adegan + subtitle yang sinkron tanpa download TTS ulang.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              onClose();
            }}
            aria-label="Tutup modal split suara"
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="studio-scroll flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Sumber Audio */}
          <div className="grid grid-cols-1 gap-3 rounded border border-[#242938] bg-[#0B0D12] p-3 md:grid-cols-[1fr_auto]">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Sumber Audio Master / Cache Server
              </label>
              <select
                value={audioUrl}
                onChange={(e) => {
                  stopPlayback();
                  const nextUrl = e.target.value;
                  const matched = sortedCacheChoices.find((c) => c.audioUrl === nextUrl);
                  setCacheKey(matched?.key);
                  if (matched?.durationSec) setDurationSec(matched.durationSec);
                  lastInitializedAudioRef.current = '';
                  setAudioUrl(nextUrl);
                }}
                disabled={loadingCache || applying}
                className="h-8 w-full rounded border border-[#242938] bg-[#181C27] px-2.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
              >
                <option value="">-- Pilih audio master atau cache server --</option>
                {project.audioSettings?.masterVoSrc && (
                  <option value={project.audioSettings.masterVoSrc}>
                    Audio Batch / Master Proyek ({project.audioSettings.masterVoName || 'Master VO'})
                    {project.audioSettings.masterVoDurationSec > 0
                      ? ` · ${project.audioSettings.masterVoDurationSec.toFixed(1)}s`
                      : ''}
                  </option>
                )}
                {sortedCacheChoices
                  .filter((entry) => entry.audioUrl && entry.audioUrl !== project.audioSettings?.masterVoSrc)
                  .map((entry) => (
                    <option key={entry.key} value={entry.audioUrl}>
                      {entry.isBatch ? `[Batch ${entry.sceneCount ?? ''} Adegan] ` : '[Cache] '}
                      {entry.provider} · {entry.voice} · {entry.durationSec.toFixed(1)}s —{' '}
                      {entry.text.slice(0, 48)}
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-3 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60 whitespace-nowrap">
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                ) : (
                  <Upload className="h-3.5 w-3.5 text-indigo-300" />
                )}
                <span>{uploading ? 'Mengunggah...' : 'Unggah Audio Baru'}</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a"
                  className="hidden"
                  disabled={uploading || applying}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadAudio(f);
                  }}
                />
              </label>
            </div>
          </div>

          {error && (
            <div className="rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200">
              {error}
            </div>
          )}

          {!audioUrl ? (
            <div className="rounded border border-dashed border-[#242938] bg-[#0B0D12]/60 p-8 text-center text-slate-400">
              <AudioWaveform className="mx-auto mb-2 h-6 w-6 text-slate-500" />
              <p className="text-xs font-medium text-slate-200">
                Belum ada audio master yang dipilih.
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Jalankan &ldquo;1-Batch Semua TTS&rdquo; terlebih dahulu, pilih audio dari cache server di atas, atau unggah berkas audio.
              </p>
            </div>
          ) : (
            <>
              <audio ref={audioRef} src={audioUrl} preload="metadata" className="hidden" />

              {/* Toolbar Playback & Smart Split */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242938] bg-[#0B0D12] px-3 py-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlayMaster}
                    className="inline-flex h-8 items-center gap-1.5 rounded bg-[#6366F1] px-3 text-[11px] font-semibold text-white hover:bg-[#4F46E5]"
                  >
                    {isPlaying && !previewSceneId ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Putar Full</span>
                      </>
                    )}
                  </button>
                  {isPlaying && (
                    <button
                      type="button"
                      onClick={stopPlayback}
                      className="inline-flex h-8 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] text-slate-300 hover:text-white"
                    >
                      <Square className="h-3 w-3" />
                      <span>Stop</span>
                    </button>
                  )}
                  <span className="font-mono text-[11px] tabular-nums text-slate-300">
                    {playheadSec.toFixed(2)}s / {effectiveDuration.toFixed(2)}s
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={linkedBoundaries}
                      onChange={(e) => setLinkedBoundaries(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#6366F1]"
                    />
                    <span>Batas Rapat Berurutan</span>
                  </label>
                  <button
                    type="button"
                    disabled={detecting || applying}
                    onClick={() => void handleAutoDetectSilences()}
                    className="inline-flex h-8 items-center gap-1.5 rounded border border-emerald-700/60 bg-emerald-950/40 px-2.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-40"
                  >
                    {detecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    <span>Deteksi Jeda Otomatis</span>
                  </button>
                  <button
                    type="button"
                    disabled={detecting || applying}
                    onClick={handleResetProportional}
                    className="inline-flex h-8 items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-300 hover:border-slate-600 disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Bagi Proporsional Teks</span>
                  </button>
                </div>
              </div>

              {/* Waveform Interaktif + Garis Batas Drag */}
              <div className="space-y-1.5 rounded border border-[#242938] bg-[#090B10] p-3">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>
                    Geser garis batas putih pada waveform atau klik untuk memindah playhead ({silences.length} jeda audio terdeteksi)
                  </span>
                  <span className="font-mono tabular-nums">Total: {effectiveDuration.toFixed(2)}s</span>
                </div>

                <div
                  ref={waveformBarRef}
                  onClick={(e) => {
                    if (draggingCutIndex !== null) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    const nextSec = ratio * effectiveDuration;
                    setPlayheadSec(nextSec);
                    if (audioRef.current) {
                      audioRef.current.currentTime = nextSec;
                    }
                  }}
                  className="relative h-24 w-full cursor-pointer select-none overflow-hidden rounded border border-[#242938] bg-[#0B0D12]"
                >
                  {/* Daerah Jeda Audio */}
                  {silences.map((sil, idx) => {
                    const leftPct = (sil.start / effectiveDuration) * 100;
                    const widthPct = Math.max(0.4, ((sil.end - sil.start) / effectiveDuration) * 100);
                    return (
                      <div
                        key={`sil-${idx}`}
                        title={`Jeda suara ${sil.start.toFixed(2)}s–${sil.end.toFixed(2)}s (${sil.duration.toFixed(2)}s)`}
                        className="pointer-events-none absolute inset-y-0 bg-emerald-500/15"
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      />
                    );
                  })}

                  {/* Latar Segmen per Adegan */}
                  {segments.map((seg, idx) => {
                    const leftPct = (seg.startSec / effectiveDuration) * 100;
                    const widthPct = Math.max(
                      0.5,
                      ((seg.endSec - seg.startSec) / effectiveDuration) * 100
                    );
                    const tone = SEGMENT_PALETTE[idx % SEGMENT_PALETTE.length];
                    return (
                      <div
                        key={seg.sceneId}
                        className={`pointer-events-none absolute inset-y-0 border-r ${tone}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      >
                        <span className="inline-block truncate px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                          #{seg.sceneIndex + 1}
                        </span>
                      </div>
                    );
                  })}

                  {/* Batang Waveform */}
                  <div className="pointer-events-none absolute inset-0 flex items-center gap-[1px] px-0.5">
                    {(peaks && peaks.length > 0 ? peaks : Array.from({ length: 120 }, () => 0.18)).map(
                      (p: number, i: number) => (
                        <div
                          key={i}
                          className="flex-1 rounded-sm bg-slate-200/70"
                          style={{ height: `${Math.max(10, Math.round(p * 82))}%` }}
                        />
                      )
                    )}
                  </div>

                  {/* Handle Pemotong antar Adegan */}
                  {segments.slice(0, -1).map((seg, idx) => {
                    const leftPct = (seg.endSec / effectiveDuration) * 100;
                    return (
                      <div
                        key={`handle-${seg.sceneId}`}
                        role="slider"
                        aria-label={`Batas adegan ${idx + 1} ke ${idx + 2}`}
                        aria-valuemin={seg.startSec}
                        aria-valuemax={segments[idx + 1]?.endSec ?? effectiveDuration}
                        aria-valuenow={seg.endSec}
                        tabIndex={0}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDraggingCutIndex(idx);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        title={`Geser batas #${idx + 1} → #${idx + 2} (${seg.endSec.toFixed(2)}s)`}
                        className="group absolute inset-y-0 z-20 -ml-1.5 w-3 cursor-ew-resize"
                        style={{ left: `${leftPct}%` }}
                      >
                        <div className="mx-auto h-full w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)] group-hover:w-1 group-hover:bg-indigo-300" />
                      </div>
                    );
                  })}

                  {/* Playhead */}
                  <div
                    className="pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-amber-400"
                    style={{
                      left: `${Math.max(0, Math.min(100, (playheadSec / effectiveDuration) * 100))}%`,
                    }}
                  />
                </div>
              </div>

              {/* Daftar Segmen per Adegan */}
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-200">
                  Pecahan Audio per Adegan ({segments.length} segmen)
                </span>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={includeEmptyScenes}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIncludeEmptyScenes(next);
                      setSegments(buildProportionalSegments(project.scenes, effectiveDuration, next));
                    }}
                    className="h-3.5 w-3.5 accent-[#6366F1]"
                  />
                  <span>Sertakan adegan tanpa teks</span>
                </label>
              </div>

              <div className="divide-y divide-[#242938] rounded border border-[#242938] bg-[#0B0D12]">
                {segments.map((seg, idx) => {
                  const segDur = Math.max(0, seg.endSec - seg.startSec);
                  const isPreviewing = previewSceneId === seg.sceneId && isPlaying;
                  const canCutHere = idx < segments.length - 1;
                  return (
                    <div
                      key={seg.sceneId}
                      className="flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded border border-[#242938] bg-[#181C27] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-300 tabular-nums">
                            #{String(seg.sceneIndex + 1).padStart(2, '0')}
                          </span>
                          <span className="truncate text-xs font-medium text-slate-100">
                            {seg.title}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            ({segDur.toFixed(2)}s)
                          </span>
                        </div>
                        <p className="line-clamp-1 text-[11px] text-slate-400">
                          {seg.text || '(Tidak ada teks narasi)'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => playSegmentSlice(seg)}
                          title="Putar potongan segmen ini saja"
                          className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-medium ${
                            isPreviewing
                              ? 'border-indigo-500 bg-[#6366F1] text-white'
                              : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60'
                          }`}
                        >
                          {isPreviewing ? (
                            <Square className="h-2.5 w-2.5" />
                          ) : (
                            <Play className="h-2.5 w-2.5" />
                          )}
                          <span>Dengar</span>
                        </button>

                        <input
                          type="number"
                          min={0}
                          max={effectiveDuration}
                          step={0.05}
                          aria-label={`Mulai adegan ${seg.sceneIndex + 1}`}
                          value={seg.startSec}
                          onChange={(e) =>
                            handleUpdateStartEnd(idx, 'startSec', parseFloat(e.target.value))
                          }
                          className="h-7 w-16 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        />
                        <span className="text-[10px] text-slate-500">→</span>
                        <input
                          type="number"
                          min={0}
                          max={effectiveDuration}
                          step={0.05}
                          aria-label={`Selesai adegan ${seg.sceneIndex + 1}`}
                          value={seg.endSec}
                          onChange={(e) =>
                            handleUpdateStartEnd(idx, 'endSec', parseFloat(e.target.value))
                          }
                          className="h-7 w-16 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        />

                        {canCutHere && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCutAtPlayhead(idx)}
                              title="Set titik potong akhir adegan ini ke posisi playhead"
                              className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] text-slate-300 hover:border-amber-500/60 hover:text-amber-200"
                            >
                              <Scissors className="h-3 w-3" />
                              <span>Playhead</span>
                            </button>
                            {silences.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleSnapBoundaryToNearestSilence(idx)}
                                title="Rapatkan batas ini ke jeda suara terdekat"
                                className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] text-emerald-300 hover:border-emerald-500/60"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>Jeda</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242938] bg-[#0B0D12] px-4 py-3">
          <p className="text-[11px] text-slate-400">
            Pemotongan dilakukan lokal di server (FFmpeg) tanpa memakai kuota TTS tambahan.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                onClose();
              }}
              disabled={applying}
              className="inline-flex h-8 items-center rounded border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!audioUrl || segments.length === 0 || applying || detecting}
              onClick={() => void handleApply()}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-[#6366F1] px-3.5 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-40"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>
                {applying
                  ? 'Memotong & Menyinkronkan...'
                  : 'Potong & Sinkronkan ke Adegan + Subtitle'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
