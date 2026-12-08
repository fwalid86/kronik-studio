import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CircleDashed,
  Copy,
  FileAudio,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type { ComicProject, ComicScene } from '../../shared/comicTypes';
import { isVideoSrc } from '../../shared/layerMedia';
import { getEffectiveSceneDuration } from '../../shared/motionEngine';
import { isShotPlaceholderSrc } from '../../shared/storyBlueprint';
import {
  auditProjectPrep,
  type PrepStatus,
  type ScenePrepAudit,
} from '../../utils/prepChecklist';

type FilterMode =
  | 'all'
  | 'incomplete'
  | 'missing-visual'
  | 'missing-narration'
  | 'missing-vo'
  | 'missing-subtitle';

interface Props {
  project: ComicProject;
  activeSceneIndex: number;
  batchRunning: boolean;
  busyMessage: string | null;
  errorMessage?: string | null;
  onClearError?: () => void;
  onSelectScene: (index: number) => void;
  onJumpToWorkspace: (
    sceneIndex: number,
    workspace: 'studio' | 'subtitle' | 'audio' | 'assembly',
    tab?: 'scene' | 'layers' | 'narration' | 'subtitle' | 'audio'
  ) => void;
  onUpdateSceneById: (sceneId: string, patch: Partial<ComicScene>) => void;
  onUploadSceneVisual: (
    sceneId: string,
    file: File,
    opts?: { targetLayerId?: string; shotId?: string; appendAsLayer?: boolean }
  ) => Promise<void> | void;
  onGenerateSceneVisual: (
    sceneId: string,
    mode: 'ai' | 'free-stock',
    targetLayerId?: string,
    shotId?: string
  ) => Promise<void> | void;
  onOpenAssetLibraryForScene: (
    sceneId: string,
    targetLayerId?: string,
    shotId?: string
  ) => void;
  onUploadSceneVo: (sceneId: string, file: File) => Promise<void> | void;
  onGenerateSceneTts: (sceneId: string) => Promise<void> | void;
  onSyncSceneSubtitle: (sceneId: string) => void;
  onImportSubtitleFile: (sceneId: string | 'project', file: File) => Promise<void> | void;
  onUploadBgm: (file: File) => Promise<string> | void;
  onBatchGenerateTts: () => Promise<void> | void;
  onBatchGenerateVisuals: (mode: 'ai' | 'free-stock') => Promise<void> | void;
  onAutoFixProject: () => void;
  onEnableAllSubtitles: () => void;
  onAddScene: () => void;
}

function StatusLabel({
  status,
  label,
  compact = false,
}: {
  status: PrepStatus;
  label: string;
  compact?: boolean;
}) {
  if (status === 'ready') {
    return (
      <span
        className={`inline-flex items-center gap-1 font-medium text-emerald-400 ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span className="tabular-nums whitespace-nowrap">{label}</span>
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span
        className={`inline-flex items-center gap-1 font-medium text-amber-400 ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="tabular-nums whitespace-nowrap">{label}</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 font-medium text-slate-400 ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <CircleDashed className="h-3.5 w-3.5 shrink-0" />
      <span className="tabular-nums whitespace-nowrap">{label}</span>
    </span>
  );
}

function MiniCheckItem({
  status,
  shortLabel,
}: {
  status: PrepStatus;
  shortLabel: string;
}) {
  const color =
    status === 'ready'
      ? 'text-emerald-400'
      : status === 'warning'
        ? 'text-amber-400'
        : 'text-slate-500';
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${color}`}>
      {status === 'ready' ? (
        <CheckCircle2 className="h-3 w-3 shrink-0" />
      ) : status === 'warning' ? (
        <AlertTriangle className="h-3 w-3 shrink-0" />
      ) : (
        <CircleDashed className="h-3 w-3 shrink-0" />
      )}
      <span>{shortLabel}</span>
    </span>
  );
}

export function PrepWorkspacePane({
  project,
  activeSceneIndex,
  batchRunning,
  busyMessage,
  errorMessage,
  onClearError,
  onSelectScene,
  onJumpToWorkspace,
  onUpdateSceneById,
  onUploadSceneVisual,
  onGenerateSceneVisual,
  onOpenAssetLibraryForScene,
  onUploadSceneVo,
  onGenerateSceneTts,
  onSyncSceneSubtitle,
  onImportSubtitleFile,
  onUploadBgm,
  onBatchGenerateTts,
  onBatchGenerateVisuals,
  onAutoFixProject,
  onEnableAllSubtitles,
  onAddScene,
}: Props) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [editingSubtitleId, setEditingSubtitleId] = useState<string | null>(null);
  const [editingShotKey, setEditingShotKey] = useState<string | null>(null);
  const [copiedShotKey, setCopiedShotKey] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<string | null>(null);
  const [playingAudioSceneId, setPlayingAudioSceneId] = useState<string | null>(null);
  const [brokenMediaUrls, setBrokenMediaUrls] = useState<Record<string, boolean>>({});
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const summary = useMemo(() => auditProjectPrep(project), [project]);

  useEffect(() => {
    return () => {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current.src = '';
      }
    };
  }, []);

  const togglePlayAudio = (sceneId: string, src: string) => {
    if (!audioPreviewRef.current) {
      audioPreviewRef.current = new Audio();
      audioPreviewRef.current.onended = () => setPlayingAudioSceneId(null);
      audioPreviewRef.current.onerror = () => setPlayingAudioSceneId(null);
    }
    const audio = audioPreviewRef.current;
    if (playingAudioSceneId === sceneId && !audio.paused) {
      audio.pause();
      setPlayingAudioSceneId(null);
      return;
    }
    audio.pause();
    audio.src = src;
    audio.currentTime = 0;
    setPlayingAudioSceneId(sceneId);
    void audio.play().catch(() => setPlayingAudioSceneId(null));
  };

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return summary.scenes.filter((audit) => {
      const scene = project.scenes[audit.sceneIndex];
      if (!scene) return false;
      if (filter === 'incomplete' && audit.allReady) return false;
      if (filter === 'missing-visual' && audit.visual.status === 'ready') return false;
      if (filter === 'missing-narration' && audit.narration.status === 'ready') return false;
      if (filter === 'missing-vo' && audit.voiceover.status === 'ready') return false;
      if (filter === 'missing-subtitle' && audit.subtitle.status === 'ready') return false;
      if (!q) return true;
      return (
        scene.title.toLowerCase().includes(q) ||
        (scene.yearLocation || '').toLowerCase().includes(q) ||
        (scene.narrationText || '').toLowerCase().includes(q) ||
        (scene.subtitle?.text || '').toLowerCase().includes(q)
      );
    });
  }, [summary.scenes, project.scenes, filter, query]);

  const progressPct =
    summary.totalChecks > 0
      ? Math.round((summary.completedChecks / summary.totalChecks) * 100)
      : 0;

  const isBusy = batchRunning || Boolean(busyMessage);

  // Selected scene in the right detail pane (fallback cleanly to first filtered or active scene)
  const selectedAudit: ScenePrepAudit | undefined = useMemo(() => {
    return (
      summary.scenes[activeSceneIndex] ??
      filteredRows[0] ??
      summary.scenes[0]
    );
  }, [summary.scenes, activeSceneIndex, filteredRows]);

  const selectedScene = selectedAudit
    ? project.scenes[selectedAudit.sceneIndex]
    : undefined;

  const handleUpdateShotDescription = (
    scene: ComicScene,
    shotId: string,
    visualDescription: string
  ) => {
    const nextShots = (scene.shots || []).map((sh) =>
      sh.id === shotId ? { ...sh, visualDescription } : sh
    );
    onUpdateSceneById(scene.id, { shots: nextShots });
  };

  const handleCopyShotInstruction = async (key: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(clean);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedShotKey(key);
      window.setTimeout(() => {
        setCopiedShotKey((cur) => (cur === key ? null : cur));
      }, 1800);
    }
  };

  const handleCopyNarrationToSubtitle = (scene: ComicScene) => {
    const clean = (scene.narrationText || '').trim();
    if (!clean) return;
    onUpdateSceneById(scene.id, {
      subtitle: {
        ...scene.subtitle,
        enabled: true,
        text: clean,
      },
    });
  };

  const handleToggleSubtitle = (scene: ComicScene) => {
    const nextEnabled = !scene.subtitle?.enabled;
    const nextText =
      nextEnabled && !scene.subtitle?.text?.trim() && scene.narrationText?.trim()
        ? scene.narrationText.trim()
        : scene.subtitle?.text || '';
    onUpdateSceneById(scene.id, {
      subtitle: {
        ...scene.subtitle,
        enabled: nextEnabled,
        text: nextText,
      },
    });
  };

  const renderPreviewMedia = (
    src: string | null | undefined,
    mediaType: 'image' | 'video' | undefined,
    isPlaceholder: boolean,
    label: string,
    sizeClass = 'h-24 w-36'
  ) => {
    if (!src || isPlaceholder || brokenMediaUrls[src]) {
      return (
        <div
          className={`flex ${sizeClass} shrink-0 flex-col items-center justify-center rounded-md border text-xs ${
            isPlaceholder
              ? 'border-amber-500/40 bg-amber-950/20 text-amber-300'
              : 'border-dashed border-[#2A3042] bg-[#090B10] text-slate-500'
          }`}
        >
          {isPlaceholder ? (
            <>
              <AlertTriangle className="h-4 w-4" />
              <span className="mt-1 text-[11px] font-medium">Belum diisi</span>
            </>
          ) : (
            <>
              <ImageIcon className="h-5 w-5" />
              <span className="mt-1 text-[11px]">Kosong</span>
            </>
          )}
        </div>
      );
    }

    if (mediaType === 'video' || isVideoSrc(src)) {
      return (
        <div
          className={`relative ${sizeClass} shrink-0 overflow-hidden rounded-md border border-[#242938] bg-[#090B10]`}
        >
          <video
            src={src}
            muted
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
          <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
            VIDEO
          </span>
        </div>
      );
    }

    return (
      <div
        className={`${sizeClass} shrink-0 overflow-hidden rounded-md border border-[#242938] bg-[#090B10]`}
      >
        <img
          src={src}
          alt={label}
          referrerPolicy="no-referrer"
          onLoad={() => {
            if (brokenMediaUrls[src]) {
              setBrokenMediaUrls((prev) => {
                const next = { ...prev };
                delete next[src];
                return next;
              });
            }
          }}
          onError={() => setBrokenMediaUrls((prev) => ({ ...prev, [src]: true }))}
          className="h-full w-full object-cover"
        />
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#090B10] text-slate-100">
      {/* Top Project Readiness & Batch Bar */}
      <div className="shrink-0 border-b border-[#242938] bg-[#11141C] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-serif text-lg font-semibold text-slate-100">
                Persiapan Produksi
              </h1>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {summary.readyScenes}/{summary.totalScenes} adegan lengkap ·{' '}
                {summary.completedChecks}/{summary.totalChecks} item ({progressPct}%)
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4">
              <div className="h-1.5 w-44 overflow-hidden rounded-sm bg-[#181C27] sm:w-56">
                <div
                  className={`h-full transition-all ${
                    progressPct === 100 ? 'bg-emerald-500' : 'bg-[#6366F1]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Music className="h-3.5 w-3.5 text-slate-500" />
                <span>
                  BGM:{' '}
                  <strong className="font-medium text-slate-200">
                    {project.audioSettings.bgmName ||
                      (project.audioSettings.bgmSrc ? 'Terpasang' : 'Belum ada')}
                  </strong>
                </span>
                <label className="cursor-pointer font-medium text-indigo-300 hover:text-indigo-200 whitespace-nowrap">
                  {project.audioSettings.bgmSrc ? 'Ganti BGM' : 'Unggah BGM'}
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.m4a"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void onUploadBgm(f);
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              title="Impor satu file .srt atau .vtt dan distribusikan cue ke seluruh adegan sesuai durasi"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
            >
              <Subtitles className="h-3.5 w-3.5 text-slate-400" />
              <span>Impor SRT Global</span>
              <input
                type="file"
                accept=".srt,.vtt,text/vtt,application/x-subrip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void onImportSubtitleFile('project', f);
                }}
              />
            </label>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onBatchGenerateTts()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Mic className="h-3.5 w-3.5 text-indigo-400" />
              <span>
                Buat TTS Kosong
                {summary.missingVoCount > 0 ? ` (${summary.missingVoCount})` : ''}
              </span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onBatchGenerateVisuals('ai')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#6366F1] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                Isi Visual AI
                {summary.missingVisualCount > 0 ? ` (${summary.missingVisualCount})` : ''}
              </span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onEnableAllSubtitles();
                onAutoFixProject();
              }}
              title="Aktifkan subtitle dan perbaiki cue/durasi yang kosong secara otomatis"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Wand2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>Rapikan Subtitle</span>
            </button>
          </div>
        </div>

        {(busyMessage || errorMessage) && (
          <div className="mt-2.5 space-y-1.5">
            {busyMessage && (
              <div className="flex items-center gap-2 rounded-md border border-[#6366F1]/40 bg-[#6366F1]/10 px-3 py-1.5 text-xs text-indigo-200">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span>{busyMessage}</span>
              </div>
            )}
            {errorMessage && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-md border border-red-500/40 bg-red-950/40 px-3 py-1.5 text-xs text-red-200"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{errorMessage}</span>
                </div>
                {onClearError && (
                  <button
                    type="button"
                    onClick={onClearError}
                    className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-red-200 hover:bg-red-900/50"
                  >
                    Tutup
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Master-Detail Split Workspace */}
      {project.scenes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <p className="text-sm font-medium text-slate-200">Proyek belum memiliki adegan</p>
          <p className="mt-1 text-xs text-slate-400">
            Tambahkan adegan pertama untuk mulai menyiapkan aset visual, narasi, VO, dan subtitle.
          </p>
          <button
            type="button"
            onClick={onAddScene}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[#6366F1] px-4 text-xs font-semibold text-white hover:bg-[#4F46E5]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Adegan Pertama</span>
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* LEFT RAIL: Clean Scene Checklist */}
          <aside className="flex max-h-64 shrink-0 flex-col border-b border-[#242938] bg-[#0D1017] lg:max-h-none lg:w-[340px] lg:border-b-0 lg:border-r">
            <div className="shrink-0 space-y-2 border-b border-[#242938] p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="relative flex-1">
                  <span className="sr-only">Cari adegan</span>
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cari adegan atau narasi…"
                    className="h-8 w-full rounded-md border border-[#242938] bg-[#090B10] pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#6366F1] focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={onAddScene}
                  title="Tambah adegan baru"
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#242938] bg-[#181C27] px-2.5 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Adegan</span>
                </button>
              </div>

              <div
                className="flex flex-wrap items-center gap-1"
                role="tablist"
                aria-label="Filter kesiapan adegan"
              >
                {(
                  [
                    { id: 'all', label: `Semua (${summary.totalScenes})` },
                    {
                      id: 'incomplete',
                      label: `Belum (${summary.totalScenes - summary.readyScenes})`,
                    },
                    { id: 'missing-visual', label: `Visual (${summary.missingVisualCount})` },
                    { id: 'missing-vo', label: `VO (${summary.missingVoCount})` },
                    { id: 'missing-subtitle', label: `Sub (${summary.missingSubtitleCount})` },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(tab.id)}
                      className={`h-6 rounded px-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        active
                          ? 'bg-[#6366F1]/20 text-indigo-200 border border-[#6366F1]/50'
                          : 'border border-transparent text-slate-400 hover:bg-[#181C27] hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="studio-scroll min-h-0 flex-1 divide-y divide-[#242938]/70 overflow-y-auto">
              {filteredRows.length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-xs text-slate-400">
                    Tidak ada adegan yang cocok dengan filter ini.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('all');
                      setQuery('');
                    }}
                    className="mt-2.5 inline-flex h-7 items-center rounded border border-[#242938] bg-[#181C27] px-2.5 text-xs text-slate-200 hover:border-[#6366F1]/60"
                  >
                    Tampilkan Semua
                  </button>
                </div>
              ) : (
                filteredRows.map((audit) => {
                  const scene = project.scenes[audit.sceneIndex];
                  if (!scene) return null;
                  const isSelected = selectedAudit?.sceneId === scene.id;
                  const dur = getEffectiveSceneDuration(
                    scene,
                    project.audioSettings.autoFitSceneDuration
                  );

                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => onSelectScene(audit.sceneIndex)}
                      className={`flex w-full flex-col gap-1.5 px-3.5 py-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#171C2B]'
                          : 'bg-transparent hover:bg-[#121622]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-indigo-300 tabular-nums">
                          Adegan {String(audit.sceneIndex + 1).padStart(2, '0')} · {dur.toFixed(1)}d
                        </span>
                        <StatusLabel
                          compact
                          status={
                            audit.allReady
                              ? 'ready'
                              : audit.readyCount > 0
                                ? 'warning'
                                : 'empty'
                          }
                          label={`${audit.readyCount}/4`}
                        />
                      </div>

                      <p
                        className={`truncate text-sm font-medium ${
                          isSelected ? 'text-white' : 'text-slate-200'
                        }`}
                      >
                        {scene.title || `Adegan ${audit.sceneIndex + 1}`}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                        <MiniCheckItem
                          status={audit.visual.status}
                          shortLabel={
                            audit.visual.shots.length > 0
                              ? `Visual ${audit.visual.label}`
                              : 'Visual'
                          }
                        />
                        <MiniCheckItem status={audit.narration.status} shortLabel="Narasi" />
                        <MiniCheckItem status={audit.voiceover.status} shortLabel="VO" />
                        <MiniCheckItem status={audit.subtitle.status} shortLabel="Sub" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* RIGHT DETAIL WORKSPACE: Selected Scene Only */}
          {selectedAudit && selectedScene ? (
            <section className="studio-scroll min-h-0 flex-1 overflow-y-auto bg-[#090B10]">
              <div className="mx-auto max-w-5xl px-4 py-5 sm:px-8 sm:py-6">
                {/* Scene Identity & Navigation Bar */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#242938] pb-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                        Adegan {String(selectedAudit.sceneIndex + 1).padStart(2, '0')} dari{' '}
                        {project.scenes.length}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Durasi{' '}
                        {getEffectiveSceneDuration(
                          selectedScene,
                          project.audioSettings.autoFitSceneDuration
                        ).toFixed(1)}
                        d
                      </span>
                      <span aria-hidden="true">·</span>
                      <StatusLabel
                        compact
                        status={
                          selectedAudit.allReady
                            ? 'ready'
                            : selectedAudit.readyCount > 0
                              ? 'warning'
                              : 'empty'
                        }
                        label={`${selectedAudit.readyCount}/4 checklist terpenuhi`}
                      />
                    </div>
                    <input
                      type="text"
                      value={selectedScene.title}
                      aria-label={`Judul adegan ${selectedAudit.sceneIndex + 1}`}
                      onChange={(e) =>
                        onUpdateSceneById(selectedScene.id, { title: e.target.value })
                      }
                      className="mt-1.5 w-full rounded border border-transparent bg-transparent px-1 py-0.5 font-serif text-xl font-semibold text-slate-100 hover:border-[#242938] focus:border-[#6366F1] focus:bg-[#11141C] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={selectedAudit.sceneIndex <= 0}
                      onClick={() => onSelectScene(selectedAudit.sceneIndex - 1)}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-[#242938] bg-[#141824] px-2.5 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 disabled:opacity-35 whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Sebelumnya</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedAudit.sceneIndex >= project.scenes.length - 1}
                      onClick={() => onSelectScene(selectedAudit.sceneIndex + 1)}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-[#242938] bg-[#141824] px-2.5 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 disabled:opacity-35 whitespace-nowrap shrink-0"
                    >
                      <span>Berikutnya</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToWorkspace(selectedAudit.sceneIndex, 'studio', 'layers')
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#181C27] border border-[#242938] px-3 text-xs font-medium text-indigo-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                    >
                      <span>Buka di Studio</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* STEP 1: VISUAL & ARAHAN SHOT */}
                <div className="border-b border-[#242938] py-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-3">
                        <h2 className="text-sm font-semibold text-slate-100">
                          1. Aset Visual (Gambar / Video)
                        </h2>
                        <StatusLabel
                          status={selectedAudit.visual.status}
                          label={selectedAudit.visual.label}
                        />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {selectedAudit.visual.shots.length > 0
                          ? 'Unggah atau pilih visual untuk setiap shot di bawah sesuai arahan ilustrasi. Anda juga dapat seret file langsung ke baris shot.'
                          : selectedAudit.visual.detail}
                      </p>
                    </div>

                    {selectedAudit.visual.realLayerCount > 0 && (
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0">
                        <Layers className="h-3.5 w-3.5 text-slate-400" />
                        <span>+ Tambah Objek Overlay</span>
                        <input
                          type="file"
                          accept="image/*,video/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) {
                              void onUploadSceneVisual(selectedScene.id, f, {
                                appendAsLayer: true,
                              });
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>

                  {selectedAudit.visual.shots.length > 0 ? (
                    <div className="divide-y divide-[#242938] overflow-hidden rounded-lg border border-[#242938] bg-[#11141C]">
                      {selectedAudit.visual.shots.map((shotItem) => {
                        const layer = shotItem.layer;
                        const isPh = Boolean(layer && isShotPlaceholderSrc(layer.imageSrc));
                        const targetLayerId = layer?.id ?? shotItem.shot.placeholderLayerId;
                        const shotKey = `${selectedScene.id}:${shotItem.shot.id}`;
                        const isEditingBrief = editingShotKey === shotKey;
                        const isCopiedBrief = copiedShotKey === shotKey;
                        const visualDesc = (shotItem.shot.visualDescription || '').trim();
                        const metaParts = [
                          shotItem.shot.visualType,
                          shotItem.shot.cameraMovement,
                        ]
                          .filter(Boolean)
                          .map((v) => String(v).replace(/_/g, ' '));

                        return (
                          <div
                            key={shotItem.shot.id}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragTarget(`shot:${shotKey}`);
                            }}
                            onDragLeave={() => {
                              if (dragTarget === `shot:${shotKey}`) setDragTarget(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragTarget(null);
                              const f = e.dataTransfer.files?.[0];
                              if (
                                f &&
                                (f.type.startsWith('image/') ||
                                  f.type.startsWith('video/') ||
                                  /\.(png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|mov|m4v)$/i.test(
                                    f.name
                                  ))
                              ) {
                                void onUploadSceneVisual(selectedScene.id, f, {
                                  targetLayerId,
                                  shotId: shotItem.shot.id,
                                });
                              }
                            }}
                            className={`flex flex-col gap-4 p-4 transition-colors sm:flex-row sm:items-start ${
                              dragTarget === `shot:${shotKey}`
                                ? 'bg-[#6366F1]/10'
                                : 'bg-transparent'
                            }`}
                          >
                            {renderPreviewMedia(
                              layer?.imageSrc,
                              layer?.mediaType,
                              isPh,
                              `Shot ${shotItem.shot.label}`,
                              'h-24 w-full sm:h-24 sm:w-36'
                            )}

                            <div className="min-w-0 flex-1 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                  <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
                                    Shot {shotItem.shot.label}
                                  </span>
                                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                                    {shotItem.shot.startSec.toFixed(1)}–
                                    {shotItem.shot.endSec.toFixed(1)}d
                                  </span>
                                  {metaParts.length > 0 && (
                                    <>
                                      <span className="text-slate-600" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="text-xs text-slate-400">
                                        {metaParts.join(' · ')}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <StatusLabel
                                  status={shotItem.status}
                                  label={shotItem.detail}
                                />
                              </div>

                              {/* Instruction block — clean typographic surface, no nested pill clutter */}
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-indigo-300">
                                    Ilustrasi yang harus ditampilkan
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {visualDesc && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleCopyShotInstruction(shotKey, visualDesc)
                                        }
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-100"
                                      >
                                        {isCopiedBrief ? (
                                          <>
                                            <Check className="h-3 w-3 text-emerald-400" />
                                            <span className="text-emerald-300">Tersalin</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3 w-3" />
                                            <span>Salin</span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingShotKey(isEditingBrief ? null : shotKey)
                                      }
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-100"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      <span>{isEditingBrief ? 'Selesai' : 'Edit'}</span>
                                    </button>
                                  </div>
                                </div>

                                {isEditingBrief ? (
                                  <textarea
                                    rows={3}
                                    value={shotItem.shot.visualDescription || ''}
                                    onChange={(e) =>
                                      handleUpdateShotDescription(
                                        selectedScene,
                                        shotItem.shot.id,
                                        e.target.value
                                      )
                                    }
                                    placeholder="Jelaskan ilustrasi yang harus ditampilkan pada shot ini…"
                                    autoFocus
                                    className="w-full resize-none rounded-md border border-[#6366F1] bg-[#090B10] px-2.5 py-2 text-xs leading-relaxed text-slate-100 focus:outline-none"
                                  />
                                ) : (
                                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                                    {visualDesc || (
                                      <span className="text-slate-500">
                                        Belum ada instruksi ilustrasi. Klik Edit atau minta Asisten AI membuatkannya.
                                      </span>
                                    )}
                                  </p>
                                )}

                                {shotItem.shot.narration?.trim() && (
                                  <p className="text-xs italic text-slate-400">
                                    Narasi: &ldquo;{shotItem.shot.narration.trim()}&rdquo;
                                  </p>
                                )}
                              </div>

                              {/* Shot Action Row */}
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[#181C27] border border-[#2A3042] px-3 text-xs font-medium text-slate-100 hover:border-[#6366F1]/70 hover:bg-[#1F2535] whitespace-nowrap shrink-0">
                                  <Upload className="h-3.5 w-3.5 text-slate-300" />
                                  <span>
                                    {shotItem.status === 'ready' ? 'Ganti Media' : 'Unggah Media'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/*,video/*"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      if (f) {
                                        void onUploadSceneVisual(selectedScene.id, f, {
                                          targetLayerId,
                                          shotId: shotItem.shot.id,
                                        });
                                      }
                                    }}
                                  />
                                </label>

                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenAssetLibraryForScene(
                                      selectedScene.id,
                                      targetLayerId,
                                      shotItem.shot.id
                                    )
                                  }
                                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                                >
                                  <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
                                  <span>Pustaka</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onGenerateSceneVisual(
                                      selectedScene.id,
                                      'ai',
                                      targetLayerId,
                                      shotItem.shot.id
                                    )
                                  }
                                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#6366F1]/40 bg-[#6366F1]/15 px-3 text-xs font-medium text-indigo-200 hover:bg-[#6366F1]/25 disabled:opacity-40 whitespace-nowrap shrink-0"
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                  <span>Buat AI</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onGenerateSceneVisual(
                                      selectedScene.id,
                                      'free-stock',
                                      targetLayerId,
                                      shotItem.shot.id
                                    )
                                  }
                                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                                >
                                  <Film className="h-3.5 w-3.5 text-slate-400" />
                                  <span>Cari Foto</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* Scene WITHOUT shots: Single clean visual slot */
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragTarget(`vis:${selectedScene.id}`);
                      }}
                      onDragLeave={() => {
                        if (dragTarget === `vis:${selectedScene.id}`) setDragTarget(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragTarget(null);
                        const file = e.dataTransfer.files?.[0];
                        if (
                          file &&
                          (file.type.startsWith('image/') ||
                            file.type.startsWith('video/') ||
                            /\.(png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|mov|m4v)$/i.test(
                              file.name
                            ))
                        ) {
                          void onUploadSceneVisual(selectedScene.id, file);
                        }
                      }}
                      className={`flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-center ${
                        dragTarget === `vis:${selectedScene.id}`
                          ? 'border-[#6366F1] bg-[#6366F1]/10'
                          : 'border-[#242938] bg-[#11141C]'
                      }`}
                    >
                      {renderPreviewMedia(
                        selectedAudit.visual.primaryLayer?.imageSrc,
                        selectedAudit.visual.primaryLayer?.mediaType,
                        Boolean(
                          selectedAudit.visual.primaryLayer &&
                            isShotPlaceholderSrc(selectedAudit.visual.primaryLayer.imageSrc)
                        ),
                        selectedScene.title
                      )}
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <p className="text-xs text-slate-300">
                          Seret gambar atau video ke sini, atau pilih salah satu cara di bawah untuk mengisi visual adegan ini.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[#181C27] border border-[#2A3042] px-3 text-xs font-medium text-slate-100 hover:border-[#6366F1]/70 whitespace-nowrap shrink-0">
                            <Upload className="h-3.5 w-3.5 text-slate-300" />
                            <span>
                              {selectedAudit.visual.realLayerCount > 0
                                ? 'Ganti Media'
                                : 'Unggah Media'}
                            </span>
                            <input
                              type="file"
                              accept="image/*,video/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void onUploadSceneVisual(selectedScene.id, f);
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => onOpenAssetLibraryForScene(selectedScene.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                          >
                            <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
                            <span>Pustaka</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onGenerateSceneVisual(selectedScene.id, 'ai')}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#6366F1]/40 bg-[#6366F1]/15 px-3 text-xs font-medium text-indigo-200 hover:bg-[#6366F1]/25 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Buat AI</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void onGenerateSceneVisual(selectedScene.id, 'free-stock')
                            }
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <Film className="h-3.5 w-3.5 text-slate-400" />
                            <span>Cari Foto</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* STEP 2 & 3: NARASI + VOICEOVER */}
                <div className="grid grid-cols-1 gap-6 border-b border-[#242938] py-6 md:grid-cols-2">
                  {/* Narration */}
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <h2 className="text-sm font-semibold text-slate-100">2. Naskah Narasi</h2>
                        <StatusLabel
                          status={selectedAudit.narration.status}
                          label={selectedAudit.narration.label}
                        />
                      </div>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {selectedAudit.narration.estimatedSec > 0
                          ? `Estimasi ~${selectedAudit.narration.estimatedSec.toFixed(1)}d`
                          : 'Belum ada estimasi'}
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      value={selectedScene.narrationText}
                      onChange={(e) =>
                        onUpdateSceneById(selectedScene.id, { narrationText: e.target.value })
                      }
                      placeholder="Tulis naskah narasi adegan di sini…"
                      aria-label={`Narasi adegan ${selectedAudit.sceneIndex + 1}`}
                      className="studio-scroll w-full resize-y rounded-lg border border-[#242938] bg-[#11141C] px-3 py-2.5 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>

                  {/* Voiceover */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragTarget(`vo:${selectedScene.id}`);
                    }}
                    onDragLeave={() => {
                      if (dragTarget === `vo:${selectedScene.id}`) setDragTarget(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragTarget(null);
                      const file = e.dataTransfer.files?.[0];
                      if (
                        file &&
                        (file.type.startsWith('audio/') ||
                          /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name))
                      ) {
                        void onUploadSceneVo(selectedScene.id, file);
                      }
                    }}
                    className={`flex flex-col justify-between gap-3 rounded-lg border p-4 transition-colors ${
                      dragTarget === `vo:${selectedScene.id}`
                        ? 'border-[#6366F1] bg-[#6366F1]/10'
                        : 'border-[#242938] bg-[#11141C]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-3">
                          <h2 className="text-sm font-semibold text-slate-100">
                            3. Voiceover (Suara)
                          </h2>
                          <StatusLabel
                            status={selectedAudit.voiceover.status}
                            label={selectedAudit.voiceover.label}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          {selectedAudit.voiceover.detail}
                        </p>
                      </div>

                      {selectedScene.audio?.src && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              togglePlayAudio(selectedScene.id, selectedScene.audio.src!)
                            }
                            aria-label={
                              playingAudioSceneId === selectedScene.id ? 'Jeda VO' : 'Putar VO'
                            }
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-2.5 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white"
                          >
                            {playingAudioSceneId === selectedScene.id ? (
                              <>
                                <Pause className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Jeda</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5" />
                                <span>Putar</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                playingAudioSceneId === selectedScene.id &&
                                audioPreviewRef.current
                              ) {
                                audioPreviewRef.current.pause();
                                setPlayingAudioSceneId(null);
                              }
                              onUpdateSceneById(selectedScene.id, {
                                audio: {
                                  src: null,
                                  durationSec: 0,
                                  volume: selectedScene.audio?.volume ?? 1,
                                  sourceType: 'none',
                                },
                              });
                            }}
                            aria-label="Hapus audio VO"
                            title="Hapus audio adegan"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#242938] bg-[#181C27] text-slate-400 hover:border-red-500/50 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-slate-400">
                      Seret rekaman suara (.mp3, .wav, .m4a) ke kotak ini, atau buat suara otomatis dari teks narasi.
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[#2A3042] bg-[#181C27] px-3 text-xs font-medium text-slate-100 hover:border-[#6366F1]/60 whitespace-nowrap shrink-0">
                        <FileAudio className="h-3.5 w-3.5 text-slate-300" />
                        <span>
                          {selectedScene.audio?.src ? 'Ganti Audio VO' : 'Unggah Audio VO'}
                        </span>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void onUploadSceneVo(selectedScene.id, f);
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        disabled={isBusy || !selectedScene.narrationText?.trim()}
                        onClick={() => void onGenerateSceneTts(selectedScene.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#6366F1]/40 bg-[#6366F1]/15 px-3 text-xs font-medium text-indigo-200 hover:bg-[#6366F1]/25 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <Mic className="h-3.5 w-3.5" />
                        <span>Buat Suara TTS</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* STEP 4: SUBTITLE */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragTarget(`sub:${selectedScene.id}`);
                  }}
                  onDragLeave={() => {
                    if (dragTarget === `sub:${selectedScene.id}`) setDragTarget(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragTarget(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file && /\.(srt|vtt)$/i.test(file.name)) {
                      void onImportSubtitleFile(selectedScene.id, file);
                    }
                  }}
                  className={`mt-6 rounded-lg border p-4 transition-colors ${
                    dragTarget === `sub:${selectedScene.id}`
                      ? 'border-[#6366F1] bg-[#6366F1]/10'
                      : 'border-[#242938] bg-[#11141C]'
                  }`}
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-3">
                        <h2 className="text-sm font-semibold text-slate-100">4. Subtitle</h2>
                        <StatusLabel
                          status={selectedAudit.subtitle.status}
                          label={selectedAudit.subtitle.label}
                        />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {selectedAudit.subtitle.detail}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleSubtitle(selectedScene)}
                      className={`inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedScene.subtitle?.enabled
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {selectedScene.subtitle?.enabled ? 'Subtitle Aktif' : 'Subtitle Nonaktif'}
                    </button>
                  </div>

                  {editingSubtitleId === selectedScene.id ? (
                    <textarea
                      rows={3}
                      value={selectedScene.subtitle?.text || ''}
                      onChange={(e) =>
                        onUpdateSceneById(selectedScene.id, {
                          subtitle: {
                            ...selectedScene.subtitle,
                            enabled: true,
                            text: e.target.value,
                          },
                        })
                      }
                      onBlur={() => setEditingSubtitleId(null)}
                      autoFocus
                      placeholder="Tulis teks subtitle adegan…"
                      className="mb-3 w-full resize-none rounded-md border border-[#6366F1] bg-[#090B10] px-3 py-2 text-xs leading-relaxed text-slate-100 focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingSubtitleId(selectedScene.id)}
                      className="mb-3 block w-full rounded-md border border-[#242938] bg-[#090B10] px-3 py-2.5 text-left text-xs leading-relaxed text-slate-200 hover:border-[#6366F1]/50"
                    >
                      {selectedScene.subtitle?.cues?.length
                        ? selectedScene.subtitle.cues.map((c) => c.text).join(' ')
                        : selectedScene.subtitle?.text?.trim() || (
                            <span className="text-slate-500">
                              Klik untuk menulis atau mengedit teks subtitle adegan ini…
                            </span>
                          )}
                    </button>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0">
                      <FileText className="h-3.5 w-3.5 text-slate-400" />
                      <span>Unggah .SRT / .VTT</span>
                      <input
                        type="file"
                        accept=".srt,.vtt,text/vtt,application/x-subrip"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void onImportSubtitleFile(selectedScene.id, f);
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      disabled={!selectedScene.narrationText?.trim()}
                      onClick={() => handleCopyNarrationToSubtitle(selectedScene)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5 text-slate-400" />
                      <span>Salin dari Narasi</span>
                    </button>

                    {selectedScene.audio?.src && (
                      <button
                        type="button"
                        onClick={() => onSyncSceneSubtitle(selectedScene.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-slate-400" />
                        <span>Sinkronkan dengan Suara</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        onJumpToWorkspace(selectedAudit.sceneIndex, 'subtitle')
                      }
                      className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                    >
                      <span>Editor Cue Subtitle</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
