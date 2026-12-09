import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Copy,
  FileAudio,
  FileSearch,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Mic,
  Music,
  Newspaper,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiImageProviderId,
  ComicProject,
  ComicScene,
  FreeImageProviderId,
  NarrationStyleId,
  ProviderStatus,
} from '../../shared/comicTypes';
import { NARRATION_STYLES } from '../../shared/narrationStyles';
import { isVideoSrc } from '../../shared/layerMedia';
import { getEffectiveSceneDuration } from '../../shared/motionEngine';
import { isShotPlaceholderSrc } from '../../shared/storyBlueprint';
import {
  auditProjectPrep,
  type PrepStatus,
  type ScenePrepAudit,
} from '../../utils/prepChecklist';
import {
  buildCuesFromTextByWords,
  buildSentenceCuesFromText,
  getCueAttachedItems,
  inspectCueSyncStatus,
  mergeSubtitleCues,
  rebuildShotsFromCueGroups,
  rebuildSubtitleMarkers,
  resolveCueGroupsFromScene,
  splitSubtitleCueInHalf,
  type SubtitleCueItem,
} from '../../utils/subtitleWorkspaceHelpers';
import type {
  ProjectVisualResearchStore,
  VisualGapRecord,
  VisualResearchJob,
} from '../../shared/visualResearchTypes';
import {
  cancelVisualResearchJobOnServer,
  fetchProjectVisualResearch,
  pollVisualResearchJob,
  startVisualResearchJobOnServer,
} from '../../utils/visualResearchApi';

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
  busyPercent?: number | null;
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
    shotId?: string,
    cueOpts?: {
      cueId: string;
      cueStartSec: number;
      cueEndSec: number;
      audioOnly?: boolean;
    }
  ) => void;
  objectTemplates?: Array<{ id: string; name: string; objectCount: number }>;
  onUploadCueVisualObject?: (
    sceneId: string,
    file: File,
    cueId: string,
    cueStartSec: number,
    cueEndSec: number
  ) => Promise<void> | void;
  onUploadCueAudioObject?: (
    sceneId: string,
    file: File,
    cueId: string,
    cueStartSec: number
  ) => Promise<void> | void;
  onInsertObjectTemplateForCue?: (
    sceneId: string,
    templateId: string,
    cueId: string,
    cueStartSec: number,
    cueEndSec: number
  ) => void;
  onRemoveCueAttachment?: (
    sceneId: string,
    kind: 'layer' | 'audio' | 'group',
    itemId: string
  ) => void;
  onUploadSceneVo: (sceneId: string, file: File) => Promise<void> | void;
  onGenerateSceneTts: (sceneId: string) => Promise<void> | void;
  onSyncSceneSubtitle: (sceneId: string) => void;
  onImportSubtitleFile: (sceneId: string | 'project', file: File) => Promise<void> | void;
  onUploadBgm: (file: File) => Promise<string> | void;
  onBatchGenerateTts: () => Promise<void> | void;
  onBatchGenerateVisuals: (mode: 'auto' | 'ai' | 'free-stock') => Promise<void> | void;
  onAutoFixProject: () => void;
  onEnableAllSubtitles: () => void;
  onAddScene: () => void;
  providers?: ProviderStatus | null;
  onUpdateProject?: (patch: Partial<ComicProject>) => void;
  onOpenVisualSearchGen?: (opts: {
    sceneId: string;
    layerId?: string;
    shotId?: string;
    defaultTab?: 'search' | 'news' | 'generate' | 'evidence';
    initialQuery?: string;
    initialPrompt?: string;
    targetLabel?: string;
  }) => void;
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
  busyPercent,
  errorMessage,
  onClearError,
  onSelectScene,
  onJumpToWorkspace,
  onUpdateSceneById,
  onUploadSceneVisual,
  onGenerateSceneVisual,
  onOpenAssetLibraryForScene,
  objectTemplates = [],
  onUploadCueVisualObject,
  onUploadCueAudioObject,
  onInsertObjectTemplateForCue,
  onRemoveCueAttachment,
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
  providers,
  onUpdateProject,
  onOpenVisualSearchGen,
}: Props) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [showFullSubtitleTextEditor, setShowFullSubtitleTextEditor] = useState(false);
  const [expandedAttachCueId, setExpandedAttachCueId] = useState<string | null>(null);
  const [editingShotKey, setEditingShotKey] = useState<string | null>(null);
  const [copiedShotKey, setCopiedShotKey] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<string | null>(null);
  const [playingAudioSceneId, setPlayingAudioSceneId] = useState<string | null>(null);
  const [brokenMediaUrls, setBrokenMediaUrls] = useState<Record<string, boolean>>({});
  const [wordsPerCueSplit, setWordsPerCueSplit] = useState<number>(6);
  const [researchStore, setResearchStore] = useState<ProjectVisualResearchStore | null>(null);
  const [researchJob, setResearchJob] = useState<VisualResearchJob | null>(null);
  const [startingResearchJob, setStartingResearchJob] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [showGapReport, setShowGapReport] = useState(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const cueStopCheckRef = useRef<number | null>(null);

  const summary = useMemo(() => auditProjectPrep(project), [project]);

  const reloadResearchStore = async () => {
    try {
      const store = await fetchProjectVisualResearch(project.id);
      setResearchStore(store);
    } catch {
      // Abaikan jika proyek belum punya histori riset bukti
    }
  };

  useEffect(() => {
    let cancelled = false;
    void fetchProjectVisualResearch(project.id)
      .then((store) => {
        if (!cancelled) setResearchStore(store);
      })
      .catch(() => {
        if (!cancelled) setResearchStore(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, project.scenes.length]);

  useEffect(() => {
    if (!researchJob) return;
    if (researchJob.status !== 'queued' && researchJob.status !== 'running') return;
    const timer = window.setInterval(() => {
      void pollVisualResearchJob(researchJob.id)
        .then((nextJob) => {
          setResearchJob(nextJob);
          if (
            nextJob.status === 'completed' ||
            nextJob.status === 'cancelled' ||
            nextJob.status === 'failed'
          ) {
            void reloadResearchStore();
            if (nextJob.status === 'failed' && nextJob.error) {
              setResearchError(nextJob.error);
            }
          }
        })
        .catch(() => {
          // Abaikan kesalahan sementara saat polling
        });
    }, 1200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [researchJob?.id, researchJob?.status, project.id]);

  const evidenceSummaryByScene = useMemo(() => {
    const map = new Map<
      string,
      {
        hasRun: boolean;
        primaryCount: number;
        supportingCount: number;
        reviewCount: number;
        approvedCount: number;
        gap: VisualGapRecord | null;
      }
    >();
    if (!researchStore) return map;
    for (const sc of project.scenes) {
      const candidates = researchStore.candidatesByScene?.[sc.id] || [];
      const eventRec = researchStore.eventsByScene?.[sc.id];
      const gap = researchStore.gapsByScene?.[sc.id] || null;
      const approvals = (researchStore.approvals || []).filter(
        (a) => a.sceneId === sc.id && a.action !== 'rejected'
      );
      if (!eventRec && candidates.length === 0 && !gap && approvals.length === 0) {
        continue;
      }
      let primaryCount = 0;
      let supportingCount = 0;
      let reviewCount = 0;
      for (const c of candidates) {
        if (c.verification.verificationStatus === 'VERIFIED_PRIMARY') primaryCount += 1;
        else if (c.verification.verificationStatus === 'VERIFIED_SUPPORTING') supportingCount += 1;
        else if (c.verification.verificationStatus === 'UNVERIFIED_NEEDS_REVIEW') reviewCount += 1;
      }
      map.set(sc.id, {
        hasRun: true,
        primaryCount,
        supportingCount,
        reviewCount,
        approvedCount: approvals.length,
        gap,
      });
    }
    return map;
  }, [researchStore, project.scenes]);

  const projectGapList = useMemo(() => {
    if (!researchStore) return [];
    const list: Array<{ sceneIndex: number; gap: VisualGapRecord }> = [];
    project.scenes.forEach((sc, idx) => {
      const gap = researchStore.gapsByScene?.[sc.id];
      if (gap) list.push({ sceneIndex: idx, gap });
    });
    return list;
  }, [researchStore, project.scenes]);

  const researchJobActive =
    researchJob?.status === 'queued' || researchJob?.status === 'running';

  const handleStartProjectResearch = async () => {
    if (startingResearchJob || researchJobActive) return;
    setStartingResearchJob(true);
    setResearchError(null);
    try {
      const job = await startVisualResearchJobOnServer({
        projectId: project.id,
        project,
        autoVisionTopK: 3,
      });
      setResearchJob(job);
    } catch (err) {
      setResearchError(
        err instanceof Error ? err.message : 'Gagal memulai riset bukti proyek.'
      );
    } finally {
      setStartingResearchJob(false);
    }
  };

  const handleCancelProjectResearch = async () => {
    if (!researchJob) return;
    try {
      const updated = await cancelVisualResearchJobOnServer(researchJob.id);
      setResearchJob(updated);
      void reloadResearchStore();
    } catch (err) {
      setResearchError(
        err instanceof Error ? err.message : 'Gagal membatalkan riset bukti.'
      );
    }
  };

  const clearCueStopCheck = () => {
    if (cueStopCheckRef.current !== null) {
      window.clearInterval(cueStopCheckRef.current);
      cueStopCheckRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearCueStopCheck();
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current.src = '';
      }
    };
  }, []);

  const ensureAudioPreview = () => {
    if (!audioPreviewRef.current) {
      audioPreviewRef.current = new Audio();
      audioPreviewRef.current.onended = () => {
        clearCueStopCheck();
        setPlayingAudioSceneId(null);
      };
      audioPreviewRef.current.onerror = () => {
        clearCueStopCheck();
        setPlayingAudioSceneId(null);
      };
    }
    return audioPreviewRef.current;
  };

  const togglePlayAudio = (sceneId: string, src: string) => {
    clearCueStopCheck();
    const audio = ensureAudioPreview();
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

  const togglePlayCueSnippet = (cueKey: string, src: string, startSec: number, endSec: number) => {
    clearCueStopCheck();
    const audio = ensureAudioPreview();
    if (playingAudioSceneId === cueKey && !audio.paused) {
      audio.pause();
      setPlayingAudioSceneId(null);
      return;
    }
    audio.pause();
    const safeStart = Math.max(0, startSec);
    const safeEnd = Math.max(safeStart + 0.15, endSec);
    const beginAtStart = () => {
      try {
        audio.currentTime = Math.min(
          safeStart,
          Number.isFinite(audio.duration) && audio.duration > 0 ? Math.max(0, audio.duration - 0.1) : safeStart
        );
      } catch {
        // ignore seek before metadata
      }
      setPlayingAudioSceneId(cueKey);
      void audio.play().catch(() => {
        clearCueStopCheck();
        setPlayingAudioSceneId(null);
      });
      cueStopCheckRef.current = window.setInterval(() => {
        if (audio.paused || audio.currentTime >= safeEnd) {
          audio.pause();
          clearCueStopCheck();
          setPlayingAudioSceneId((cur) => (cur === cueKey ? null : cur));
        }
      }, 30);
    };

    if (audio.src !== new URL(src, window.location.href).href) {
      audio.src = src;
      audio.addEventListener('loadedmetadata', beginAtStart, { once: true });
      audio.load();
    } else if (audio.readyState >= 1) {
      beginAtStart();
    } else {
      audio.addEventListener('loadedmetadata', beginAtStart, { once: true });
    }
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

  const applyCuesUpdate = (
    scene: ComicScene,
    nextCues: SubtitleCueItem[],
    forceManual = true
  ) => {
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const cueMap = new Map(nextCues.map((c) => [c.id, c]));
    const nextMarkers = rebuildSubtitleMarkers(scene, nextCues, effectiveDur);
    const joinedText = nextCues
      .map((c) => c.text.trim())
      .filter(Boolean)
      .join(' ');

    const syncTiming = <T extends { cueId?: string | null; visibleFromSec?: number; visibleToSec?: number | null }>(
      item: T
    ): T => {
      if (!item.cueId) return item;
      const cue = cueMap.get(item.cueId);
      if (!cue) return item;
      return {
        ...item,
        visibleFromSec: Math.round(cue.start * 100) / 100,
        visibleToSec: Math.round(cue.end * 100) / 100,
      };
    };

    onUpdateSceneById(scene.id, {
      markers: nextMarkers,
      layers: (scene.layers || []).map(syncTiming),
      textOverlays: (scene.textOverlays || []).map(syncTiming),
      shapes: (scene.shapes || []).map(syncTiming),
      audioObjects: (scene.audioObjects || []).map((a) => {
        if (!a.cueId) return a;
        const cue = cueMap.get(a.cueId);
        return cue ? { ...a, startSec: Math.round(cue.start * 100) / 100 } : a;
      }),
      subtitle: {
        ...scene.subtitle,
        enabled: true,
        timelineMode: forceManual ? 'manual' : scene.subtitle.timelineMode,
        cues: nextCues,
        text: joinedText || scene.subtitle.text,
      },
    });
  };

  const handleSplitSubtitleSentences = (scene: ComicScene) => {
    const srcText = (scene.subtitle?.text || scene.narrationText || '').trim();
    if (!srcText) return;
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const nextCues = buildSentenceCuesFromText(
      srcText,
      effectiveDur,
      scene.audio?.wordTimings,
      scene.audio?.durationSec
    );
    if (nextCues.length > 0) {
      applyCuesUpdate(scene, nextCues, true);
    }
  };

  const handleSplitSubtitleByWords = (scene: ComicScene, maxWords: number) => {
    const srcText = (scene.subtitle?.text || scene.narrationText || '').trim();
    if (!srcText && !(scene.audio?.wordTimings?.length)) return;
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const nextCues = buildCuesFromTextByWords(
      srcText,
      effectiveDur,
      maxWords,
      scene.audio?.wordTimings,
      scene.audio?.durationSec
    );
    if (nextCues.length > 0) {
      applyCuesUpdate(scene, nextCues, true);
    }
  };

  const handleAddEmptyCue = (scene: ComicScene) => {
    const existing = scene.subtitle?.cues || [];
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const lastEnd = existing.length > 0 ? existing[existing.length - 1].end : 0;
    const start = Math.round(Math.min(Math.max(0, effectiveDur - 0.5), lastEnd) * 100) / 100;
    const end = Math.round(Math.min(effectiveDur, Math.max(start + 1.5, start + 0.5)) * 100) / 100;
    const nextCue: SubtitleCueItem = {
      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      start,
      end,
      text: '',
    };
    applyCuesUpdate(scene, [...existing, nextCue], true);
  };

  const handleBuildOneShotPerCue = (scene: ComicScene) => {
    const cues = scene.subtitle?.cues || [];
    if (cues.length === 0) return;
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const aspectRatio = project.aspectRatio === '16:9' ? '16:9' : '9:16';
    const patch = rebuildShotsFromCueGroups(
      scene,
      cues,
      cues.map((c) => [c.id]),
      aspectRatio,
      effectiveDur
    );
    onUpdateSceneById(scene.id, patch);
  };

  const handleMergeCueWithPrevShot = (scene: ComicScene, cueId: string) => {
    const cues = scene.subtitle?.cues || [];
    if (cues.length === 0) return;
    const groups = resolveCueGroupsFromScene(scene, cues).map((g) => [...g.cueIds]);
    const gIdx = groups.findIndex((ids) => ids.includes(cueId));
    if (gIdx <= 0) return;
    groups[gIdx - 1].push(cueId);
    groups[gIdx] = groups[gIdx].filter((id) => id !== cueId);
    const cleaned = groups.filter((g) => g.length > 0);
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const aspectRatio = project.aspectRatio === '16:9' ? '16:9' : '9:16';
    onUpdateSceneById(
      scene.id,
      rebuildShotsFromCueGroups(scene, cues, cleaned, aspectRatio, effectiveDur)
    );
  };

  const handleSplitCueIntoOwnShot = (scene: ComicScene, cueId: string) => {
    const cues = scene.subtitle?.cues || [];
    if (cues.length === 0) return;
    const groups = resolveCueGroupsFromScene(scene, cues).map((g) => [...g.cueIds]);
    const gIdx = groups.findIndex((ids) => ids.includes(cueId));
    if (gIdx < 0) return;
    const targetGroup = groups[gIdx];
    const pos = targetGroup.indexOf(cueId);
    if (pos <= 0 || targetGroup.length <= 1) return;
    const before = targetGroup.slice(0, pos);
    const after = targetGroup.slice(pos);
    const nextGroups = [
      ...groups.slice(0, gIdx),
      before,
      after,
      ...groups.slice(gIdx + 1),
    ];
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const aspectRatio = project.aspectRatio === '16:9' ? '16:9' : '9:16';
    onUpdateSceneById(
      scene.id,
      rebuildShotsFromCueGroups(scene, cues, nextGroups, aspectRatio, effectiveDur)
    );
  };

  const handleMergeShotAbsorbNextCue = (scene: ComicScene, shotIdx: number) => {
    const cues = scene.subtitle?.cues || [];
    if (cues.length === 0) return;
    const groups = resolveCueGroupsFromScene(scene, cues).map((g) => [...g.cueIds]);
    if (shotIdx < 0 || shotIdx >= groups.length - 1) return;
    const nextFirst = groups[shotIdx + 1].shift();
    if (!nextFirst) return;
    groups[shotIdx].push(nextFirst);
    const cleaned = groups.filter((g) => g.length > 0);
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const aspectRatio = project.aspectRatio === '16:9' ? '16:9' : '9:16';
    onUpdateSceneById(
      scene.id,
      rebuildShotsFromCueGroups(scene, cues, cleaned, aspectRatio, effectiveDur)
    );
  };

  const handleSplitShotToPerCueShots = (scene: ComicScene, shotIdx: number) => {
    const cues = scene.subtitle?.cues || [];
    if (cues.length === 0) return;
    const groups = resolveCueGroupsFromScene(scene, cues).map((g) => [...g.cueIds]);
    if (shotIdx < 0 || shotIdx >= groups.length || groups[shotIdx].length <= 1) return;
    const splitGroups = groups[shotIdx].map((id) => [id]);
    const nextGroups = [
      ...groups.slice(0, shotIdx),
      ...splitGroups,
      ...groups.slice(shotIdx + 1),
    ];
    const effectiveDur = getEffectiveSceneDuration(
      scene,
      project.audioSettings.autoFitSceneDuration
    );
    const aspectRatio = project.aspectRatio === '16:9' ? '16:9' : '9:16';
    onUpdateSceneById(
      scene.id,
      rebuildShotsFromCueGroups(scene, cues, nextGroups, aspectRatio, effectiveDur)
    );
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
              onClick={() => void onBatchGenerateVisuals('auto')}
              title="Otomatis isi foto nyata untuk shot arsip/dokumenter dan ilustrasi AI untuk shot ilustrasi/rekonstruksi"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#6366F1] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                Isi Visual Otomatis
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

            <button
              type="button"
              disabled={isBusy || startingResearchJob || researchJobActive || project.scenes.length === 0}
              onClick={() => void handleStartProjectResearch()}
              title="Jalankan riset bukti visual berbasis arsip & berita faktual untuk seluruh adegan proyek"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/35 px-3 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-900/45 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {startingResearchJob || researchJobActive ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-300" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              )}
              <span>
                {researchJobActive ? 'Riset Bukti Berjalan...' : 'Riset Bukti Proyek'}
              </span>
            </button>

            {projectGapList.length > 0 && (
              <button
                type="button"
                onClick={() => setShowGapReport((v) => !v)}
                title="Lihat daftar adegan yang belum memiliki foto dokumenter utama terverifikasi"
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showGapReport
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                    : 'border-amber-500/40 bg-amber-950/30 text-amber-300 hover:bg-amber-900/40'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Gap Bukti ({projectGapList.length})</span>
              </button>
            )}

            {onOpenVisualSearchGen && selectedScene && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onOpenVisualSearchGen({
                      sceneId: selectedScene.id,
                      defaultTab: 'evidence',
                      initialQuery: selectedScene.title,
                      initialPrompt: selectedScene.narrationText,
                      targetLabel: 'Riset Bukti Adegan',
                    })
                  }
                  title="Buka Visual Evidence Browser untuk memeriksa bukti sejarah/berita & lisensi foto"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-950/35 px-3 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-900/45 whitespace-nowrap shrink-0"
                >
                  <FileSearch className="h-3.5 w-3.5 text-indigo-300" />
                  <span>Riset Bukti</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenVisualSearchGen({
                      sceneId: selectedScene.id,
                      defaultTab: 'news',
                      initialQuery: selectedScene.title,
                      initialPrompt: selectedScene.narrationText,
                      targetLabel: 'Visual & Berita Adegan',
                    })
                  }
                  title="Cari berita terkini Indonesia & dunia beserta foto-fotonya"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                >
                  <Newspaper className="h-3.5 w-3.5 text-indigo-300" />
                  <span>Berita &amp; Foto</span>
                </button>
              </>
            )}
          </div>
        </div>

        {(busyMessage || errorMessage || researchJobActive || researchError || (showGapReport && projectGapList.length > 0)) && (
          <div className="mt-2.5 space-y-1.5">
            {researchJobActive && researchJob && (
              <div className="rounded-md border border-emerald-500/40 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-300" />
                    <span className="truncate">
                      Riset Bukti ({researchJob.completedScenes}/{researchJob.totalScenes} adegan):{' '}
                      {researchJob.currentSceneTitle || researchJob.message}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-[11px] text-emerald-300 tabular-nums">
                      {Math.round(researchJob.progress)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCancelProjectResearch()}
                      className="rounded border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 text-[11px] font-medium text-rose-200 hover:bg-rose-900/50"
                    >
                      Batalkan
                    </button>
                  </div>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-emerald-950/80">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, researchJob.progress))}%` }}
                  />
                </div>
              </div>
            )}
            {researchError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-md border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span>{researchError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setResearchError(null)}
                  className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-rose-200 hover:bg-rose-900/50"
                >
                  Tutup
                </button>
              </div>
            )}
            {showGapReport && projectGapList.length > 0 && (
              <div className="rounded-md border border-amber-500/35 bg-amber-950/20 p-3 text-xs text-amber-100">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    <span>Laporan Visual Gap — Adegan Tanpa Foto Utama Terverifikasi ({projectGapList.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowGapReport(false)}
                    className="text-[11px] text-amber-300 hover:text-white"
                  >
                    Tutup
                  </button>
                </div>
                <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                  {projectGapList.map(({ sceneIndex, gap }) => (
                    <div
                      key={gap.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/20 bg-[#0D1017] px-2.5 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-200">
                          Adegan {String(sceneIndex + 1).padStart(2, '0')}: {gap.sceneTitle}
                          <span className="ml-2 font-mono text-[10px] text-amber-300">
                            [{gap.gapType}]
                          </span>
                        </p>
                        <p className="truncate text-[11px] text-slate-400">{gap.reason}</p>
                      </div>
                      {onOpenVisualSearchGen && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectScene(sceneIndex);
                            onOpenVisualSearchGen({
                              sceneId: gap.sceneId,
                              defaultTab: 'evidence',
                              initialQuery: gap.recommendedQueries[0] || gap.sceneTitle,
                              targetLabel: `Riset Bukti · Adegan ${sceneIndex + 1}`,
                            });
                          }}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-indigo-500/40 bg-indigo-950/40 px-2.5 text-[11px] font-medium text-indigo-200 hover:bg-indigo-900/50"
                        >
                          <FileSearch className="h-3 w-3" />
                          <span>Periksa Bukti</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {busyMessage && (
              <div className="rounded-md border border-[#6366F1]/40 bg-[#6366F1]/10 px-3 py-2 text-xs text-indigo-200">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span className="truncate">{busyMessage}</span>
                  </div>
                  {typeof busyPercent === 'number' && (
                    <span className="shrink-0 font-mono text-[11px] text-indigo-300 tabular-nums">
                      {Math.round(busyPercent)}%
                    </span>
                  )}
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-950/80">
                  {typeof busyPercent === 'number' ? (
                    <div
                      className="h-full rounded-full bg-[#6366F1] transition-all duration-150"
                      style={{ width: `${Math.max(4, Math.min(100, busyPercent))}%` }}
                    />
                  ) : (
                    <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
                  )}
                </div>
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
                        {(() => {
                          const ev = evidenceSummaryByScene.get(scene.id);
                          if (!ev || !ev.hasRun) return null;
                          if (ev.primaryCount > 0 || ev.approvedCount > 0) {
                            return (
                              <MiniCheckItem
                                status="ready"
                                shortLabel={`Bukti (${ev.primaryCount > 0 ? `${ev.primaryCount}P` : `${ev.approvedCount}✓`})`}
                              />
                            );
                          }
                          if (ev.supportingCount > 0 || ev.reviewCount > 0) {
                            return (
                              <MiniCheckItem
                                status="warning"
                                shortLabel={`Pendukung (${ev.supportingCount + ev.reviewCount})`}
                              />
                            );
                          }
                          return <MiniCheckItem status="warning" shortLabel="Gap Bukti" />;
                        })()}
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

                    <div className="flex flex-wrap items-center gap-2">
                      {(selectedScene.subtitle?.cues?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => handleBuildOneShotPerCue(selectedScene)}
                          title="Buat atau sinkronkan daftar shot berdasarkan pecahan subtitle di langkah 4"
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#6366F1]/40 bg-[#6366F1]/15 px-3 text-xs font-medium text-indigo-200 hover:bg-[#6366F1]/25 whitespace-nowrap shrink-0"
                        >
                          <Scissors className="h-3.5 w-3.5" />
                          <span>
                            {selectedAudit.visual.shots.length > 0
                              ? `Reset 1 Shot / Pecahan (${selectedScene.subtitle.cues!.length})`
                              : `Buat Shot dari Pecahan Sub (${selectedScene.subtitle.cues!.length})`}
                          </span>
                        </button>
                      )}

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
                  </div>

                  {onUpdateProject && providers && (
                    <div className="mb-3 grid grid-cols-1 gap-2 rounded-lg border border-[#242938] bg-[#11141C] p-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">
                          Sumber Pencarian Foto Gratis
                        </label>
                        <select
                          value={project.freeImageProvider || 'auto'}
                          onChange={(e) =>
                            onUpdateProject({
                              freeImageProvider: e.target.value as FreeImageProviderId,
                            })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        >
                          {providers.freeImage.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                              {!p.configured && p.envVar ? ` (Perlu ${p.envVar})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">
                          Generator Gambar AI
                        </label>
                        <select
                          value={project.aiImageProvider}
                          onChange={(e) =>
                            onUpdateProject({
                              aiImageProvider: e.target.value as AiImageProviderId,
                            })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        >
                          {providers.aiImage.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                              {!p.configured && p.envVar ? ` (Perlu ${p.envVar})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {selectedAudit.visual.shots.length > 0 ? (
                    <div className="divide-y divide-[#242938] overflow-hidden rounded-lg border border-[#242938] bg-[#11141C]">
                      {(() => {
                        const cues = selectedScene.subtitle?.cues || [];
                        const cueIndexById = new Map(cues.map((c, ci) => [c.id, ci + 1]));
                        const resolvedGroups =
                          cues.length > 0 ? resolveCueGroupsFromScene(selectedScene, cues) : [];
                        return selectedAudit.visual.shots.map((shotItem, shotIdx) => {
                        const layer = shotItem.layer;
                        const isPh = Boolean(layer && isShotPlaceholderSrc(layer.imageSrc));
                        const targetLayerId = layer?.id ?? shotItem.shot.placeholderLayerId;
                        const shotKey = `${selectedScene.id}:${shotItem.shot.id}`;
                        const isEditingBrief = editingShotKey === shotKey;
                        const isCopiedBrief = copiedShotKey === shotKey;
                        const visualDesc = (shotItem.shot.visualDescription || '').trim();
                        const matchedGroup = resolvedGroups.find((g) => g.shot?.id === shotItem.shot.id);
                        const groupCueIds =
                          matchedGroup?.cueIds ??
                          (shotItem.shot.cueIds || []).filter((id) => cueIndexById.has(id));
                        const cueIndices = groupCueIds
                          .map((id) => cueIndexById.get(id))
                          .filter((n): n is number => typeof n === 'number');
                        const cueSpanLabel =
                          cueIndices.length > 1
                            ? `Pecahan #${cueIndices[0]}–#${cueIndices[cueIndices.length - 1]} (${cueIndices.length} sub)`
                            : cueIndices.length === 1
                              ? `Pecahan #${cueIndices[0]}`
                              : null;
                        const groupIdxInResolved = resolvedGroups.findIndex(
                          (g) => g.shot?.id === shotItem.shot.id
                        );
                        const canAbsorbNextCue =
                          groupIdxInResolved >= 0 && groupIdxInResolved < resolvedGroups.length - 1;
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
                                  {cueSpanLabel && (
                                    <span className="rounded bg-[#181C27] border border-[#242938] px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                                      {cueSpanLabel}
                                    </span>
                                  )}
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
                                <div className="flex flex-wrap items-center gap-2">
                                  {canAbsorbNextCue && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleMergeShotAbsorbNextCue(
                                          selectedScene,
                                          groupIdxInResolved >= 0 ? groupIdxInResolved : shotIdx
                                        )
                                      }
                                      title="Gabungkan pecahan subtitle berikutnya ke dalam shot ini"
                                      className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
                                    >
                                      <Plus className="h-3 w-3 text-indigo-300" />
                                      <span>Ambil Sub Berikutnya</span>
                                    </button>
                                  )}
                                  {cueIndices.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSplitShotToPerCueShots(
                                          selectedScene,
                                          groupIdxInResolved >= 0 ? groupIdxInResolved : shotIdx
                                        )
                                      }
                                      title="Pecah shot ini agar setiap pecahan subtitle menjadi shot tersendiri"
                                      className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-amber-200 hover:border-amber-500/60 whitespace-nowrap"
                                    >
                                      <Scissors className="h-3 w-3" />
                                      <span>Pisah ({cueIndices.length} Shot)</span>
                                    </button>
                                  )}
                                  <StatusLabel
                                    status={shotItem.status}
                                    label={shotItem.detail}
                                  />
                                </div>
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
                                  <span>Cari Foto Otomatis</span>
                                </button>

                                {onOpenVisualSearchGen && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenVisualSearchGen({
                                          sceneId: selectedScene.id,
                                          layerId: targetLayerId,
                                          shotId: shotItem.shot.id,
                                          defaultTab: 'evidence',
                                          initialQuery:
                                            shotItem.shot.searchKeywords ||
                                            shotItem.shot.visualDescription ||
                                            selectedScene.title,
                                          initialPrompt:
                                            shotItem.shot.visualDescription ||
                                            shotItem.shot.narration ||
                                            selectedScene.narrationText,
                                          targetLabel: `Riset Bukti · Shot ${shotItem.shot.label}`,
                                        })
                                      }
                                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-950/30 px-3 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 whitespace-nowrap shrink-0"
                                    >
                                      <FileSearch className="h-3.5 w-3.5" />
                                      <span>Riset Bukti</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenVisualSearchGen({
                                          sceneId: selectedScene.id,
                                          layerId: targetLayerId,
                                          shotId: shotItem.shot.id,
                                          defaultTab: 'search',
                                          initialQuery:
                                            shotItem.shot.searchKeywords ||
                                            shotItem.shot.visualDescription ||
                                            selectedScene.title,
                                          initialPrompt:
                                            shotItem.shot.visualDescription ||
                                            shotItem.shot.narration ||
                                            selectedScene.narrationText,
                                          targetLabel: `Shot ${shotItem.shot.label}`,
                                        })
                                      }
                                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-indigo-500/35 bg-indigo-950/30 px-3 text-xs font-medium text-indigo-200 hover:bg-indigo-900/40 whitespace-nowrap shrink-0"
                                    >
                                      <Search className="h-3.5 w-3.5" />
                                      <span>Jelajah / Pilih</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      });
                      })()}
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
                            <span>Cari Foto Otomatis</span>
                          </button>
                          {onOpenVisualSearchGen && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenVisualSearchGen({
                                    sceneId: selectedScene.id,
                                    defaultTab: 'evidence',
                                    initialQuery: selectedScene.title,
                                    initialPrompt: selectedScene.narrationText,
                                    targetLabel: 'Riset Bukti Adegan',
                                  })
                                }
                                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-950/30 px-3 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 whitespace-nowrap shrink-0"
                              >
                                <FileSearch className="h-3.5 w-3.5" />
                                <span>Riset Bukti</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenVisualSearchGen({
                                    sceneId: selectedScene.id,
                                    defaultTab: 'search',
                                    initialQuery: selectedScene.title,
                                    initialPrompt: selectedScene.narrationText,
                                    targetLabel: 'Visual Utama Adegan',
                                  })
                                }
                                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-indigo-500/35 bg-indigo-950/30 px-3 text-xs font-medium text-indigo-200 hover:bg-indigo-900/40 whitespace-nowrap shrink-0"
                              >
                                <Search className="h-3.5 w-3.5" />
                                <span>Jelajah / Pilih</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenVisualSearchGen({
                                    sceneId: selectedScene.id,
                                    defaultTab: 'news',
                                    initialQuery: selectedScene.title,
                                    initialPrompt: selectedScene.narrationText,
                                    targetLabel: 'Visual Utama Adegan',
                                  })
                                }
                                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#141824] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                              >
                                <Newspaper className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Berita &amp; Foto</span>
                              </button>
                            </>
                          )}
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

                    {onUpdateProject && (
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-slate-400 whitespace-nowrap">
                          Gaya Narasi / VO:
                        </label>
                        <select
                          value={project.ttsStyle || 'serius'}
                          onChange={(e) =>
                            onUpdateProject({ ttsStyle: e.target.value as NarrationStyleId })
                          }
                          className="min-w-0 flex-1 rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        >
                          {NARRATION_STYLES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label} ({st.badge})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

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

                {/* STEP 4: SUBTITLE & PECAHAN NARASI */}
                {(() => {
                  const cues = selectedScene.subtitle?.cues || [];
                  const isManualMode = selectedScene.subtitle?.timelineMode === 'manual';
                  const effectiveDur = getEffectiveSceneDuration(
                    selectedScene,
                    project.audioSettings.autoFitSceneDuration
                  );
                  const syncDiag = inspectCueSyncStatus(selectedScene, effectiveDur);
                  const cueGroups = resolveCueGroupsFromScene(selectedScene, cues);
                  const cueShotInfo = new Map<
                    string,
                    {
                      shotLabel: string;
                      groupIdx: number;
                      posInGroup: number;
                      groupLen: number;
                    }
                  >();
                  cueGroups.forEach((g, gIdx) => {
                    const shotLabel = g.shot?.label || String(gIdx + 1).padStart(2, '0');
                    g.cueIds.forEach((cid, pos) => {
                      cueShotInfo.set(cid, {
                        shotLabel,
                        groupIdx: gIdx,
                        posInGroup: pos,
                        groupLen: g.cueIds.length,
                      });
                    });
                  });
                  const voDuration =
                    selectedScene.audio?.durationSec && selectedScene.audio.durationSec > 0
                      ? Math.min(effectiveDur, selectedScene.audio.durationSec)
                      : 0;
                  const showFullTextarea = !isManualMode || cues.length === 0 || showFullSubtitleTextEditor;

                  return (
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
                      {/* A. Header & Mode Switch */}
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#242938] pb-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h2 className="text-sm font-semibold text-slate-100">
                              4. Subtitle &amp; Pecahan Narasi
                            </h2>
                            <StatusLabel
                              status={selectedAudit.subtitle.status}
                              label={selectedAudit.subtitle.label}
                            />
                          </div>
                          <p className="mt-1 text-xs text-slate-400">
                            Atur teks subtitle, selaraskan waktu dengan suara VO, lalu pecah &amp; tempelkan visual atau suara pada tiap bagian.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex rounded-md border border-[#242938] bg-[#090B10] p-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSceneById(selectedScene.id, {
                                  subtitle: {
                                    ...selectedScene.subtitle,
                                    timelineMode: 'auto',
                                  },
                                })
                              }
                              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                !isManualMode
                                  ? 'bg-[#6366F1] text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              Otomatis
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSceneById(selectedScene.id, {
                                  subtitle: {
                                    ...selectedScene.subtitle,
                                    timelineMode: 'manual',
                                  },
                                })
                              }
                              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                isManualMode
                                  ? 'bg-[#6366F1] text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              Per Pecahan
                            </button>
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
                            {selectedScene.subtitle?.enabled ? 'Tampil' : 'Nonaktif'}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onJumpToWorkspace(selectedAudit.sceneIndex, 'subtitle')
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#242938] bg-[#141824] px-2.5 text-xs font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap shrink-0"
                          >
                            <span>Gaya Subtitle</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* B. Status Sinkronisasi VO */}
                      {selectedScene.audio?.src && (
                        <div
                          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
                            syncDiag.state === 'drifted'
                              ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                              : syncDiag.state === 'synced'
                                ? 'border-emerald-700/40 bg-emerald-950/20 text-emerald-200'
                                : 'border-[#242938] bg-[#090B10] text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            {syncDiag.state === 'drifted' ? (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            ) : syncDiag.state === 'synced' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                            )}
                            <span>{syncDiag.label}</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => onSyncSceneSubtitle(selectedScene.id)}
                            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              syncDiag.state === 'drifted'
                                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                : 'border border-emerald-700/50 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/50'
                            }`}
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>
                              {syncDiag.state === 'synced'
                                ? 'Sinkronkan Ulang VO'
                                : 'Sinkronkan dengan Suara VO'}
                            </span>
                          </button>
                        </div>
                      )}

                      {/* C. Sumber Teks Utuh & Alat Pemecah */}
                      <div className="mt-3 rounded-md border border-[#242938] bg-[#090B10]/90 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                              Sumber Teks Subtitle
                            </span>
                            {isManualMode && cues.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setShowFullSubtitleTextEditor((prev) => !prev)
                                }
                                className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#141824] px-2 text-[11px] font-medium text-slate-300 hover:border-[#6366F1]/50 hover:text-white"
                              >
                                {showFullSubtitleTextEditor ? (
                                  <>
                                    <ChevronUp className="h-3 w-3" />
                                    <span>Tutup Teks Utuh</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3 w-3" />
                                    <span>Edit Teks Utuh</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!selectedScene.narrationText?.trim()}
                              onClick={() => {
                                handleCopyNarrationToSubtitle(selectedScene);
                                if (isManualMode && cues.length > 0) {
                                  setShowFullSubtitleTextEditor(true);
                                }
                              }}
                              className="inline-flex h-7 items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap"
                            >
                              <Copy className="h-3 w-3 text-slate-400" />
                              <span>Salin dari Narasi</span>
                            </button>

                            <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap">
                              <FileText className="h-3 w-3 text-slate-400" />
                              <span>Impor .SRT / .VTT</span>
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
                          </div>
                        </div>

                        {showFullTextarea && (
                          <textarea
                            rows={2}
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
                            placeholder="Tulis teks subtitle utuh untuk adegan ini, atau klik Salin dari Narasi…"
                            className="w-full resize-y rounded-md border border-[#242938] bg-[#11141C] px-3 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                          />
                        )}

                        {/* Bar Pemecahan Teks */}
                        <div className="flex flex-wrap items-center gap-2 border-t border-[#242938]/70 pt-2.5">
                          <span className="text-[11px] font-medium text-slate-400">
                            Pecah menjadi bagian:
                          </span>

                          <button
                            type="button"
                            disabled={
                              !selectedScene.subtitle?.text?.trim() &&
                              !selectedScene.narrationText?.trim()
                            }
                            onClick={() => handleSplitSubtitleSentences(selectedScene)}
                            className="inline-flex h-7 items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-indigo-200 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap"
                          >
                            <Scissors className="h-3 w-3 text-indigo-400" />
                            <span>Pecah Kalimat</span>
                          </button>

                          <div className="inline-flex h-7 items-center overflow-hidden rounded border border-[#242938] bg-[#181C27]">
                            <select
                              aria-label="Maksimal kata per pecahan"
                              value={wordsPerCueSplit}
                              onChange={(e) =>
                                setWordsPerCueSplit(Number(e.target.value) || 6)
                              }
                              className="h-full bg-transparent px-2 text-[11px] text-slate-200 focus:outline-none"
                            >
                              <option value={4} className="bg-[#11141C]">4 kata</option>
                              <option value={5} className="bg-[#11141C]">5 kata</option>
                              <option value={6} className="bg-[#11141C]">6 kata</option>
                              <option value={8} className="bg-[#11141C]">8 kata</option>
                              <option value={10} className="bg-[#11141C]">10 kata</option>
                            </select>
                            <button
                              type="button"
                              disabled={
                                !selectedScene.subtitle?.text?.trim() &&
                                !selectedScene.narrationText?.trim()
                              }
                              onClick={() =>
                                handleSplitSubtitleByWords(selectedScene, wordsPerCueSplit)
                              }
                              className="h-full border-l border-[#242938] px-2.5 text-[11px] font-medium text-slate-200 hover:bg-[#1E2433] hover:text-white disabled:opacity-40 whitespace-nowrap"
                            >
                              Pecah per Kata
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAddEmptyCue(selectedScene)}
                            className="ml-auto inline-flex h-7 items-center gap-1 rounded bg-[#6366F1] px-2.5 text-[11px] font-semibold text-white hover:bg-[#4F46E5] whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Tambah Baris</span>
                          </button>
                        </div>
                      </div>

                      {/* D. Peta Waktu Mini + Daftar Pecahan */}
                      {cues.length === 0 ? (
                        <div className="mt-4 rounded-md border border-dashed border-[#242938] bg-[#090B10]/80 p-4 text-center text-xs text-slate-400">
                          {isManualMode
                            ? 'Belum ada pecahan subtitle. Klik Pecah Kalimat, Pecah per Kata, atau Tambah Baris di atas.'
                            : 'Mode Otomatis aktif — subtitle tampil langsung mengikuti narasi adegan. Pindah ke Per Pecahan jika ingin mengatur waktu dan objek per bagian.'}
                        </div>
                      ) : (
                        <div className="mt-4 space-y-3">
                          {/* Peta Waktu Mini */}
                          <div className="rounded-md border border-[#242938] bg-[#090B10] p-2.5">
                            <div className="mb-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                              <span>
                                Peta Waktu ({cues.length} bagian · total {effectiveDur.toFixed(1)}d)
                              </span>
                              {voDuration > 0 && (
                                <span className="text-emerald-400">
                                  Suara VO: 0.0 – {voDuration.toFixed(1)}d
                                </span>
                              )}
                            </div>
                            <div className="relative h-7 w-full overflow-hidden rounded border border-[#242938] bg-[#11141C]">
                              {voDuration > 0 && (
                                <div
                                  className="pointer-events-none absolute inset-y-0 left-0 border-r border-emerald-500/40 bg-emerald-500/5"
                                  style={{
                                    width: `${Math.min(100, (voDuration / Math.max(0.2, effectiveDur)) * 100)}%`,
                                  }}
                                />
                              )}
                              {cues.map((cue, idx) => {
                                const leftPct = Math.max(
                                  0,
                                  Math.min(100, (cue.start / Math.max(0.2, effectiveDur)) * 100)
                                );
                                const widthPct = Math.max(
                                  2.5,
                                  Math.min(
                                    100 - leftPct,
                                    ((cue.end - cue.start) / Math.max(0.2, effectiveDur)) * 100
                                  )
                                );
                                const cuePlayKey = `cue-vo:${cue.id}`;
                                const isCuePlaying = playingAudioSceneId === cuePlayKey;
                                return (
                                  <button
                                    key={`tl-${cue.id}`}
                                    type="button"
                                    disabled={!selectedScene.audio?.src}
                                    onClick={() => {
                                      if (selectedScene.audio?.src) {
                                        togglePlayCueSnippet(
                                          cuePlayKey,
                                          selectedScene.audio.src,
                                          cue.start,
                                          cue.end
                                        );
                                      }
                                    }}
                                    title={`#${String(idx + 1).padStart(2, '0')} (${cue.start.toFixed(2)}–${cue.end.toFixed(2)}d): ${cue.text}`}
                                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                    className={`absolute top-1 bottom-1 flex items-center justify-center overflow-hidden rounded-sm border px-1 font-mono text-[10px] font-semibold transition-colors ${
                                      isCuePlaying
                                        ? 'border-indigo-300 bg-[#6366F1] text-white'
                                        : 'border-[#6366F1]/40 bg-[#6366F1]/20 text-indigo-200 hover:bg-[#6366F1]/35'
                                    } disabled:cursor-default`}
                                  >
                                    <span className="truncate">
                                      #{String(idx + 1).padStart(2, '0')}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Header Daftar Pecahan + Reset Shot */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-200">
                              Daftar Pecahan ({cues.length} bagian)
                            </span>
                            <button
                              type="button"
                              onClick={() => handleBuildOneShotPerCue(selectedScene)}
                              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#6366F1]/50 bg-[#6366F1]/15 px-2.5 text-[11px] font-semibold text-indigo-200 hover:bg-[#6366F1]/25 whitespace-nowrap"
                            >
                              <Film className="h-3.5 w-3.5" />
                              <span>
                                {(selectedScene.shots?.length ?? 0) > 0
                                  ? `Reset Shot (1 Pecahan = 1 Shot)`
                                  : `Buat Shot Otomatis (${cues.length} Shot)`}
                              </span>
                            </button>
                          </div>

                          {/* Kartu Pecahan */}
                          <div className="space-y-2.5">
                            {cues.map((cue, cueIdx) => {
                              const attached = getCueAttachedItems(selectedScene, cue);
                              const hasAttachments =
                                attached.layers.length > 0 ||
                                attached.audioObjects.length > 0 ||
                                attached.groups.length > 0;
                              const isAttachOpen = expandedAttachCueId === cue.id;
                              const shotInfo = cueShotInfo.get(cue.id);
                              const prevGroup =
                                shotInfo && shotInfo.groupIdx > 0
                                  ? cueGroups[shotInfo.groupIdx - 1]
                                  : null;
                              const prevShotLabel = prevGroup
                                ? prevGroup.shot?.label ||
                                  String(shotInfo!.groupIdx).padStart(2, '0')
                                : null;
                              const cueDropKey = `cue:${selectedScene.id}:${cue.id}`;
                              const cuePlayKey = `cue-vo:${cue.id}`;
                              const isCuePlaying = playingAudioSceneId === cuePlayKey;

                              return (
                                <div
                                  key={cue.id}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDragTarget(cueDropKey);
                                  }}
                                  onDragLeave={() => {
                                    if (dragTarget === cueDropKey) setDragTarget(null);
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDragTarget(null);
                                    const f = e.dataTransfer.files?.[0];
                                    if (!f) return;
                                    if (
                                      f.type.startsWith('audio/') ||
                                      /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(f.name)
                                    ) {
                                      void onUploadCueAudioObject?.(
                                        selectedScene.id,
                                        f,
                                        cue.id,
                                        cue.start
                                      );
                                    } else if (
                                      f.type.startsWith('image/') ||
                                      f.type.startsWith('video/') ||
                                      /\.(png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|mov|m4v)$/i.test(
                                        f.name
                                      )
                                    ) {
                                      void onUploadCueVisualObject?.(
                                        selectedScene.id,
                                        f,
                                        cue.id,
                                        cue.start,
                                        cue.end
                                      );
                                    }
                                  }}
                                  className={`space-y-2 rounded-lg border p-3 transition-colors ${
                                    dragTarget === cueDropKey || isCuePlaying
                                      ? 'border-[#6366F1] bg-[#6366F1]/10'
                                      : 'border-[#242938] bg-[#090B10]'
                                  }`}
                                >
                                  {/* Baris 1: Nomor + Play Snippet + Waktu + Shot + Aksi Teks */}
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="inline-flex h-6 items-center rounded border border-[#242938] bg-[#181C27] px-2 font-mono text-[11px] font-semibold text-indigo-300 tabular-nums">
                                        #{String(cueIdx + 1).padStart(2, '0')}
                                      </span>

                                      {selectedScene.audio?.src && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const audioSrc = selectedScene.audio?.src;
                                            if (!audioSrc) return;
                                            togglePlayCueSnippet(
                                              cuePlayKey,
                                              audioSrc,
                                              cue.start,
                                              cue.end
                                            );
                                          }}
                                          title={
                                            isCuePlaying
                                              ? 'Hentikan pratinjau VO bagian ini'
                                              : 'Putar suara VO pada rentang waktu ini'
                                          }
                                          className={`inline-flex h-6 w-6 items-center justify-center rounded border transition-colors ${
                                            isCuePlaying
                                              ? 'border-[#6366F1] bg-[#6366F1] text-white'
                                              : 'border-[#242938] bg-[#141824] text-emerald-300 hover:border-emerald-500/50 hover:text-emerald-200'
                                          }`}
                                        >
                                          {isCuePlaying ? (
                                            <Pause className="h-3 w-3" />
                                          ) : (
                                            <Play className="h-3 w-3" />
                                          )}
                                        </button>
                                      )}

                                      <div className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#141824] px-1.5 py-0.5">
                                        <input
                                          type="number"
                                          min={0}
                                          max={effectiveDur}
                                          step={0.05}
                                          aria-label={`Mulai pecahan ${cueIdx + 1}`}
                                          value={Number(cue.start.toFixed(2))}
                                          onChange={(e) => {
                                            const val = Math.max(
                                              0,
                                              Math.min(
                                                effectiveDur,
                                                parseFloat(e.target.value) || 0
                                              )
                                            );
                                            const next = cues.map((c) =>
                                              c.id === cue.id
                                                ? {
                                                    ...c,
                                                    start: val,
                                                    end: Math.max(val + 0.1, c.end),
                                                  }
                                                : c
                                            );
                                            applyCuesUpdate(selectedScene, next, true);
                                          }}
                                          className="h-5 w-14 bg-transparent font-mono text-[11px] tabular-nums text-slate-100 focus:outline-none"
                                        />
                                        <span className="text-[11px] text-slate-500">–</span>
                                        <input
                                          type="number"
                                          min={0}
                                          max={effectiveDur}
                                          step={0.05}
                                          aria-label={`Selesai pecahan ${cueIdx + 1}`}
                                          value={Number(cue.end.toFixed(2))}
                                          onChange={(e) => {
                                            const val = Math.max(
                                              cue.start + 0.1,
                                              Math.min(
                                                effectiveDur,
                                                parseFloat(e.target.value) || 0
                                              )
                                            );
                                            const next = cues.map((c) =>
                                              c.id === cue.id ? { ...c, end: val } : c
                                            );
                                            applyCuesUpdate(selectedScene, next, true);
                                          }}
                                          className="h-5 w-14 bg-transparent font-mono text-[11px] tabular-nums text-slate-100 focus:outline-none"
                                        />
                                      </div>

                                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                        {Math.max(0, cue.end - cue.start).toFixed(1)}d
                                      </span>

                                      {shotInfo && (
                                        <span className="inline-flex h-6 items-center gap-1 rounded border border-indigo-500/30 bg-indigo-950/40 px-2 font-mono text-[10px] font-medium text-indigo-200">
                                          <Film className="h-3 w-3 text-indigo-300" />
                                          <span>
                                            Shot {shotInfo.shotLabel}
                                            {shotInfo.groupLen > 1
                                              ? ` · ${shotInfo.posInGroup + 1}/${shotInfo.groupLen}`
                                              : ''}
                                          </span>
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {/* Aksi Pengelompokan Shot (dibedakan jelas dari aksi teks) */}
                                      {shotInfo &&
                                        shotInfo.posInGroup === 0 &&
                                        prevShotLabel && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleMergeCueWithPrevShot(
                                                selectedScene,
                                                cue.id
                                              )
                                            }
                                            title={`Masukkan pecahan ini ke Shot ${prevShotLabel}`}
                                            className="inline-flex h-6 items-center gap-1 rounded border border-indigo-500/30 bg-indigo-950/30 px-2 text-[10px] font-medium text-indigo-200 hover:border-indigo-400/60 hover:text-white whitespace-nowrap"
                                          >
                                            <span>Masuk Shot {prevShotLabel}</span>
                                          </button>
                                        )}
                                      {shotInfo &&
                                        shotInfo.posInGroup > 0 &&
                                        shotInfo.groupLen > 1 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleSplitCueIntoOwnShot(
                                                selectedScene,
                                                cue.id
                                              )
                                            }
                                            title="Jadikan pecahan ini awal Shot baru"
                                            className="inline-flex h-6 items-center gap-1 rounded border border-amber-500/40 bg-amber-950/30 px-2 text-[10px] font-medium text-amber-200 hover:bg-amber-900/40 whitespace-nowrap"
                                          >
                                            <span>Jadikan Shot Baru</span>
                                          </button>
                                        )}

                                      {shotInfo &&
                                        ((shotInfo.posInGroup === 0 && prevShotLabel) ||
                                          (shotInfo.posInGroup > 0 &&
                                            shotInfo.groupLen > 1)) && (
                                          <span className="text-slate-700">|</span>
                                        )}

                                      <button
                                        type="button"
                                        onClick={() => {
                                          const [first, second] = splitSubtitleCueInHalf(cue);
                                          const next = [
                                            ...cues.slice(0, cueIdx),
                                            first,
                                            second,
                                            ...cues.slice(cueIdx + 1),
                                          ];
                                          applyCuesUpdate(selectedScene, next, true);
                                        }}
                                        title="Belah teks & waktu bagian ini menjadi 2 baris"
                                        className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
                                      >
                                        <Scissors className="h-3 w-3" />
                                        <span>Belah 2</span>
                                      </button>

                                      {cueIdx < cues.length - 1 && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const merged = mergeSubtitleCues(
                                              cue,
                                              cues[cueIdx + 1]
                                            );
                                            const next = [
                                              ...cues.slice(0, cueIdx),
                                              merged,
                                              ...cues.slice(cueIdx + 2),
                                            ];
                                            applyCuesUpdate(selectedScene, next, true);
                                          }}
                                          title="Gabungkan teks & waktu dengan baris di bawahnya"
                                          className="inline-flex h-6 items-center rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
                                        >
                                          Gabung Bawah
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = cues.filter((c) => c.id !== cue.id);
                                          applyCuesUpdate(selectedScene, next, true);
                                        }}
                                        title="Hapus bagian ini"
                                        aria-label={`Hapus pecahan ${cueIdx + 1}`}
                                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-red-500/50 hover:text-red-400"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>

                                  {/* Baris 2: Teks Subtitle */}
                                  <textarea
                                    rows={2}
                                    value={cue.text}
                                    onChange={(e) => {
                                      const next = cues.map((c) =>
                                        c.id === cue.id ? { ...c, text: e.target.value } : c
                                      );
                                      applyCuesUpdate(selectedScene, next, true);
                                    }}
                                    placeholder="Tulis teks subtitle pada rentang waktu ini…"
                                    className="w-full resize-none rounded border border-[#242938] bg-[#11141C] px-2.5 py-1.5 text-xs leading-snug text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                                  />

                                  {/* Baris 3: Objek Terpasang (jika ada) + Toggle Sisipkan */}
                                  {hasAttachments && (
                                    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-[#242938]/80 bg-[#11141C]/80 p-2">
                                      {attached.layers.map((layerObj) => (
                                        <div
                                          key={layerObj.id}
                                          className="inline-flex items-center gap-1.5 rounded border border-[#2A3042] bg-[#181C27] px-2 py-1 text-[11px] text-slate-200"
                                        >
                                          {layerObj.mediaType === 'video' ||
                                          isVideoSrc(layerObj.imageSrc) ? (
                                            <Film className="h-3 w-3 shrink-0 text-indigo-300" />
                                          ) : (
                                            <img
                                              src={layerObj.imageSrc}
                                              alt={layerObj.name}
                                              className="h-4 w-4 rounded-sm object-cover"
                                            />
                                          )}
                                          <span className="max-w-[130px] truncate font-medium">
                                            {layerObj.name}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onRemoveCueAttachment?.(
                                                selectedScene.id,
                                                'layer',
                                                layerObj.id
                                              )
                                            }
                                            title="Hapus objek dari bagian ini"
                                            className="ml-0.5 text-slate-400 hover:text-red-400"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </div>
                                      ))}

                                      {attached.audioObjects.map((audioObj) => {
                                        const playKey = `cue-aud:${audioObj.id}`;
                                        const isAudPlaying = playingAudioSceneId === playKey;
                                        return (
                                          <div
                                            key={audioObj.id}
                                            className="inline-flex items-center gap-1.5 rounded border border-emerald-700/40 bg-emerald-950/30 px-2 py-1 text-[11px] text-emerald-200"
                                          >
                                            <button
                                              type="button"
                                              onClick={() =>
                                                togglePlayAudio(playKey, audioObj.src)
                                              }
                                              title={isAudPlaying ? 'Jeda suara' : 'Putar suara'}
                                              className="text-emerald-300 hover:text-white"
                                            >
                                              {isAudPlaying ? (
                                                <Pause className="h-3 w-3" />
                                              ) : (
                                                <Play className="h-3 w-3" />
                                              )}
                                            </button>
                                            <span className="max-w-[130px] truncate font-medium">
                                              {audioObj.name}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                onRemoveCueAttachment?.(
                                                  selectedScene.id,
                                                  'audio',
                                                  audioObj.id
                                                )
                                              }
                                              title="Hapus suara dari bagian ini"
                                              className="ml-0.5 text-emerald-300/70 hover:text-red-400"
                                            >
                                              <X className="h-3 w-3" />
                                            </button>
                                          </div>
                                        );
                                      })}

                                      {attached.groups.map(({ group, memberCount }) => (
                                        <div
                                          key={group.id}
                                          className="inline-flex items-center gap-1.5 rounded border border-amber-600/40 bg-amber-950/30 px-2 py-1 text-[11px] text-amber-200"
                                        >
                                          <Layers className="h-3 w-3 shrink-0 text-amber-300" />
                                          <span className="max-w-[150px] truncate font-medium">
                                            Grup: {group.name} ({memberCount})
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onRemoveCueAttachment?.(
                                                selectedScene.id,
                                                'group',
                                                group.id
                                              )
                                            }
                                            title="Hapus template grup dari adegan"
                                            className="ml-0.5 text-amber-300/70 hover:text-red-400"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedAttachCueId((cur) =>
                                          cur === cue.id ? null : cue.id
                                        )
                                      }
                                      className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#141824] px-2 text-[11px] font-medium text-slate-300 hover:border-[#6366F1]/50 hover:text-white"
                                    >
                                      {isAttachOpen ? (
                                        <ChevronUp className="h-3 w-3" />
                                      ) : (
                                        <Plus className="h-3 w-3 text-indigo-300" />
                                      )}
                                      <span>Sisipkan Visual / Suara / Template</span>
                                    </button>
                                    <span className="text-[10px] text-slate-500">
                                      atau seret file ke kartu ini
                                    </span>
                                  </div>

                                  {isAttachOpen && (
                                    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-[#242938] bg-[#11141C] p-2">
                                      <div className="inline-flex h-7 items-center overflow-hidden rounded border border-[#242938] bg-[#141824]">
                                        <label className="inline-flex h-full cursor-pointer items-center gap-1 px-2 text-[11px] font-medium text-slate-200 hover:bg-[#1E2433] whitespace-nowrap">
                                          <ImageIcon className="h-3 w-3 text-indigo-300" />
                                          <span>Gambar / Video</span>
                                          <input
                                            type="file"
                                            accept="image/*,video/*"
                                            className="hidden"
                                            onChange={(e) => {
                                              const f = e.target.files?.[0];
                                              e.target.value = '';
                                              if (f) {
                                                void onUploadCueVisualObject?.(
                                                  selectedScene.id,
                                                  f,
                                                  cue.id,
                                                  cue.start,
                                                  cue.end
                                                );
                                              }
                                            }}
                                          />
                                        </label>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onOpenAssetLibraryForScene(
                                              selectedScene.id,
                                              undefined,
                                              undefined,
                                              {
                                                cueId: cue.id,
                                                cueStartSec: cue.start,
                                                cueEndSec: cue.end,
                                                audioOnly: false,
                                              }
                                            )
                                          }
                                          title="Pilih gambar atau video dari Pustaka Aset"
                                          className="inline-flex h-full items-center border-l border-[#242938] px-2 text-[10px] text-slate-400 hover:bg-[#1E2433] hover:text-indigo-300"
                                        >
                                          <FolderOpen className="h-3 w-3" />
                                        </button>
                                      </div>

                                      <div className="inline-flex h-7 items-center overflow-hidden rounded border border-[#242938] bg-[#141824]">
                                        <label className="inline-flex h-full cursor-pointer items-center gap-1 px-2 text-[11px] font-medium text-slate-200 hover:bg-[#1E2433] whitespace-nowrap">
                                          <Volume2 className="h-3 w-3 text-emerald-300" />
                                          <span>Suara / SFX</span>
                                          <input
                                            type="file"
                                            accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac"
                                            className="hidden"
                                            onChange={(e) => {
                                              const f = e.target.files?.[0];
                                              e.target.value = '';
                                              if (f) {
                                                void onUploadCueAudioObject?.(
                                                  selectedScene.id,
                                                  f,
                                                  cue.id,
                                                  cue.start
                                                );
                                              }
                                            }}
                                          />
                                        </label>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onOpenAssetLibraryForScene(
                                              selectedScene.id,
                                              undefined,
                                              undefined,
                                              {
                                                cueId: cue.id,
                                                cueStartSec: cue.start,
                                                cueEndSec: cue.end,
                                                audioOnly: true,
                                              }
                                            )
                                          }
                                          title="Pilih suara / SFX dari Pustaka Aset"
                                          className="inline-flex h-full items-center border-l border-[#242938] px-2 text-[10px] text-slate-400 hover:bg-[#1E2433] hover:text-emerald-300"
                                        >
                                          <FolderOpen className="h-3 w-3" />
                                        </button>
                                      </div>

                                      {objectTemplates.length > 0 && (
                                        <div className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#141824] px-2">
                                          <LayoutTemplate className="h-3 w-3 shrink-0 text-amber-300" />
                                          <select
                                            aria-label={`Sisipkan template grup untuk pecahan ${cueIdx + 1}`}
                                            value=""
                                            onChange={(e) => {
                                              const tplId = e.target.value;
                                              if (!tplId) return;
                                              onInsertObjectTemplateForCue?.(
                                                selectedScene.id,
                                                tplId,
                                                cue.id,
                                                cue.start,
                                                cue.end
                                              );
                                            }}
                                            className="h-full max-w-[175px] bg-transparent text-[11px] font-medium text-slate-200 focus:outline-none"
                                          >
                                            <option value="" className="bg-[#11141C]">
                                              Template Grup…
                                            </option>
                                            {objectTemplates.map((tpl) => (
                                              <option
                                                key={tpl.id}
                                                value={tpl.id}
                                                className="bg-[#11141C]"
                                              >
                                                {tpl.name} ({tpl.objectCount})
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
