/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Diamond,
  Film,
  Flag,
  FolderOpen,
  Frame,
  Grid3X3,
  Hand,
  HelpCircle,
  Loader2,
  Magnet,
  Maximize,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Newspaper,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  Bot,
  MessageCircle,
  Redo2,
  Repeat,
  Repeat1,
  RotateCcw,
  Save,
  Shapes,
  Type,
  Undo2,
  Upload,
  Download,
  FileText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AiImageProviderId,
  AspectRatioMode,
  CameraKeyframe,
  CameraRig,
  ComicProject,
  ComicScene,
  FreeImageProviderId,
  KeyframeEasing,
  LayerKeyframe,
  NarrationStyleId,
  NewsKronikMode,
  NewsStoryboardSource,
  ObjectTransitionConfig,
  ProviderStatus,
  SceneAudioObject,
  SceneGroup,
  SceneLayer,
  SceneMarker,
  SceneShapeKind,
  SceneShapeOverlay,
  SceneShapePurpose,
  SceneTextOverlay,
  SubtitleConfig,
  TitleConfig,
  TtsProviderId,
  VisualSourceMode,
  VisualStoryContext,
} from './shared/comicTypes';
import { resolveObjectFirstVisibleTimeSec } from './shared/objectTimeline';
import {
  createShapeOverlayFromPreset,
  isAnimatedPresentationShape,
} from './shared/presentationShapes';
import { isVideoSrc } from './shared/layerMedia';
import { normalizeOptionalObjectShadow } from './shared/objectShadow';
import { MASTER_AI_PROMPT } from './shared/masterPrompt';
import {
  interpretQuickPromptDirectives,
  resolveEffectiveVoice,
} from './shared/quickPromptDirectives';
import { buildVisualStoryContext } from './shared/visualPromptContext';
import {
  blueprintToProject,
  buildAnchoredEntranceKeyframes,
  buildCameraKeyframesFromShots,
  chunkWords,
  isRealPhotoVisualType,
  isShotPlaceholderSrc,
  isStoryBlueprint,
  normalizeAnchoredKeyframes,
  normalizeAtmosphere,
  normalizeSceneTransitionMode,
  objectTransitionForShot,
  pickDefaultShotMotionPreset,
  prefersRealPhotoForVisual,
  sanitizeLayerGeometry,
  sanitizeShapeGeometry,
  sanitizeTextOverlayGeometry,
  shotPlaceholderLayer,
  BLUEPRINT_MARKER_COLORS,
} from './shared/storyBlueprint';
import {
  buildSyncedBorderShapeForLayer,
  resolveSceneLayoutCollisions,
  type FrameBorderSpec,
  type PairingHint,
} from './shared/sceneLayoutSolver';
import { applyAiShotAndInsertPlanToScene } from './shared/quickShotPlanner';
import { extractSubtitleStyleProps, syncSubtitleStyleAcrossScenes } from './shared/subtitleSync';
import { plainNarrationToProject, syncSceneFromWordTimings } from './shared/narrationHelpers';
import { deriveNarrationSearchKeywords } from './shared/narrationKeywords';
import {
  createBlankProject,
  createBlankScene,
  createDefaultLayer,
  createDefaultTitleCard,
  createDefaultTextOverlay,
  createLeningradSeedProject,
} from './shared/defaultProject';
import {
  evaluateCameraAtTime,
  evaluateKeyframesAtTime,
  evaluateLayerAtTime,
  getEffectiveSceneDuration,
} from './shared/motionEngine';
import { BOOK_PAGE_TURN_PRESET, resolveSceneTransition } from './shared/sceneTransitions';
import { normalizeObjectBorderStyle, resolveObjectBorder } from './shared/objectBorder';
import { layoutTitleCard } from './shared/titleLayout';
import {
  getSubtitleDisplayDurationSec,
  layoutSubtitle,
  resolveVoiceoverStartSec,
} from './shared/subtitleLayout';
import { measureTextBrowser } from './utils/canvasTextMeasure';
import {
  computeLayerHalfSizePct,
  computeObjectAlignPatches,
  formatStageZoomLabel,
  STAGE_ZOOM_PRESETS,
  stepStageZoom,
  type AlignBoxItem,
  type AlignMode,
  type AlignScope,
  type StageZoomValue,
} from './shared/canvasSnapAndAlign';
import { buildSrt, buildVtt, parseSubtitleFile, srtFileName, vttFileName } from './utils/subtitleExport';
import { buildProjectTimeline, gaplessAudio } from './utils/gaplessAudioScheduler';
import {
  cancelRenderJob,
  createProjectOnServer,
  deleteProjectOnServer,
  downloadFreeImageOnServer,
  fetchAllProjects,
  fetchProviderCatalog,
  generateAutoBgmOnServer,
  generateComicImageOnServer,
  generateQuickScriptOnServer,
  searchFreeImageOnServer,
  generateStoryboardOnServer,
  generateTtsOnServer,
  generateBatchTtsOnServer,
  applyTtsCacheEntryToSceneOnServer,
  applySavedNarrationBatchOnServer,
  type BatchTtsSegmentResult,
  type TtsCacheEntryInfo,
  planShotsFromCuesOnServer,
  pollRenderJob,
  saveProjectOnServer,
  startRenderOnServer,
  uploadProjectMedia,
  sendStudioAssistantMessage,
  type AssistantAction,
} from './utils/studioApi';
import { SceneRail } from './components/studio/SceneRail';
import { StageViewport } from './components/studio/StageViewport';
import { TimelinePanel } from './components/studio/TimelinePanel';
import { InspectorPanel } from './components/studio/InspectorPanel';
import { AiChatBox } from './components/studio/AiChatBox';
import { ProjectModal } from './components/studio/ProjectModal';
import { AssetLibraryModal } from './components/studio/AssetLibraryModal';
import { ShortcutHelpModal } from './components/studio/ShortcutHelpModal';
import { RenderModal } from './components/studio/RenderModal';
import { ReviewExportPane } from './components/studio/ReviewExportPane';
import { SubtitleWorkspacePane } from './components/studio/SubtitleWorkspacePane';
import { PrepWorkspacePane } from './components/studio/PrepWorkspacePane';
import { VisualSearchGenModal } from './components/studio/VisualSearchGenModal';
import {
  ManualAudioSplitModal,
  type ManualAudioSplitResult,
} from './components/studio/ManualAudioSplitModal';
import {
  QuickCreatePane,
  type QuickCreateConfig,
  type QuickPipelineStageId,
  type QuickPipelineStageState,
  type QuickPreviewStats,
} from './components/studio/QuickCreatePane';
import { applyVisualToScene } from './utils/prepChecklist';
import {
  buildCuesFromTextByWords,
  buildSentenceCuesFromText,
  rebuildShotsFromCueGroups,
  rebuildSubtitleMarkers,
  type SubtitleCueItem,
} from './utils/subtitleWorkspaceHelpers';

const PANEL_STORAGE_KEY = 'kronik-studio:panels';
const PANE_WIDTHS_STORAGE_KEY = 'kronik-studio:pane-widths';
const MARKER_COLORS = ['#F59E0B', '#38BDF8', '#34D399', '#FB7185', '#A78BFA'];
const LAYOUT_STORAGE_KEY = 'kronik-studio:layout';
const WORKSPACE_STORAGE_KEY = 'kronik-studio:workspace';

const DEFAULT_LEFT_PANE_WIDTH = 288;
const MIN_LEFT_PANE_WIDTH = 220;
const MAX_LEFT_PANE_WIDTH = 440;
const DEFAULT_RIGHT_PANE_WIDTH = 356;
const MIN_RIGHT_PANE_WIDTH = 270;
const MAX_RIGHT_PANE_WIDTH = 520;

type StudioLayoutMode = 'default' | 'canvas-left' | 'subtitle';
type WorkspacePresetId =
  | 'simple'
  | 'prep'
  | 'assembly'
  | 'studio'
  | 'animation'
  | 'subtitle'
  | 'audio'
  | 'export';
type StageZoomOption = StageZoomValue;

function createInitialQuickStages(): QuickPipelineStageState[] {
  return [
    {
      id: 'narration',
      order: '01',
      title: 'Naskah & Cerita',
      subtitle: 'Menulis cerita & narasi per adegan sebelum rekaman suara.',
      status: 'pending',
      percent: 0,
      detail: '',
      elapsedSec: 0,
    },
    {
      id: 'voiceover',
      order: '02',
      title: 'Voiceover (TTS)',
      subtitle: 'Membuat audio narasi terlebih dahulu agar durasi & waktu kata asli diketahui.',
      status: 'pending',
      percent: 0,
      detail: '',
      elapsedSec: 0,
    },
    {
      id: 'subtitle',
      order: '03',
      title: 'Pecah Subtitle',
      subtitle: 'Memecah narasi menjadi subtitle yang terkunci presisi ke audio voiceover.',
      status: 'pending',
      percent: 0,
      detail: '',
      elapsedSec: 0,
    },
    {
      id: 'shots',
      order: '04',
      title: 'Shot & Sisipan Kontekstual AI',
      subtitle: 'AI menentukan pergantian shot & sisipan objek mengikuti konteks kata pada subtitle.',
      status: 'pending',
      percent: 0,
      detail: '',
      elapsedSec: 0,
    },
    {
      id: 'animation',
      order: '05',
      title: 'Visual & Animasi',
      subtitle: 'Mengisi foto nyata, ilustrasi AI, & keyframe sesuai timing subtitle yang pasti.',
      status: 'pending',
      percent: 0,
      detail: '',
      elapsedSec: 0,
    },
    {
      id: 'audio',
      order: '06',
      title: 'Musik Latar & Mixing',
      subtitle: 'Memasang musik latar otomatis dengan ducking suara narasi.',
      status: 'pending',
      percent: 0,
      detail: '',
      elapsedSec: 0,
    },
  ];
}

const QUICK_STAGE_WEIGHTS: Record<QuickPipelineStageId, number> = {
  narration: 14,
  voiceover: 22,
  subtitle: 13,
  shots: 18,
  animation: 25,
  audio: 8,
};

/** Baca pilihan layout aplikasi terakhir dari localStorage. */
function readLayoutMode(): StudioLayoutMode {
  try {
    const v = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (v === 'canvas-left') return v;
    return 'default';
  } catch {
    return 'default';
  }
}

function readInitialWorkspace(initialLayout: StudioLayoutMode): WorkspacePresetId {
  try {
    const v = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (
      v === 'simple' ||
      v === 'prep' ||
      v === 'assembly' ||
      v === 'studio' ||
      v === 'animation' ||
      v === 'subtitle' ||
      v === 'audio' ||
      v === 'export'
    ) {
      return v;
    }
  } catch {
    /* ignore */
  }
  return initialLayout === 'subtitle' ? 'subtitle' : 'studio';
}

/** Baca status collapse panel terakhir dari localStorage. */
function readPanelState(): { left: boolean; right: boolean } {
  try {
    const raw = window.localStorage.getItem(PANEL_STORAGE_KEY);
    if (!raw) return { left: false, right: false };
    const parsed = JSON.parse(raw) as { left?: boolean; right?: boolean };
    return { left: parsed.left === true, right: parsed.right === true };
  } catch {
    return { left: false, right: false };
  }
}

function readPaneWidths(): { left: number; right: number } {
  try {
    const raw = window.localStorage.getItem(PANE_WIDTHS_STORAGE_KEY);
    if (!raw) return { left: DEFAULT_LEFT_PANE_WIDTH, right: DEFAULT_RIGHT_PANE_WIDTH };
    const parsed = JSON.parse(raw) as { left?: number; right?: number };
    const left =
      typeof parsed.left === 'number' && Number.isFinite(parsed.left)
        ? Math.max(MIN_LEFT_PANE_WIDTH, Math.min(MAX_LEFT_PANE_WIDTH, parsed.left))
        : DEFAULT_LEFT_PANE_WIDTH;
    const right =
      typeof parsed.right === 'number' && Number.isFinite(parsed.right)
        ? Math.max(MIN_RIGHT_PANE_WIDTH, Math.min(MAX_RIGHT_PANE_WIDTH, parsed.right))
        : DEFAULT_RIGHT_PANE_WIDTH;
    return { left, right };
  } catch {
    return { left: DEFAULT_LEFT_PANE_WIDTH, right: DEFAULT_RIGHT_PANE_WIDTH };
  }
}


function formatMonitorTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

const OBJECT_TEMPLATES_KEY = 'kronik:object-templates:v1';

type ObjectClipPayload = {
  objects: { kind: 'layer' | 'text' | 'shape'; data: any }[];
  groups: SceneGroup[];
  label: string;
};

type ObjectTemplate = {
  id: string;
  name: string;
  createdAt: number;
  payload: ObjectClipPayload;
};

function readObjectTemplates(): ObjectTemplate[] {
  try {
    const raw = localStorage.getItem(OBJECT_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ObjectTemplate[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [projects, setProjects] = useState<ComicProject[]>(() => [
    createLeningradSeedProject(),
  ]);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    'leningrad-1941-vavilov'
  );
  const [providers, setProviders] = useState<ProviderStatus | null>(null);

  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [multiSelection, setMultiSelection] = useState<
    { type: 'layer' | 'text' | 'shape'; id: string }[]
  >([]);
  const [clipboardPayload, setClipboardPayload] = useState<ObjectClipPayload | null>(null);
  const [objectTemplates, setObjectTemplates] = useState<ObjectTemplate[]>(readObjectTemplates);
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(null);
  const [selectedCameraKfId, setSelectedCameraKfId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'layers' | 'scene' | 'narration' | 'subtitle' | 'text' | 'audio' | 'shape' | 'group'
  >('scene');
  const [openAnimationNonce, setOpenAnimationNonce] = useState(0);
  const [focusPropertiesNonce, setFocusPropertiesNonce] = useState(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [autoKeyframe, setAutoKeyframe] = useState(() => {
    try {
      return localStorage.getItem('kronik:auto-keyframe:v1') !== 'false';
    } catch {
      return true;
    }
  });
  const autoKeyframeRef = useRef(autoKeyframe);
  useEffect(() => {
    autoKeyframeRef.current = autoKeyframe;
    try {
      localStorage.setItem('kronik:auto-keyframe:v1', String(autoKeyframe));
    } catch {
      /* ignore */
    }
  }, [autoKeyframe]);
  const [loopMode, setLoopMode] = useState<'off' | 'scene' | 'all'>('off');
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(1);
  playbackRateRef.current = playbackRate;
  const [globalTimeSec, setGlobalTimeSec] = useState(0);

  const [busyState, setBusyState] = useState<{
    message: string;
    percent?: number | null;
    current?: number;
    total?: number;
  } | null>(null);
  const busyMessage = busyState?.message ?? null;
  const busyPercent = busyState?.percent ?? null;
  const setBusyMessage = useCallback(
    (msg: string | null) => setBusyState(msg ? { message: msg } : null),
    []
  );
  const [initialLoadState, setInitialLoadState] = useState<{
    loading: boolean;
    percent: number;
    message: string;
  }>({
    loading: true,
    percent: 15,
    message: 'Menghubungkan ke server studio...',
  });
  const [importBusy, setImportBusy] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const batchCancelRef = useRef(false);
  const [quickRunning, setQuickRunning] = useState(false);
  const quickCancelRef = useRef(false);
  const quickRenderCancelRef = useRef(false);
  const quickRenderJobIdRef = useRef<string | null>(null);
  const [quickStages, setQuickStages] = useState<QuickPipelineStageState[]>(createInitialQuickStages);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickElapsedSec, setQuickElapsedSec] = useState(0);
  const [quickCreatedProjectId, setQuickCreatedProjectId] = useState<string | null>(null);
  const [quickCreatedProjectTitle, setQuickCreatedProjectTitle] = useState<string | null>(null);
  const [quickPreviewReady, setQuickPreviewReady] = useState(false);
  const [quickRepairingMissing, setQuickRepairingMissing] = useState(false);
  const [quickRenderRunning, setQuickRenderRunning] = useState(false);
  const [quickRenderProgress, setQuickRenderProgress] = useState(0);
  const [quickRenderMessage, setQuickRenderMessage] = useState<string | null>(null);
  const [quickRenderEtaSec, setQuickRenderEtaSec] = useState<number | null>(null);
  const [quickResultVideoUrl, setQuickResultVideoUrl] = useState<string | null>(null);
  const [quickResultAspectRatio, setQuickResultAspectRatio] = useState<AspectRatioMode>('9:16');
  const [quickResultFormat, setQuickResultFormat] = useState<'mp4' | 'webm'>('mp4');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saveLabel, setSaveLabel] = useState<'Tersimpan' | 'Menyimpan...' | 'Gagal simpan'>('Tersimpan');

  useEffect(() => {
    if (!quickRunning) return;
    const timer = window.setInterval(() => {
      setQuickElapsedSec((prev) => prev + 1);
      setQuickStages((prev) =>
        prev.map((st) =>
          st.status === 'running' ? { ...st, elapsedSec: (st.elapsedSec ?? 0) + 1 } : st
        )
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [quickRunning]);

  const quickOverallPercent = useMemo(() => {
    return quickStages.reduce((acc, st) => {
      const w = QUICK_STAGE_WEIGHTS[st.id] ?? 0;
      const pct = st.status === 'done' ? 100 : Math.max(0, Math.min(100, st.percent));
      return acc + (w * pct) / 100;
    }, 0);
  }, [quickStages]);


  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [renderModalOpen, setRenderModalOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [openTopMenu, setOpenTopMenu] = useState<string | null>(null);
  const topMenuRef = useRef<HTMLDivElement | null>(null);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<'json' | 'narration'>('json');
  const [importText, setImportText] = useState('');
  const [narrationImportTitle, setNarrationImportTitle] = useState('');
  const [narrationImportText, setNarrationImportText] = useState('');
  const [narrationImportRatio, setNarrationImportRatio] = useState<AspectRatioMode>('9:16');
  const [narrationImportAutoTts, setNarrationImportAutoTts] = useState(true);
  const [promptCopyStatus, setPromptCopyStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [promptCopyNote, setPromptCopyNote] = useState<string | null>(null);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const [assetPickerTarget, setAssetPickerTarget] = useState<{
    sceneId: string;
    layerId?: string;
    shotId?: string;
    cueId?: string;
    cueStartSec?: number;
    cueEndSec?: number;
    audioOnly?: boolean;
  } | null>(null);
  const [visualSearchGenModal, setVisualSearchGenModal] = useState<{
    open: boolean;
    sceneId: string;
    layerId?: string;
    shotId?: string;
    defaultTab: 'search' | 'news' | 'generate' | 'evidence';
    pickerMode?: 'visual' | 'news-kronik';
    initialQuery?: string;
    initialPrompt?: string;
    targetLabel?: string;
  } | null>(null);
  const [manualSplitModal, setManualSplitModal] = useState<{
    open: boolean;
    audioUrl?: string | null;
    cacheKey?: string | null;
  } | null>(null);
  const [attachedNewsSources, setAttachedNewsSources] = useState<NewsStoryboardSource[]>([]);
  const [attachedNewsTopic, setAttachedNewsTopic] = useState<string | null>(null);
  const [attachedNewsMode, setAttachedNewsMode] = useState<NewsKronikMode>('auto');
  const [attachedNewsPresetId, setAttachedNewsPresetId] = useState(0);
  const [stageZoom, setStageZoom] = useState<StageZoomOption>('fit');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [panMode, setPanMode] = useState(false);
  const [alignScope, setAlignScope] = useState<AlignScope>('selection');
  const [stageMediaAspects, setStageMediaAspects] = useState<Record<string, number>>({});
  const [showGuides, setShowGuides] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);

  // Tutup dropdown menu bar ketika klik di luar atau tekan Escape.
  useEffect(() => {
    if (!openTopMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (topMenuRef.current && !topMenuRef.current.contains(event.target as Node)) {
        setOpenTopMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenTopMenu(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openTopMenu]);

  const [savedPanelState] = useState(readPanelState);
  const [savedPaneWidths] = useState(readPaneWidths);
  const [leftCollapsed, setLeftCollapsed] = useState(savedPanelState.left);
  const [sceneRailTab, setSceneRailTab] = useState<'scenes' | 'narration' | 'assets' | 'templates'>('scenes');
  const [rightCollapsed, setRightCollapsed] = useState(savedPanelState.right);
  const [leftPaneWidth, setLeftPaneWidth] = useState(savedPaneWidths.left);
  const [rightPaneWidth, setRightPaneWidth] = useState(savedPaneWidths.right);
  const [saveFlash, setSaveFlash] = useState(false);
  const [dockHeight, setDockHeight] = useState(300);
  const [dockHidden, setDockHidden] = useState(false);
  const [timelineFullscreen, setTimelineFullscreen] = useState(false);
  const [canvasFullscreen, setCanvasFullscreen] = useState(false);
  const [layoutMode, setLayoutMode] = useState<StudioLayoutMode>(readLayoutMode);
  const layoutModeRef = useRef(layoutMode);
  layoutModeRef.current = layoutMode;
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspacePresetId>(() =>
    readInitialWorkspace(readLayoutMode())
  );
  const activeWorkspaceRef = useRef(activeWorkspace);
  activeWorkspaceRef.current = activeWorkspace;
  const [timelineShowAllTracks, setTimelineShowAllTracks] = useState(false);
  const [cameraEditMode, setCameraEditMode] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [projectModalSection, setProjectModalSection] = useState<'list' | 'create'>(
    'list'
  );

  // Simpan status panel agar tetap sama setelah refresh.
  useEffect(() => {
    try {
      window.localStorage.setItem(
        PANEL_STORAGE_KEY,
        JSON.stringify({ left: leftCollapsed, right: rightCollapsed })
      );
    } catch {
      /* localStorage bisa diblokir (mode privat) — panel tetap berfungsi. */
    }
  }, [leftCollapsed, rightCollapsed]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PANE_WIDTHS_STORAGE_KEY,
        JSON.stringify({ left: leftPaneWidth, right: rightPaneWidth })
      );
    } catch {
      /* ignore */
    }
  }, [leftPaneWidth, rightPaneWidth]);

  // Simpan pilihan layout aplikasi agar tetap sama setelah refresh.
  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, layoutMode);
    } catch {
      /* localStorage bisa diblokir (mode privat) — layout tetap berfungsi. */
    }
  }, [layoutMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, activeWorkspace);
    } catch {
      /* ignore */
    }
  }, [activeWorkspace]);

  const enterSubtitleWorkspace = useCallback(() => {
    setLayoutMode('default');
    setActiveWorkspace('subtitle');
    setTimelineShowAllTracks(false);
    setActiveTab('subtitle');
    setSelectedLayerId(null);
    setSelectedTextId(null);
    setSelectedShapeId(null);
    setSelectedGroupId(null);
    setFocusPropertiesNonce((n) => n + 1);
    setLeftCollapsed(true);
    setRightCollapsed(false);
    setRightPaneWidth(420);
    setDockHidden(false);
    setDockHeight(230);
  }, []);

  // Load projects and provider status from Node.js server
  useEffect(() => {
    void (async () => {
      setInitialLoadState({
        loading: true,
        percent: 20,
        message: 'Memuat katalog AI, suara & proyek tersimpan...',
      });
      try {
        const catalogPromise = fetchProviderCatalog().then((catalog) => {
          setProviders(catalog);
          setInitialLoadState((prev) => ({
            ...prev,
            percent: Math.max(prev.percent, 55),
            message: 'Memuat daftar proyek dari server...',
          }));
          return catalog;
        });
        const projectsPromise = fetchAllProjects().then((loaded) => {
          setInitialLoadState((prev) => ({
            ...prev,
            percent: Math.max(prev.percent, 85),
            message: 'Menyiapkan workspace & adegan proyek...',
          }));
          return loaded;
        });

        const [loadedProjects] = await Promise.all([projectsPromise, catalogPromise]);
        if (loadedProjects.length > 0) {
          // Proyek lama bisa belum punya ttsProvider/ttsVoice; isi default agar
          // pilihan karakter suara tidak kosong di panel Narasi.
          const normalizedProjects = loadedProjects.map((project) => ({
            ...project,
            ttsProvider: project.ttsProvider ?? 'edge-tts',
            ttsVoice: project.ttsVoice ?? 'id-ID-GadisNeural',
          }));
          setProjects(normalizedProjects);
          setActiveProjectId(normalizedProjects[0].id);
        }
        setInitialLoadState({
          loading: true,
          percent: 100,
          message: 'Studio siap',
        });
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Gagal memuat proyek dari server.'
        );
      } finally {
        window.setTimeout(() => {
          setInitialLoadState((prev) => ({ ...prev, loading: false }));
        }, 160);
      }
    })();
  }, []);

  const activeProject = useMemo(
    () => (projects || []).find((p) => p.id === activeProjectId) ?? (projects || [])[0],
    [projects, activeProjectId]
  );
  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;

  const activeScene = useMemo(
    () =>
      (activeProject?.scenes || [])[Math.min(activeSceneIndex, Math.max(0, (activeProject?.scenes || []).length - 1))] ?? (activeProject?.scenes || [])[0],
    [activeProject, activeSceneIndex]
  );

  // Saat objek dipilih, arahkan keyframe terpilih ke titik terdekat waktu playhead
  // agar nilai setting langsung sesuai objek yang dipilih.
  useEffect(() => {
    if (!selectedLayerId || !activeScene) {
      if (!selectedLayerId && !selectedTextId && !selectedShapeId) setSelectedKeyframeId(null);
      return;
    }
    const layer = activeScene.layers.find((l) => l.id === selectedLayerId);
    const kfs = layer?.keyframes || [];
    if (!kfs.length) { setSelectedKeyframeId(null); return; }
    const nearest = kfs.reduce((a, b) =>
      Math.abs(a.time - localTimeSec) <= Math.abs(b.time - localTimeSec) ? a : b
    );
    setSelectedKeyframeId(nearest.id);
  }, [selectedLayerId, activeScene]);

  useEffect(() => {
    if (!selectedTextId || !activeScene) return;
    const text = (activeScene.textOverlays || []).find((t) => t.id === selectedTextId);
    const kfs = text?.keyframes || [];
    if (!kfs.length) { setSelectedKeyframeId(null); return; }
    const nearest = kfs.reduce((a, b) =>
      Math.abs(a.time - localTimeSec) <= Math.abs(b.time - localTimeSec) ? a : b
    );
    setSelectedKeyframeId(nearest.id);
  }, [selectedTextId, activeScene]);

  useEffect(() => {
    if (!selectedShapeId || !activeScene) return;
    const shape = (activeScene.shapes || []).find((s) => s.id === selectedShapeId);
    const kfs = shape?.keyframes || [];
    if (!kfs.length) { setSelectedKeyframeId(null); return; }
    const nearest = kfs.reduce((a, b) =>
      Math.abs(a.time - localTimeSec) <= Math.abs(b.time - localTimeSec) ? a : b
    );
    setSelectedKeyframeId(nearest.id);
  }, [selectedShapeId, activeScene]);

  // Play scene-level SFX when the active scene changes
  const lastSfxSceneRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeScene?.sfxSrc) return;
    if (lastSfxSceneRef.current === activeScene.id) return;
    lastSfxSceneRef.current = activeScene.id;
    const audio = new Audio(activeScene.sfxSrc);
    audio.volume = Math.max(0, Math.min(1, activeScene.sfxVolume ?? 1));
    void audio.play().catch(() => {});
  }, [activeScene?.id, activeScene?.sfxSrc, activeScene?.sfxVolume]);

  // Sinkronkan objek audio adegan dengan playhead (start/duration di timeline).
  const sceneAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  useEffect(() => {
    const els = sceneAudioElsRef.current;
    const list = (activeScene?.audioObjects || []) as any[];
    const ids = new Set(list.map((a) => a.id));
    // bersihkan audio yang tidak ada lagi
    for (const [id, el] of els.entries()) {
      if (!ids.has(id)) {
        try { el.pause(); } catch {}
        els.delete(id);
      }
    }
    for (const a of list) {
      if (!a?.src) continue;
      let el = els.get(a.id);
      if (!el || el.src !== new URL(a.src, window.location.href).href) {
        try { el?.pause(); } catch {}
        el = new Audio(a.src);
        el.preload = 'auto';
        els.set(a.id, el);
      }
      const vol = a.muted ? 0 : Math.max(0, Math.min(1, Number(a.volume ?? 1)));
      el.volume = vol;
      el.loop = !!a.loop;
    }
  }, [activeScene?.id, activeScene?.audioObjects]);

  useEffect(() => {
    return () => {
      for (const el of sceneAudioElsRef.current.values()) {
        try { el.pause(); } catch {}
      }
      sceneAudioElsRef.current.clear();
    };
  }, []);

  // Ensure a layer is selected when scene changes.
  // null berarti user sedang melihat properti adegan; jangan pilih layer otomatis.
  useEffect(() => {
    if (!activeScene || !selectedLayerId) return;
    const exists = activeScene.layers.some((l) => l.id === selectedLayerId);
    if (!exists) {
      setSelectedLayerId(activeScene.layers[0]?.id ?? null);
      setSelectedKeyframeId(activeScene.layers[0]?.keyframes[0]?.id ?? null);
    }
  }, [activeScene, selectedLayerId]);

  const { spans, totalDurationSec } = useMemo(
    () => buildProjectTimeline(activeProject),
    [activeProject]
  );

  const activeSpan = spans[activeSceneIndex] ?? spans[0];
  const localTimeSec = activeSpan
    ? Math.max(0, Math.min(activeSpan.durationSec, globalTimeSec - activeSpan.startSec))
    : 0;

  // Sinkronkan playback objek audio adegan dengan playhead.
  useEffect(() => {
    const els = sceneAudioElsRef.current;
    const list = (activeScene?.audioObjects || []) as any[];
    for (const a of list) {
      if (!a?.src) continue;
      const el = els.get(a.id);
      if (!el) continue;
      const start = Number(a.startSec ?? 0);
      const dur = a.durationSec == null ? (Number.isFinite(el.duration) ? el.duration : 9999) : Number(a.durationSec);
      const end = start + Math.max(0, dur);
      const inRange = isPlaying && localTimeSec >= start && localTimeSec < end;
      const vol = a.muted ? 0 : Math.max(0, Math.min(1, Number(a.volume ?? 1)));
      el.volume = vol;
      el.loop = !!a.loop;
      if (inRange) {
        const target = Math.max(0, localTimeSec - start);
        if (Math.abs((el.currentTime || 0) - target) > 0.35) {
          try { el.currentTime = target; } catch {}
        }
        if (el.paused) void el.play().catch(() => {});
      } else {
        if (!el.paused) {
          try { el.pause(); } catch {}
        }
      }
    }
    if (!isPlaying) {
      for (const el of els.values()) {
        if (!el.paused) try { el.pause(); } catch {}
      }
    }
  }, [activeScene?.id, activeScene?.audioObjects, isPlaying, localTimeSec]);

  // Debounced auto-save to server
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<ComicProject | null>(null);
  const persistProject = useCallback((updated: ComicProject) => {
    pendingSaveRef.current = updated;
    setSaveLabel('Menyimpan...');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const toSave = pendingSaveRef.current;
      if (!toSave) return;
      pendingSaveRef.current = null;
      try {
        await saveProjectOnServer(toSave);
        setSaveLabel('Tersimpan');
      } catch {
        setSaveLabel('Gagal simpan');
      }
    }, 650);
  }, []);

  // Paksa simpan segera (dipakai saat ganti proyek / tab ditutup).
  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const toSave = pendingSaveRef.current;
    if (!toSave) return;
    pendingSaveRef.current = null;
    setSaveLabel('Menyimpan...');
    try {
      await saveProjectOnServer(toSave);
      setSaveLabel('Tersimpan');
    } catch {
      setSaveLabel('Tersimpan');
    }
  }, []);

  // Simpan otomatis saat tab ditutup / disembunyikan agar tidak ada perubahan hilang.
  useEffect(() => {
    const handleFlush = () => {
      void flushPendingSave();
    };
    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') handleFlush();
    });
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
      void flushPendingSave();
    };
  }, [flushPendingSave]);

  const handleManualSave = useCallback(async () => {
    setSaveLabel('Menyimpan...');
    try {
      await saveProjectOnServer(activeProject);
      setSaveLabel('Tersimpan');
      setSaveFlash(true);
      window.setTimeout(() => setSaveFlash(false), 2000);
    } catch (err) {
      setSaveLabel('Tersimpan');
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menyimpan proyek.');
    }
  }, [activeProject]);

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const handleExportProjectJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(activeProject, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.title || 'proyek'}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [activeProject]);

  const importProjectFromText = useCallback(
    async (text: string) => {
      setImportBusy(true);
      setBusyState({ message: 'Memproses & mengimpor proyek JSON...', percent: 25 });
      try {
        const parsed = JSON.parse(text);
        // Naskah produksi (scenes[].shots) diubah dulu jadi proyek Kronik Studio.
        const source = isStoryBlueprint(parsed) ? blueprintToProject(parsed) : parsed;
        if (source && typeof source === 'object' && Array.isArray((source as any).scenes)) {
          const imported = source as ComicProject;
          // Normalisasi ringan untuk proyek lama agar tab Subtitle/Title Card tidak crash.
          const asNum = (v: unknown, fb: number) => {
            const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
            return Number.isFinite(n) ? n : fb;
          };
          imported.scenes = (imported.scenes || []).map((sc: any) => {
            const sub = sc?.subtitle && typeof sc.subtitle === 'object' ? sc.subtitle : {};
            const legacyPos = String(sub.position || '').toLowerCase();
            const subY = legacyPos === 'top' ? 14 : legacyPos === 'center' ? 50 : legacyPos === 'bottom' ? 83 : 83;
            const tc = sc?.titleCard && typeof sc.titleCard === 'object' ? sc.titleCard : {};
            const tcLegacyPos = String(tc.position || '').toLowerCase();
            const tcY = tcLegacyPos === 'top' ? 14 : tcLegacyPos === 'center' ? 50 : tcLegacyPos === 'bottom' ? 78 : 19;
            const migratedAtmosphere =
              sc?.atmosphere && sc.atmosphere !== 'none'
                ? sc.atmosphere
                : (Array.isArray(sc?.layers)
                    ? sc.layers.map((l: any) => l?.particleEffect).find((e: any) => e && e !== 'none')
                    : undefined) ?? 'none';
            const migratedMotionPreset =
              sc?.cameraMotionPreset && sc.cameraMotionPreset !== 'none'
                ? sc.cameraMotionPreset
                : (Array.isArray(sc?.layers)
                    ? sc.layers.map((l: any) => l?.motionPreset).find((e: any) => e && e !== 'none')
                    : undefined) ?? 'none';
            const migratedMotionIntensity =
              typeof sc?.cameraMotionIntensity === 'number'
                ? sc.cameraMotionIntensity
                : (Array.isArray(sc?.layers)
                    ? sc.layers.map((l: any) => l?.motionIntensity).find((v: any) => typeof v === 'number')
                    : undefined) ?? 1;
            return {
              ...sc,
              atmosphere: migratedAtmosphere,
              cameraMotionPreset: migratedMotionPreset,
              cameraMotionIntensity: migratedMotionIntensity,
              subtitle: {
                enabled: typeof sub.enabled === 'boolean' ? sub.enabled : false,
                text: typeof sub.text === 'string' ? sub.text : '',
                titleTag: typeof sub.titleTag === 'string' ? sub.titleTag : '',
                showTitleTag: sub.showTitleTag !== false,
                xPct: asNum(sub.xPct, legacyPos ? 50 : 50),
                yPct: asNum(sub.yPct, subY),
                widthPct: asNum(sub.widthPct, 0),
                heightPct: asNum(sub.heightPct, 0),
                fontSize: asNum(sub.fontSize, 32),
                titleFontSize: asNum(sub.titleFontSize, 18),
                titleFontFamily:
                  sub.titleFontFamily === 'serif' || sub.titleFontFamily === 'mono' || sub.titleFontFamily === 'sans'
                    ? sub.titleFontFamily
                    : 'sans',
                fontFamily:
                  sub.fontFamily === 'serif' || sub.fontFamily === 'mono' || sub.fontFamily === 'sans'
                    ? sub.fontFamily
                    : 'sans',
                textAlign:
                  sub.textAlign === 'center' || sub.textAlign === 'right' || sub.textAlign === 'left'
                    ? sub.textAlign
                    : 'left',
                textColor: typeof sub.textColor === 'string' ? sub.textColor : typeof sub.color === 'string' ? sub.color : '#F1F5F9',
                bgColor: typeof sub.bgColor === 'string' ? sub.bgColor : typeof sub.backgroundColor === 'string' ? sub.backgroundColor : '#0F172A',
                bgOpacity: asNum(sub.bgOpacity ?? sub.backgroundOpacity, 0.78),
                bgStyle: sub.bgStyle === 'line' ? 'line' : 'box',
                borderColor: typeof sub.borderColor === 'string' ? sub.borderColor : '#F1F5F9',
                borderWidth: asNum(sub.borderWidth, 1),
                borderOpacity: asNum(sub.borderOpacity, 0.16),
                borderRadius: asNum(sub.borderRadius, 6),
                cues: Array.isArray(sub.cues) ? sub.cues : [],
                timelineMode: sub.timelineMode === 'manual' ? 'manual' : 'auto',
                wordByWord: typeof sub.wordByWord === 'boolean' ? sub.wordByWord : false,
                maxWordsPerLine: asNum(sub.maxWordsPerLine, 0),
                activeWordColor:
                  typeof sub.activeWordColor === 'string' ? sub.activeWordColor : '#FACC15',
              },
              titleCard: {
                enabled: false,
                kicker: typeof tc.kicker === 'string' ? tc.kicker : typeof tc.subtitle === 'string' ? tc.subtitle : '',
                text: typeof tc.text === 'string' ? tc.text : '',
                xPct: asNum(tc.xPct, tcLegacyPos ? 50 : asNum(tc.xPct, 50)),
                yPct: asNum(tc.yPct, tcY),
                widthPct: asNum(tc.widthPct, 86),
                fontSize: asNum(tc.fontSize, 44),
                bgOpacity: asNum(tc.bgOpacity, 0),
                borderWidth: asNum(tc.borderWidth, 0),
                borderOpacity: asNum(tc.borderOpacity, 0.35),
                borderRadius: asNum(tc.borderRadius, 12),
                keyframes: Array.isArray(tc.keyframes) && tc.keyframes.length > 0
                  ? tc.keyframes
                  : [{
                      id: 'kf-0',
                      time: 0,
                      x: asNum(tc.xPct, 50),
                      y: asNum(tc.yPct, 19),
                      scale: 1,
                      rotation: 0,
                      opacity: 1,
                      easing: 'easeInOut',
                    }],
              },
              textOverlays: (() => {
                const overlays = Array.isArray(sc?.textOverlays)
                  ? sc.textOverlays
                      .filter((t: any) => t && typeof t === 'object')
                      .map((t: any, i: number) => ({
                      id:
                        typeof t.id === 'string' && t.id.trim()
                          ? t.id
                          : `text-import-${i + 1}`,
                      enabled: typeof t.enabled === 'boolean' ? t.enabled : true,
                      kicker: typeof t.kicker === 'string' ? t.kicker : '',
                      text: typeof t.text === 'string' ? t.text : '',
                      xPct: asNum(t.xPct, 50),
                      yPct: asNum(t.yPct, 19),
                      widthPct: asNum(t.widthPct, 86),
                      fontSize: asNum(t.fontSize, 44),
                      fontFamily:
                        t.fontFamily === 'serif' || t.fontFamily === 'mono' || t.fontFamily === 'sans'
                          ? t.fontFamily
                          : 'serif',
                      textAlign:
                        t.textAlign === 'center' || t.textAlign === 'right' || t.textAlign === 'left'
                          ? t.textAlign
                          : 'left',
                      textColor: typeof t.textColor === 'string' ? t.textColor : '#F1F5F9',
                      accentColor: typeof t.accentColor === 'string' ? t.accentColor : '#818CF8',
                      bgColor: typeof t.bgColor === 'string' ? t.bgColor : '#0F172A',
                      bgOpacity: asNum(t.bgOpacity, 0),
                      borderColor: typeof t.borderColor === 'string' ? t.borderColor : '#818CF8',
                      borderWidth: asNum(t.borderWidth, 0),
                      borderOpacity: asNum(t.borderOpacity, 0.35),
                      borderRadius: asNum(t.borderRadius, 12),
                      ...(t.shadow ? { shadow: normalizeOptionalObjectShadow(t.shadow) } : {}),
                      keyframes: Array.isArray(t.keyframes) && t.keyframes.length > 0
                        ? t.keyframes
                        : [{
                            id: `text-kf-${i + 1}`,
                            time: 0,
                            x: asNum(t.xPct, 50),
                            y: asNum(t.yPct, 19),
                            scale: 1,
                            rotation: 0,
                            opacity: 1,
                            easing: 'easeInOut',
                          }],
                    }))
                : [];
                const hasTitleObj = overlays.some((t: any) => t.id === '__title_card__');
                if (!hasTitleObj) {
                  overlays.unshift({
                    id: '__title_card__',
                    enabled: typeof tc.enabled === 'boolean' ? tc.enabled : false,
                    kicker: typeof tc.kicker === 'string' ? tc.kicker : '',
                    text: typeof tc.text === 'string' ? tc.text : '',
                    xPct: asNum(tc.xPct, 50),
                    yPct: asNum(tc.yPct, 19),
                    widthPct: asNum(tc.widthPct, 86),
                    fontSize: asNum(tc.fontSize, 44),
                    fontFamily: 'serif',
                    textAlign: 'left',
                    textColor: '#F7F4EE',
                    accentColor: '#E9A23B',
                    bgColor: '#141210',
                    bgOpacity: asNum(tc.bgOpacity, 0),
                    borderColor: '#E9A23B',
                    borderWidth: asNum(tc.borderWidth, 0),
                    borderOpacity: asNum(tc.borderOpacity, 0.35),
                    borderRadius: asNum(tc.borderRadius, 12),
                    ...(tc.shadow ? { shadow: normalizeOptionalObjectShadow(tc.shadow) } : {}),
                    keyframes: Array.isArray(tc.keyframes) && tc.keyframes.length > 0 ? tc.keyframes : [{ id: 'kf-0', time: 0, x: asNum(tc.xPct, 50), y: asNum(tc.yPct, 19), scale: 1, rotation: 0, opacity: 1, easing: 'easeInOut' }],
                  });
                }
                return overlays;
              })(),
              audioObjects: Array.isArray(sc?.audioObjects)
                ? sc.audioObjects
                    .filter((a: any) => a && typeof a === 'object')
                    .map((a: any, i: number) => ({
                      id: typeof a.id === 'string' && a.id.trim() ? a.id : `audio-import-${i + 1}`,
                      name: typeof a.name === 'string' && a.name.trim() ? a.name : `Audio ${i + 1}`,
                      src: typeof a.src === 'string' ? a.src : '',
                      kind: ['narration', 'sfx', 'music', 'ambience'].includes(a.kind) ? a.kind : 'sfx',
                      volume: typeof a.volume === 'number' ? a.volume : 1,
                      startSec: typeof a.startSec === 'number' ? a.startSec : 0,
                      durationSec: typeof a.durationSec === 'number' ? a.durationSec : null,
                      fadeInSec: typeof a.fadeInSec === 'number' ? a.fadeInSec : 0,
                      fadeOutSec: typeof a.fadeOutSec === 'number' ? a.fadeOutSec : 0,
                      loop: Boolean(a.loop),
                      muted: Boolean(a.muted),
                    }))
                : [],
            };
          });
          setProjects((prev) => {
            const exists = prev.some((p) => p.id === imported.id);
            if (exists) {
              return prev.map((p) => (p.id === imported.id ? imported : p));
            }
            return [imported, ...prev];
          });
          setActiveProjectId(imported.id);
          setActiveSceneIndex(0);
          setImportModalOpen(false);
          setImportText('');
          // Proyek impor harus langsung tersimpan, bukan hanya ada di state lokal.
          setBusyState({ message: 'Menyimpan proyek impor ke server...', percent: 75 });
          try {
            await saveProjectOnServer(imported);
            setBusyState({ message: 'Proyek berhasil diimpor', percent: 100 });
            setErrorMessage(null);
          } catch (saveErr) {
            setErrorMessage(
              saveErr instanceof Error
                ? `Proyek diimpor, tetapi gagal disimpan: ${saveErr.message}`
                : 'Proyek diimpor, tetapi gagal disimpan ke server.'
            );
          }
          return;
        }
        setErrorMessage('Format JSON tidak dikenali. Gunakan export proyek atau actions.');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Gagal membaca JSON.');
      } finally {
        setImportBusy(false);
        setBusyState(null);
      }
    },
    []
  );

  const handleImportProjectJson = useCallback(
    async (file: File) => {
      const text = await file.text();
      await importProjectFromText(text);
    },
    [importProjectFromText]
  );

  // Tarik bilah atas dock untuk mengubah tingginya dengan mouse.
  const beginDockResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = dockRef.current?.getBoundingClientRect().height ?? dockHeight;
    const maxHeight = Math.max(220, window.innerHeight - 80);
    const clampHeight = (value: number) =>
      Math.max(160, Math.min(maxHeight, value));

    const handleMove = (moveEvent: PointerEvent) => {
      setDockHeight(clampHeight(startHeight + (startY - moveEvent.clientY)));
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const beginLeftPaneResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = leftPaneWidth;
    const handleMove = (moveEvent: PointerEvent) => {
      const next = Math.max(
        MIN_LEFT_PANE_WIDTH,
        Math.min(MAX_LEFT_PANE_WIDTH, startWidth + (moveEvent.clientX - startX))
      );
      setLeftPaneWidth(next);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const beginRightPaneResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = rightPaneWidth;
    const handleMove = (moveEvent: PointerEvent) => {
      const next = Math.max(
        MIN_RIGHT_PANE_WIDTH,
        Math.min(MAX_RIGHT_PANE_WIDTH, startWidth + (startX - moveEvent.clientX))
      );
      setRightPaneWidth(next);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  // Jaga agar dock tetap masuk akal ketika jendela diperkecil.
  useEffect(() => {
    const handleResize = () => {
      setDockHeight((h) => Math.min(h, Math.max(200, window.innerHeight - 80)));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const openProjectModal = useCallback((section: 'list' | 'create') => {
    setProjectModalSection(section);
    setProjectModalOpen(true);
  }, []);

  const undoPastRef = useRef<ComicProject[]>([]);
  const undoFutureRef = useRef<ComicProject[]>([]);
  const lastUndoPushRef = useRef<number>(0);

  const updateActiveProject = useCallback(
    (updater: (prev: ComicProject) => ComicProject) => {
      setProjects((prevList) => {
        const active = prevList.find((p) => p.id === activeProject.id);
        if (active) {
          const now = Date.now();
          if (now - lastUndoPushRef.current > 600) {
            undoPastRef.current = [...undoPastRef.current.slice(-49), structuredClone(active)];
            undoFutureRef.current = [];
            lastUndoPushRef.current = now;
          }
        }
        return prevList.map((p) => {
          if (p.id !== activeProject.id) return p;
          const next = updater(p);
          persistProject(next);
          return next;
        });
      });
    },
    [activeProject.id, persistProject]
  );

  const handleUndo = useCallback(() => {
    const past = undoPastRef.current;
    if (past.length === 0) return;
    const prev = past.pop()!;
    const current = projects.find((p) => p.id === activeProject.id);
    if (current) undoFutureRef.current.push(structuredClone(current));
    setProjects((prevList) =>
      prevList.map((p) => (p.id === activeProject.id ? prev : p))
    );
    persistProject(prev);
  }, [activeProject.id, projects, persistProject]);

  const handleRedo = useCallback(() => {
    const future = undoFutureRef.current;
    if (future.length === 0) return;
    const next = future.pop()!;
    const current = projects.find((p) => p.id === activeProject.id);
    if (current) undoPastRef.current.push(structuredClone(current));
    setProjects((prevList) =>
      prevList.map((p) => (p.id === activeProject.id ? next : p))
    );
    persistProject(next);
  }, [activeProject.id, projects, persistProject]);

  // Pintasan keyboard: Ctrl/Cmd+B (panel kiri), Ctrl/Cmd+Shift+B (panel kanan),
  // Ctrl/Cmd+S (simpan), Ctrl/Cmd+O (muat proyek), Ctrl/Cmd+Alt+N (proyek baru),
  // Ctrl/Cmd+Z (undo), Ctrl/Cmd+Y / Ctrl/Cmd+Shift+Z (redo).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (event.key === '?' && !isInput) {
        event.preventDefault();
        setShortcutHelpOpen((v) => !v);
        return;
      }
      // Space: play/pause adegan (global, selama tidak sedang mengetik).
      if (
        event.code === 'Space' &&
        !isInput &&
        target?.tagName !== 'BUTTON' &&
        !projectModalOpen &&
        !renderModalOpen &&
        !importModalOpen &&
        !assetLibraryOpen &&
        !visualSearchGenModal?.open &&
        !promptModalOpen &&
        !shortcutHelpOpen
      ) {
        event.preventDefault();
        setIsPlaying((prev) => !prev);
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();

      if (key === 'b') {
        event.preventDefault();
        if (event.shiftKey) setRightCollapsed((v) => !v);
        else setLeftCollapsed((v) => !v);
      } else if (key === 's') {
        event.preventDefault();
        void handleManualSave();
      } else if (key === 'o') {
        event.preventDefault();
        openProjectModal('list');
      } else if (key === 'n' && event.altKey) {
        event.preventDefault();
        openProjectModal('create');
      } else if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleManualSave,
    openProjectModal,
    handleUndo,
    handleRedo,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    visualSearchGenModal,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  const updateActiveScene = useCallback(
    (patch: Partial<ComicScene>) => {
      if (!activeScene) return;
      updateActiveProject((proj) => {
        const target = proj.scenes.find((sc) => sc.id === activeScene.id);
        let nextScenes = proj.scenes.map((sc) =>
          sc.id === activeScene.id ? { ...sc, ...patch } : sc
        );
        if (patch.subtitle && target) {
          const prevSub = target.subtitle;
          const nextStyleAll = extractSubtitleStyleProps(patch.subtitle);
          const changedStyle: Partial<SubtitleConfig> = {};
          for (const [k, v] of Object.entries(nextStyleAll) as Array<[keyof SubtitleConfig, unknown]>) {
            if (prevSub?.[k] !== v) {
              (changedStyle as Record<string, unknown>)[k] = v;
            }
          }
          if (Object.keys(changedStyle).length > 0) {
            nextScenes = syncSubtitleStyleAcrossScenes(nextScenes, changedStyle);
          }
        }
        return {
          ...proj,
          scenes: nextScenes,
        };
      });
    },
    [activeScene, updateActiveProject]
  );

  const handleAddMarkerAtTime = useCallback(
    (timeSec: number, kind: 'shot' | 'subtitle' = 'shot') => {
      if (!activeScene) return;
      const sceneDuration =
        activeSpan?.durationSec ??
        getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration);
      const t = Math.round(Math.max(0, Math.min(sceneDuration, timeSec)) * 100) / 100;
      const current = activeScene.markers ?? [];
      if (current.some((m) => (m.kind ?? 'shot') === kind && Math.abs(m.timeSec - t) < 0.04)) return;
      const sameKindCount = current.filter((m) => (m.kind ?? 'shot') === kind).length;
      const next: SceneMarker = {
        id: `marker-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timeSec: t,
        label:
          kind === 'subtitle'
            ? `Patokan Sub ${sameKindCount + 1}`
            : `Patokan ${sameKindCount + 1}`,
        color:
          kind === 'subtitle'
            ? '#38BDF8'
            : MARKER_COLORS[sameKindCount % MARKER_COLORS.length],
        kind,
      };
      updateActiveScene({
        markers: [...current, next].sort((a, b) => a.timeSec - b.timeSec),
      });
    },
    [activeScene, activeProject.audioSettings.autoFitSceneDuration, activeSpan, updateActiveScene]
  );

  const handleAddMarkersBatch = useCallback(
    (items: Array<{ timeSec: number; kind?: 'shot' | 'subtitle'; label?: string }>) => {
      if (!activeScene || items.length === 0) return;
      const sceneDuration =
        activeSpan?.durationSec ??
        getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration);
      const nextList = [...(activeScene.markers ?? [])];
      let added = 0;
      for (const item of items) {
        const kind = item.kind ?? 'subtitle';
        const t = Math.round(Math.max(0, Math.min(sceneDuration, item.timeSec)) * 100) / 100;
        if (nextList.some((m) => (m.kind ?? 'shot') === kind && Math.abs(m.timeSec - t) < 0.08)) {
          continue;
        }
        const sameKindCount = nextList.filter((m) => (m.kind ?? 'shot') === kind).length;
        nextList.push({
          id: `marker-${Date.now()}-${added}-${Math.random().toString(36).slice(2, 5)}`,
          timeSec: t,
          label:
            item.label ??
            (kind === 'subtitle'
              ? `Patokan Sub ${sameKindCount + 1}`
              : `Patokan ${sameKindCount + 1}`),
          color:
            kind === 'subtitle'
              ? '#38BDF8'
              : MARKER_COLORS[sameKindCount % MARKER_COLORS.length],
          kind,
        });
        added += 1;
      }
      if (added > 0) {
        updateActiveScene({
          markers: nextList.sort((a, b) => a.timeSec - b.timeSec),
        });
      }
    },
    [activeScene, activeProject.audioSettings.autoFitSceneDuration, activeSpan, updateActiveScene]
  );

  const handleUpdateMarker = useCallback(
    (id: string, patch: Partial<SceneMarker>) => {
      if (!activeScene) return;
      updateActiveScene({
        markers: (activeScene.markers ?? [])
          .map((m) => (m.id === id ? { ...m, ...patch } : m))
          .sort((a, b) => a.timeSec - b.timeSec),
      });
    },
    [activeScene, updateActiveScene]
  );

  const handleDeleteMarker = useCallback(
    (id: string) => {
      if (!activeScene) return;
      updateActiveScene({
        markers: (activeScene.markers ?? []).filter((m) => m.id !== id),
      });
    },
    [activeScene, updateActiveScene]
  );

  // Tekan M untuk patokan shot (atau patokan subtitle di mode Subtitle); Shift+M selalu patokan subtitle.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'm' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput || event.repeat) return;
      if (
        projectModalOpen ||
        renderModalOpen ||
        importModalOpen ||
        assetLibraryOpen ||
        promptModalOpen ||
        shortcutHelpOpen
      ) {
        return;
      }
      event.preventDefault();
      const span = activeSpanRef.current;
      const liveLocal = span
        ? Math.max(0, Math.min(span.durationSec, globalTimeRef.current - span.startSec))
        : 0;
      const markerKind =
        event.shiftKey || activeWorkspaceRef.current === 'subtitle' ? 'subtitle' : 'shot';
      handleAddMarkerAtTime(liveLocal, markerKind);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleAddMarkerAtTime,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  // Continuous playback loop synced with Gapless Web Audio scheduler
  const playLoopRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const lastUiSyncRef = useRef<number>(0);
  const globalTimeRef = useRef<number>(globalTimeSec);
  // Saat diputar, loop animasi yang memegang waktu presisi per frame. Jangan
  // ditimpa state UI yang hanya diperbarui ~10x/detik, karena itu membuat
  // waktu (dan gerakan layer) mundur sedikit setiap 100 ms = terasa patah-patah.
  // Sinkronkan hanya saat berhenti, atau saat playhead digeser jauh.
  if (!isPlaying || Math.abs(globalTimeSec - globalTimeRef.current) > 0.3) {
    globalTimeRef.current = globalTimeSec;
  }
  const activeSpanRef = useRef(activeSpan);
  activeSpanRef.current = activeSpan;
  const activeSceneIndexRef = useRef(activeSceneIndex);
  activeSceneIndexRef.current = activeSceneIndex;
  const loopModeRef = useRef(loopMode);
  loopModeRef.current = loopMode;
  const previewTransitionTimerRef = useRef<number | null>(null);
  const previewTransitionStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isPlaying) {
      cancelAnimationFrame(playLoopRef.current);
      gaplessAudio.stopAll();
      // Sinkronkan state waktu ke posisi terakhir play-loop agar nilai
      // property di inspector cocok dengan posisi berhenti yang sebenarnya.
      setGlobalTimeSec((prev) =>
        Math.abs(prev - globalTimeRef.current) > 0.01 ? globalTimeRef.current : prev
      );
      return;
    }

    const isPrepWorkspaceActive = () =>
      activeWorkspaceRef.current === 'prep' && layoutModeRef.current === 'default';

    const curSpan = activeSpanRef.current;
    let startPos = globalTimeRef.current;
    if (loopModeRef.current === 'scene' && curSpan) {
      if (startPos < curSpan.startSec || startPos >= curSpan.endSec - 0.05) {
        startPos = curSpan.startSec;
        globalTimeRef.current = startPos;
        setGlobalTimeSec(startPos);
      }
    } else if (startPos >= totalDurationSec - 0.1) {
      startPos = 0;
      globalTimeRef.current = 0;
      setGlobalTimeSec(0);
      if (!isPrepWorkspaceActive()) {
        setActiveSceneIndex(0);
      }
    }

    let cancelled = false;
    lastTickRef.current = performance.now();
    lastUiSyncRef.current = 0;

    const syncUi = (t: number, force = false) => {
      const now = performance.now();
      if (!force && now - lastUiSyncRef.current < 100) return;
      lastUiSyncRef.current = now;
      setGlobalTimeSec(t);
    };

    const tick = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      const syncedAudioT = gaplessAudio.getSyncedTimelineTime();
      const nextT =
        syncedAudioT !== null
          ? Math.max(0, syncedAudioT)
          : gaplessAudio.isStarting()
            ? globalTimeRef.current
            : globalTimeRef.current + dt * playbackRateRef.current;
      const spanNow = activeSpanRef.current;

      if (loopModeRef.current === 'scene' && spanNow) {
        if (nextT >= spanNow.endSec) {
          globalTimeRef.current = spanNow.startSec;
          syncUi(spanNow.startSec, true);
          void gaplessAudio.startFromTimelinePosition(
            activeProject,
            spanNow.startSec,
            playbackRateRef.current
          );
          playLoopRef.current = requestAnimationFrame(tick);
          return;
        }
        globalTimeRef.current = nextT;
        syncUi(nextT);
        playLoopRef.current = requestAnimationFrame(tick);
        return;
      }

      if (nextT >= totalDurationSec) {
        if (loopModeRef.current === 'all') {
          globalTimeRef.current = 0;
          syncUi(0, true);
          if (!isPrepWorkspaceActive()) {
            setActiveSceneIndex(0);
          }
          void gaplessAudio.startFromTimelinePosition(
            activeProject,
            0,
            playbackRateRef.current
          );
          playLoopRef.current = requestAnimationFrame(tick);
          return;
        }
        globalTimeRef.current = totalDurationSec;
        setGlobalTimeSec(totalDurationSec);
        setIsPlaying(false);
        gaplessAudio.stopAll();
        return;
      }

      globalTimeRef.current = nextT;
      syncUi(nextT);
      const foundSpan = spans.find((sp) => nextT >= sp.startSec && nextT < sp.endSec);
      if (
        !isPrepWorkspaceActive() &&
        foundSpan &&
        foundSpan.sceneIndex !== activeSceneIndexRef.current
      ) {
        setActiveSceneIndex(foundSpan.sceneIndex);
        syncUi(nextT, true);
      }

      playLoopRef.current = requestAnimationFrame(tick);
    };

    const startClock = () => {
      if (cancelled) return;
      lastTickRef.current = performance.now();
      playLoopRef.current = requestAnimationFrame(tick);
    };

    gaplessAudio
      .startFromTimelinePosition(
        activeProject,
        startPos,
        playbackRateRef.current
      )
      .then(startClock)
      .catch(startClock);

    return () => {
      cancelled = true;
      cancelAnimationFrame(playLoopRef.current);
    };
  }, [isPlaying, activeProject, spans, totalDurationSec]);

  const handleScrubGlobal = (t: number) => {
    if (previewTransitionTimerRef.current) {
      window.clearTimeout(previewTransitionTimerRef.current);
      previewTransitionTimerRef.current = null;
      previewTransitionStartRef.current = null;
    }
    const clamped = Math.max(0, Math.min(totalDurationSec, t));
    // Sinkronkan ref langsung agar play-loop tidak "menyentak balik" ke posisi lama.
    globalTimeRef.current = clamped;
    lastTickRef.current = performance.now();
    setGlobalTimeSec(clamped);
    const found = spans.find((sp) => clamped >= sp.startSec && clamped < sp.endSec);
    if (found) setActiveSceneIndex(found.sceneIndex);
    if (isPlaying) {
      void gaplessAudio.startFromTimelinePosition(
        activeProject,
        clamped,
        playbackRateRef.current
      );
    }
  };

  const handleScrubLocal = (localSec: number) => {
    if (!activeSpan) return;
    handleScrubGlobal(activeSpan.startSec + Math.max(0, Math.min(activeSpan.durationSec, localSec)));
  };

  const selectSceneAtLocalTime = useCallback(
    (idx: number, localSec = 0) => {
      setActiveSceneIndex(idx);
      // Pindah adegan = tidak ada objek yang sedang dipilih di inspector.
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedAudioId(null);
      setSelectedShapeId(null);
      setSelectedGroupId(null);
      setSelectedCameraKfId(null);
      setMultiSelection([]);
      const sp = spans[idx];
      if (sp) {
        const clampedLocal = Math.max(0, Math.min(sp.durationSec, localSec));
        const nextGlobal = Math.max(0, Math.min(totalDurationSec, sp.startSec + clampedLocal));
        globalTimeRef.current = nextGlobal;
        lastTickRef.current = performance.now();
        setGlobalTimeSec(nextGlobal);
        if (isPlaying) {
          void gaplessAudio.startFromTimelinePosition(
            activeProject,
            nextGlobal,
            playbackRateRef.current
          );
        }
      }
    },
    [spans, totalDurationSec, isPlaying, activeProject]
  );

  const handleSelectScene = useCallback(
    (idx: number) => {
      selectSceneAtLocalTime(idx, 0);
    },
    [selectSceneAtLocalTime]
  );

  // Navigasi treeview adegan: pilih adegan lalu tampilkan properti elemen yang diklik.
  const handleSelectSceneDetail = useCallback((idx: number) => {
    handleSelectScene(idx);
    setActiveTab('scene');
  }, [handleSelectScene]);

  const handleSelectLayerInScene = useCallback(
    (sceneIdx: number, layerId: string) => {
      const targetScene = activeProject.scenes[sceneIdx];
      const sp = spans[sceneIdx];
      const firstVisible = resolveObjectFirstVisibleTimeSec(
        targetScene,
        { kind: 'layer', id: layerId },
        sp?.durationSec
      );
      selectSceneAtLocalTime(sceneIdx, firstVisible);
      setSelectedLayerId(layerId);
      setSelectedTextId(null);
      setSelectedShapeId(null);
      setMultiSelection([]);
      setActiveTab('layers');
    },
    [activeProject.scenes, spans, selectSceneAtLocalTime]
  );

  const handleSelectSubtitleInScene = useCallback(
    (sceneIdx: number) => {
      handleSelectScene(sceneIdx);
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedShapeId(null);
      setActiveTab('subtitle');
    },
    [handleSelectScene]
  );

  const handleSelectAudioInScene = useCallback(
    (sceneIdx: number, audioId: string) => {
      const targetScene = activeProject.scenes[sceneIdx];
      const sp = spans[sceneIdx];
      const firstVisible = resolveObjectFirstVisibleTimeSec(
        targetScene,
        { kind: 'audio', id: audioId },
        sp?.durationSec
      );
      selectSceneAtLocalTime(sceneIdx, firstVisible);
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedShapeId(null);
      setSelectedAudioId(audioId);
      setActiveTab('audio');
    },
    [activeProject.scenes, spans, selectSceneAtLocalTime]
  );

  // Pratinjau transisi: mulai tepat di awal adegan aktif agar animasi transisi masuk terlihat utuh.
  const handlePreviewTransition = useCallback(() => {
    if (!activeSpan || activeSceneIndex <= 0) return;
    const trans = resolveSceneTransition(activeScene?.transition);
    if (trans.mode === 'none') return;
    if (previewTransitionTimerRef.current) {
      window.clearTimeout(previewTransitionTimerRef.current);
      previewTransitionTimerRef.current = null;
    }
    const prevSpan = spans[activeSceneIndex - 1];
    const effectiveDur = Math.min(
      trans.durationSec,
      activeSpan.durationSec,
      prevSpan?.durationSec ?? trans.durationSec
    );
    const startAt = activeSpan.startSec;
    setIsPlaying(false);
    setGlobalTimeSec(startAt);
    globalTimeRef.current = startAt;
    previewTransitionStartRef.current = startAt;
    const rate = Math.max(0.25, playbackRateRef.current || 1);
    window.setTimeout(() => {
      setIsPlaying(true);
      previewTransitionTimerRef.current = window.setTimeout(() => {
        setIsPlaying(false);
        const endAt = Math.min(
          totalDurationSec,
          activeSpan.startSec + Math.min(activeSpan.durationSec, effectiveDur + 0.15)
        );
        setGlobalTimeSec(endAt);
        globalTimeRef.current = endAt;
        previewTransitionTimerRef.current = null;
        previewTransitionStartRef.current = null;
      }, Math.round(((effectiveDur + 0.35) / rate) * 1000));
    }, 40);
  }, [activeScene, activeSceneIndex, activeSpan, spans, totalDurationSec]);

  // Putar ulang adegan aktif dari awal.
  const handleReplayScene = useCallback(() => {
    if (!activeSpan) return;
    const start = activeSpan.startSec;
    setIsPlaying(false);
    setGlobalTimeSec(start);
    globalTimeRef.current = start;
    void gaplessAudio.startFromTimelinePosition(
      activeProject,
      start,
      playbackRateRef.current
    );
    window.setTimeout(() => setIsPlaying(true), 60);
  }, [activeProject, activeSpan]);

  const downloadSubtitleFile = useCallback(
    (format: 'srt' | 'vtt') => {
      const content = format === 'srt' ? buildSrt(activeProject) : buildVtt(activeProject);
      if (!content.trim()) {
        setErrorMessage(
          `Tidak ada subtitle atau narasi untuk diekspor ke ${format.toUpperCase()}.`
        );
        return;
      }
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'srt' ? srtFileName(activeProject.title) : vttFileName(activeProject.title);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    [activeProject]
  );

  const handleExportSrt = useCallback(() => downloadSubtitleFile('srt'), [downloadSubtitleFile]);
  const handleExportVtt = useCallback(() => downloadSubtitleFile('vtt'), [downloadSubtitleFile]);

  // Ubah durasi transisi adegan aktif langsung dari zona transisi di timeline.
  const handleChangeTransitionDuration = useCallback(
    (durationSec: number) => {
      const base = resolveSceneTransition(activeScene.transition);
      const next = Math.max(0.2, Math.min(2.5, Math.round(durationSec * 20) / 20));
      updateActiveScene({ transition: { ...base, durationSec: next } });
    },
    [activeScene, updateActiveScene]
  );

  // Drag-reorder adegan di sidebar.
  const handleReorderScenes = (from: number, to: number) => {
    if (from === to) return;
    const scenes = [...activeProject.scenes];
    if (from < 0 || from >= scenes.length || to < 0 || to >= scenes.length) return;
    const [moved] = scenes.splice(from, 1);
    scenes.splice(to, 0, moved);
    const nextIndex =
      activeSceneIndex === from
        ? to
        : from < activeSceneIndex && to >= activeSceneIndex
          ? activeSceneIndex - 1
          : from > activeSceneIndex && to <= activeSceneIndex
            ? activeSceneIndex + 1
            : activeSceneIndex;
    const nextProject = { ...activeProject, scenes };
    updateActiveProject(() => nextProject);
    const nextSpans = buildProjectTimeline(nextProject).spans;
    const sp = nextSpans[nextIndex];
    setActiveSceneIndex(nextIndex);
    if (sp) {
      setGlobalTimeSec(sp.startSec);
      globalTimeRef.current = sp.startSec;
    }
  };

  // Perbaikan otomatis sebelum render: isi subtitle, cue manual, dan durasi.
  const handleAutoFixProject = useCallback(() => {
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((scene, idx) => {
        let subtitle = scene.subtitle;
        const narration = scene.narrationText?.trim() ?? '';
        if (!subtitle.text?.trim() && narration) {
          subtitle = {
            ...subtitle,
            text: narration.length > 140 ? `${narration.slice(0, 137)}…` : narration,
          };
        }
        if (subtitle.timelineMode === 'manual' && (!subtitle.cues || subtitle.cues.length === 0)) {
          const source = (subtitle.text || narration || '').trim();
          if (source) {
            const parts = source
              .split(/(?<=[.!?])\s+|\s*[,;]\s+/)
              .map((p) => p.trim())
              .filter(Boolean);
            const chunks =
              parts.length > 1
                ? parts.slice(0, 4)
                : [source.slice(0, Math.ceil(source.length / 2)), source.slice(Math.ceil(source.length / 2))].filter(
                    (p) => p.trim()
                  );
            const dur = Math.max(1, scene.durationSec || 1);
            const totalChars = chunks.reduce((n, c) => n + c.length, 0) || 1;
            let cursor = 0;
            subtitle = {
              ...subtitle,
              cues: chunks.map((text, i) => {
                const share = Math.max(0.6, (text.length / totalChars) * dur);
                const start = cursor;
                const end = i === chunks.length - 1 ? dur : Math.min(dur, start + share);
                cursor = end;
                return { id: `cue-${idx}-${i}-${Date.now().toString(36)}`, start, end, text };
              }),
            };
          }
        }
        if (!subtitle.titleTag?.trim()) {
          subtitle = {
            ...subtitle,
            titleTag: `ADEGAN ${String(idx + 1).padStart(2, '0')} · ${(scene.yearLocation || 'KRONIK').toUpperCase()}`,
          };
        }
        const audioDur = scene.audio?.durationSec ?? 0;
        const durationSec =
          audioDur > 0.05
            ? Math.max(scene.durationSec || 0, Math.ceil((audioDur + 0.2) * 10) / 10)
            : scene.durationSec;
        return { ...scene, subtitle, durationSec };
      }),
    }));
  }, [updateActiveProject]);

  // Kecepatan putar editor: 0.25×–2× untuk mempercepat/memperlambat preview.
  const handleChangePlaybackRate = (rate: number) => {
    const next = Math.max(0.25, Math.min(2, Number.isFinite(rate) ? rate : 1));
    playbackRateRef.current = next;
    setPlaybackRate(next);
    if (isPlaying) {
      void gaplessAudio.startFromTimelinePosition(
        activeProject,
        globalTimeRef.current,
        next
      );
    }
  };

  // Layer & Keyframe operations
  const handleUploadBackgroundImage = async (file: File) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah media latar (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
        setBusyState({ message: `Mengunggah media latar (${file.name})...`, percent: pct });
      });
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Latar Komik';
      const existingBg = activeScene.layers.find(
        (l) =>
          l.layerRole === 'background' ||
          (l.layerRole === undefined && l.fitMode === 'cover')
      );

      if (existingBg) {
        updateActiveScene({
          layers: activeScene.layers.map((l) =>
            l.id === existingBg.id
              ? {
                  ...l,
                  name: cleanName,
                  imageSrc: res.url,
                  mediaType: isVideoSrc(res.url) || file.type.startsWith('video/') ? 'video' : 'image',
                  visible: true,
                  layerRole: 'background',
                  fitMode: 'cover',
                }
              : l
          ),
        });
        setSelectedLayerId(existingBg.id);
      } else {
        const layerId = `bg-layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const mediaType = isVideoSrc(res.url) || file.type.startsWith('video/') ? 'video' : 'image';
        const bgLayer = createDefaultLayer(
          layerId,
          cleanName,
          res.url,
          'cover',
          mediaType === 'video' ? 'none' : 'none',
          'background'
        );
        bgLayer.mediaType = mediaType;
        updateActiveScene({
          layers: [bgLayer, ...activeScene.layers],
        });
        setSelectedLayerId(layerId);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengunggah media latar adegan.'
      );
    } finally {
      setBusyState(null);
    }
  };

  const handleReplaceLayerImage = async (layerId: string, file: File) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengganti media layer (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
        setBusyState({ message: `Mengganti media layer (${file.name})...`, percent: pct });
      });
      const mediaType = isVideoSrc(res.url) || file.type.startsWith('video/') ? 'video' : 'image';
      handleUpdateLayer(layerId, { imageSrc: res.url, mediaType, visible: true });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengganti media layer.');
    } finally {
      setBusyState(null);
    }
  };

  const handleUploadLayerImages = async (files: FileList) => {
    if (!activeScene) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    setErrorMessage(null);
    setBusyState({
      message: `Mengunggah ${list.length} objek gambar...`,
      percent: 0,
      current: 0,
      total: list.length,
    });
    try {
      const uploadedLayers: SceneLayer[] = [];
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
          setBusyState({
            message: `Mengunggah objek (${i + 1}/${list.length}): ${file.name}`,
            percent: Math.round((i * 100 + pct) / list.length),
            current: i + 1,
            total: list.length,
          });
        });
        const layerId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const isVid = isVideoSrc(res.url) || file.type.startsWith('video/');
        // Uploaded files default to object layers; main comic backgrounds stay cover
        const layer = createDefaultLayer(
          layerId,
          file.name.replace(/\.[^.]+$/, ''),
          res.url,
          'contain',
          isVid ? 'none' : 'float',
          'object'
        );
        layer.mediaType = isVid ? 'video' : 'image';
        uploadedLayers.push(layer);
      }
      updateActiveScene({
        layers: [...activeScene.layers, ...uploadedLayers],
      });
      if (uploadedLayers.length > 0) {
        setSelectedLayerId(uploadedLayers[uploadedLayers.length - 1].id);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setBusyState(null);
    }
  };

  const handleGenerateAiImage = async (customPrompt?: string) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyMessage('Membuat ilustrasi komik AI...');
    try {
      const isMainBackground = !activeScene.layers.some(
        (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
      );
      const res = await generateComicImageOnServer({
        projectId: activeProject.id,
        sceneId: activeScene.id,
        narrationText: activeScene.narrationText,
        customVisualPrompt: customPrompt,
        stylePrompt: activeProject.comicStylePrompt,
        aspectRatio: activeProject.aspectRatio,
        provider: activeProject.aiImageProvider,
        storyContext: buildVisualStoryContext({
          project: activeProject,
          scene: activeScene,
          layer: { layerRole: isMainBackground ? 'background' : 'object' },
          shotNarration: customPrompt,
        }),
      });

      const layerId = `ai-layer-${Date.now()}`;
      const newLayer = createDefaultLayer(
        layerId,
        `Ilustrasi AI (${activeScene.title})`,
        res.imageUrl,
        isMainBackground ? 'cover' : 'contain',
        'none',
        isMainBackground ? 'background' : 'object'
      );
      updateActiveScene({
        layers: isMainBackground
          ? [newLayer, ...activeScene.layers]
          : [...activeScene.layers, newLayer],
      });
      setSelectedLayerId(layerId);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat ilustrasi komik AI.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUseAsset = (asset: { url: string; filename: string }) => {
    if (!activeScene) return;
    const lower = asset.filename.toLowerCase();
    const isAudio = /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(lower);
    if (isAudio) {
      updateActiveScene({
        audio: {
          src: asset.url,
          durationSec: activeScene.audio?.durationSec ?? 0,
          volume: activeScene.audio?.volume ?? 1,
          sourceType: 'uploaded',
        },
      });
      return;
    }
    handleInsertAsset(asset);
  };

  const handleInsertAsset = (asset: { url: string; filename: string }) => {
    const targetSceneId = assetPickerTarget?.sceneId ?? activeScene?.id;
    const targetLayerId = assetPickerTarget?.layerId;
    const targetShotId = assetPickerTarget?.shotId;
    const targetCueId = assetPickerTarget?.cueId;
    const cueStartSec = assetPickerTarget?.cueStartSec;
    const cueEndSec = assetPickerTarget?.cueEndSec;
    const audioOnly = Boolean(assetPickerTarget?.audioOnly);
    if (!targetSceneId) return;

    const lower = asset.filename.toLowerCase();
    const isAudio = /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(lower);
    const isVid = isVideoSrc(asset.url) || /\.(mp4|webm|mov|m4v)$/i.test(lower);
    const cleanName = asset.filename.replace(/\.[^.]+$/, '') || 'Aset';

    if (targetCueId && typeof cueStartSec === 'number' && typeof cueEndSec === 'number') {
      if (audioOnly && !isAudio) {
        setErrorMessage('Slot suara pecahan subtitle membutuhkan file audio.');
        setAssetPickerTarget(null);
        setAssetLibraryOpen(false);
        return;
      }
      if (!audioOnly && isAudio) {
        setErrorMessage('Slot visual pecahan subtitle membutuhkan file gambar atau video.');
        setAssetPickerTarget(null);
        setAssetLibraryOpen(false);
        return;
      }

      const startSec = Math.round(Math.max(0, cueStartSec) * 100) / 100;
      const endSec = Math.round(Math.max(startSec + 0.1, cueEndSec) * 100) / 100;

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== targetSceneId) return sc;
          if (audioOnly) {
            const audioObj: SceneAudioObject = {
              id: `audio-cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: cleanName,
              src: asset.url,
              kind: 'sfx',
              volume: 1,
              startSec,
              durationSec: null,
              fadeInSec: 0,
              fadeOutSec: 0,
              loop: false,
              muted: false,
              cueId: targetCueId,
            };
            return {
              ...sc,
              audioObjects: [...(sc.audioObjects || []), audioObj],
            };
          }
          const layerId = `layer-cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const newLayer = createDefaultLayer(
            layerId,
            cleanName,
            asset.url,
            'contain',
            'none',
            'object'
          );
          newLayer.mediaType = isVid ? 'video' : 'image';
          newLayer.visibleFromSec = startSec;
          newLayer.visibleToSec = endSec;
          newLayer.cueId = targetCueId;
          return {
            ...sc,
            layers: [...sc.layers, newLayer],
          };
        }),
      }));

      setAssetPickerTarget(null);
      setAssetLibraryOpen(false);
      return;
    }

    if (isAudio && (targetShotId || targetLayerId)) {
      setErrorMessage('Slot visual shot membutuhkan file gambar atau video, bukan audio.');
      setAssetPickerTarget(null);
      setAssetLibraryOpen(false);
      return;
    }

    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) => {
        if (sc.id !== targetSceneId) return sc;
        if (isAudio) {
          return {
            ...sc,
            audio: {
              src: asset.url,
              durationSec: sc.audio?.durationSec ?? 0,
              volume: sc.audio?.volume ?? 1,
              sourceType: 'uploaded',
            },
          };
        }
        return applyVisualToScene(sc, {
          url: asset.url,
          mediaType: isVid ? 'video' : 'image',
          labelName: asset.filename,
          targetLayerId,
          shotId: targetShotId,
        }).scene;
      }),
    }));

    setAssetPickerTarget(null);
    setAssetLibraryOpen(false);
  };

  const handleUpdateLayer = (layerId: string, patch: Partial<SceneLayer>) => {
    if (!activeScene) return;
    updateActiveScene({
      layers: activeScene.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
    });
  };

  const handleMoveLayer = (layerId: string, dir: -1 | 1) => {
    if (!activeScene) return;
    const idx = activeScene.layers.findIndex((l) => l.id === layerId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= activeScene.layers.length) return;
    const copy = [...activeScene.layers];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    updateActiveScene({ layers: copy });
  };

  const handleReorderLayer = (fromIdx: number, toIdx: number) => {
    if (!activeScene || fromIdx === toIdx) return;
    const layers = [...activeScene.layers];
    if (fromIdx < 0 || fromIdx >= layers.length || toIdx < 0 || toIdx >= layers.length) return;
    const [moved] = layers.splice(fromIdx, 1);
    layers.splice(toIdx, 0, moved);
    updateActiveScene({ layers });
  };

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      if (!activeScene) return;
      const remaining = activeScene.layers.filter((l) => l.id !== layerId);
      updateActiveScene({ layers: remaining });
      if (selectedLayerId === layerId) {
        setSelectedLayerId(remaining[0]?.id ?? null);
      }
    },
    [activeScene, selectedLayerId, updateActiveScene]
  );

  // Penanganan tombol Delete/Backspace ada di bawah, setelah semua handler
  // hapus objek (layer, teks, suara) didefinisikan.

  const handleUpsertKeyframeAtTime = (
    objectId: string,
    patch: Partial<LayerKeyframe>,
    timeOverride?: number,
    forceCreate = false,
    preferPlayhead = false,
    extraObjPatch?: { widthPct?: number; heightPct?: number }
  ) => {
    if (!activeScene) return;
    const layer = activeScene.layers.find((l) => l.id === objectId);
    const text = !layer ? (activeScene.textOverlays || []).find((t) => t.id === objectId) : null;
    const shape = !layer && !text
      ? (activeScene.shapes || []).find((sh) => sh.id === objectId) ?? null
      : null;
    const keyframes = layer?.keyframes ?? text?.keyframes ?? shape?.keyframes ?? [];
    if (!layer && !text && !shape) return;

    const roundedT = Math.round((timeOverride ?? localTimeSec) * 10) / 10;

    // Jika ada keyframe terpilih milik objek ini, edit keyframe tersebut saja.
    // Saat interaksi langsung di kanvas (preferPlayhead), gunakan keyframe terpilih
    // hanya jika memang berada di posisi playhead saat ini agar objek tidak melompat.
    const rawSelectedKf =
      !forceCreate && selectedKeyframeId
        ? keyframes.find((k) => k.id === selectedKeyframeId)
        : undefined;
    const selectedKf =
      rawSelectedKf && (!preferPlayhead || Math.abs(rawSelectedKf.time - roundedT) < 0.15)
        ? rawSelectedKf
        : undefined;

    // Mode auto-keyframe OFF: jangan buat keyframe baru; perubahan diterapkan ke
    // semua keyframe yang ada (atau nilai dasar jika belum ada keyframe),
    // KECUALI bila ada keyframe terpilih (edit titik itu saja).
    if (!autoKeyframeRef.current && !forceCreate && !selectedKf) {
      const mergePatch = (kf: LayerKeyframe) => ({ ...kf, ...patch });
      if (layer) {
        if (keyframes.length === 0) {
          const baseKf: LayerKeyframe = {
            id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            time: 0,
            x: patch.x ?? 50,
            y: patch.y ?? 50,
            scale: patch.scale ?? 1,
            scaleX: patch.scaleX ?? 1,
            scaleY: patch.scaleY ?? 1,
            rotation: patch.rotation ?? 0,
            opacity: patch.opacity ?? 1,
            easing: patch.easing ?? 'easeInOut',
          };
          handleUpdateLayer(objectId, { keyframes: [baseKf] });
        } else {
          handleUpdateLayer(objectId, { keyframes: keyframes.map(mergePatch) });
        }
      } else if (text) {
        let nextKfs = keyframes;
        if (keyframes.length === 0) {
          if (
            patch.scale != null ||
            patch.scaleX != null ||
            patch.scaleY != null ||
            patch.x != null ||
            patch.y != null ||
            patch.rotation != null
          ) {
            nextKfs = [
              {
                id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                time: 0,
                x: patch.x ?? text.xPct ?? 50,
                y: patch.y ?? text.yPct ?? 50,
                scale: patch.scale ?? 1,
                scaleX: patch.scaleX ?? 1,
                scaleY: patch.scaleY ?? 1,
                rotation: patch.rotation ?? 0,
                opacity: patch.opacity ?? 1,
                easing: patch.easing ?? 'easeInOut',
              },
            ];
          }
        } else {
          nextKfs = keyframes.map(mergePatch);
        }
        const next = (activeScene.textOverlays || []).map((t) =>
          t.id === objectId
            ? {
                ...t,
                ...(extraObjPatch?.widthPct != null ? { widthPct: extraObjPatch.widthPct } : {}),
                ...(patch.x != null ? { xPct: patch.x } : {}),
                ...(patch.y != null ? { yPct: patch.y } : {}),
                keyframes: nextKfs,
              }
            : t
        );
        updateActiveScene({ textOverlays: next });
      } else if (shape) {
        let nextKfs = keyframes;
        if (keyframes.length === 0) {
          if (
            patch.scale != null ||
            patch.scaleX != null ||
            patch.scaleY != null ||
            patch.rotation != null
          ) {
            nextKfs = [
              {
                id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                time: 0,
                x: patch.x ?? shape.xPct ?? 50,
                y: patch.y ?? shape.yPct ?? 50,
                scale: patch.scale ?? 1,
                scaleX: patch.scaleX ?? 1,
                scaleY: patch.scaleY ?? 1,
                rotation: patch.rotation ?? 0,
                opacity: patch.opacity ?? 1,
                easing: patch.easing ?? 'easeInOut',
              },
            ];
          }
        } else {
          nextKfs = keyframes.map(mergePatch);
        }
        updateActiveScene({
          shapes: (activeScene.shapes || []).map((sh) =>
            sh.id === objectId
              ? {
                  ...sh,
                  ...(extraObjPatch?.widthPct != null ? { widthPct: extraObjPatch.widthPct } : {}),
                  ...(extraObjPatch?.heightPct != null ? { heightPct: extraObjPatch.heightPct } : {}),
                  ...(patch.x != null ? { xPct: patch.x } : {}),
                  ...(patch.y != null ? { yPct: patch.y } : {}),
                  keyframes: nextKfs,
                }
              : sh
          ),
        });
      }
      return;
    }

    // Cocokkan keyframe di slot waktu yang sama (toleransi kecil untuk rounding).
    // Pilih yang paling dekat bila ada beberapa dalam toleransi, agar tidak
    // mengubah keyframe lain yang waktunya berdekatan.
    const candidates = keyframes.filter((k) => Math.abs(k.time - roundedT) < 0.03);
    const existing = candidates.length
      ? candidates.reduce((a, b) =>
          Math.abs(a.time - roundedT) <= Math.abs(b.time - roundedT) ? a : b
        )
      : undefined;

    const applyKfs = (nextKfs: LayerKeyframe[]) => {
      if (layer) {
        handleUpdateLayer(objectId, { keyframes: nextKfs });
      } else if (text) {
        const next = (activeScene.textOverlays || []).map((t) =>
          t.id === objectId
            ? {
                ...t,
                ...(extraObjPatch?.widthPct != null ? { widthPct: extraObjPatch.widthPct } : {}),
                ...(nextKfs.length <= 1 && patch.x != null ? { xPct: patch.x } : {}),
                ...(nextKfs.length <= 1 && patch.y != null ? { yPct: patch.y } : {}),
                keyframes: nextKfs,
              }
            : t
        );
        updateActiveScene({ textOverlays: next });
      } else if (shape) {
        updateActiveScene({
          shapes: (activeScene.shapes || []).map((sh) =>
            sh.id === objectId
              ? {
                  ...sh,
                  ...(extraObjPatch?.widthPct != null ? { widthPct: extraObjPatch.widthPct } : {}),
                  ...(extraObjPatch?.heightPct != null ? { heightPct: extraObjPatch.heightPct } : {}),
                  ...(nextKfs.length <= 1 && patch.x != null ? { xPct: patch.x } : {}),
                  ...(nextKfs.length <= 1 && patch.y != null ? { yPct: patch.y } : {}),
                  keyframes: nextKfs,
                }
              : sh
          ),
        });
      }
    };

    if (selectedKf) {
      const nextKfs = keyframes.map((k) =>
        k.id === selectedKf.id ? { ...k, ...patch } : k
      );
      applyKfs(nextKfs);
      setSelectedKeyframeId(selectedKf.id);
    } else if (existing && !forceCreate) {
      const nextKfs = keyframes.map((k) =>
        k.id === existing.id ? { ...k, ...patch } : k
      );
      applyKfs(nextKfs);
      setSelectedKeyframeId(existing.id);
    } else {
      // Ambil nilai dasar dari evaluasi interpolasi saat ini bila sudah ada keyframe
      // (agar menambah titik di tengah animasi tidak membuat properti lain melompat).
      const evaluated =
        keyframes.length > 0 ? evaluateKeyframesAtTime(keyframes, roundedT) : null;
      const orderedKfs = [...keyframes].sort((a, b) => a.time - b.time);
      const previousKf =
        orderedKfs.filter((k) => k.time < roundedT - 0.001).pop() ?? orderedKfs[0];
      const base = evaluated
        ? {
            x: evaluated.xPct,
            y: evaluated.yPct,
            scale: evaluated.scale,
            scaleX: evaluated.scaleX,
            scaleY: evaluated.scaleY,
            rotation: evaluated.rotationDeg,
            opacity: evaluated.opacity,
            easing: previousKf?.easing ?? ('easeInOut' as const),
          }
        : {
            x: text?.xPct ?? shape?.xPct ?? 50,
            y: text?.yPct ?? shape?.yPct ?? 50,
            scale: 1,
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            opacity: 1,
            easing: 'easeInOut' as const,
          };
      const newKf: LayerKeyframe = {
        id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        time: roundedT,
        x: patch.x ?? Math.round(base.x * 10) / 10,
        y: patch.y ?? Math.round(base.y * 10) / 10,
        scale: patch.scale ?? Math.round(base.scale * 100) / 100,
        scaleX: patch.scaleX ?? Math.round(base.scaleX * 100) / 100,
        scaleY: patch.scaleY ?? Math.round(base.scaleY * 100) / 100,
        rotation: patch.rotation ?? Math.round(base.rotation),
        opacity: patch.opacity ?? Math.round(base.opacity * 100) / 100,
        easing: patch.easing ?? base.easing,
        ...(patch.bezierCp ? { bezierCp: patch.bezierCp } : {}),
      };
      const nextKfs = [...keyframes, newKf].sort((a, b) => a.time - b.time);
      applyKfs(nextKfs);
      setSelectedKeyframeId(newKf.id);
    }
  };

  const handleUpdateKeyframeTime = (
    objectId: string,
    keyframeId: string,
    timeSec: number
  ) => {
    if (!activeScene) return;
    const layer = activeScene.layers.find((l) => l.id === objectId);
    const text = !layer ? (activeScene.textOverlays || []).find((t) => t.id === objectId) : null;
    const shape = !layer && !text
      ? (activeScene.shapes || []).find((sh) => sh.id === objectId) ?? null
      : null;
    const keyframes = layer?.keyframes ?? text?.keyframes ?? shape?.keyframes ?? [];
    if (!layer && !text && !shape) return;
    const sceneDuration = getEffectiveSceneDuration(
      activeScene,
      activeProject.audioSettings.autoFitSceneDuration
    );
    const clamped = Math.max(0, Math.min(sceneDuration, timeSec));
    const nextKfs = keyframes
      .map((k) =>
        k.id === keyframeId
          ? { ...k, time: Math.round(clamped * 100) / 100 }
          : k
      )
      .sort((a, b) => a.time - b.time);
    if (layer) {
      handleUpdateLayer(objectId, { keyframes: nextKfs });
    } else if (text) {
      const next = (activeScene.textOverlays || []).map((t) =>
        t.id === objectId ? { ...t, keyframes: nextKfs } : t
      );
      updateActiveScene({ textOverlays: next });
    } else if (shape) {
      updateActiveScene({
        shapes: (activeScene.shapes || []).map((sh) =>
          sh.id === objectId ? { ...sh, keyframes: nextKfs } : sh
        ),
      });
    }
  };

  const handleDeleteKeyframe = (kfId: string) => {
    if (!activeScene) return;
    // Cari pemilik keyframe berdasarkan id (lebih andal daripada tab aktif).
    const layer = activeScene.layers.find((l) => l.keyframes.some((k) => k.id === kfId));
    const text = !layer
      ? (activeScene.textOverlays || []).find((t) => (t.keyframes || []).some((k) => k.id === kfId))
      : null;
    const shape = !layer && !text
      ? (activeScene.shapes || []).find((sh) => (sh.keyframes || []).some((k) => k.id === kfId)) ?? null
      : null;
    const targetId = layer?.id ?? text?.id ?? shape?.id ?? null;
    if (!targetId) return;
    if (layer) {
      if (layer.keyframes.length <= 1) return;
      const nextKfs = layer.keyframes.filter((k) => k.id !== kfId);
      handleUpdateLayer(targetId, { keyframes: nextKfs });
      setSelectedKeyframeId(nextKfs[0]?.id ?? null);
    } else if (text) {
      if ((text.keyframes || []).length <= 1) return;
      const nextKfs = (text.keyframes || []).filter((k) => k.id !== kfId);
      const next = (activeScene.textOverlays || []).map((t) =>
        t.id === targetId ? { ...t, keyframes: nextKfs } : t
      );
      updateActiveScene({ textOverlays: next });
      setSelectedKeyframeId(nextKfs[0]?.id ?? null);
    } else if (shape) {
      if ((shape.keyframes || []).length <= 1) return;
      const nextKfs = (shape.keyframes || []).filter((k) => k.id !== kfId);
      updateActiveScene({
        shapes: (activeScene.shapes || []).map((sh) =>
          sh.id === targetId ? { ...sh, keyframes: nextKfs } : sh
        ),
      });
      setSelectedKeyframeId(nextKfs[0]?.id ?? null);
    }
  };

  const handleUpdateObjectKeyframes = useCallback(
    (objectId: string, nextKeyframes: LayerKeyframe[]) => {
      if (!activeScene) return;
      const sorted = [...nextKeyframes].sort((a, b) => a.time - b.time);
      if (activeScene.layers.some((l) => l.id === objectId)) {
        handleUpdateLayer(objectId, { keyframes: sorted });
      } else if ((activeScene.textOverlays || []).some((t) => t.id === objectId)) {
        updateActiveScene({
          textOverlays: (activeScene.textOverlays || []).map((t) =>
            t.id === objectId ? { ...t, keyframes: sorted } : t
          ),
        });
      } else if ((activeScene.shapes || []).some((sh) => sh.id === objectId)) {
        updateActiveScene({
          shapes: (activeScene.shapes || []).map((sh) =>
            sh.id === objectId ? { ...sh, keyframes: sorted } : sh
          ),
        });
      }
    },
    [activeScene, handleUpdateLayer, updateActiveScene]
  );

  const handleResetKeyframes = (objectId: string) => {
    if (!activeScene) return;
    const text = (activeScene.textOverlays || []).find((t) => t.id === objectId);
    const resetKf: LayerKeyframe = {
      id: `${objectId}-kf-reset-${Date.now()}`,
      time: 0,
      x: 50,
      y: text ? text.yPct : 50,
      scale: 1,
      rotation: 0,
      opacity: 1,
      easing: 'easeInOut',
    };
    if (text) {
      const next = (activeScene.textOverlays || []).map((t) =>
        t.id === objectId ? { ...t, keyframes: [resetKf] } : t
      );
      updateActiveScene({ textOverlays: next });
    } else {
      handleUpdateLayer(objectId, { keyframes: [resetKf] });
    }
    setSelectedKeyframeId(resetKf.id);
    handleScrubLocal(0);
  };

  const handleClearKeyframes = useCallback(() => {
    if (!activeScene) return;
    const mk = (base: { x: number; y: number; scale: number; scaleX?: number; scaleY?: number; rotation: number; opacity: number }): LayerKeyframe => ({
      id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time: 0,
      x: Math.round(base.x * 10) / 10,
      y: Math.round(base.y * 10) / 10,
      scale: Math.round(base.scale * 100) / 100,
      scaleX: Math.round((base.scaleX ?? 1) * 100) / 100,
      scaleY: Math.round((base.scaleY ?? 1) * 100) / 100,
      rotation: Math.round(base.rotation),
      opacity: Math.round(base.opacity * 100) / 100,
      easing: 'easeInOut',
    });

    if (selectedShapeId) {
      const sh = (activeScene.shapes || []).find((s) => s.id === selectedShapeId);
      if (!sh) return;
      const kf = (sh.keyframes && sh.keyframes.length > 0)
        ? evaluateKeyframesAtTime(sh.keyframes, localTimeSec)
        : null;
      const base = {
        x: kf?.xPct ?? sh.xPct ?? 50,
        y: kf?.yPct ?? sh.yPct ?? 50,
        scale: (sh.scale ?? 1) * (kf?.scale ?? 1),
        rotation: (sh.rotationDeg ?? 0) + (kf?.rotationDeg ?? 0),
        opacity: kf?.opacity ?? 1,
      };
      const kept = mk(base);
      handleUpdateShape(selectedShapeId, {
        xPct: base.x,
        yPct: base.y,
        scale: base.scale,
        rotationDeg: base.rotation,
        keyframes: [kept],
      });
      setSelectedKeyframeId(kept.id);
    } else if (selectedTextId) {
      const t = (activeScene.textOverlays || []).find((x) => x.id === selectedTextId);
      if (!t) return;
      const kf = (t.keyframes && t.keyframes.length > 0)
        ? evaluateKeyframesAtTime(t.keyframes, localTimeSec)
        : null;
      const base = {
        x: kf?.xPct ?? t.xPct ?? 50,
        y: kf?.yPct ?? t.yPct ?? 50,
        scale: kf?.scale ?? 1,
        scaleX: kf?.scaleX ?? 1,
        scaleY: kf?.scaleY ?? 1,
        rotation: kf?.rotationDeg ?? 0,
        opacity: kf?.opacity ?? 1,
      };
      const kept = mk(base);
      const next = (activeScene.textOverlays || []).map((x) =>
        x.id === selectedTextId ? { ...x, xPct: base.x, yPct: base.y, keyframes: [kept] } : x
      );
      updateActiveScene({ textOverlays: next });
      setSelectedKeyframeId(kept.id);
    } else if (selectedLayerId) {
      const layer = activeScene.layers.find((l) => l.id === selectedLayerId);
      if (!layer) return;
      const tr = evaluateLayerAtTime(layer, activeScene, localTimeSec);
      const kept = mk({
        x: tr.xPct,
        y: tr.yPct,
        scale: tr.scale,
        scaleX: tr.scaleX,
        scaleY: tr.scaleY,
        rotation: tr.rotationDeg,
        opacity: tr.opacity,
      });
      handleUpdateLayer(selectedLayerId, { keyframes: [kept] });
      setSelectedKeyframeId(kept.id);
    }
  }, [activeScene, selectedLayerId, selectedShapeId, selectedTextId, localTimeSec]);

  const handleUpsertCameraKeyframeAtTime = useCallback(
    (
      patch: Partial<CameraRig> & {
        easing?: KeyframeEasing;
        bezierCp?: [number, number, number, number];
      } = {},
      timeOverride?: number,
      forceCreate = false
    ) => {
      if (!activeScene) return;
      const sceneDuration =
        activeSpan?.durationSec ??
        getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration);
      const roundedT =
        Math.round(Math.max(0, Math.min(sceneDuration, timeOverride ?? localTimeSec)) * 10) / 10;
      const kfs = [...(activeScene.cameraKeyframes ?? [])].sort((a, b) => a.time - b.time);

      if (!autoKeyframeRef.current && !forceCreate && kfs.length > 0) {
        const selectedKf = selectedCameraKfId
          ? kfs.find((k) => k.id === selectedCameraKfId)
          : undefined;
        if (selectedKf) {
          updateActiveScene({
            cameraKeyframes: kfs.map((k) => (k.id === selectedKf.id ? { ...k, ...patch } : k)),
          });
          setSelectedCameraKfId(selectedKf.id);
        } else {
          updateActiveScene({
            cameraKeyframes: kfs.map((k) => ({ ...k, ...patch })),
          });
        }
        return;
      }

      const existing = !forceCreate
        ? kfs.find((k) => Math.abs(k.time - roundedT) < 0.04)
        : undefined;
      if (existing) {
        updateActiveScene({
          cameraKeyframes: kfs.map((k) => (k.id === existing.id ? { ...k, ...patch } : k)),
        });
        setSelectedCameraKfId(existing.id);
        return;
      }

      const evaluated = evaluateCameraAtTime(activeScene, roundedT);
      const baseRig = activeScene.camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
      const initialList: CameraKeyframe[] =
        kfs.length === 0 && roundedT > 0.05
          ? [
              {
                id: `cam-kf-${Date.now()}-0`,
                time: 0,
                panX: baseRig.panX,
                panY: baseRig.panY,
                zoom: baseRig.zoom,
                tilt: baseRig.tilt,
                easing: 'easeInOut',
              },
            ]
          : kfs;

      const newKf: CameraKeyframe = {
        id: `cam-kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        time: roundedT,
        panX: patch.panX ?? Math.round(evaluated.panX * 10) / 10,
        panY: patch.panY ?? Math.round(evaluated.panY * 10) / 10,
        zoom: patch.zoom ?? Math.round(evaluated.zoom * 100) / 100,
        tilt: patch.tilt ?? Math.round(evaluated.tilt * 10) / 10,
        easing: patch.easing ?? 'easeInOut',
        ...(patch.bezierCp ? { bezierCp: patch.bezierCp } : {}),
      };

      const nextKfs = [...initialList, newKf].sort((a, b) => a.time - b.time);
      updateActiveScene({ cameraKeyframes: nextKfs });
      setSelectedCameraKfId(newKf.id);
    },
    [
      activeScene,
      activeSpan,
      activeProject.audioSettings.autoFitSceneDuration,
      localTimeSec,
      selectedCameraKfId,
      updateActiveScene,
    ]
  );

  const handleUpdateCameraKeyframeTime = useCallback(
    (kfId: string, timeSec: number) => {
      if (!activeScene) return;
      const sceneDuration =
        activeSpan?.durationSec ??
        getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration);
      const clamped = Math.round(Math.max(0, Math.min(sceneDuration, timeSec)) * 100) / 100;
      const nextKfs = (activeScene.cameraKeyframes ?? [])
        .map((k) => (k.id === kfId ? { ...k, time: clamped } : k))
        .sort((a, b) => a.time - b.time);
      updateActiveScene({ cameraKeyframes: nextKfs });
    },
    [activeScene, activeSpan, activeProject.audioSettings.autoFitSceneDuration, updateActiveScene]
  );

  const handleDeleteCameraKeyframe = useCallback(
    (kfId: string) => {
      if (!activeScene) return;
      const nextKfs = (activeScene.cameraKeyframes ?? []).filter((k) => k.id !== kfId);
      updateActiveScene({ cameraKeyframes: nextKfs });
      if (selectedCameraKfId === kfId) {
        setSelectedCameraKfId(nextKfs[0]?.id ?? null);
      }
    },
    [activeScene, selectedCameraKfId, updateActiveScene]
  );

  const handleClearCameraKeyframes = useCallback(() => {
    if (!activeScene) return;
    updateActiveScene({ cameraKeyframes: [] });
    setSelectedCameraKfId(null);
  }, [activeScene, updateActiveScene]);

  const handleUpdateCameraDirect = useCallback(
    (patch: Partial<CameraRig>) => {
      if (!activeScene) return;
      if ((activeScene.cameraKeyframes?.length ?? 0) > 0) {
        handleUpsertCameraKeyframeAtTime(patch, undefined, false);
      } else {
        const base = activeScene.camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
        updateActiveScene({ camera: { ...base, ...patch } });
      }
    },
    [activeScene, handleUpsertCameraKeyframeAtTime, updateActiveScene]
  );

  const handleUpdateSubtitle = (patch: Partial<SubtitleConfig>) => {
    if (!activeScene) return;
    // Konten subtitle (teks/cue/timing) selalu per-adegan. Semua style & properti subtitle selalu sama di semua adegan.
    const { cues, timelineMode, text, titleTag, ...stylePatch } = patch;
    const hasContentChange =
      cues !== undefined || timelineMode !== undefined || text !== undefined || titleTag !== undefined;
    const hasStyleChange = Object.keys(stylePatch).length > 0;
    if (!hasContentChange && !hasStyleChange) return;

    updateActiveProject((proj) => {
      let nextScenes = proj.scenes;
      if (hasContentChange) {
        nextScenes = nextScenes.map((sc) =>
          sc.id === activeScene.id
            ? { ...sc, subtitle: { ...(sc.subtitle || {}), ...patch } }
            : sc
        );
      }
      if (hasStyleChange) {
        nextScenes = syncSubtitleStyleAcrossScenes(nextScenes, stylePatch);
      }
      return {
        ...proj,
        globalSubtitleEnabled: true,
        scenes: nextScenes,
      };
    });
  };

  const handleAddTextOverlay = (sceneIdx?: number) => {
    const targetIdx = sceneIdx ?? activeSceneIndex;
    const targetScene = activeProject.scenes[targetIdx];
    if (!targetScene) return;
    const overlay = createDefaultTextOverlay(targetScene.title || 'Teks', '');
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, idx) =>
        idx === targetIdx
          ? { ...sc, textOverlays: [...(sc.textOverlays || []), overlay] }
          : sc
      ),
    }));
    setActiveSceneIndex(targetIdx);
    setSelectedTextId(overlay.id);
    setSelectedLayerId(null);
    setSelectedShapeId(null);
    setActiveTab('text');
  };

  const handleSelectTextInScene = useCallback(
    (sceneIdx: number, textId: string) => {
      const targetScene = activeProject.scenes[sceneIdx];
      const sp = spans[sceneIdx];
      const firstVisible = resolveObjectFirstVisibleTimeSec(
        targetScene,
        { kind: 'text', id: textId },
        sp?.durationSec
      );
      selectSceneAtLocalTime(sceneIdx, firstVisible);
      setSelectedTextId(textId);
      setSelectedLayerId(null);
      setSelectedShapeId(null);
      setMultiSelection([]);
      setActiveTab('text');
    },
    [activeProject.scenes, spans, selectSceneAtLocalTime]
  );

  const handleUpdateTextOverlay = (textId: string, patch: Partial<TitleConfig>) => {
    if (!activeScene) return;
    const next = (activeScene.textOverlays || []).map((t) =>
      t.id === textId ? { ...t, ...patch } : t
    );
    updateActiveScene({ textOverlays: next });
  };

  const handleDeleteTextOverlay = (textId: string) => {
    if (!activeScene) return;
    const next = (activeScene.textOverlays || []).filter((t) => t.id !== textId);
    updateActiveScene({ textOverlays: next });
    if (selectedTextId === textId) setSelectedTextId(next[0]?.id ?? null);
  };

  const handleAddShapePreset = (kind: SceneShapeKind, sceneIdx?: number) => {
    const targetIdx = sceneIdx ?? activeSceneIndex;
    const targetScene = activeProject.scenes[targetIdx];
    if (!targetScene) return;
    const shape = createShapeOverlayFromPreset(kind);
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, idx) =>
        idx === targetIdx ? { ...sc, shapes: [...(sc.shapes || []), shape] } : sc
      ),
    }));
    const dur = spans[targetIdx]?.durationSec || targetScene.durationSec || 6;
    const curLocal =
      targetIdx === activeSceneIndex
        ? Math.max(0, globalTimeSec - (spans[targetIdx]?.startSec ?? 0))
        : 0;
    if (isAnimatedPresentationShape(shape) && curLocal < 0.12) {
      selectSceneAtLocalTime(targetIdx, Math.min(Math.max(0.7, dur * 0.4), 1.6));
    } else if (targetIdx !== activeSceneIndex) {
      selectSceneAtLocalTime(targetIdx, 0);
    }
    setSelectedShapeId(shape.id);
    setSelectedLayerId(null);
    setSelectedTextId(null);
    setSelectedAudioId(null);
    setSelectedGroupId(null);
    setActiveTab('shape');
  };

  const handleAddShapeOverlay = (sceneIdx?: number) => {
    handleAddShapePreset('rectangle', sceneIdx);
  };

  const handleSelectShapeInScene = useCallback(
    (sceneIdx: number, shapeId: string) => {
      const targetScene = activeProject.scenes[sceneIdx];
      const sp = spans[sceneIdx];
      const firstVisible = resolveObjectFirstVisibleTimeSec(
        targetScene,
        { kind: 'shape', id: shapeId },
        sp?.durationSec
      );
      selectSceneAtLocalTime(sceneIdx, firstVisible);
      setSelectedShapeId(shapeId);
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedAudioId(null);
      setMultiSelection([]);
      setActiveTab('shape');
    },
    [activeProject.scenes, spans, selectSceneAtLocalTime]
  );

  const handleUpdateShape = (shapeId: string, patch: Partial<SceneShapeOverlay>) => {
    if (!activeScene) return;
    updateActiveScene({
      shapes: (activeScene.shapes || []).map((s) =>
        s.id === shapeId ? { ...s, ...patch } : s
      ),
    });
  };

  const handleDeleteShape = (shapeId: string) => {
    if (!activeScene) return;
    const next = (activeScene.shapes || []).filter((s) => s.id !== shapeId);
    updateActiveScene({ shapes: next });
    if (selectedShapeId === shapeId) setSelectedShapeId(next[0]?.id ?? null);
  };

  const handleAddGroup = (sceneIdx?: number) => {
    const targetIdx = sceneIdx ?? activeSceneIndex;
    const targetScene = activeProject.scenes[targetIdx];
    if (!targetScene) return;
    const group: SceneGroup = {
      id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Grup ${(targetScene.groups || []).length + 1}`,
      collapsed: false,
    };
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, idx) =>
        idx === targetIdx ? { ...sc, groups: [...(sc.groups || []), group] } : sc
      ),
    }));
    setActiveSceneIndex(targetIdx);
    setSelectedGroupId(group.id);
    setSelectedLayerId(null);
    setSelectedTextId(null);
    setSelectedAudioId(null);
    setSelectedShapeId(null);
    setActiveTab('group');
  };

  const handleSelectGroupInScene = useCallback(
    (sceneIdx: number, groupId: string) => {
      const targetScene = activeProject.scenes[sceneIdx];
      const sp = spans[sceneIdx];
      const firstVisible = resolveObjectFirstVisibleTimeSec(
        targetScene,
        { kind: 'group', id: groupId },
        sp?.durationSec
      );
      selectSceneAtLocalTime(sceneIdx, firstVisible);
      setSelectedGroupId(groupId);
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedAudioId(null);
      setSelectedShapeId(null);
      setActiveTab('group');
    },
    [activeProject.scenes, spans, selectSceneAtLocalTime]
  );

  const handleUpdateGroup = (groupId: string, patch: Partial<SceneGroup>) => {
    if (!activeScene) return;
    updateActiveScene({
      groups: (activeScene.groups || []).map((g) =>
        g.id === groupId ? { ...g, ...patch } : g
      ),
    });
  };

  /** Hapus grup beserta seluruh objek anggotanya. */
  const handleDeleteGroup = (groupId: string) => {
    if (!activeScene) return;
    const deletedLayerIds = new Set(activeScene.layers.filter((l) => l.groupId === groupId).map((l) => l.id));
    const deletedTextIds = new Set((activeScene.textOverlays || []).filter((t) => t.groupId === groupId).map((t) => t.id));
    const deletedShapeIds = new Set((activeScene.shapes || []).filter((s) => s.groupId === groupId).map((s) => s.id));
    updateActiveScene({
      groups: (activeScene.groups || []).filter((g) => g.id !== groupId),
      layers: activeScene.layers.filter((l) => l.groupId !== groupId),
      textOverlays: (activeScene.textOverlays || []).filter((t) => t.groupId !== groupId),
      shapes: (activeScene.shapes || []).filter((s) => s.groupId !== groupId),
    });
    if (selectedGroupId === groupId) setSelectedGroupId(null);
    if (selectedLayerId && deletedLayerIds.has(selectedLayerId)) setSelectedLayerId(null);
    if (selectedTextId && deletedTextIds.has(selectedTextId)) setSelectedTextId(null);
    if (selectedShapeId && deletedShapeIds.has(selectedShapeId)) setSelectedShapeId(null);
    setMultiSelection((prev) => prev.filter((m) => {
      if (m.type === 'layer') return !deletedLayerIds.has(m.id);
      if (m.type === 'text') return !deletedTextIds.has(m.id);
      return !deletedShapeIds.has(m.id);
    }));
  };

  type CanvasGroupMember = {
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

  /** Tambah/perbarui keyframe posisi/skala pada waktu pemutar saat ini. */
  const upsertGroupKeyframe = (
    kfs: LayerKeyframe[],
    time: number,
    patch: Partial<Pick<LayerKeyframe, 'x' | 'y' | 'scale' | 'scaleX' | 'scaleY'>>
  ): LayerKeyframe[] => {
    const existing = kfs.find((k) => Math.abs(k.time - time) < 0.15);
    if (existing) {
      return kfs.map((k) => (k.id === existing.id ? { ...k, ...patch } : k));
    }
    const base = kfs.length > 0 ? evaluateKeyframesAtTime(kfs, time) : null;
    const next: LayerKeyframe = {
      id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time,
      x: patch.x ?? Math.round((base?.xPct ?? 50) * 10) / 10,
      y: patch.y ?? Math.round((base?.yPct ?? 50) * 10) / 10,
      scale: patch.scale ?? Math.round((base?.scale ?? 1) * 100) / 100,
      scaleX: patch.scaleX ?? Math.round((base?.scaleX ?? 1) * 100) / 100,
      scaleY: patch.scaleY ?? Math.round((base?.scaleY ?? 1) * 100) / 100,
      rotation: base?.rotationDeg ?? 0,
      opacity: base?.opacity ?? 1,
      easing: 'easeInOut',
    };
    return [...kfs, next].sort((a, b) => a.time - b.time);
  };

  /** Geser semua anggota grup bersama-sama di kanvas. */
  const handleDragGroupMembers = (
    members: CanvasGroupMember[],
    dxPct: number,
    dyPct: number
  ) => {
    if (!activeScene) return;
    const byId = new Map(members.map((m) => [`${m.type}:${m.id}`, m]));
    const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    const time = Math.round(localTimeSec * 10) / 10;
    const layers = activeScene.layers.map((l) => {
      const m = byId.get(`layer:${l.id}`);
      if (!m) return l;
      return {
        ...l,
        keyframes: upsertGroupKeyframe(l.keyframes, time, {
          x: clampPct(m.xPct + dxPct),
          y: clampPct(m.yPct + dyPct),
        }),
      };
    });
    const textOverlays = (activeScene.textOverlays || []).map((t) => {
      const m = byId.get(`text:${t.id}`);
      if (!m) return t;
      const nx = clampPct(m.xPct + dxPct);
      const ny = clampPct(m.yPct + dyPct);
      const nextKfs = upsertGroupKeyframe(t.keyframes || [], time, { x: nx, y: ny });
      return {
        ...t,
        ...(nextKfs.length <= 1 ? { xPct: nx, yPct: ny } : {}),
        keyframes: nextKfs,
      };
    });
    const shapes = (activeScene.shapes || []).map((s) => {
      const m = byId.get(`shape:${s.id}`);
      if (!m) return s;
      const nx = clampPct(m.xPct + dxPct);
      const ny = clampPct(m.yPct + dyPct);
      const existingKfs = s.keyframes || [];
      if (existingKfs.length > 0) {
        const nextKfs = upsertGroupKeyframe(existingKfs, time, { x: nx, y: ny });
        return {
          ...s,
          ...(nextKfs.length <= 1 ? { xPct: nx, yPct: ny } : {}),
          keyframes: nextKfs,
        };
      }
      return { ...s, xPct: nx, yPct: ny };
    });
    updateActiveScene({ layers, textOverlays, shapes });
  };

  /** Ubah ukuran semua anggota grup secara relatif (faktor skala yang sama). */
  const handleResizeGroupMembers = (
    members: CanvasGroupMember[],
    factorX: number,
    factorY: number
  ) => {
    if (
      !activeScene ||
      !Number.isFinite(factorX) ||
      !Number.isFinite(factorY) ||
      factorX < 0 ||
      factorY < 0
    )
      return;
    const byId = new Map(members.map((m) => [`${m.type}:${m.id}`, m]));
    const clampSize = (v: number) =>
      Math.max(1, Math.min(300, Math.round(v * 10) / 10));
    const clampScale = (v: number) =>
      Math.max(0, Math.min(10, Math.round(v * 100) / 100));
    const zeroScale = factorX === 0 && factorY === 0;
    const time = Math.round(localTimeSec * 10) / 10;
    const layers = activeScene.layers.map((l) => {
      const m = byId.get(`layer:${l.id}`);
      if (!m) return l;
      const baseScale = m.scale ?? 1;
      const baseScaleX = m.scaleX ?? 1;
      const baseScaleY = m.scaleY ?? 1;
      return {
        ...l,
        keyframes: upsertGroupKeyframe(l.keyframes, time, {
          scale: clampScale(baseScale),
          scaleX: clampScale(baseScaleX * factorX),
          scaleY: clampScale(baseScaleY * factorY),
        }),
      };
    });
    const textOverlays = (activeScene.textOverlays || []).map((t) => {
      const m = byId.get(`text:${t.id}`);
      if (!m) return t;
      if (zeroScale) {
        return {
          ...t,
          keyframes: upsertGroupKeyframe(t.keyframes || [], time, { scale: 0 }),
        };
      }
      const baseW = m.widthPct && m.widthPct > 0 ? m.widthPct : 86;
      return {
        ...t,
        widthPct: Math.max(2, Math.min(100, Math.round(baseW * factorX * 10) / 10)),
      };
    });
    const shapes = (activeScene.shapes || []).map((s) => {
      const m = byId.get(`shape:${s.id}`);
      if (!m) return s;
      if (zeroScale) {
        const existingKfs = s.keyframes || [];
        return {
          ...s,
          scale: 0,
          ...(existingKfs.length > 0
            ? { keyframes: upsertGroupKeyframe(existingKfs, time, { scale: 0 }) }
            : {}),
        };
      }
      return {
        ...s,
        widthPct: clampSize((m.widthPct ?? s.widthPct) * factorX),
        heightPct: clampSize((m.heightPct ?? s.heightPct) * factorY),
      };
    });
    updateActiveScene({ layers, textOverlays, shapes });
  };

  const handleAddGroupKeyframeAtTime = (groupId: string, timeSec: number) => {
    if (!activeScene) return;
    const time = Math.round(timeSec * 10) / 10;
    const layers = activeScene.layers.map((l) => {
      if (l.groupId !== groupId) return l;
      const kfs = l.keyframes || [];
      const next = upsertGroupKeyframe(kfs, time, {});
      return { ...l, keyframes: next };
    });
    const textOverlays = (activeScene.textOverlays || []).map((t) => {
      if (t.groupId !== groupId) return t;
      const kfs = t.keyframes || [];
      const next = upsertGroupKeyframe(kfs, time, {});
      return { ...t, keyframes: next };
    });
    const shapes = (activeScene.shapes || []).map((s) => {
      if (s.groupId !== groupId) return s;
      const kfs = s.keyframes || [];
      const existing = kfs.find((k) => Math.abs(k.time - time) < 0.15);
      if (existing) return s;
      const nextKf: LayerKeyframe = {
        id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        time,
        x: s.xPct,
        y: s.yPct,
        scale: s.scale ?? 1,
        scaleX: 1,
        scaleY: 1,
        rotation: s.rotationDeg,
        opacity: 1,
        easing: 'easeInOut',
      };
      return { ...s, keyframes: [...kfs, nextKf].sort((a, b) => a.time - b.time) };
    });
    updateActiveScene({ layers, textOverlays, shapes });
  };

  const handleUpdateGroupKeyframeTime = (
    groupId: string,
    oldTime: number,
    newTime: number
  ) => {
    if (!activeScene) return;
    const ot = Math.round(oldTime * 10) / 10;
    const nt = Math.round(newTime * 10) / 10;
    if (Math.abs(ot - nt) < 0.001) return;
    const layers = activeScene.layers.map((l) => {
      if (l.groupId !== groupId) return l;
      const kfs = l.keyframes || [];
      const moved = kfs.map((k) =>
        Math.abs(k.time - ot) < 0.15 ? { ...k, time: nt } : k
      );
      return { ...l, keyframes: moved.sort((a, b) => a.time - b.time) };
    });
    const textOverlays = (activeScene.textOverlays || []).map((t) => {
      if (t.groupId !== groupId) return t;
      const kfs = t.keyframes || [];
      const moved = kfs.map((k) =>
        Math.abs(k.time - ot) < 0.15 ? { ...k, time: nt } : k
      );
      return { ...t, keyframes: moved.sort((a, b) => a.time - b.time) };
    });
    const shapes = (activeScene.shapes || []).map((s) => {
      if (s.groupId !== groupId) return s;
      const kfs = s.keyframes || [];
      const moved = kfs.map((k) =>
        Math.abs(k.time - ot) < 0.15 ? { ...k, time: nt } : k
      );
      return { ...s, keyframes: moved.sort((a, b) => a.time - b.time) };
    });
    updateActiveScene({ layers, textOverlays, shapes });
  };

  const handleDeleteGroupKeyframeAtTime = (groupId: string, timeSec: number) => {
    if (!activeScene) return;
    const time = Math.round(timeSec * 10) / 10;
    // Hanya hapus jika grup punya lebih dari satu titik keyframe.
    const groupTimes = new Set(
      [
        ...activeScene.layers.filter((l) => l.groupId === groupId).flatMap((l) => l.keyframes || []),
        ...(activeScene.textOverlays || []).filter((t) => t.groupId === groupId).flatMap((t) => t.keyframes || []),
        ...(activeScene.shapes || []).filter((s) => s.groupId === groupId).flatMap((s) => s.keyframes || []),
      ].map((k) => k.time)
    );
    if (groupTimes.size <= 1) return;
    const layers = activeScene.layers.map((l) => {
      if (l.groupId !== groupId) return l;
      return {
        ...l,
        keyframes: (l.keyframes || []).filter((k) => Math.abs(k.time - time) >= 0.15),
      };
    });
    const textOverlays = (activeScene.textOverlays || []).map((t) => {
      if (t.groupId !== groupId) return t;
      return {
        ...t,
        keyframes: (t.keyframes || []).filter((k) => Math.abs(k.time - time) >= 0.15),
      };
    });
    const shapes = (activeScene.shapes || []).map((s) => {
      if (s.groupId !== groupId) return s;
      return {
        ...s,
        keyframes: (s.keyframes || []).filter((k) => Math.abs(k.time - time) >= 0.15),
      };
    });
    updateActiveScene({ layers, textOverlays, shapes });
  };

  const handleRotateGroupMembers = (groupId: string, deltaDeg: number) => {
    if (!activeScene || !deltaDeg) return;
    const time = Math.round(localTimeSec * 10) / 10;
    const layers = activeScene.layers.map((l) => {
      if (l.groupId !== groupId) return l;
      const kfs = l.keyframes || [];
      let next = kfs;
      const existing = kfs.find((k) => Math.abs(k.time - time) < 0.15);
      if (existing) {
        next = kfs.map((k) =>
          k.id === existing.id ? { ...k, rotation: k.rotation + deltaDeg } : k
        );
      } else {
        const base = kfs.length ? evaluateKeyframesAtTime(kfs, time) : null;
        const newKf: LayerKeyframe = {
          id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time,
          x: base?.xPct ?? 50,
          y: base?.yPct ?? 50,
          scale: base?.scale ?? 1,
          scaleX: base?.scaleX ?? 1,
          scaleY: base?.scaleY ?? 1,
          rotation: (base?.rotationDeg ?? 0) + deltaDeg,
          opacity: base?.opacity ?? 1,
          easing: 'easeInOut',
        };
        next = [...kfs, newKf].sort((a, b) => a.time - b.time);
      }
      return { ...l, keyframes: next };
    });
    const textOverlays = (activeScene.textOverlays || []).map((t) => {
      if (t.groupId !== groupId) return t;
      const kfs = t.keyframes || [];
      const existing = kfs.find((k) => Math.abs(k.time - time) < 0.15);
      let next = kfs;
      if (existing) {
        next = kfs.map((k) =>
          k.id === existing.id ? { ...k, rotation: k.rotation + deltaDeg } : k
        );
      } else {
        const base = kfs.length ? evaluateKeyframesAtTime(kfs, time) : null;
        const newKf: LayerKeyframe = {
          id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time,
          x: base?.xPct ?? t.xPct ?? 50,
          y: base?.yPct ?? t.yPct ?? 50,
          scale: base?.scale ?? 1,
          scaleX: base?.scaleX ?? 1,
          scaleY: base?.scaleY ?? 1,
          rotation: (base?.rotationDeg ?? 0) + deltaDeg,
          opacity: base?.opacity ?? 1,
          easing: 'easeInOut',
        };
        next = [...kfs, newKf].sort((a, b) => a.time - b.time);
      }
      return { ...t, keyframes: next };
    });
    const shapes = (activeScene.shapes || []).map((s) => {
      if (s.groupId !== groupId) return s;
      const kfs = s.keyframes || [];
      const existing = kfs.find((k) => Math.abs(k.time - time) < 0.15);
      let next = kfs;
      if (existing) {
        next = kfs.map((k) =>
          k.id === existing.id ? { ...k, rotation: k.rotation + deltaDeg } : k
        );
      } else {
        const base = kfs.length ? evaluateKeyframesAtTime(kfs, time) : null;
        const newKf: LayerKeyframe = {
          id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time,
          x: base?.xPct ?? s.xPct ?? 50,
          y: base?.yPct ?? s.yPct ?? 50,
          scale: base?.scale ?? s.scale ?? 1,
          scaleX: base?.scaleX ?? 1,
          scaleY: base?.scaleY ?? 1,
          rotation: (base?.rotationDeg ?? s.rotationDeg ?? 0) + deltaDeg,
          opacity: base?.opacity ?? 1,
          easing: 'easeInOut',
        };
        next = [...kfs, newKf].sort((a, b) => a.time - b.time);
      }
      return { ...s, keyframes: next };
    });
    updateActiveScene({ layers, textOverlays, shapes });
  };

  const handleSetGroupOpacity = (groupId: string, opacity: number) => {
    if (!activeScene) return;
    const time = Math.round(localTimeSec * 10) / 10;
    const upsertOpacity = (kfs: LayerKeyframe[]) => {
      const existing = kfs.find((k) => Math.abs(k.time - time) < 0.15);
      if (existing) {
        return kfs.map((k) => (k.id === existing.id ? { ...k, opacity } : k));
      }
      const base = kfs.length ? evaluateKeyframesAtTime(kfs, time) : null;
      const newKf: LayerKeyframe = {
        id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        time,
        x: base?.xPct ?? 50,
        y: base?.yPct ?? 50,
        scale: base?.scale ?? 1,
        scaleX: base?.scaleX ?? 1,
        scaleY: base?.scaleY ?? 1,
        rotation: base?.rotationDeg ?? 0,
        opacity,
        easing: 'easeInOut',
      };
      return [...kfs, newKf].sort((a, b) => a.time - b.time);
    };
    const layers = activeScene.layers.map((l) =>
      l.groupId === groupId ? { ...l, keyframes: upsertOpacity(l.keyframes || []) } : l
    );
    const textOverlays = (activeScene.textOverlays || []).map((t) =>
      t.groupId === groupId ? { ...t, keyframes: upsertOpacity(t.keyframes || []) } : t
    );
    const shapes = (activeScene.shapes || []).map((s) =>
      s.groupId === groupId ? { ...s, keyframes: upsertOpacity(s.keyframes || []) } : s
    );
    updateActiveScene({ layers, textOverlays, shapes });
  };

  const handleAssignObjectToGroup = (
    type: 'layer' | 'text' | 'shape',
    objectId: string,
    groupId: string | null
  ) => {
    if (!activeScene) return;
    if (type === 'layer') {
      updateActiveScene({
        layers: activeScene.layers.map((l) =>
          l.id === objectId ? { ...l, groupId } : l
        ),
      });
    } else if (type === 'text') {
      updateActiveScene({
        textOverlays: (activeScene.textOverlays || []).map((t) =>
          t.id === objectId ? { ...t, groupId } : t
        ),
      });
    } else {
      updateActiveScene({
        shapes: (activeScene.shapes || []).map((s) =>
          s.id === objectId ? { ...s, groupId } : s
        ),
      });
    }
  };

  const handleToggleCanvasSelection = (
    type: 'layer' | 'text' | 'shape',
    id: string
  ) => {
    setMultiSelection((prev) => {
      const exists = prev.some((m) => m.type === type && m.id === id);
      if (exists) return prev.filter((m) => !(m.type === type && m.id === id));
      return [...prev, { type, id }];
    });
  };

  /** Ctrl/Cmd+G: jadikan semua objek yang dipilih sebagai satu grup. */
  const handleGroupMultiSelection = useCallback(() => {
    if (!activeScene || multiSelection.length < 2) return;
    const group: SceneGroup = {
      id: `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Grup ${(activeScene.groups || []).length + 1}`,
      collapsed: false,
    };
    const selected = (type: 'layer' | 'text' | 'shape', id: string) =>
      multiSelection.some((m) => m.type === type && m.id === id);
    updateActiveScene({
      groups: [...(activeScene.groups || []), group],
      layers: activeScene.layers.map((l) =>
        selected('layer', l.id) ? { ...l, groupId: group.id } : l
      ),
      textOverlays: (activeScene.textOverlays || []).map((t) =>
        selected('text', t.id) ? { ...t, groupId: group.id } : t
      ),
      shapes: (activeScene.shapes || []).map((s) =>
        selected('shape', s.id) ? { ...s, groupId: group.id } : s
      ),
    });
    setMultiSelection([]);
    setSelectedGroupId(group.id);
    setSelectedLayerId(null);
    setSelectedTextId(null);
    setSelectedShapeId(null);
    setSelectedAudioId(null);
    setActiveTab('group');
  }, [activeScene, multiSelection, updateActiveScene]);

  /** Ctrl/Cmd+U: lepaskan objek terpilih (atau anggota grup terpilih) dari grup. */
  const handleUngroupSelection = useCallback(() => {
    if (!activeScene) return;
    const groupIds = new Set<string>();
    if (selectedGroupId) groupIds.add(selectedGroupId);
    for (const m of multiSelection) {
      if (m.type === 'layer') {
        const found = activeScene.layers.find((l) => l.id === m.id)?.groupId;
        if (found) groupIds.add(found);
      } else if (m.type === 'text') {
        const found = (activeScene.textOverlays || []).find((t) => t.id === m.id)?.groupId;
        if (found) groupIds.add(found);
      } else {
        const found = (activeScene.shapes || []).find((s) => s.id === m.id)?.groupId;
        if (found) groupIds.add(found);
      }
    }
    if (groupIds.size === 0) return;
    const inGroup = (groupId?: string | null) => !!groupId && groupIds.has(groupId);
    updateActiveScene({
      groups: (activeScene.groups || []).filter((g) => !groupIds.has(g.id)),
      layers: activeScene.layers.map((l) =>
        inGroup(l.groupId) ? { ...l, groupId: null } : l
      ),
      textOverlays: (activeScene.textOverlays || []).map((t) =>
        inGroup(t.groupId) ? { ...t, groupId: null } : t
      ),
      shapes: (activeScene.shapes || []).map((s) =>
        inGroup(s.groupId) ? { ...s, groupId: null } : s
      ),
    });
    setMultiSelection([]);
    setSelectedGroupId(null);
    if (activeTab === 'group') setActiveTab('layers');
  }, [activeScene, selectedGroupId, multiSelection, activeTab, updateActiveScene]);

  /** Kumpulkan objek/grup yang sedang dipilih untuk disalin. */
  const buildClipPayload = useCallback((): ObjectClipPayload | null => {
    // Pastikan scene yang dipakai memang berisi grup yang dipilih; kalau activeScene
    // bukan scene pemilik grup (mis. setelah pindah adegan), cari scene yang tepat.
    let scene = activeScene;
    if (selectedGroupId && scene && !(scene.groups || []).some((g) => g.id === selectedGroupId)) {
      const foundIdx = activeProject.scenes.findIndex((sc) =>
        (sc.groups || []).some((g) => g.id === selectedGroupId)
      );
      if (foundIdx >= 0) scene = activeProject.scenes[foundIdx];
    }
    if (!scene) return null;
    const objects: ObjectClipPayload['objects'] = [];
    const groupIds = new Set<string>();

    if (selectedGroupId) {
      groupIds.add(selectedGroupId);
      for (const l of scene.layers) {
        if (l.groupId === selectedGroupId) objects.push({ kind: 'layer', data: structuredClone(l) });
      }
      for (const t of scene.textOverlays || []) {
        if (t.groupId === selectedGroupId) objects.push({ kind: 'text', data: structuredClone(t) });
      }
      for (const sh of scene.shapes || []) {
        if (sh.groupId === selectedGroupId) objects.push({ kind: 'shape', data: structuredClone(sh) });
      }
    } else if (multiSelection.length > 0) {
      for (const m of multiSelection) {
        if (m.type === 'layer') {
          const l = scene.layers.find((x) => x.id === m.id);
          if (l) {
            objects.push({ kind: 'layer', data: structuredClone(l) });
            if (l.groupId) groupIds.add(l.groupId);
          }
        } else if (m.type === 'text') {
          const t = (scene.textOverlays || []).find((x) => x.id === m.id);
          if (t) {
            objects.push({ kind: 'text', data: structuredClone(t) });
            if (t.groupId) groupIds.add(t.groupId);
          }
        } else {
          const sh = (scene.shapes || []).find((x) => x.id === m.id);
          if (sh) {
            objects.push({ kind: 'shape', data: structuredClone(sh) });
            if (sh.groupId) groupIds.add(sh.groupId);
          }
        }
      }
    } else if (activeTab === 'shape' && selectedShapeId) {
      const sh = (scene.shapes || []).find((x) => x.id === selectedShapeId);
      if (sh) {
        objects.push({ kind: 'shape', data: structuredClone(sh) });
        if (sh.groupId) groupIds.add(sh.groupId);
      }
    } else if (activeTab === 'text' && selectedTextId) {
      const t = (scene.textOverlays || []).find((x) => x.id === selectedTextId);
      if (t) {
        objects.push({ kind: 'text', data: structuredClone(t) });
        if (t.groupId) groupIds.add(t.groupId);
      }
    } else if (selectedLayerId) {
      const l = scene.layers.find((x) => x.id === selectedLayerId);
      if (l) {
        objects.push({ kind: 'layer', data: structuredClone(l) });
        if (l.groupId) groupIds.add(l.groupId);
      }
    }

    // Perluas: jika objek yang disalin tergabung dalam grup, ikutkan seluruh
    // anggota grup tersebut agar hasil tempel tetap berupa grup utuh.
    if (groupIds.size > 0) {
      const existingIds = new Set(objects.map((o) => `${o.kind}:${o.data.id}`));
      for (const gid of groupIds) {
        for (const l of scene.layers) {
          if (l.groupId === gid && !existingIds.has(`layer:${l.id}`)) {
            objects.push({ kind: 'layer', data: structuredClone(l) });
            existingIds.add(`layer:${l.id}`);
          }
        }
        for (const t of scene.textOverlays || []) {
          if (t.groupId === gid && !existingIds.has(`text:${t.id}`)) {
            objects.push({ kind: 'text', data: structuredClone(t) });
            existingIds.add(`text:${t.id}`);
          }
        }
        for (const sh of scene.shapes || []) {
          if (sh.groupId === gid && !existingIds.has(`shape:${sh.id}`)) {
            objects.push({ kind: 'shape', data: structuredClone(sh) });
            existingIds.add(`shape:${sh.id}`);
          }
        }
      }
    }

    if (objects.length === 0) return null;
    const groups = (scene.groups || []).filter((g) => groupIds.has(g.id));
    const label =
      groups[0]?.name ||
      (objects[0].kind === 'text'
        ? String(objects[0].data.text || 'Teks')
        : objects[0].kind === 'shape'
          ? String(objects[0].data.name || 'Bentuk')
          : String(objects[0].data.name || 'Objek'));
    return { objects, groups, label };
  }, [
    activeScene,
    activeProject,
    activeTab,
    selectedGroupId,
    selectedShapeId,
    selectedTextId,
    selectedLayerId,
    multiSelection,
  ]);

  const handleCopySelection = useCallback(() => {
    const payload = buildClipPayload();
    if (payload) setClipboardPayload(payload);
  }, [buildClipPayload, selectedGroupId]);

  /** Simpan satu grup sebagai template/aset berdasarkan id. */
  const handleSaveGroupTemplate = useCallback(
    (groupId: string) => {
      const sceneIdx = activeProject.scenes.findIndex((sc) =>
        (sc.groups || []).some((g) => g.id === groupId)
      );
      const scene = sceneIdx >= 0 ? activeProject.scenes[sceneIdx] : activeScene;
      if (!scene) return;
      const objects: ObjectClipPayload['objects'] = [];
      for (const l of scene.layers) {
        if (l.groupId === groupId) objects.push({ kind: 'layer', data: structuredClone(l) });
      }
      for (const t of scene.textOverlays || []) {
        if (t.groupId === groupId) objects.push({ kind: 'text', data: structuredClone(t) });
      }
      for (const sh of scene.shapes || []) {
        if (sh.groupId === groupId) objects.push({ kind: 'shape', data: structuredClone(sh) });
      }
      const groups = (scene.groups || []).filter((g) => g.id === groupId);
      if (objects.length === 0 && groups.length === 0) return;
      const name = groups[0]?.name || 'Grup';
      const template: ObjectTemplate = {
        id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        createdAt: Date.now(),
        payload: { objects, groups, label: name },
      };
      const next = [template, ...objectTemplates].slice(0, 60);
      setObjectTemplates(next);
      try {
        localStorage.setItem(OBJECT_TEMPLATES_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [activeProject, activeScene, objectTemplates]
  );

  /** Salin satu grup (beserta isinya) berdasarkan id, tanpa bergantung seleksi. */
  const handleCopyGroup = useCallback(
    (groupId: string) => {
      const sceneIdx = activeProject.scenes.findIndex((sc) =>
        (sc.groups || []).some((g) => g.id === groupId)
      );
      const scene = sceneIdx >= 0 ? activeProject.scenes[sceneIdx] : activeScene;
      if (!scene) return;
      const objects: ObjectClipPayload['objects'] = [];
      for (const l of scene.layers) {
        if (l.groupId === groupId) objects.push({ kind: 'layer', data: structuredClone(l) });
      }
      for (const t of scene.textOverlays || []) {
        if (t.groupId === groupId) objects.push({ kind: 'text', data: structuredClone(t) });
      }
      for (const sh of scene.shapes || []) {
        if (sh.groupId === groupId) objects.push({ kind: 'shape', data: structuredClone(sh) });
      }
      const groups = (scene.groups || []).filter((g) => g.id === groupId);
      if (objects.length === 0 && groups.length === 0) return;
      setClipboardPayload({
        objects,
        groups,
        label: groups[0]?.name || 'Grup',
      });
    },
    [activeProject, activeScene]
  );

  /** Tempel isi clipboard ke sebuah adegan (boleh beda adegan). */
  const insertClipPayload = useCallback(
    (payload: ObjectClipPayload, targetIdx: number = activeSceneIndex) => {
      const target = activeProject.scenes[targetIdx];
      if (!target) return;
      const stamp = Date.now();
      const rand = Math.random().toString(36).slice(2, 6);
      // Hanya buat grup yang benar-benar punya anggota (hindari grup kosong).
      const usedGroupIds = new Set(
        payload.objects.map((o) => o.data.groupId).filter((x): x is string => !!x)
      );
      const groupMap = new Map<string, string>();
      const newGroups = payload.groups
        .filter((g) => usedGroupIds.has(g.id))
        .map((g, i) => {
          const id = `group-${stamp}-${i}-${rand}`;
          groupMap.set(g.id, id);
          return { ...g, id };
        });
      const nextLayers = [...target.layers];
      const nextTexts = [...(target.textOverlays || [])];
      const nextShapes = [...(target.shapes || [])];
      let firstKind: 'layer' | 'text' | 'shape' | null = null;
      let firstId: string | null = null;
      payload.objects.forEach((obj, i) => {
        const id = `${obj.kind}-${stamp}-${i}-${rand}`;
        const groupId = obj.data.groupId ? groupMap.get(obj.data.groupId) ?? null : null;
        const clone = { ...structuredClone(obj.data), id, groupId };
        if (!firstKind) {
          firstKind = obj.kind;
          firstId = id;
        }
        if (obj.kind === 'layer') nextLayers.push(clone);
        else if (obj.kind === 'text') nextTexts.push(clone);
        else nextShapes.push(clone);
      });
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc, i) =>
          i === targetIdx
            ? {
                ...sc,
                groups: [...(sc.groups || []), ...newGroups],
                layers: nextLayers,
                textOverlays: nextTexts,
                shapes: nextShapes,
              }
            : sc
        ),
      }));
      setActiveSceneIndex(targetIdx);
      setMultiSelection([]);
      setSelectedGroupId(newGroups[0]?.id ?? null);
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedShapeId(null);
      setSelectedAudioId(null);
      if (newGroups.length > 0) {
        setActiveTab('group');
      } else if (firstKind === 'layer') {
        setSelectedLayerId(firstId);
        setActiveTab('layers');
      } else if (firstKind === 'text') {
        setSelectedTextId(firstId);
        setActiveTab('text');
      } else if (firstKind === 'shape') {
        setSelectedShapeId(firstId);
        setActiveTab('shape');
      }
    },
    [activeProject, activeSceneIndex, updateActiveProject]
  );

  const handlePasteClipboard = useCallback(() => {
    if (clipboardPayload) insertClipPayload(clipboardPayload);
  }, [clipboardPayload, insertClipPayload]);

  const handlePasteClipboardInScene = useCallback(
    (idx: number) => {
      if (clipboardPayload) insertClipPayload(clipboardPayload, idx);
    },
    [clipboardPayload, insertClipPayload]
  );

  const handleInsertObjectTemplateInScene = useCallback(
    (idx: number, templateId: string) => {
      const template = objectTemplates.find((t) => t.id === templateId);
      if (template) insertClipPayload(template.payload, idx);
    },
    [objectTemplates, insertClipPayload]
  );

  const handleSaveObjectTemplate = useCallback(() => {
    const payload = buildClipPayload();
    if (!payload) return;
    const name = window.prompt('Nama template/aset objek:', payload.label);
    if (!name?.trim()) return;
    const template: ObjectTemplate = {
      id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      createdAt: Date.now(),
      payload,
    };
    const next = [template, ...objectTemplates].slice(0, 60);
    setObjectTemplates(next);
    try {
      localStorage.setItem(OBJECT_TEMPLATES_KEY, JSON.stringify(next));
    } catch {
      /* penyimpanan penuh: abaikan */
    }
  }, [buildClipPayload, objectTemplates]);

  const handleInsertObjectTemplate = useCallback(
    (templateId: string) => {
      const template = objectTemplates.find((t) => t.id === templateId);
      if (template) insertClipPayload(template.payload);
    },
    [objectTemplates, insertClipPayload]
  );

  const handleDeleteObjectTemplate = useCallback(
    (templateId: string) => {
      const next = objectTemplates.filter((t) => t.id !== templateId);
      setObjectTemplates(next);
      try {
        localStorage.setItem(OBJECT_TEMPLATES_KEY, JSON.stringify(next));
      } catch {
        /* abaikan */
      }
    },
    [objectTemplates]
  );

  const handleRenameObjectTemplate = useCallback(
    (templateId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const next = objectTemplates.map((t) =>
        t.id === templateId ? { ...t, name: trimmed } : t
      );
      setObjectTemplates(next);
      try {
        localStorage.setItem(OBJECT_TEMPLATES_KEY, JSON.stringify(next));
      } catch {
        /* abaikan */
      }
    },
    [objectTemplates]
  );

  // Ctrl/Cmd+G = grup, Ctrl/Cmd+U = lepas grup, Ctrl/Cmd+C/V = salin/tempel.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'g' && key !== 'u' && key !== 'c' && key !== 'v') return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput) return;
      if (
        projectModalOpen ||
        renderModalOpen ||
        importModalOpen ||
        assetLibraryOpen ||
        promptModalOpen ||
        shortcutHelpOpen
      ) {
        return;
      }
      event.preventDefault();
      if (key === 'g') handleGroupMultiSelection();
      else if (key === 'u') handleUngroupSelection();
      else if (key === 'c') handleCopySelection();
      else if (key === 'v') handlePasteClipboard();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleGroupMultiSelection,
    handleUngroupSelection,
    handleCopySelection,
    handlePasteClipboard,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  // Pindahkan objek terpilih dengan tombol panah. Gerakan bertahap ini tidak
  // memakai snap: Shift = langkah besar, Alt = langkah sangat halus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'ArrowUp' &&
        event.key !== 'ArrowDown' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight'
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput) return;
      if (
        projectModalOpen ||
        renderModalOpen ||
        importModalOpen ||
        assetLibraryOpen ||
        promptModalOpen ||
        shortcutHelpOpen
      ) {
        return;
      }
      if (!activeScene) return;

      const stepPct = event.altKey ? 0.1 : event.shiftKey ? 2 : 0.5;
      const dx =
        event.key === 'ArrowLeft' ? -stepPct : event.key === 'ArrowRight' ? stepPct : 0;
      const dy =
        event.key === 'ArrowUp' ? -stepPct : event.key === 'ArrowDown' ? stepPct : 0;
      if (dx === 0 && dy === 0) return;
      event.preventDefault();
      const clampMove = (v: number) =>
        Math.max(0, Math.min(100, Math.round(v * 10) / 10));

      if (selectedGroupId && activeTab === 'group') {
        const members: CanvasGroupMember[] = [
          ...activeScene.layers
            .filter((l) => l.groupId === selectedGroupId && l.visible)
            .map((l) => {
              const tr = evaluateLayerAtTime(l, activeScene, localTimeSec);
              return {
                type: 'layer' as const,
                id: l.id,
                xPct: tr.xPct,
                yPct: tr.yPct,
                scale: tr.scale,
              };
            }),
          ...(activeScene.textOverlays || [])
            .filter((t) => t.groupId === selectedGroupId)
            .map((t) => {
              const kf =
                t.keyframes && t.keyframes.length > 0
                  ? evaluateKeyframesAtTime(t.keyframes, localTimeSec)
                  : null;
              return {
                type: 'text' as const,
                id: t.id,
                xPct: kf?.xPct ?? t.xPct,
                yPct: kf?.yPct ?? t.yPct,
                widthPct: t.widthPct ?? 86,
              };
            }),
          ...(activeScene.shapes || [])
            .filter((s) => s.groupId === selectedGroupId)
            .map((s) => ({
              type: 'shape' as const,
              id: s.id,
              xPct: s.xPct,
              yPct: s.yPct,
              widthPct: s.widthPct,
              heightPct: s.heightPct,
              scale: s.scale ?? 1,
            })),
        ];
        if (members.length > 0) handleDragGroupMembers(members, dx, dy);
        return;
      }

      // Multi-select: geser semua objek yang dipilih bersama-sama.
      if (multiSelection.length > 0) {
        const members: CanvasGroupMember[] = [];
        for (const m of multiSelection) {
          if (m.type === 'layer') {
            const l = activeScene.layers.find((x) => x.id === m.id && x.visible);
            if (!l) continue;
            const tr = evaluateLayerAtTime(l, activeScene, localTimeSec);
            members.push({ type: 'layer', id: l.id, xPct: tr.xPct, yPct: tr.yPct, scale: tr.scale });
          } else if (m.type === 'text') {
            const t = (activeScene.textOverlays || []).find((x) => x.id === m.id);
            if (!t) continue;
            const kf = t.keyframes && t.keyframes.length > 0 ? evaluateKeyframesAtTime(t.keyframes, localTimeSec) : null;
            members.push({ type: 'text', id: t.id, xPct: kf?.xPct ?? t.xPct, yPct: kf?.yPct ?? t.yPct, widthPct: t.widthPct ?? 86 });
          } else {
            const s = (activeScene.shapes || []).find((x) => x.id === m.id);
            if (!s) continue;
            members.push({ type: 'shape', id: s.id, xPct: s.xPct, yPct: s.yPct, widthPct: s.widthPct, heightPct: s.heightPct, scale: s.scale ?? 1 });
          }
        }
        if (members.length > 0) handleDragGroupMembers(members, dx, dy);
        return;
      }

      if (activeTab === 'subtitle') {
        handleUpdateSubtitle({
          xPct: Math.max(0, Math.min(100, activeScene.subtitle.xPct + dx)),
          yPct: Math.max(0, Math.min(100, activeScene.subtitle.yPct + dy)),
        });
        return;
      }

      if (selectedShapeId) {
        const shape = (activeScene.shapes || []).find((s) => s.id === selectedShapeId);
        if (!shape) return;
        handleUpdateShape(shape.id, {
          xPct: clampMove(shape.xPct + dx),
          yPct: clampMove(shape.yPct + dy),
        });
        return;
      }

      if (selectedTextId) {
        const text = (activeScene.textOverlays || []).find((t) => t.id === selectedTextId);
        if (!text) return;
        const kf =
          text.keyframes && text.keyframes.length > 0
            ? evaluateKeyframesAtTime(text.keyframes, localTimeSec)
            : null;
        handleUpsertKeyframeAtTime(text.id, {
          x: clampMove((kf?.xPct ?? text.xPct) + dx),
          y: clampMove((kf?.yPct ?? text.yPct) + dy),
        });
        return;
      }

      if (selectedLayerId) {
        const layer = activeScene.layers.find((l) => l.id === selectedLayerId);
        if (!layer) return;
        const tr = evaluateLayerAtTime(layer, activeScene, localTimeSec);
        handleUpsertKeyframeAtTime(layer.id, {
          x: Math.max(0, Math.min(100, Math.round((tr.xPct + dx) * 10) / 10)),
          y: Math.max(0, Math.min(100, Math.round((tr.yPct + dy) * 10) / 10)),
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeScene,
    activeTab,
    selectedLayerId,
    selectedTextId,
    selectedShapeId,
    selectedGroupId,
    localTimeSec,
    handleUpsertKeyframeAtTime,
    handleUpdateShape,
    handleUpdateSubtitle,
    handleDragGroupMembers,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  const handleAddAudioObject = async (file: File, kind: 'narration' | 'sfx' | 'music' | 'ambience' = 'sfx') => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah audio (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
        setBusyState({ message: `Mengunggah audio (${file.name})...`, percent: pct });
      });
      const obj = {
        id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name.replace(/\.[^.]+$/, '') || 'Audio',
        src: res.url,
        kind,
        volume: 1,
        startSec: 0,
        durationSec: res.durationSec || null,
        fadeInSec: 0,
        fadeOutSec: 0,
        loop: false,
        muted: false,
      };
      updateActiveScene({ audioObjects: [...(activeScene.audioObjects || []), obj] });
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedShapeId(null);
      setSelectedAudioId(obj.id);
      setActiveTab('audio');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah audio.');
    } finally {
      setBusyState(null);
    }
  };

  const handleUpdateAudioObject = (audioId: string, patch: Partial<any>) => {
    if (!activeScene) return;
    updateActiveScene({
      audioObjects: (activeScene.audioObjects || []).map((a: any) => a.id === audioId ? { ...a, ...patch } : a),
    });
  };

  const handleDeleteAudioObject = (audioId: string) => {
    if (!activeScene) return;
    updateActiveScene({ audioObjects: (activeScene.audioObjects || []).filter((a: any) => a.id !== audioId) });
    if (selectedAudioId === audioId) setSelectedAudioId(null);
  };

  // Hapus objek yang dipilih di canvas dengan tombol Delete/Backspace
  // (layer, objek teks, atau objek suara).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput) return;
      if (
        projectModalOpen ||
        renderModalOpen ||
        importModalOpen ||
        assetLibraryOpen ||
        promptModalOpen ||
        shortcutHelpOpen
      ) {
        return;
      }
      // Jika grup terpilih (atau objek yang dipilih termasuk grup), hapus seluruh grup beserta isinya.
      let groupToDelete: string | null = selectedGroupId;
      if (!groupToDelete && selectedShapeId && activeScene) {
        groupToDelete = (activeScene.shapes || []).find((sh) => sh.id === selectedShapeId)?.groupId ?? null;
      }
      if (!groupToDelete && selectedTextId && activeScene) {
        groupToDelete = (activeScene.textOverlays || []).find((t) => t.id === selectedTextId)?.groupId ?? null;
      }
      if (!groupToDelete && selectedLayerId && activeScene) {
        groupToDelete = activeScene.layers.find((l) => l.id === selectedLayerId)?.groupId ?? null;
      }
      if (groupToDelete) {
        event.preventDefault();
        handleDeleteGroup(groupToDelete);
        return;
      }
      if (selectedAudioId) {
        event.preventDefault();
        handleDeleteAudioObject(selectedAudioId);
        return;
      }
      if (selectedShapeId) {
        event.preventDefault();
        handleDeleteShape(selectedShapeId);
        return;
      }
      if (selectedTextId) {
        event.preventDefault();
        handleDeleteTextOverlay(selectedTextId);
        return;
      }
      if (selectedLayerId && activeScene) {
        event.preventDefault();
        handleDeleteLayer(selectedLayerId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedLayerId,
    selectedTextId,
    selectedAudioId,
    selectedShapeId,
    selectedGroupId,
    activeScene,
    handleDeleteLayer,
    handleDeleteTextOverlay,
    handleDeleteAudioObject,
    handleDeleteShape,
    handleDeleteGroup,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  const handleJumpTimelineStop = useCallback(
    (direction: -1 | 1) => {
      if (!activeScene) return;
      const span = activeSpanRef.current;
      const liveLocal = span
        ? Math.max(0, Math.min(span.durationSec, globalTimeRef.current - span.startSec))
        : localTimeSec;
      const stops = new Set<number>();
      for (const m of activeScene.markers ?? []) {
        if (activeWorkspaceRef.current === 'subtitle' && !timelineShowAllTracks) {
          if (m.kind === 'subtitle') stops.add(m.timeSec);
        } else {
          stops.add(m.timeSec);
        }
      }
      if (activeWorkspaceRef.current !== 'subtitle' || timelineShowAllTracks) {
        for (const ck of activeScene.cameraKeyframes ?? []) {
          stops.add(ck.time);
        }
        const selectedObj =
          (selectedShapeId && (activeScene.shapes || []).find((s) => s.id === selectedShapeId)) ||
          (selectedTextId && (activeScene.textOverlays || []).find((t) => t.id === selectedTextId)) ||
          (selectedLayerId && activeScene.layers.find((l) => l.id === selectedLayerId));
        if (selectedObj && 'keyframes' in selectedObj && Array.isArray(selectedObj.keyframes)) {
          for (const kf of selectedObj.keyframes) {
            stops.add(kf.time);
          }
        }
      }
      const sorted = Array.from(stops).sort((a, b) => a - b);
      if (sorted.length === 0) return;
      if (direction < 0) {
        const prev = [...sorted].reverse().find((t) => t < liveLocal - 0.03);
        if (prev !== undefined) handleScrubLocal(prev);
      } else {
        const next = sorted.find((t) => t > liveLocal + 0.03);
        if (next !== undefined) handleScrubLocal(next);
      }
    },
    [
      activeScene,
      localTimeSec,
      timelineShowAllTracks,
      selectedShapeId,
      selectedTextId,
      selectedLayerId,
      handleScrubLocal,
    ]
  );

  // Pintasan NLE: K = tambah keyframe di playhead, [ / ] = geser playhead ±0.1d (Shift ±1d), Alt + [ / ] = lompat patokan/KF.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput) return;
      if (
        projectModalOpen ||
        renderModalOpen ||
        importModalOpen ||
        assetLibraryOpen ||
        promptModalOpen ||
        shortcutHelpOpen
      ) {
        return;
      }
      if (event.altKey) {
        if (event.key === '[' || event.code === 'BracketLeft') {
          event.preventDefault();
          handleJumpTimelineStop(-1);
        } else if (event.key === ']' || event.code === 'BracketRight') {
          event.preventDefault();
          handleJumpTimelineStop(1);
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'k') {
        const targetId = selectedShapeId ?? selectedTextId ?? selectedLayerId;
        const span = activeSpanRef.current;
        const liveLocal = span
          ? Math.max(0, Math.min(span.durationSec, globalTimeRef.current - span.startSec))
          : 0;
        if (targetId) {
          event.preventDefault();
          handleUpsertKeyframeAtTime(targetId, {}, liveLocal, true);
        } else if (
          activeTab === 'scene' &&
          !selectedAudioId &&
          !selectedGroupId
        ) {
          event.preventDefault();
          handleUpsertCameraKeyframeAtTime({}, liveLocal, true);
          setOpenAnimationNonce((n) => n + 1);
        }
      } else if (event.key === '[' || event.key === ']') {
        event.preventDefault();
        const step = event.shiftKey ? 1.0 : 0.1;
        const dir = event.key === '[' ? -1 : 1;
        const span = activeSpanRef.current;
        const liveLocal = span
          ? Math.max(0, Math.min(span.durationSec, globalTimeRef.current - span.startSec))
          : 0;
        handleScrubLocal(liveLocal + dir * step);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedLayerId,
    selectedTextId,
    selectedShapeId,
    selectedAudioId,
    selectedGroupId,
    activeTab,
    handleUpsertKeyframeAtTime,
    handleUpsertCameraKeyframeAtTime,
    handleScrubLocal,
    handleJumpTimelineStop,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  const alignableItems = useMemo((): AlignBoxItem[] => {
    if (!activeScene) return [];
    const isPortrait = activeProject.aspectRatio === '9:16';
    const refStage = isPortrait ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
    const boxAspect = isPortrait ? 9 / 16 : 16 / 9;
    const dur =
      activeSpan?.durationSec ??
      getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration);

    const buildLayerItem = (layer: SceneLayer): AlignBoxItem => {
      const tr = evaluateLayerAtTime(layer, activeScene, localTimeSec, dur);
      const hasBorderFrame = resolveObjectBorder(layer, 1).hasFrameEffect;
      const overscan = layer.fitMode === 'cover' && !hasBorderFrame ? 1.3 : 1;
      const { halfW, halfH } = computeLayerHalfSizePct({
        fitMode: layer.fitMode,
        boxAspect,
        mediaAspect: stageMediaAspects[layer.id],
        scale: tr.scale * overscan,
        scaleX: tr.scaleX,
        scaleY: tr.scaleY,
      });
      return { kind: 'layer', id: layer.id, cx: tr.xPct, cy: tr.yPct, halfW, halfH };
    };

    const buildTextItem = (t: SceneTextOverlay): AlignBoxItem => {
      const kf =
        t.keyframes && t.keyframes.length > 0
          ? evaluateKeyframesAtTime(t.keyframes, localTimeSec)
          : null;
      const effective = kf ? ({ ...t, xPct: kf.xPct, yPct: kf.yPct } as typeof t) : t;
      const layout = layoutTitleCard(effective, refStage, measureTextBrowser);
      const scale = kf?.scale ?? 1;
      const scaleX = kf?.scaleX ?? 1;
      const scaleY = kf?.scaleY ?? 1;
      const halfW = layout
        ? ((layout.boxWidth / 2 / refStage.width) * 100) * scale * scaleX
        : ((t.widthPct ?? 86) / 2) * scale * scaleX;
      const halfH = layout
        ? ((layout.boxHeight / 2 / refStage.height) * 100) * scale * scaleY
        : 6 * scale * scaleY;
      return {
        kind: 'text',
        id: t.id,
        cx: kf?.xPct ?? t.xPct ?? 50,
        cy: kf?.yPct ?? t.yPct ?? 50,
        halfW,
        halfH,
      };
    };

    const buildShapeItem = (s: SceneShapeOverlay): AlignBoxItem => {
      const kfs = s.keyframes || [];
      const kf = kfs.length > 0 ? evaluateKeyframesAtTime(kfs, localTimeSec) : null;
      const sc = (s.scale ?? 1) * (kf?.scale ?? 1);
      const sx = kf?.scaleX ?? 1;
      const sy = kf?.scaleY ?? 1;
      return {
        kind: 'shape',
        id: s.id,
        cx: kf?.xPct ?? s.xPct,
        cy: kf?.yPct ?? s.yPct,
        halfW: (s.widthPct * sc * sx) / 2,
        halfH: (s.heightPct * sc * sy) / 2,
      };
    };

    const isLinkedShape = (s: SceneShapeOverlay) =>
      Boolean(s.linkedLayerId && activeScene.layers.some((l) => l.id === s.linkedLayerId));

    if (multiSelection.length > 0) {
      const items: AlignBoxItem[] = [];
      for (const m of multiSelection) {
        if (m.type === 'layer') {
          const l = activeScene.layers.find((x) => x.id === m.id);
          if (l) items.push(buildLayerItem(l));
        } else if (m.type === 'text') {
          const t = (activeScene.textOverlays || []).find((x) => x.id === m.id);
          if (t) items.push(buildTextItem(t));
        } else {
          const s = (activeScene.shapes || []).find((x) => x.id === m.id);
          if (s && !isLinkedShape(s)) items.push(buildShapeItem(s));
        }
      }
      return items;
    }

    if (activeTab === 'group' && selectedGroupId) {
      const items: AlignBoxItem[] = [];
      for (const l of activeScene.layers) {
        if (l.groupId === selectedGroupId) items.push(buildLayerItem(l));
      }
      for (const t of activeScene.textOverlays || []) {
        if (t.groupId === selectedGroupId) items.push(buildTextItem(t));
      }
      for (const s of activeScene.shapes || []) {
        if (s.groupId === selectedGroupId && !isLinkedShape(s)) items.push(buildShapeItem(s));
      }
      return items;
    }

    if (activeTab === 'subtitle') {
      const layout = layoutSubtitle(
        activeScene.subtitle,
        refStage,
        measureTextBrowser,
        localTimeSec,
        getSubtitleDisplayDurationSec(activeScene.durationSec, activeScene.audio?.durationSec),
        activeScene.narrationText,
        activeScene.audio?.wordTimings,
        resolveVoiceoverStartSec(activeScene)
      );
      const halfW = layout
        ? (layout.boxWidth / 2 / refStage.width) * 100
        : activeScene.subtitle.widthPct
          ? activeScene.subtitle.widthPct / 2
          : 35;
      const halfH = layout
        ? (layout.boxHeight / 2 / refStage.height) * 100
        : activeScene.subtitle.heightPct
          ? activeScene.subtitle.heightPct / 2
          : 8;
      return [
        {
          kind: 'subtitle',
          id: '__subtitle__',
          cx: activeScene.subtitle.xPct,
          cy: activeScene.subtitle.yPct,
          halfW,
          halfH,
        },
      ];
    }

    if (activeTab === 'audio' || activeTab === 'scene' || activeTab === 'narration') {
      return [];
    }

    if (activeTab === 'shape' && selectedShapeId) {
      const s = (activeScene.shapes || []).find((x) => x.id === selectedShapeId);
      if (s && !isLinkedShape(s)) return [buildShapeItem(s)];
    }

    if (activeTab === 'text' && selectedTextId) {
      const t = (activeScene.textOverlays || []).find((x) => x.id === selectedTextId);
      if (t) return [buildTextItem(t)];
    }

    if (selectedLayerId) {
      const l = activeScene.layers.find((x) => x.id === selectedLayerId);
      if (l) return [buildLayerItem(l)];
    }

    if (selectedTextId) {
      const t = (activeScene.textOverlays || []).find((x) => x.id === selectedTextId);
      if (t) return [buildTextItem(t)];
    }

    if (selectedShapeId) {
      const s = (activeScene.shapes || []).find((x) => x.id === selectedShapeId);
      if (s && !isLinkedShape(s)) return [buildShapeItem(s)];
    }

    return [];
  }, [
    activeScene,
    activeProject.aspectRatio,
    activeProject.audioSettings.autoFitSceneDuration,
    activeSpan,
    localTimeSec,
    stageMediaAspects,
    multiSelection,
    activeTab,
    selectedGroupId,
    selectedShapeId,
    selectedTextId,
    selectedLayerId,
  ]);

  const handleAlignObjects = useCallback(
    (mode: AlignMode, scopeOverride?: AlignScope) => {
      if (!activeScene || alignableItems.length === 0) return;
      const scope: AlignScope =
        alignableItems.length <= 1 ? 'canvas' : (scopeOverride ?? alignScope);
      const patches = computeObjectAlignPatches(alignableItems, mode, scope);
      if (patches.length === 0) return;

      const byKey = new Map(patches.map((p) => [`${p.kind}:${p.id}`, p]));
      const roundedT = Math.round(localTimeSec * 10) / 10;

      const patchObjectKeyframes = (
        kfs: LayerKeyframe[],
        xPct: number,
        yPct: number,
        fallbackScale = 1,
        fallbackRotation = 0
      ): LayerKeyframe[] => {
        const rawSel = selectedKeyframeId ? kfs.find((k) => k.id === selectedKeyframeId) : undefined;
        const selKf = rawSel && Math.abs(rawSel.time - roundedT) < 0.15 ? rawSel : undefined;
        if (!autoKeyframeRef.current && !selKf) {
          if (kfs.length === 0) {
            return [
              {
                id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                time: 0,
                x: xPct,
                y: yPct,
                scale: fallbackScale,
                scaleX: 1,
                scaleY: 1,
                rotation: fallbackRotation,
                opacity: 1,
                easing: 'easeInOut',
              },
            ];
          }
          return kfs.map((k) => ({ ...k, x: xPct, y: yPct }));
        }
        if (selKf) {
          return kfs.map((k) => (k.id === selKf.id ? { ...k, x: xPct, y: yPct } : k));
        }
        const existing = kfs.find((k) => Math.abs(k.time - roundedT) < 0.03);
        if (existing) {
          return kfs.map((k) => (k.id === existing.id ? { ...k, x: xPct, y: yPct } : k));
        }
        const base = kfs.length > 0 ? evaluateKeyframesAtTime(kfs, roundedT) : null;
        const newKf: LayerKeyframe = {
          id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time: roundedT,
          x: xPct,
          y: yPct,
          scale: base?.scale ?? fallbackScale,
          scaleX: base?.scaleX ?? 1,
          scaleY: base?.scaleY ?? 1,
          rotation: base?.rotationDeg ?? fallbackRotation,
          opacity: base?.opacity ?? 1,
          easing: 'easeInOut',
        };
        return [...kfs, newKf].sort((a, b) => a.time - b.time);
      };

      const scenePatch: Partial<ComicScene> = {};
      let touchedLayers = false;
      const nextLayers = activeScene.layers.map((l) => {
        const p = byKey.get(`layer:${l.id}`);
        if (!p) return l;
        touchedLayers = true;
        return { ...l, keyframes: patchObjectKeyframes(l.keyframes || [], p.xPct, p.yPct) };
      });
      if (touchedLayers) scenePatch.layers = nextLayers;

      let touchedTexts = false;
      const nextTexts = (activeScene.textOverlays || []).map((t) => {
        const p = byKey.get(`text:${t.id}`);
        if (!p) return t;
        touchedTexts = true;
        const kfs = t.keyframes || [];
        const nextKfs =
          kfs.length > 0 ? patchObjectKeyframes(kfs, p.xPct, p.yPct) : kfs;
        return {
          ...t,
          ...(nextKfs.length <= 1 ? { xPct: p.xPct, yPct: p.yPct } : {}),
          keyframes: nextKfs,
        };
      });
      if (touchedTexts) scenePatch.textOverlays = nextTexts;

      let touchedShapes = false;
      const nextShapes = (activeScene.shapes || []).map((s) => {
        const p = byKey.get(`shape:${s.id}`);
        if (!p) return s;
        touchedShapes = true;
        const kfs = s.keyframes || [];
        const nextKfs =
          kfs.length > 0
            ? patchObjectKeyframes(kfs, p.xPct, p.yPct, s.scale ?? 1, s.rotationDeg ?? 0)
            : kfs;
        return {
          ...s,
          ...(nextKfs.length <= 1 ? { xPct: p.xPct, yPct: p.yPct } : {}),
          keyframes: nextKfs,
        };
      });
      if (touchedShapes) scenePatch.shapes = nextShapes;

      const subPatch = byKey.get('subtitle:__subtitle__');
      if (subPatch) {
        scenePatch.subtitle = {
          ...activeScene.subtitle,
          xPct: subPatch.xPct,
          yPct: subPatch.yPct,
        };
      }

      if (Object.keys(scenePatch).length > 0) {
        updateActiveScene(scenePatch);
      }
    },
    [
      activeScene,
      alignableItems,
      alignScope,
      localTimeSec,
      selectedKeyframeId,
      updateActiveScene,
    ]
  );

  // Pintasan Zoom Kanvas: Ctrl/Cmd + =/+ (Zoom In), Ctrl/Cmd + - (Zoom Out), Ctrl/Cmd + 0 (Fit).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput) return;
      if (
        projectModalOpen ||
        renderModalOpen ||
        importModalOpen ||
        assetLibraryOpen ||
        promptModalOpen ||
        shortcutHelpOpen
      ) {
        return;
      }
      if (event.key === '=' || event.key === '+' || event.code === 'NumpadAdd') {
        event.preventDefault();
        setStageZoom((prev) => stepStageZoom(prev, 1));
      } else if (event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract') {
        event.preventDefault();
        setStageZoom((prev) => stepStageZoom(prev, -1));
      } else if (event.key === '0' || event.code === 'Numpad0') {
        event.preventDefault();
        setStageZoom('fit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  const handleUpdateSubtitleCues = (
    cues: Array<{ id: string; start: number; end: number; text: string }>
  ) => {
    if (!activeScene) return;
    updateActiveScene({
      subtitle: {
        ...activeScene.subtitle,
        timelineMode: 'manual',
        cues,
      },
    });
  };

  const handleUpdateSubtitleCuesInScene = (
    idx: number,
    cues: Array<{ id: string; start: number; end: number; text: string }>
  ) => {
    const sc = activeProject.scenes[idx];
    if (!sc) return;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((s, i) =>
        i === idx
          ? {
              ...s,
              subtitle: {
                ...s.subtitle,
                timelineMode: 'manual',
                cues,
              },
            }
          : s
      ),
    }));
  };

  const handleJumpToSubtitleCue = useCallback(
    (sceneIdx: number, startSec: number) => {
      const sp = spans.find((s) => s.sceneIndex === sceneIdx);
      if (!sp) return;
      handleScrubGlobal(sp.startSec + Math.max(0, startSec));
    },
    [spans]
  );

  const handleAddSubtitleCue = useCallback(
    (sceneIdx: number) => {
      const sc = activeProject.scenes[sceneIdx];
      if (!sc) return;
      const span = spans.find((s) => s.sceneIndex === sceneIdx);
      const base = span ? Math.max(0, globalTimeSec - span.startSec) : 0;
      const start = Math.round(base * 10) / 10;
      const newCue = { id: `cue-${Date.now()}`, start, end: start + 2, text: '' };
      const cues = [...(sc.subtitle?.cues || []), newCue];
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((s, i) =>
          i === sceneIdx
            ? {
                ...s,
                subtitle: {
                  ...s.subtitle,
                  timelineMode: 'manual',
                  cues,
                },
              }
            : s
        ),
      }));
      if (sceneIdx !== activeSceneIndex) setActiveSceneIndex(sceneIdx);
    },
    [activeProject, spans, globalTimeSec, activeSceneIndex]
  );

  const handleApplySubtitleGlobal = () => {
    if (!activeScene) return;
    const sharedLayout = extractSubtitleStyleProps(activeScene.subtitle);
    updateActiveProject((proj) => ({
      ...proj,
      globalSubtitleEnabled: true,
      scenes: syncSubtitleStyleAcrossScenes(proj.scenes, sharedLayout),
    }));
  };

  const handleApplySceneVisualToAll = () => {
    if (!activeScene) return;
    const src = activeScene;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        atmosphere: src.atmosphere,
        vignetteIntensity: src.vignetteIntensity,
        colorGrading: src.colorGrading ? { ...src.colorGrading } : sc.colorGrading,
        camera: src.camera ? { ...src.camera } : sc.camera,
        cameraSweepX: src.cameraSweepX,
        cameraSweepY: src.cameraSweepY,
        cameraMotionPreset: src.cameraMotionPreset ?? 'none',
        cameraMotionIntensity: src.cameraMotionIntensity ?? 1,
        transition: src.transition ? { ...src.transition } : sc.transition,
      })),
    }));
  };

  const handleApplySceneVisualToFollowing = () => {
    if (!activeScene) return;
    const src = activeScene;
    const startIdx = activeSceneIndex;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, i) => {
        if (i <= startIdx) return sc;
        return {
          ...sc,
          atmosphere: src.atmosphere,
          vignetteIntensity: src.vignetteIntensity,
          colorGrading: src.colorGrading ? { ...src.colorGrading } : sc.colorGrading,
          camera: src.camera ? { ...src.camera } : sc.camera,
          cameraSweepX: src.cameraSweepX,
          cameraSweepY: src.cameraSweepY,
          cameraMotionPreset: src.cameraMotionPreset ?? 'none',
          cameraMotionIntensity: src.cameraMotionIntensity ?? 1,
          transition: src.transition ? { ...src.transition } : sc.transition,
        };
      }),
    }));
  };

  const handleApplyTitleToAll = () => {
    if (!activeScene) return;
    const src = (activeScene.textOverlays || []).find((t: any) => t.id === '__title_card__');
    if (!src) return;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        textOverlays: (sc.textOverlays || []).map((t: any) =>
          t.id === '__title_card__' ? { ...t, ...src } : t
        ),
      })),
    }));
  };

  const handleApplyAudioToAll = () => {
    if (!activeScene) return;
    const src = activeScene.audio;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        audio: { ...sc.audio, volume: src.volume },
      })),
    }));
  };

  const handleApplyDurationAutoFitAll = () => {
    if (!activeScene) return;
    updateActiveProject((proj) => ({
      ...proj,
      audioSettings: { ...proj.audioSettings, autoFitSceneDuration: true },
    }));
  };

  const handleDuplicateLayer = (layerId: string) => {
    const scene = activeScene;
    if (!scene) return;
    const src = scene.layers.find((l) => l.id === layerId);
    if (!src) return;
    const copy: SceneLayer = {
      ...structuredClone(src),
      id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `${src.name} (Salinan)`,
    };
    updateActiveScene({ layers: [...scene.layers, copy] });
  };

  const handleApplyLayerMotionToAll = (layerId: string) => {
    const scene = activeScene;
    if (!scene) return;
    const src = scene.layers.find((l) => l.id === layerId);
    if (!src) return;
    const srcRole = src.layerRole ?? (src.fitMode === 'cover' ? 'background' : 'object');
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        layers: sc.layers.map((l, idx) => {
          const role = l.layerRole ?? (l.fitMode === 'cover' ? 'background' : 'object');
          const sameRole = role === srcRole;
          const sameIndexFallback = !sc.layers.some((x) => (x.layerRole ?? (x.fitMode === 'cover' ? 'background' : 'object')) === srcRole) && idx === scene.layers.findIndex((x) => x.id === layerId);
          if (!sameRole && !sameIndexFallback) return l;
          return {
            ...l,
            keyframes: structuredClone(src.keyframes),
            blendMode: src.blendMode,
          };
        }),
      })),
    }));
  };

  const handleApplyObjectTransitionsToAll = (
    scope: 'scene' | 'project',
    transitionIn?: ObjectTransitionConfig,
    transitionOut?: ObjectTransitionConfig
  ) => {
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, idx) => {
        if (scope === 'scene' && idx !== activeSceneIndex) return sc;
        return {
          ...sc,
          layers: sc.layers.map((l) => ({
            ...l,
            ...(transitionIn ? { transitionIn: { ...transitionIn } } : {}),
            ...(transitionOut ? { transitionOut: { ...transitionOut } } : {}),
          })),
        };
      }),
    }));
  };

  const handleSyncSceneWithTts = (sceneId?: string) => {
    const targetId = sceneId ?? activeScene?.id;
    if (!targetId) return;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) =>
        sc.id === targetId
          ? syncSceneFromWordTimings(sc, {
              fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
            })
          : sc
      ),
    }));
  };

  const handleSyncAllScenesWithTts = () => {
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) =>
        syncSceneFromWordTimings(sc, {
          fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
        })
      ),
    }));
  };

  const resolveVisualWithCascade = async (opts: {
    projectId: string;
    sceneId: string;
    narrationText: string;
    prompt: string;
    keywords?: string;
    stylePrompt: string;
    aspectRatio: AspectRatioMode;
    provider: AiImageProviderId;
    freeImageProvider?: FreeImageProviderId;
    includeNewsPhotos?: boolean;
    preferRealPhoto: boolean;
    strictMode?: 'ai' | 'free-stock';
    excludeSourceUrls?: string[];
    fallbackTitle?: string;
    storyContext?: VisualStoryContext;
  }): Promise<{ imageUrl: string; usedFallback: boolean }> => {
    const cleanPrompt = (opts.prompt || opts.keywords || opts.fallbackTitle || opts.narrationText || '').trim();
    const excludeList = opts.excludeSourceUrls;

    // Pencarian foto wajib memakai kata kunci bersih dari narasi, BUKAN deskripsi gaya kamera atau judul generik
    const searchKeywords = deriveNarrationSearchKeywords({
      shotNarration: opts.narrationText,
      aiSearchKeywords: opts.keywords,
      sceneNarration: opts.narrationText,
      topic: opts.fallbackTitle,
    });

    const tryFreeSearch = async (
      queryText: string,
      kwText?: string,
      useExcludes = true,
      providerOverride?: FreeImageProviderId
    ): Promise<string> => {
      const qClean = (queryText || kwText || '').trim();
      if (!qClean) return '';
      const free = await searchFreeImageOnServer({
        query: qClean,
        keywords: kwText || qClean,
        projectId: opts.projectId,
        sceneId: opts.sceneId,
        provider: providerOverride ?? opts.freeImageProvider,
        excludeUrls: useExcludes ? excludeList : undefined,
        aspectRatio: opts.aspectRatio,
      });
      if (free?.sourceUrl && excludeList && !excludeList.includes(free.sourceUrl)) {
        excludeList.push(free.sourceUrl);
      }
      return free?.imageUrl || '';
    };

    const tryNewsAndFreeSearch = async (): Promise<string> => {
      if (!searchKeywords) return '';
      const selectedProv = opts.freeImageProvider || 'auto';
      // Jika pengguna menyalakan opsi berita pada mode Auto, coba foto berita terkini dulu sesuai kata kunci narasi
      if (opts.includeNewsPhotos && selectedProv === 'auto') {
        try {
          const newsUrl = await tryFreeSearch(searchKeywords, searchKeywords, true, 'news-auto');
          if (newsUrl) return newsUrl;
        } catch {
          // Lanjut ke sumber foto gratis (Wikipedia/Openverse/NASA/dll.)
        }
      }
      try {
        const url = await tryFreeSearch(searchKeywords, searchKeywords, true, selectedProv);
        if (url) return url;
      } catch {
        // Jika sumber khusus berita tidak menemukan artikel relevan, izinkan cadangan foto gratis lain jika bukan strict
        if (selectedProv.startsWith('news-')) {
          try {
            const fallbackFreeUrl = await tryFreeSearch(searchKeywords, searchKeywords, true, 'auto');
            if (fallbackFreeUrl) return fallbackFreeUrl;
          } catch {
            // Lanjut ke ilustrasi AI
          }
        }
      }
      return '';
    };

    const tryAiGen = async (): Promise<string> => {
      const aiRes = await generateComicImageOnServer({
        projectId: opts.projectId,
        sceneId: opts.sceneId,
        narrationText: opts.narrationText,
        customVisualPrompt: cleanPrompt,
        stylePrompt: opts.stylePrompt,
        aspectRatio: opts.aspectRatio,
        provider: opts.provider,
        storyContext: opts.storyContext,
      });
      return aiRes?.imageUrl || '';
    };

    const preferPhoto =
      opts.strictMode === 'free-stock'
        ? true
        : opts.strictMode === 'ai'
          ? false
          : opts.preferRealPhoto;

    if (preferPhoto) {
      const photoUrl = await tryNewsAndFreeSearch();
      if (photoUrl) return { imageUrl: photoUrl, usedFallback: false };

      if (opts.strictMode !== 'free-stock') {
        try {
          const url = await tryAiGen();
          if (url) return { imageUrl: url, usedFallback: true };
        } catch {
          // AI gagal; coba pencarian ulang tanpa daftar eksklusi hanya jika masih memakai kata kunci narasi spesifik
        }
      }
      if (searchKeywords && searchKeywords.split(/\s+/).length >= 2) {
        try {
          const url = await tryFreeSearch(searchKeywords, searchKeywords, false);
          if (url) return { imageUrl: url, usedFallback: true };
        } catch {
          // Tidak tersedia
        }
      }
      return { imageUrl: '', usedFallback: false };
    }

    // Preferensi ilustrasi AI -> hanya cadangan foto nyata bila strictMode bukan 'ai'
    try {
      const url = await tryAiGen();
      if (url) return { imageUrl: url, usedFallback: false };
    } catch {
      // Lanjut ke pencarian foto nyata gratis hanya bila tidak dilarang oleh strictMode: 'ai'
    }
    if (opts.strictMode !== 'ai') {
      const backupPhotoUrl = await tryNewsAndFreeSearch();
      if (backupPhotoUrl) return { imageUrl: backupPhotoUrl, usedFallback: true };
    }
    return { imageUrl: '', usedFallback: false };
  };

  const handleGenerateVisualForLayer = async (
    layerId: string,
    mode: 'ai' | 'free-stock' = 'ai',
    sceneIdOverride?: string,
    shotIdOverride?: string
  ) => {
    const projNow = activeProjectRef.current;
    if (!projNow) return;
    const targetScene =
      (sceneIdOverride
        ? projNow.scenes.find((s) => s.id === sceneIdOverride)
        : activeScene) ?? projNow.scenes.find((s) => s.layers.some((l) => l.id === layerId));
    if (!targetScene) return;
    const targetLayer = layerId
      ? targetScene.layers.find((l) => l.id === layerId)
      : undefined;
    if (!targetLayer && !shotIdOverride) return;

    const matchedShot =
      (shotIdOverride
        ? (targetScene.shots || []).find((sh) => sh.id === shotIdOverride)
        : undefined) ??
      (targetLayer
        ? (targetScene.shots || []).find(
            (sh) =>
              sh.placeholderLayerId === layerId ||
              (targetLayer.shotId && sh.id === targetLayer.shotId) ||
              targetLayer.name.startsWith(`Shot ${sh.label}`)
          )
        : undefined);
    const cueTextForLayer =
      targetLayer?.cueId
        ? targetScene.subtitle?.cues?.find((c) => c.id === targetLayer.cueId)?.text
        : undefined;
    const narrationSlice =
      cueTextForLayer || matchedShot?.narration || targetScene.narrationText || targetScene.title;
    const promptSubject =
      targetLayer?.visualDescription ||
      matchedShot?.visualDescription ||
      narrationSlice;
    const derivedKeywords = deriveNarrationSearchKeywords({
      shotNarration: matchedShot?.narration,
      cueText: cueTextForLayer,
      aiSearchKeywords: targetLayer?.searchKeywords || matchedShot?.searchKeywords,
      sceneNarration: targetScene.narrationText,
      topic: projNow.title,
    });
    const targetDisplayName =
      targetLayer?.name ||
      (matchedShot ? `Shot ${matchedShot.label}` : targetScene.title);

    setErrorMessage(null);
    setBusyMessage(
      mode === 'free-stock'
        ? `Mencari foto nyata untuk ${targetDisplayName}...`
        : `Membuat visual AI untuk ${targetDisplayName}...`
    );
    try {
      const { imageUrl } = await resolveVisualWithCascade({
        projectId: projNow.id,
        sceneId: targetScene.id,
        narrationText: narrationSlice,
        prompt: promptSubject,
        keywords: derivedKeywords,
        stylePrompt: projNow.comicStylePrompt,
        aspectRatio: projNow.aspectRatio,
        provider: projNow.aiImageProvider,
        freeImageProvider: projNow.freeImageProvider,
        preferRealPhoto: mode === 'free-stock',
        strictMode: mode,
        fallbackTitle: projNow.title,
        storyContext: buildVisualStoryContext({
          project: projNow,
          scene: targetScene,
          layer: targetLayer,
          shot: matchedShot,
          shotNarration: narrationSlice,
        }),
      });
      if (!imageUrl) throw new Error('Tidak memperoleh gambar atau foto yang sesuai.');
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) =>
          sc.id === targetScene.id
            ? applyVisualToScene(sc, {
                url: imageUrl,
                mediaType: 'image',
                labelName: matchedShot ? `Visual Shot ${matchedShot.label}` : targetDisplayName,
                targetLayerId: targetLayer?.id ?? (layerId || undefined),
                shotId: shotIdOverride ?? matchedShot?.id,
              }).scene
            : sc
        ),
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal membuat visual shot.');
    } finally {
      setBusyMessage(null);
    }
  };

  // TTS & Audio Upload handlers
  const handleGenerateTtsForScene = async (sceneId: string) => {
    const targetScene = activeProject.scenes.find((s) => s.id === sceneId);
    if (!targetScene) return;
    setErrorMessage(null);
    setBusyMessage('Menghasilkan suara narasi TTS...');
    try {
      const res = await generateTtsOnServer({
        projectId: activeProject.id,
        sceneId: targetScene.id,
        text: targetScene.narrationText,
        provider: activeProject.ttsProvider,
        voice: activeProject.ttsVoice,
        style: activeProject.ttsStyle,
      });
      gaplessAudio.invalidateUrl(res.audioUrl);
      const nextDuration = activeProject.audioSettings.autoFitSceneDuration
        ? Math.max(targetScene.durationSec, Math.ceil((res.durationSec + 0.45) * 10) / 10)
        : targetScene.durationSec;

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const updated: ComicScene = {
            ...sc,
            durationSec: nextDuration,
            audio: {
              src: res.audioUrl,
              durationSec: res.durationSec,
              volume: 1,
              sourceType: 'tts',
              provider: res.provider,
              voice: res.voice,
              style: proj.ttsStyle,
              wordTimings: res.wordTimings,
            },
          };
          const shouldAutoSync =
            (Array.isArray(res.wordTimings) && res.wordTimings.length > 0) ||
            !sc.subtitle?.cues?.length;
          return shouldAutoSync
            ? syncSceneFromWordTimings(updated, {
                fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
              })
            : updated;
        }),
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menghasilkan suara narasi.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleGenerateSceneTts = async () => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyMessage('Menghasilkan suara narasi TTS...');
    try {
      const res = await generateTtsOnServer({
        projectId: activeProject.id,
        sceneId: activeScene.id,
        text: activeScene.narrationText,
        provider: activeProject.ttsProvider,
        voice: activeProject.ttsVoice,
        style: activeProject.ttsStyle,
      });
      gaplessAudio.invalidateUrl(res.audioUrl);
      const nextDuration = activeProject.audioSettings.autoFitSceneDuration
        ? Math.max(activeScene.durationSec, Math.ceil((res.durationSec + 0.45) * 10) / 10)
        : activeScene.durationSec;

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== activeScene.id) return sc;
          const updated: ComicScene = {
            ...sc,
            durationSec: nextDuration,
            audio: {
              src: res.audioUrl,
              durationSec: res.durationSec,
              volume: 1,
              sourceType: 'tts',
              provider: res.provider,
              voice: res.voice,
              style: proj.ttsStyle,
              wordTimings: res.wordTimings,
            },
          };
          const shouldAutoSync =
            (Array.isArray(res.wordTimings) && res.wordTimings.length > 0) ||
            !sc.subtitle?.cues?.length;
          return shouldAutoSync
            ? syncSceneFromWordTimings(updated, {
                fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
              })
            : updated;
        }),
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menghasilkan suara narasi.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const applyBatchSegmentsToProject = (
    proj: ComicProject,
    payload: {
      masterAudioUrl: string;
      masterDurationSec: number;
      cacheKey?: string | null;
      provider?: TtsProviderId;
      voice?: string;
      segments: BatchTtsSegmentResult[];
      sourceType?: 'tts' | 'uploaded';
    }
  ): ComicProject => {
    gaplessAudio.invalidateUrl(payload.masterAudioUrl);
    const segMap = new Map(payload.segments.map((s) => [s.sceneId, s]));
    const nextScenes = proj.scenes.map((sc) => {
      const seg = segMap.get(sc.id);
      if (!seg) return sc;
      gaplessAudio.invalidateUrl(seg.audioUrl);
      const nextDuration = proj.audioSettings.autoFitSceneDuration
        ? Math.max(1.5, Math.ceil((seg.durationSec + 0.45) * 10) / 10)
        : sc.durationSec;
      const updated: ComicScene = {
        ...sc,
        durationSec: nextDuration,
        audio: {
          src: seg.audioUrl,
          durationSec: seg.durationSec,
          volume: sc.audio?.volume ?? 1,
          sourceType: payload.sourceType ?? 'tts',
          provider: payload.provider ?? sc.audio?.provider ?? proj.ttsProvider,
          voice: payload.voice ?? sc.audio?.voice ?? proj.ttsVoice,
          style: proj.ttsStyle,
          wordTimings: seg.wordTimings,
        },
        subtitle: sc.subtitle
          ? {
              ...sc.subtitle,
              text: sc.narrationText || sc.subtitle.text || '',
            }
          : sc.subtitle,
      };
      return syncSceneFromWordTimings(updated, {
        fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
      });
    });

    return {
      ...proj,
      audioSettings: {
        ...proj.audioSettings,
        narrationMode: 'per-scene-gapless',
        masterVoSrc: payload.masterAudioUrl,
        masterVoName:
          payload.cacheKey
            ? `Narasi 1-Batch (${payload.segments.length} adegan)`
            : proj.audioSettings.masterVoName || `Master VO (${payload.segments.length} adegan)`,
        masterVoDurationSec: payload.masterDurationSec,
        ...(payload.cacheKey !== undefined ? { masterVoBatchCacheKey: payload.cacheKey } : {}),
      },
      scenes: nextScenes,
    };
  };

  const handleApplyManualAudioSplit = (result: ManualAudioSplitResult) => {
    updateActiveProject((proj) =>
      applyBatchSegmentsToProject(proj, {
        masterAudioUrl: result.masterAudioUrl,
        masterDurationSec: result.masterDurationSec,
        cacheKey: result.cacheKey ?? proj.audioSettings.masterVoBatchCacheKey,
        segments: result.segments,
        sourceType: result.cacheKey ? 'tts' : 'uploaded',
      })
    );
    setManualSplitModal(null);
  };

  const handleBatchGenerateAllTts = async (onlyMissing = true, forceRegenerate = false) => {
    const projNow = activeProjectRef.current;
    if (!projNow || batchRunning) return;
    const targets = projNow.scenes.filter((sc) => {
      if (!sc.narrationText?.trim()) return false;
      if (onlyMissing && sc.audio?.src) return false;
      return true;
    });
    if (targets.length === 0) {
      setErrorMessage(
        onlyMissing
          ? 'Semua adegan bernarasi sudah memiliki audio.'
          : 'Tidak ada adegan yang memiliki teks narasi.'
      );
      return;
    }

    batchCancelRef.current = false;
    setBatchRunning(true);
    setErrorMessage(null);

    try {
      if (!onlyMissing || targets.length >= 2) {
        setBusyState({
          message: `Mengunduh 1-batch TTS (${targets.length} adegan) & memecah sinkronisasi...`,
          percent: 35,
          current: 1,
          total: 1,
        });
        const batchRes = await generateBatchTtsOnServer({
          projectId: projNow.id,
          scenes: targets.map((sc) => ({
            sceneId: sc.id,
            title: sc.title,
            text: sc.narrationText,
          })),
          provider: projNow.ttsProvider,
          voice: projNow.ttsVoice,
          style: projNow.ttsStyle,
          forceRegenerate,
        });
        if (batchCancelRef.current) return;
        updateActiveProject((proj) =>
          applyBatchSegmentsToProject(proj, {
            masterAudioUrl: batchRes.masterAudioUrl,
            masterDurationSec: batchRes.masterDurationSec,
            cacheKey: batchRes.cacheKey ?? null,
            provider: batchRes.provider,
            voice: batchRes.voice,
            segments: batchRes.segments,
          })
        );
        return;
      }

      // 1 adegan saja -> generate satuan seperti biasa (otomatis memakai cache server)
      const target = targets[0];
      setBusyState({
        message: `Membuat suara TTS: ${target.title}...`,
        percent: 45,
        current: 1,
        total: 1,
      });
      const res = await generateTtsOnServer({
        projectId: projNow.id,
        sceneId: target.id,
        text: target.narrationText,
        provider: projNow.ttsProvider,
        voice: projNow.ttsVoice,
        style: projNow.ttsStyle,
      });
      gaplessAudio.invalidateUrl(res.audioUrl);
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== target.id) return sc;
          const nextDuration = proj.audioSettings.autoFitSceneDuration
            ? Math.max(1.5, Math.ceil((res.durationSec + 0.45) * 10) / 10)
            : sc.durationSec;
          const updated: ComicScene = {
            ...sc,
            durationSec: nextDuration,
            audio: {
              src: res.audioUrl,
              durationSec: res.durationSec,
              volume: 1,
              sourceType: 'tts',
              provider: res.provider,
              voice: res.voice,
              style: proj.ttsStyle,
              wordTimings: res.wordTimings,
            },
          };
          return syncSceneFromWordTimings(updated, {
            fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
          });
        }),
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal membuat/memecah suara TTS batch.'
      );
    } finally {
      setBatchRunning(false);
      setBusyState(null);
    }
  };

  const handleApplyCachedAudioToScene = async (sceneId: string, entry: TtsCacheEntryInfo) => {
    const projNow = activeProjectRef.current;
    if (!projNow) return;
    const targetScene = projNow.scenes.find((s) => s.id === sceneId);
    if (!targetScene) return;

    setErrorMessage(null);
    setBusyMessage(`Memasang suara narator tersimpan ke ${targetScene.title}...`);
    try {
      const res = await applyTtsCacheEntryToSceneOnServer(entry.key, {
        projectId: projNow.id,
        sceneId,
        text: targetScene.narrationText,
      });
      gaplessAudio.invalidateUrl(res.audioUrl);
      updateActiveProject((proj) => ({
        ...proj,
        ttsProvider: res.provider,
        ttsVoice: res.voice,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const nextDuration = proj.audioSettings.autoFitSceneDuration
            ? Math.max(1.5, Math.ceil((res.durationSec + 0.45) * 10) / 10)
            : sc.durationSec;
          const updated: ComicScene = {
            ...sc,
            durationSec: nextDuration,
            audio: {
              src: res.audioUrl,
              durationSec: res.durationSec,
              volume: sc.audio?.volume ?? 1,
              sourceType: 'tts',
              provider: res.provider,
              voice: res.voice,
              style: proj.ttsStyle,
              wordTimings: res.wordTimings,
            },
          };
          return syncSceneFromWordTimings(updated, {
            fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
          });
        }),
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memasang audio narator dari cache.'
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleApplySavedNarrationToProject = async (entry: TtsCacheEntryInfo) => {
    const projNow = activeProjectRef.current;
    if (!projNow || batchRunning) return;
    const targets = projNow.scenes.filter((sc) => Boolean(sc.narrationText?.trim()));
    if (targets.length === 0) {
      setErrorMessage('Tidak ada adegan dengan teks narasi pada proyek ini.');
      return;
    }

    batchCancelRef.current = false;
    setBatchRunning(true);
    setErrorMessage(null);
    setBusyState({
      message: 'Memasang narasi tersimpan & menyinkronkan ke seluruh adegan...',
      percent: 40,
      current: 1,
      total: 1,
    });
    try {
      const batchRes = await applySavedNarrationBatchOnServer(entry.key, {
        projectId: projNow.id,
        scenes: targets.map((sc) => ({
          sceneId: sc.id,
          title: sc.title,
          text: sc.narrationText,
        })),
      });
      if (batchCancelRef.current) return;
      updateActiveProject((proj) => ({
        ...applyBatchSegmentsToProject(proj, {
          masterAudioUrl: batchRes.masterAudioUrl,
          masterDurationSec: batchRes.masterDurationSec,
          cacheKey: batchRes.cacheKey ?? entry.key,
          provider: batchRes.provider,
          voice: batchRes.voice,
          segments: batchRes.segments,
        }),
        ttsProvider: batchRes.provider,
        ttsVoice: batchRes.voice,
      }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memasang narasi tersimpan ke proyek.'
      );
    } finally {
      setBatchRunning(false);
      setBusyState(null);
    }
  };

  const handleBatchGenerateAllShotVisuals = async (mode: 'auto' | 'ai' | 'free-stock' = 'auto') => {
    const projNow = activeProjectRef.current;
    if (!projNow || batchRunning) return;

    type VisualTask = {
      sceneId: string;
      sceneTitle: string;
      layerId: string | null;
      prompt: string;
      keywords?: string;
      narration: string;
      visualType?: string;
      storyContext: VisualStoryContext;
    };
    const tasks: VisualTask[] = [];
    for (let si = 0; si < projNow.scenes.length; si++) {
      const sc = projNow.scenes[si];
      const phLayers = sc.layers.filter((l) => isShotPlaceholderSrc(l.imageSrc));
      if (phLayers.length > 0) {
        for (const l of phLayers) {
          const isFloatingObj = l.layerRole === 'object' || l.id.startsWith('layer-obj-');
          const matchedShot = isFloatingObj
            ? (sc.shots || []).find((sh) => sh.placeholderLayerId === l.id)
            : (sc.shots || []).find(
                (sh) =>
                  sh.placeholderLayerId === l.id ||
                  (l.shotId && sh.id === l.shotId) ||
                  l.name.startsWith(`Shot ${sh.label}`)
              );
          const cueText = l.cueId
            ? (sc.subtitle?.cues || []).find((c) => c.id === l.cueId)?.text
            : undefined;
          const narrationSlice = cueText || matchedShot?.narration || sc.narrationText || sc.title;
          const derivedKw = deriveNarrationSearchKeywords({
            shotNarration: matchedShot?.narration,
            cueText,
            aiSearchKeywords: l.searchKeywords || matchedShot?.searchKeywords,
            sceneNarration: sc.narrationText,
            topic: projNow.title,
          });
          tasks.push({
            sceneId: sc.id,
            sceneTitle: sc.title,
            layerId: l.id,
            prompt:
              l.visualDescription ||
              matchedShot?.visualDescription ||
              narrationSlice,
            keywords: derivedKw,
            narration: narrationSlice,
            visualType: l.visualType || matchedShot?.visualType,
            storyContext: buildVisualStoryContext({
              project: projNow,
              scene: sc,
              sceneIndex: si,
              layer: l,
              shot: matchedShot,
              shotNarration: narrationSlice,
            }),
          });
        }
      } else if (sc.layers.length === 0 && (sc.narrationText?.trim() || sc.title?.trim())) {
        tasks.push({
          sceneId: sc.id,
          sceneTitle: sc.title,
          layerId: null,
          prompt: sc.narrationText || sc.title,
          narration: sc.narrationText,
          storyContext: buildVisualStoryContext({
            project: projNow,
            scene: sc,
            sceneIndex: si,
            layer: { layerRole: 'background' },
          }),
        });
      }
    }

    if (tasks.length === 0) {
      setErrorMessage('Semua shot & adegan sudah memiliki visual.');
      return;
    }

    batchCancelRef.current = false;
    setBatchRunning(true);
    setErrorMessage(null);
    let doneCount = 0;
    let fallbackCount = 0;
    let failCount = 0;
    const excludeSourceUrls: string[] = [];

    try {
      for (let i = 0; i < tasks.length; i++) {
        if (batchCancelRef.current) break;
        const task = tasks[i];
        const latestProj = activeProjectRef.current ?? projNow;
        const preferRealPhoto =
          mode === 'free-stock'
            ? true
            : mode === 'ai'
              ? false
              : prefersRealPhotoForVisual({
                  visualType: task.visualType,
                  projectStyle: latestProj.comicStylePrompt,
                });
        setBusyState({
          message:
            preferRealPhoto
              ? `Mencari foto nyata (${i + 1}/${tasks.length}): ${task.sceneTitle}...`
              : `Membuat ilustrasi AI (${i + 1}/${tasks.length}): ${task.sceneTitle}...`,
          percent: Math.round((i / tasks.length) * 100),
          current: i + 1,
          total: tasks.length,
        });

        const { imageUrl, usedFallback } = await resolveVisualWithCascade({
          projectId: latestProj.id,
          sceneId: task.sceneId,
          narrationText: task.narration,
          prompt: task.prompt,
          keywords: task.keywords,
          stylePrompt: latestProj.comicStylePrompt,
          aspectRatio: latestProj.aspectRatio,
          provider: latestProj.aiImageProvider,
          freeImageProvider: latestProj.freeImageProvider,
          preferRealPhoto,
          strictMode: mode === 'auto' ? undefined : mode,
          excludeSourceUrls,
          fallbackTitle: task.sceneTitle,
          storyContext: task.storyContext,
        });

        if (!imageUrl) {
          failCount += 1;
          continue;
        }
        if (usedFallback) fallbackCount += 1;

        updateActiveProject((proj) => ({
          ...proj,
          scenes: proj.scenes.map((sc) => {
            if (sc.id !== task.sceneId) return sc;
            if (task.layerId) {
              return {
                ...sc,
                layers: sc.layers.map((l) =>
                  l.id === task.layerId
                    ? {
                        ...l,
                        imageSrc: imageUrl,
                        mediaType: 'image',
                        visible: true,
                        fitMode:
                          l.layerRole === 'object' || l.id.startsWith('layer-obj-')
                            ? 'contain'
                            : 'cover',
                      }
                    : l
                ),
              };
            }
            const newLayer = createDefaultLayer(
              `batch-layer-${Date.now()}-${i}`,
              `Visual (${sc.title})`,
              imageUrl,
              'cover',
              pickDefaultShotMotionPreset(i),
              'background'
            );
            return { ...sc, layers: [newLayer, ...sc.layers] };
          }),
        }));
        doneCount += 1;
        setBusyState({
          message:
            preferRealPhoto
              ? `Mencari foto nyata (${i + 1}/${tasks.length}): ${task.sceneTitle}...`
              : `Membuat ilustrasi AI (${i + 1}/${tasks.length}): ${task.sceneTitle}...`,
          percent: Math.round(((i + 1) / tasks.length) * 100),
          current: i + 1,
          total: tasks.length,
        });

        if (!preferRealPhoto && i < tasks.length - 1 && !batchCancelRef.current) {
          await new Promise((r) => setTimeout(r, 700));
        }
      }

      if (fallbackCount > 0 || failCount > 0) {
        setErrorMessage(
          `Batch visual selesai: ${doneCount} terisi (${fallbackCount} memakai cadangan otomatis, ${failCount} gagal).`
        );
      }
    } finally {
      setBatchRunning(false);
      setBusyState(null);
    }
  };

  const handleUploadSceneVo = async (file: File) => {
    if (!activeScene) return;
    await handleUploadVoForScene(activeScene.id, file);
  };

  const handleUploadVoForScene = async (sceneId: string, file: File) => {
    const projNow = activeProjectRef.current;
    const targetScene = projNow?.scenes.find((s) => s.id === sceneId);
    if (!projNow || !targetScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah voice over (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(projNow.id, file, (pct) => {
        setBusyState({ message: `Mengunggah voice over (${file.name})...`, percent: pct });
      });
      const nextDuration = projNow.audioSettings.autoFitSceneDuration
        ? Math.max(targetScene.durationSec, Math.ceil((res.durationSec + 0.45) * 10) / 10)
        : targetScene.durationSec;

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const updated: ComicScene = {
            ...sc,
            durationSec: nextDuration,
            audio: {
              src: res.url,
              durationSec: res.durationSec,
              volume: 1,
              sourceType: 'uploaded',
            },
          };
          return !sc.subtitle?.cues?.length
            ? syncSceneFromWordTimings(updated, {
                fitDurationFromAudio: proj.audioSettings.autoFitSceneDuration,
              })
            : updated;
        }),
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah VO.');
    } finally {
      setBusyState(null);
    }
  };

  const handleUpdateSceneById = useCallback(
    (sceneId: string, patch: Partial<ComicScene>) => {
      updateActiveProject((proj) => {
        const target = proj.scenes.find((sc) => sc.id === sceneId);
        let nextScenes = proj.scenes.map((sc) =>
          sc.id === sceneId ? { ...sc, ...patch } : sc
        );
        if (patch.subtitle && target) {
          const prevSub = target.subtitle;
          const nextStyleAll = extractSubtitleStyleProps(patch.subtitle);
          const changedStyle: Partial<SubtitleConfig> = {};
          for (const [k, v] of Object.entries(nextStyleAll) as Array<[keyof SubtitleConfig, unknown]>) {
            if (prevSub?.[k] !== v) {
              (changedStyle as Record<string, unknown>)[k] = v;
            }
          }
          if (Object.keys(changedStyle).length > 0) {
            nextScenes = syncSubtitleStyleAcrossScenes(nextScenes, changedStyle);
          }
        }
        return {
          ...proj,
          scenes: nextScenes,
        };
      });
    },
    [updateActiveProject]
  );

  const handleUploadSceneVisualForScene = async (
    sceneId: string,
    file: File,
    opts?: { targetLayerId?: string; shotId?: string; appendAsLayer?: boolean }
  ) => {
    const projNow = activeProjectRef.current;
    const targetScene = projNow?.scenes.find((s) => s.id === sceneId);
    if (!projNow || !targetScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah media visual (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(projNow.id, file, (pct) => {
        setBusyState({ message: `Mengunggah media visual (${file.name})...`, percent: pct });
      });
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Visual Adegan';
      const mediaType =
        isVideoSrc(res.url) ||
        file.type.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)
          ? 'video'
          : 'image';

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          return applyVisualToScene(sc, {
            url: res.url,
            mediaType,
            labelName: cleanName,
            targetLayerId: opts?.targetLayerId,
            shotId: opts?.shotId,
            appendAsLayer: opts?.appendAsLayer,
          }).scene;
        }),
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah visual.');
    } finally {
      setBusyState(null);
    }
  };

  const handleUploadCueVisualObject = async (
    sceneId: string,
    file: File,
    cueId: string,
    cueStartSec: number,
    cueEndSec: number
  ) => {
    const projNow = activeProjectRef.current;
    const targetScene = projNow?.scenes.find((s) => s.id === sceneId);
    if (!projNow || !targetScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah objek pecahan subtitle (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(projNow.id, file, (pct) => {
        setBusyState({ message: `Mengunggah objek pecahan subtitle (${file.name})...`, percent: pct });
      });
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Objek Subtitle';
      const mediaType =
        isVideoSrc(res.url) ||
        file.type.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)
          ? 'video'
          : 'image';
      const startSec = Math.round(Math.max(0, cueStartSec) * 100) / 100;
      const endSec = Math.round(Math.max(startSec + 0.1, cueEndSec) * 100) / 100;
      const layerId = `layer-cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const layer = createDefaultLayer(layerId, cleanName, res.url, 'contain', 'none', 'object');
      layer.mediaType = mediaType;
      layer.visibleFromSec = startSec;
      layer.visibleToSec = endSec;
      layer.cueId = cueId;

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) =>
          sc.id === sceneId ? { ...sc, layers: [...sc.layers, layer] } : sc
        ),
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah objek visual.');
    } finally {
      setBusyState(null);
    }
  };

  const handleUploadCueAudioObject = async (
    sceneId: string,
    file: File,
    cueId: string,
    cueStartSec: number
  ) => {
    const projNow = activeProjectRef.current;
    const targetScene = projNow?.scenes.find((s) => s.id === sceneId);
    if (!projNow || !targetScene) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah suara pecahan subtitle (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(projNow.id, file, (pct) => {
        setBusyState({ message: `Mengunggah suara pecahan subtitle (${file.name})...`, percent: pct });
      });
      const startSec = Math.round(Math.max(0, cueStartSec) * 100) / 100;
      const obj: SceneAudioObject = {
        id: `audio-cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name.replace(/\.[^.]+$/, '') || 'Suara',
        src: res.url,
        kind: 'sfx',
        volume: 1,
        startSec,
        durationSec: res.durationSec && res.durationSec > 0 ? Math.round(res.durationSec * 100) / 100 : null,
        fadeInSec: 0,
        fadeOutSec: 0,
        loop: false,
        muted: false,
        cueId,
      };
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) =>
          sc.id === sceneId ? { ...sc, audioObjects: [...(sc.audioObjects || []), obj] } : sc
        ),
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah suara.');
    } finally {
      setBusyState(null);
    }
  };

  const handleInsertObjectTemplateForCue = useCallback(
    (sceneId: string, templateId: string, cueId: string, cueStartSec: number, cueEndSec: number) => {
      const template = objectTemplates.find((t) => t.id === templateId);
      if (!template) return;
      const payload = template.payload;
      const stamp = Date.now();
      const rand = Math.random().toString(36).slice(2, 6);
      const startSec = Math.round(Math.max(0, cueStartSec) * 100) / 100;
      const endSec = Math.round(Math.max(startSec + 0.1, cueEndSec) * 100) / 100;

      const usedGroupIds = new Set(
        payload.objects.map((o) => o.data.groupId).filter((x): x is string => Boolean(x))
      );
      const groupMap = new Map<string, string>();
      const newGroups = payload.groups
        .filter((g) => usedGroupIds.has(g.id))
        .map((g, i) => {
          const id = `group-cue-${stamp}-${i}-${rand}`;
          groupMap.set(g.id, id);
          return { ...g, id, cueId };
        });

      const addedLayers: SceneLayer[] = [];
      const addedTexts: SceneTextOverlay[] = [];
      const addedShapes: SceneShapeOverlay[] = [];

      payload.objects.forEach((obj, i) => {
        const id = `${obj.kind}-cue-${stamp}-${i}-${rand}`;
        const groupId = obj.data.groupId ? groupMap.get(obj.data.groupId) ?? null : null;
        const clone = {
          ...structuredClone(obj.data),
          id,
          groupId,
          visibleFromSec: startSec,
          visibleToSec: endSec,
          cueId,
        };
        if (obj.kind === 'layer') addedLayers.push(clone);
        else if (obj.kind === 'text') addedTexts.push(clone);
        else addedShapes.push(clone);
      });

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) =>
          sc.id === sceneId
            ? {
                ...sc,
                groups: [...(sc.groups || []), ...newGroups],
                layers: [...sc.layers, ...addedLayers],
                textOverlays: [...(sc.textOverlays || []), ...addedTexts],
                shapes: [...(sc.shapes || []), ...addedShapes],
              }
            : sc
        ),
      }));
    },
    [objectTemplates, updateActiveProject]
  );

  const handleRemoveCueAttachment = useCallback(
    (sceneId: string, kind: 'layer' | 'audio' | 'group', itemId: string) => {
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          if (kind === 'layer') {
            return { ...sc, layers: sc.layers.filter((l) => l.id !== itemId) };
          }
          if (kind === 'audio') {
            return {
              ...sc,
              audioObjects: (sc.audioObjects || []).filter((a) => a.id !== itemId),
            };
          }
          return {
            ...sc,
            groups: (sc.groups || []).filter((g) => g.id !== itemId),
            layers: sc.layers.filter((l) => l.groupId !== itemId),
            textOverlays: (sc.textOverlays || []).filter((t) => t.groupId !== itemId),
            shapes: (sc.shapes || []).filter((sh) => sh.groupId !== itemId),
          };
        }),
      }));
    },
    [updateActiveProject]
  );

  const handleGenerateSceneVisualForScene = async (
    sceneId: string,
    mode: 'ai' | 'free-stock',
    targetLayerId?: string,
    shotId?: string
  ) => {
    const projNow = activeProjectRef.current;
    const targetScene = projNow?.scenes.find((s) => s.id === sceneId);
    if (!projNow || !targetScene) return;

    const effectiveTargetLayerId =
      targetLayerId ??
      targetScene.layers.find((l) => isShotPlaceholderSrc(l.imageSrc))?.id;

    if (shotId || (effectiveTargetLayerId && targetScene.layers.some((l) => l.id === effectiveTargetLayerId))) {
      await handleGenerateVisualForLayer(effectiveTargetLayerId || '', mode, sceneId, shotId);
      return;
    }

    const promptSubject = targetScene.narrationText?.trim() || targetScene.title;
    setErrorMessage(null);
    setBusyMessage(
      mode === 'free-stock'
        ? `Mencari foto gratis untuk ${targetScene.title}...`
        : `Membuat visual AI untuk ${targetScene.title}...`
    );
    try {
      let imageUrl = '';
      if (mode === 'free-stock') {
        const free = await searchFreeImageOnServer({
          query: promptSubject,
          projectId: projNow.id,
          sceneId: targetScene.id,
          provider: projNow.freeImageProvider,
        });
        imageUrl = free.imageUrl;
      } else {
        const isMainBgTarget = !targetScene.layers.some(
          (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
        );
        const aiRes = await generateComicImageOnServer({
          projectId: projNow.id,
          sceneId: targetScene.id,
          narrationText: targetScene.narrationText,
          customVisualPrompt: promptSubject,
          stylePrompt: projNow.comicStylePrompt,
          aspectRatio: projNow.aspectRatio,
          provider: projNow.aiImageProvider,
          storyContext: buildVisualStoryContext({
            project: projNow,
            scene: targetScene,
            layer: { layerRole: isMainBgTarget ? 'background' : 'object' },
          }),
        });
        imageUrl = aiRes.imageUrl;
      }
      if (!imageUrl) throw new Error('Tidak memperoleh gambar.');
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const isMainBg = !sc.layers.some(
            (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
          );
          const layerId = `ai-layer-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const newLayer = createDefaultLayer(
            layerId,
            `Visual (${sc.title})`,
            imageUrl,
            isMainBg ? 'cover' : 'contain',
            'none',
            isMainBg ? 'background' : 'object'
          );
          return {
            ...sc,
            layers: isMainBg ? [newLayer, ...sc.layers] : [...sc.layers, newLayer],
          };
        }),
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal membuat visual adegan.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleImportSubtitleFileForTarget = async (target: string | 'project', file: File) => {
    setErrorMessage(null);
    try {
      const content = await file.text();
      const parsed = parseSubtitleFile(content);
      if (parsed.length === 0) {
        setErrorMessage('File subtitle kosong atau format tidak dikenali (.srt / .vtt).');
        return;
      }

      if (target === 'project') {
        updateActiveProject((proj) => {
          const { spans } = buildProjectTimeline(proj);
          const nextScenes = proj.scenes.map((sc, idx) => {
            const span = spans[idx];
            if (!span) return sc;
            const matching = parsed
              .filter((c) => c.end > span.startSec + 0.05 && c.start < span.endSec - 0.05)
              .map((c, ci) => ({
                id: `cue-imp-${idx}-${ci}-${Date.now().toString(36)}`,
                start: Math.max(0, Math.round((c.start - span.startSec) * 1000) / 1000),
                end: Math.min(
                  span.durationSec,
                  Math.max(0.2, Math.round((c.end - span.startSec) * 1000) / 1000)
                ),
                text: c.text,
              }))
              .filter((c) => c.end > c.start);
            if (matching.length === 0) return sc;
            return {
              ...sc,
              subtitle: {
                ...sc.subtitle,
                enabled: true,
                timelineMode: 'manual' as const,
                cues: matching,
                text: matching.map((c) => c.text).join(' '),
              },
            };
          });
          return {
            ...proj,
            globalSubtitleEnabled: true,
            scenes: nextScenes,
          };
        });
        return;
      }

      updateActiveProject((proj) => {
        const { spans } = buildProjectTimeline(proj);
        const sceneIdx = proj.scenes.findIndex((s) => s.id === target);
        if (sceneIdx < 0) return proj;
        const span = spans[sceneIdx];
        const minStart = parsed[0]?.start ?? 0;
        const offset =
          span && span.startSec > 0.5 && minStart >= span.startSec - 0.5
            ? span.startSec
            : 0;
        const cues = parsed.map((c, ci) => {
          const start = Math.max(0, Math.round((c.start - offset) * 1000) / 1000);
          const end = Math.max(start + 0.2, Math.round((c.end - offset) * 1000) / 1000);
          return {
            id: `cue-sc-${sceneIdx}-${ci}-${Date.now().toString(36)}`,
            start,
            end,
            text: c.text,
          };
        });
        const nextScenes = proj.scenes.map((sc) =>
          sc.id === target
            ? {
                ...sc,
                subtitle: {
                  ...sc.subtitle,
                  enabled: true,
                  timelineMode: 'manual' as const,
                  cues,
                  text: cues.map((c) => c.text).join(' '),
                },
              }
            : sc
        );
        return {
          ...proj,
          globalSubtitleEnabled: true,
          scenes: syncSubtitleStyleAcrossScenes(nextScenes, { enabled: true }),
        };
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal membaca file subtitle.');
    }
  };

  const handleEnableAllSubtitles = useCallback(() => {
    updateActiveProject((proj) => ({
      ...proj,
      globalSubtitleEnabled: true,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        subtitle: {
          ...sc.subtitle,
          enabled: true,
          text: sc.subtitle?.text?.trim() || sc.narrationText?.trim() || '',
        },
      })),
    }));
  }, [updateActiveProject]);

  const handleUploadBgm = async (file: File) => {
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah musik latar (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
        setBusyState({ message: `Mengunggah musik latar (${file.name})...`, percent: pct });
      });
      updateActiveProject((proj) => ({
        ...proj,
        audioSettings: {
          ...proj.audioSettings,
          bgmSrc: res.url,
          bgmName: res.filename,
        },
      }));
      return res.url;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah BGM.');
      return '';
    } finally {
      setBusyState(null);
    }
  };

  const handleUploadMasterVo = async (file: File) => {
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah master voice over (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
        setBusyState({ message: `Mengunggah master voice over (${file.name})...`, percent: pct });
      });
      updateActiveProject((proj) => ({
        ...proj,
        audioSettings: {
          ...proj.audioSettings,
          narrationMode: 'master-vo',
          masterVoSrc: res.url,
          masterVoName: res.filename,
          masterVoDurationSec: res.durationSec,
        },
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah VO master.');
    } finally {
      setBusyState(null);
    }
  };

  // Multi-scene operations
  const handleAddScene = () => {
    updateActiveProject((proj) => {
      const refStyle = proj.scenes[0]?.subtitle
        ? extractSubtitleStyleProps(proj.scenes[0].subtitle)
        : {};
      const newScene = createBlankScene(proj.scenes.length);
      newScene.subtitle = { ...newScene.subtitle, ...refStyle };
      return {
        ...proj,
        globalSubtitleEnabled: true,
        scenes: [...proj.scenes, newScene],
      };
    });
    setActiveSceneIndex(activeProject.scenes.length);
  };

  const handleAddScenes = (count: number) => {
    const n = Math.max(1, Math.round(count || 1));
    updateActiveProject((proj) => {
      const refStyle = proj.scenes[0]?.subtitle
        ? extractSubtitleStyleProps(proj.scenes[0].subtitle)
        : {};
      const next = [...proj.scenes];
      for (let i = 0; i < n; i += 1) {
        const sc = createBlankScene(next.length);
        sc.subtitle = { ...sc.subtitle, ...refStyle };
        next.push(sc);
      }
      return { ...proj, globalSubtitleEnabled: true, scenes: next };
    });
    setActiveSceneIndex(activeProject.scenes.length + n - 1);
  };

  const handleDuplicateScene = (idx: number) => {
    const src = activeProject.scenes[idx];
    if (!src) return;
    const copy: ComicScene = {
      ...structuredClone(src),
      id: `scene-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${src.title} (Salinan)`,
    };
    const nextScenes = [...activeProject.scenes];
    nextScenes.splice(idx + 1, 0, copy);
        updateActiveProject((proj) => ({ ...proj, scenes: nextScenes }));
    setActiveSceneIndex(idx + 1);
  };

  const handleDuplicateVariant = (idx: number) => {
    const src = activeProject.scenes[idx];
    if (!src) return;
    const copy: ComicScene = {
      ...structuredClone(src),
      id: `scene-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${src.title} (Varian)`,
      cameraSweepX: Math.max(-12, Math.min(12, (src.cameraSweepX ?? 0) + 2)),
      cameraSweepY: Math.max(-8, Math.min(8, (src.cameraSweepY ?? 0) - 1)),
    };
    const nextScenes = [...activeProject.scenes];
    nextScenes.splice(idx + 1, 0, copy);
    updateActiveProject((proj) => ({ ...proj, scenes: nextScenes }));
    setActiveSceneIndex(idx + 1);
  };




  const handleReorderLayers = (sceneIdx: number, fromId: string, toId: string) => {
    if (fromId === toId) return;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, i) => {
        if (i !== sceneIdx) return sc;
        const layers = [...sc.layers];
        const from = layers.findIndex((l) => l.id === fromId);
        const to = layers.findIndex((l) => l.id === toId);
        if (from < 0 || to < 0) return sc;
        const [moved] = layers.splice(from, 1);
        layers.splice(to, 0, moved);
        return { ...sc, layers };
      }),
    }));
  };

  // Urutkan objek timeline dalam tipe yang sama (layer/teks/bentuk/audio).
  // Hanya berlaku dalam grup yang sama agar urutan visual tetap konsisten.
  const handleReorderTimelineObject = (
    type: 'layer' | 'text' | 'shape' | 'audio',
    fromId: string,
    toId: string
  ) => {
    if (!activeScene || fromId === toId) return;
    const key =
      type === 'layer'
        ? 'layers'
        : type === 'text'
          ? 'textOverlays'
          : type === 'shape'
            ? 'shapes'
            : 'audioObjects';
    const list: any[] = ((activeScene as any)[key] || []) as any[];
    const from = list.findIndex((item) => item.id === fromId);
    const to = list.findIndex((item) => item.id === toId);
    if (from < 0 || to < 0) return;
    const fromGroup = type === 'audio' ? null : (list[from].groupId ?? null);
    const toGroup = type === 'audio' ? null : (list[to].groupId ?? null);
    if (fromGroup !== toGroup) return;
    const copy = [...list];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    updateActiveScene({ [key]: copy } as Partial<ComicScene>);
  };

  const handleReorderTextOverlays = (sceneIdx: number, fromId: string, toId: string) => {
    if (fromId === toId) return;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc, i) => {
        if (i !== sceneIdx) return sc;
        const list = [...(sc.textOverlays || [])];
        const from = list.findIndex((t) => t.id === fromId);
        const to = list.findIndex((t) => t.id === toId);
        if (from < 0 || to < 0) return sc;
        const [moved] = list.splice(from, 1);
        list.splice(to, 0, moved);
        return { ...sc, textOverlays: list };
      }),
    }));
  };

  const handleAddObjectInScene = async (sceneIdx: number, files: FileList) => {
    const target = activeProject.scenes[sceneIdx];
    const list = Array.from(files);
    if (!target || list.length === 0) return;
    setErrorMessage(null);
    setBusyState({
      message: `Mengunggah ${list.length} objek gambar...`,
      percent: 0,
      current: 0,
      total: list.length,
    });
    try {
      const uploadedLayers: SceneLayer[] = [];
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
          setBusyState({
            message: `Mengunggah objek (${i + 1}/${list.length}): ${file.name}`,
            percent: Math.round((i * 100 + pct) / list.length),
            current: i + 1,
            total: list.length,
          });
        });
        const layerId = `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const isVid = isVideoSrc(res.url) || file.type.startsWith('video/');
        const layer = createDefaultLayer(
          layerId,
          file.name.replace(/\.[^.]+$/, ''),
          res.url,
          'contain',
          isVid ? 'none' : 'float',
          'object'
        );
        layer.mediaType = isVid ? 'video' : 'image';
        uploadedLayers.push(layer);
      }
      if (uploadedLayers.length === 0) return;
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc, i) =>
          i === sceneIdx ? { ...sc, layers: [...sc.layers, ...uploadedLayers] } : sc
        ),
      }));
      setSelectedLayerId(uploadedLayers[uploadedLayers.length - 1].id);
      setActiveSceneIndex(sceneIdx);
      setActiveTab('layers');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setBusyState(null);
    }
  };

  const handleAddAudioObjectInScene = async (sceneIdx: number, file: File) => {
    const target = activeProject.scenes[sceneIdx];
    if (!target) return;
    setErrorMessage(null);
    setBusyState({ message: `Mengunggah audio (${file.name})...`, percent: 0 });
    try {
      const res = await uploadProjectMedia(activeProject.id, file, (pct) => {
        setBusyState({ message: `Mengunggah audio (${file.name})...`, percent: pct });
      });
      const obj = {
        id: `audio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name.replace(/\.[^.]+$/, '') || 'Audio',
        src: res.url,
        kind: 'sfx' as any,
        volume: 1,
        startSec: 0,
        durationSec: res.durationSec || null,
        fadeInSec: 0,
        fadeOutSec: 0,
        loop: false,
        muted: false,
      };
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc, i) =>
          i === sceneIdx ? { ...sc, audioObjects: [...(sc.audioObjects || []), obj] } : sc
        ),
      }));
      setActiveSceneIndex(sceneIdx);
      setSelectedLayerId(null);
      setSelectedTextId(null);
      setSelectedShapeId(null);
      setSelectedAudioId(obj.id);
      setActiveTab('audio');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah audio.');
    } finally {
      setBusyState(null);
    }
  };

  const handleMoveScene = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= activeProject.scenes.length) return;
    const nextScenes = [...activeProject.scenes];
    const [moved] = nextScenes.splice(idx, 1);
    nextScenes.splice(target, 0, moved);
    updateActiveProject((proj) => ({ ...proj, scenes: nextScenes }));
    setActiveSceneIndex(target);
  };

  const handleDeleteScene = (idx: number) => {
    if (activeProject.scenes.length <= 1) return;
    const nextScenes = activeProject.scenes.filter((_, i) => i !== idx);
    updateActiveProject((proj) => ({ ...proj, scenes: nextScenes }));
    setActiveSceneIndex(Math.max(0, Math.min(idx, nextScenes.length - 1)));
  };

  const handleBatchDeleteEmpty = () => {
    const kept = activeProject.scenes.filter((s) => s.narrationText?.trim());
    if (kept.length === 0) return;
    if (kept.length === activeProject.scenes.length) return;
    updateActiveProject((proj) => ({ ...proj, scenes: kept }));
    setActiveSceneIndex(0);
  };

  // Multi-project handlers
  const handleCreateBlankProject = async (title: string, ratio: AspectRatioMode) => {
    setBusyState({ message: 'Membuat proyek baru...', percent: 35 });
    try {
      await flushPendingSave();
      const created = await createProjectOnServer(title, ratio);
      setProjects((prev) => [created, ...prev]);
      setActiveProjectId(created.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);
    } finally {
      setBusyState(null);
    }
  };

  const handleCreateTemplateProject = async (
    templateId: string,
    title: string,
    ratio: AspectRatioMode
  ) => {
    setBusyState({ message: 'Membuat proyek dari template...', percent: 35 });
    try {
      await flushPendingSave();
      const proj = createBlankProject(title, ratio);
      const templates: Record<string, { title: string; location: string; narration: string }[]> = {
        short: [
          { title: 'Pembukaan', location: 'Babak 1', narration: 'Perkenalkan topik dan tarik perhatian penonton.' },
          { title: 'Inti Cerita', location: 'Babak 2', narration: 'Sampaikan inti peristiwa dengan detail penting.' },
          { title: 'Penutup', location: 'Babak 3', narration: 'Ringkas pesan dan ajakan untuk menonton lagi.' },
        ],
        mystery: [
          { title: 'Misteri Dimulai', location: 'Lokasi Awal', narration: 'Perkenalkan misteri yang belum terpecahkan.' },
          { title: 'Petunjuk', location: 'Tempat Kejadian', narration: 'Tunjukkan petunjuk-petunjuk penting.' },
          { title: 'Plot Twist', location: 'Titik Balik', narration: 'Ungkap fakta mengejutkan yang mengubah cerita.' },
          { title: 'Kesimpulan', location: 'Epilog', narration: 'Simpulkan apa yang diketahui dan yang masih misterius.' },
        ],
        docu: [
          { title: 'Konteks', location: 'Latar Belakang', narration: 'Berikan konteks sejarah atau latar masalah.' },
          { title: 'Peristiwa Utama', location: 'Momen Kunci', narration: 'Jelaskan peristiwa utama secara kronologis.' },
          { title: 'Dampak', location: 'Akibat', narration: 'Tunjukkan dampak dan perubahan yang terjadi.' },
          { title: 'Refleksi', location: 'Penutup', narration: 'Ajak penonton merefleksikan makna peristiwa.' },
        ],
        history: [
          { title: 'Latar Zaman', location: 'Masa Lalu', narration: 'Gambarkan situasi dan latar zaman sebelum peristiwa terjadi.' },
          { title: 'Pemicu Peristiwa', location: 'Titik Awal', narration: 'Jelaskan pemicu utama yang mengubah jalannya sejarah.' },
          { title: 'Puncak Konflik', location: 'Momen Kritis', narration: 'Tunjukkan puncak peristiwa dan keputusan penting yang diambil.' },
          { title: 'Warisan Sejarah', location: 'Dampak', narration: 'Ringkas dampak jangka panjang dan pelajaran dari peristiwa ini.' },
        ],
      };
      const items = templates[templateId] ?? templates.short;
      proj.scenes = items.map((item, idx) => {
        const sc = createBlankScene(idx, item.title);
        sc.yearLocation = item.location;
        sc.narrationText = item.narration;
        sc.subtitle.text = item.narration;
        sc.subtitle.titleTag = `ADEGAN ${String(idx + 1).padStart(2, '0')} · ${item.location.toUpperCase()}`;
        if (templateId === 'history') {
          sc.colorGrading = { brightness: 0.9, contrast: 1.38, saturation: 0.62, temperature: 0.18, tint: 0.03 };
          sc.vignetteIntensity = 0.55;
          sc.atmosphere = idx % 2 === 0 ? 'dust' : 'embers';
          sc.transition = { mode: 'dissolve', durationSec: 0.8 };
        }
        return sc;
      });
      setBusyState({ message: 'Menyimpan proyek template ke server...', percent: 75 });
      const saved = await createProjectOnServer(proj.title, ratio, proj);
      setProjects((prev) => [saved, ...prev]);
      setActiveProjectId(saved.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);
    } finally {
      setBusyState(null);
    }
  };

  // Terapkan template pribadi yang tersimpan di server sebagai project baru.
  const handleApplyTemplateProject = async (templateProject: ComicProject) => {
    setBusyState({ message: 'Menerapkan template proyek...', percent: 40 });
    try {
      await flushPendingSave();
      const draft = createBlankProject(templateProject.title, templateProject.aspectRatio);
      const stamp = Date.now();
      const scenes = (templateProject.scenes || []).map((sc, idx) => ({
        ...sc,
        id: `${sc.id}-tpl-${stamp}-${idx}`,
      }));
      const proj: ComicProject = {
        ...draft,
        ...templateProject,
        id: draft.id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        scenes,
      };
      const saved = await createProjectOnServer(proj.title, proj.aspectRatio, proj);
      setProjects((prev) => [saved, ...prev]);
      setActiveProjectId(saved.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);
    } finally {
      setBusyState(null);
    }
  };

  const handleCreateFromPlainNarration = async (opts: {
    title: string;
    rawText: string;
    aspectRatio: AspectRatioMode;
    visualStyle?: string;
    narrationGender?: 'male' | 'female';
    narrationStyle?: NarrationStyleId;
    autoGenerateTts?: boolean;
  }) => {
    setBusyState({ message: 'Menyusun adegan, shot & subtitle dari narasi...', percent: 12 });
    try {
      await flushPendingSave();
      const draft = plainNarrationToProject({
        title: opts.title,
        rawText: opts.rawText,
        aspectRatio: opts.aspectRatio,
        visualStyle: opts.visualStyle,
        narrationGender: opts.narrationGender,
        narrationStyle: opts.narrationStyle,
        globalSubtitleEnabled: true,
      });
      setBusyState({ message: 'Menyimpan struktur proyek ke server...', percent: 25 });
      const saved = await createProjectOnServer(draft.title, draft.aspectRatio, draft);
      setProjects((prev) => [saved, ...prev]);
      setActiveProjectId(saved.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);

      if (!opts.autoGenerateTts) return;

      batchCancelRef.current = false;
      setBatchRunning(true);
      let working = structuredClone(saved);
      try {
        const narrated = working.scenes.filter((sc) => sc.narrationText.trim().length > 0);
        if (narrated.length >= 2) {
          setBusyState({
            message: `Mengunduh 1-batch suara TTS (${narrated.length} adegan) & memecah subtitle...`,
            percent: 55,
            current: 1,
            total: 1,
          });
          const batchRes = await generateBatchTtsOnServer({
            projectId: saved.id,
            scenes: narrated.map((sc) => ({
              sceneId: sc.id,
              title: sc.title,
              text: sc.narrationText,
            })),
            provider: working.ttsProvider,
            voice: working.ttsVoice,
            style: working.ttsStyle,
          });
          if (!batchCancelRef.current) {
            working = applyBatchSegmentsToProject(working, {
              masterAudioUrl: batchRes.masterAudioUrl,
              masterDurationSec: batchRes.masterDurationSec,
              cacheKey: batchRes.cacheKey ?? null,
              provider: batchRes.provider,
              voice: batchRes.voice,
              segments: batchRes.segments,
            });
          }
        } else if (narrated.length === 1) {
          const sc = narrated[0];
          const scIndex = working.scenes.findIndex((s) => s.id === sc.id);
          setBusyState({
            message: 'Membuat suara narasi...',
            percent: 60,
            current: 1,
            total: 1,
          });
          const tts = await generateTtsOnServer({
            projectId: saved.id,
            sceneId: sc.id,
            text: sc.narrationText,
            provider: working.ttsProvider,
            voice: working.ttsVoice,
            style: working.ttsStyle,
          });
          gaplessAudio.invalidateUrl(tts.audioUrl);
          sc.audio = {
            src: tts.audioUrl,
            durationSec: tts.durationSec,
            volume: 1,
            sourceType: 'tts',
            provider: tts.provider,
            voice: tts.voice,
            style: working.ttsStyle,
            wordTimings: tts.wordTimings,
          };
          if (scIndex >= 0) {
            working.scenes[scIndex] = syncSceneFromWordTimings(sc, {
              fitDurationFromAudio: working.audioSettings.autoFitSceneDuration,
            });
          }
        }
        setBusyState({ message: 'Menyimpan proyek akhir...', percent: 96 });
        const finalized = await saveProjectOnServer(working);
        setProjects((prev) => prev.map((p) => (p.id === finalized.id ? finalized : p)));
      } catch {
        setProjects((prev) => prev.map((p) => (p.id === working.id ? working : p)));
      } finally {
        setBatchRunning(false);
      }
    } finally {
      setBusyState(null);
    }
  };

  const normalizeAiKeyframes = (
    rawKfs: unknown,
    idPrefix: string,
    fallback: { x: number; y: number; scale: number; rotation: number; opacity: number },
    options?: {
      windowFromSec?: number;
      windowToSec?: number | null;
      sceneDurationSec?: number;
      clampMode?: 'background' | 'object' | 'text' | 'shape' | 'none';
      aspectRatio?: AspectRatioMode;
    }
  ): LayerKeyframe[] => {
    const ratio: '9:16' | '16:9' = options?.aspectRatio === '16:9' ? '16:9' : '9:16';
    return normalizeAnchoredKeyframes({
      rawKfs,
      idPrefix,
      fallback,
      windowFromSec: options?.windowFromSec ?? 0,
      windowToSec: options?.windowToSec ?? null,
      sceneDurationSec: options?.sceneDurationSec ?? 120,
      clampMode: options?.clampMode ?? 'none',
      aspectRatio: ratio,
    });
  };

  const extractFrameBorderSpec = (raw: any): FrameBorderSpec | null => {
    const fb = raw?.frameBorder ?? raw?.frame_border;
    if (!fb || typeof fb !== 'object' || !fb.enabled) return null;
    const strokeWidth =
      typeof fb.strokeWidth === 'number'
        ? fb.strokeWidth
        : typeof fb.stroke_width === 'number'
          ? fb.stroke_width
          : undefined;
    const strokeOpacity =
      typeof fb.strokeOpacity === 'number'
        ? fb.strokeOpacity
        : typeof fb.stroke_opacity === 'number'
          ? fb.stroke_opacity
          : undefined;
    const borderRadius =
      typeof fb.borderRadius === 'number'
        ? fb.borderRadius
        : typeof fb.border_radius === 'number'
          ? fb.border_radius
          : undefined;
    const fillColor =
      typeof fb.fillColor === 'string'
        ? fb.fillColor
        : typeof fb.fill_color === 'string'
          ? fb.fill_color
          : undefined;
    const fillOpacity =
      typeof fb.fillOpacity === 'number'
        ? fb.fillOpacity
        : typeof fb.fill_opacity === 'number'
          ? fb.fill_opacity
          : undefined;
    const paddingPct =
      typeof fb.paddingPct === 'number'
        ? fb.paddingPct
        : typeof fb.padding_pct === 'number'
          ? fb.padding_pct
          : undefined;
    return {
      enabled: true,
      ...(fb.shape === 'ellipse' || fb.shape === 'rectangle' ? { shape: fb.shape } : {}),
      ...(typeof fb.color === 'string' ? { color: fb.color } : {}),
      ...(typeof strokeWidth === 'number' ? { strokeWidth } : {}),
      ...(typeof strokeOpacity === 'number' ? { strokeOpacity } : {}),
      ...(typeof borderRadius === 'number' ? { borderRadius } : {}),
      ...(typeof fillColor === 'string' ? { fillColor } : {}),
      ...(typeof fillOpacity === 'number' ? { fillOpacity } : {}),
      ...(typeof paddingPct === 'number' ? { paddingPct } : {}),
    };
  };

  const buildFloatingObjectLayersFromDraft = (opts: {
    idSeed: string;
    sceneDurationSec: number;
    aspectRatio: AspectRatioMode;
    cues: SubtitleCueItem[];
    shots: NonNullable<ComicScene['shots']>;
    sceneOverlayObjects?: unknown;
    perShotRawShots?: unknown[];
    outBorderShapes?: SceneShapeOverlay[];
  }): SceneLayer[] => {
    const {
      idSeed,
      sceneDurationSec,
      aspectRatio,
      cues,
      shots,
      sceneOverlayObjects,
      perShotRawShots,
      outBorderShapes,
    } = opts;
    const safeRatio: '9:16' | '16:9' = aspectRatio === '16:9' ? '16:9' : '9:16';
    const dur = Math.max(0.5, sceneDurationSec || 7);

    const rawItems: Array<{ raw: any; forcedShotIndex?: number }> = [];
    if (Array.isArray(sceneOverlayObjects)) {
      sceneOverlayObjects.forEach((raw) => {
        if (raw && typeof raw === 'object') rawItems.push({ raw });
      });
    }
    if (Array.isArray(perShotRawShots)) {
      perShotRawShots.forEach((sh: any, si: number) => {
        if (Array.isArray(sh?.overlayObjects)) {
          sh.overlayObjects.forEach((raw: any) => {
            if (raw && typeof raw === 'object') rawItems.push({ raw, forcedShotIndex: si });
          });
        }
      });
    }
    if (rawItems.length === 0) return [];

    const cueById = new Map(cues.map((c) => [c.id, c]));
    const defaultInModes: Array<SceneLayer['transitionIn']> = [
      { mode: 'zoom-in', durationSec: 0.35 },
      { mode: 'slide-up', durationSec: 0.35 },
      { mode: 'slide-left', durationSec: 0.35 },
      { mode: 'slide-right', durationSec: 0.35 },
      { mode: 'wipe-left', durationSec: 0.35 },
    ];
    const defaultOutModes: Array<SceneLayer['transitionOut']> = [
      { mode: 'fade', durationSec: 0.26 },
      { mode: 'zoom-out', durationSec: 0.26 },
      { mode: 'slide-down', durationSec: 0.26 },
    ];
    const defaultMotionPresets: Array<SceneLayer['motionPreset']> = [
      'float',
      'sway',
      'ken-zoom-in',
    ];
    const defaultPositionsX = [38, 62, 50];
    const defaultPositionsY = [38, 42, 34];
    const defaultRotations = [-2.4, 2.4, -1.5];

    return rawItems.map(({ raw, forcedShotIndex }, oi) => {
      const targetShotIdx =
        typeof forcedShotIndex === 'number'
          ? forcedShotIndex
          : typeof raw?.shotIndex === 'number' && Number.isFinite(raw.shotIndex)
            ? Math.round(raw.shotIndex)
            : oi;
      const matchedShot =
        shots.length > 0
          ? shots[Math.max(0, Math.min(shots.length - 1, targetShotIdx))]
          : undefined;

      let cueTarget: SubtitleCueItem | undefined;
      if (typeof raw?.cueIndex === 'number' && Number.isFinite(raw.cueIndex) && cues.length > 0) {
        const ci = Math.max(0, Math.round(raw.cueIndex));
        const shotCueIds = matchedShot?.cueIds || [];
        const sceneCue = cues[Math.min(cues.length - 1, ci)];
        if (
          matchedShot &&
          shotCueIds.length > 0 &&
          ci < shotCueIds.length &&
          (!sceneCue || !shotCueIds.includes(sceneCue.id))
        ) {
          cueTarget = cueById.get(shotCueIds[ci]) ?? sceneCue;
        } else {
          cueTarget = sceneCue;
        }
      }

      const rawFrom =
        typeof raw?.visibleFromSec === 'number' && Number.isFinite(raw.visibleFromSec)
          ? raw.visibleFromSec
          : cueTarget
            ? Math.max(matchedShot?.startSec ?? 0, cueTarget.start)
            : matchedShot?.startSec ?? 0;
      const fromSec = Math.round(Math.max(0, Math.min(dur - 0.2, rawFrom)) * 100) / 100;

      const rawEnd =
        typeof raw?.visibleToSec === 'number' && Number.isFinite(raw.visibleToSec)
          ? raw.visibleToSec
          : matchedShot
            ? Math.max(fromSec + 0.4, matchedShot.endSec)
            : cueTarget
              ? Math.max(fromSec + 0.5, Math.min(dur, cueTarget.end + 1.8))
              : dur;
      const endSec = Math.round(Math.max(fromSec + 0.25, Math.min(dur, rawEnd)) * 100) / 100;
      const toSec = endSec >= dur - 0.02 ? null : endSec;

      const geom = sanitizeLayerGeometry({
        x:
          typeof raw?.xPct === 'number'
            ? raw.xPct
            : typeof raw?.x === 'number'
              ? raw.x
              : defaultPositionsX[oi % defaultPositionsX.length],
        y:
          typeof raw?.yPct === 'number'
            ? raw.yPct
            : typeof raw?.y === 'number'
              ? raw.y
              : defaultPositionsY[oi % defaultPositionsY.length],
        scale:
          typeof raw?.scale === 'number' && Number.isFinite(raw.scale)
            ? Math.max(0.28, Math.min(0.68, raw.scale))
            : safeRatio === '9:16'
              ? 0.48
              : 0.44,
        layerRole: 'object',
        fitMode: 'contain',
        aspectRatio: safeRatio,
      });

      const rot =
        typeof raw?.rotationDeg === 'number' && Number.isFinite(raw.rotationDeg)
          ? Math.max(-12, Math.min(12, raw.rotationDeg))
          : typeof raw?.rotation === 'number' && Number.isFinite(raw.rotation)
            ? Math.max(-12, Math.min(12, raw.rotation))
            : defaultRotations[oi % defaultRotations.length];

      const layerId = `layer-obj-${idSeed}-${oi + 1}`;
      const normalizedKfs = normalizeAnchoredKeyframes({
        rawKfs: raw?.keyframes,
        idPrefix: layerId,
        fallback: { x: geom.x, y: geom.y, scale: geom.scale, rotation: rot, opacity: 1 },
        windowFromSec: fromSec,
        windowToSec: toSec,
        sceneDurationSec: dur,
        clampMode: 'object',
        aspectRatio: safeRatio,
      });

      const settleTime =
        Math.round(
          Math.min(endSec, fromSec + Math.min(0.35, Math.max(0.14, (endSec - fromSec) * 0.25))) * 100
        ) / 100;
      const driftEndTime = Math.round(Math.max(settleTime + 0.1, endSec - 0.08) * 100) / 100;
      const finalKfs: LayerKeyframe[] =
        normalizedKfs.length >= 2
          ? normalizedKfs
          : [
              {
                id: `${layerId}-kf-0`,
                time: fromSec,
                x: geom.x,
                y: Math.min(64, Math.round((geom.y + 2.5) * 100) / 100),
                scale: Math.round(Math.max(0.24, geom.scale * 0.86) * 100) / 100,
                rotation: rot,
                opacity: 0.88,
                easing: 'easeOut',
              },
              {
                id: `${layerId}-kf-1`,
                time: settleTime,
                x: geom.x,
                y: geom.y,
                scale: geom.scale,
                rotation: rot,
                opacity: 1,
                easing: 'easeInOut',
              },
              {
                id: `${layerId}-kf-2`,
                time: driftEndTime,
                x: geom.x,
                y: Math.max(16, Math.round((geom.y - 1.5) * 100) / 100),
                scale: Math.round(Math.min(0.72, geom.scale * 1.04) * 100) / 100,
                rotation: Math.round((rot + (oi % 2 === 0 ? 1.2 : -1.2)) * 100) / 100,
                opacity: 1,
                easing: 'easeInOut',
              },
            ];

      const rawMotion = typeof raw?.motionPreset === 'string' ? raw.motionPreset.trim() : '';
      const validMotions = new Set([
        'ken-zoom-in',
        'ken-zoom-out',
        'pan-left',
        'pan-right',
        'pan-up',
        'float',
        'sway',
      ]);
      const motionPreset = (
        validMotions.has(rawMotion)
          ? rawMotion
          : defaultMotionPresets[oi % defaultMotionPresets.length]
      ) as SceneLayer['motionPreset'];

      const trInParsed = raw?.transitionIn ? objectTransitionForShot(raw.transitionIn) : null;
      const transitionIn =
        trInParsed && trInParsed.mode !== 'none'
          ? trInParsed
          : defaultInModes[oi % defaultInModes.length];

      const trOutParsed = raw?.transitionOut ? objectTransitionForShot(raw.transitionOut) : null;
      const transitionOut =
        trOutParsed && trOutParsed.mode !== 'none'
          ? trOutParsed
          : defaultOutModes[oi % defaultOutModes.length];

      const visualDesc = String(raw?.visualPrompt || raw?.visualDescription || raw?.name || '').trim();
      const searchKw =
        typeof raw?.searchKeywords === 'string' && raw.searchKeywords.trim()
          ? raw.searchKeywords.trim()
          : undefined;
      const cleanName =
        typeof raw?.name === 'string' && raw.name.trim()
          ? raw.name.trim().slice(0, 60)
          : searchKw
            ? `Objek · ${searchKw.slice(0, 44)}`
            : `Foto Objek ${oi + 1}`;

      const baseLayer = shotPlaceholderLayer({
        id: layerId,
        shotNo: matchedShot?.label || String(oi + 1).padStart(2, '0'),
        visualLabel: isRealPhotoVisualType(raw?.visualType) ? 'Foto Objek' : 'Objek AI',
        description: visualDesc || cleanName,
        accent: BLUEPRINT_MARKER_COLORS[(oi + 1) % BLUEPRINT_MARKER_COLORS.length],
        aspectRatio: safeRatio,
        startSec: fromSec,
        endSec,
        sceneDurationSec: dur,
        transitionIn,
        transitionOut,
        motionPreset,
        motionIntensity: 0.9,
        layerRole: 'object',
        fitMode: 'contain',
        keyframes: finalKfs,
        nameOverride: cleanName,
      });

      const rawBorderWidth =
        typeof raw?.borderWidth === 'number'
          ? Math.max(0, Math.min(48, raw.borderWidth))
          : typeof raw?.border_width === 'number'
            ? Math.max(0, Math.min(48, raw.border_width))
            : undefined;
      const rawBorderEnabled =
        typeof raw?.borderEnabled === 'boolean'
          ? raw.borderEnabled
          : typeof raw?.border_enabled === 'boolean'
            ? raw.border_enabled
            : typeof rawBorderWidth === 'number'
              ? rawBorderWidth > 0
              : undefined;
      const layerResult: SceneLayer = {
        ...baseLayer,
        ...(matchedShot ? { shotId: matchedShot.id } : {}),
        ...(cueTarget ? { cueId: cueTarget.id } : {}),
        ...(visualDesc ? { visualDescription: visualDesc } : {}),
        ...(searchKw ? { searchKeywords: searchKw } : {}),
        ...(typeof raw?.visualType === 'string' && raw.visualType.trim()
          ? { visualType: raw.visualType.trim() }
          : {}),
        ...(rawBorderEnabled !== undefined ? { borderEnabled: rawBorderEnabled } : {}),
        ...(raw?.borderStyle ?? raw?.border_style
          ? { borderStyle: normalizeObjectBorderStyle(raw.borderStyle ?? raw.border_style, 'solid') }
          : {}),
        ...(typeof (raw?.borderColor ?? raw?.border_color) === 'string'
          ? { borderColor: raw.borderColor ?? raw.border_color }
          : {}),
        ...(typeof rawBorderWidth === 'number'
          ? { borderWidth: rawBorderWidth }
          : rawBorderEnabled
            ? { borderWidth: 4 }
            : {}),
        ...(typeof (raw?.borderOpacity ?? raw?.border_opacity) === 'number'
          ? { borderOpacity: Math.max(0, Math.min(1, raw.borderOpacity ?? raw.border_opacity)) }
          : rawBorderEnabled
            ? { borderOpacity: 0.9 }
            : {}),
        ...(typeof (raw?.borderRadius ?? raw?.border_radius) === 'number'
          ? { borderRadius: Math.max(0, Math.min(240, raw.borderRadius ?? raw.border_radius)) }
          : {}),
        ...(typeof raw?.padding === 'number' ? { padding: Math.max(0, Math.min(160, raw.padding)) } : {}),
        ...(typeof (raw?.paddingBgColor ?? raw?.padding_bg_color) === 'string'
          ? { paddingBgColor: raw.paddingBgColor ?? raw.padding_bg_color }
          : {}),
        ...(typeof (raw?.paddingBgOpacity ?? raw?.padding_bg_opacity) === 'number'
          ? { paddingBgOpacity: Math.max(0, Math.min(1, raw.paddingBgOpacity ?? raw.padding_bg_opacity)) }
          : {}),
      };

      const fbSpec = extractFrameBorderSpec(raw);
      if (fbSpec && outBorderShapes && !rawBorderEnabled && typeof raw?.padding !== 'number') {
        outBorderShapes.push(
          buildSyncedBorderShapeForLayer({
            layer: layerResult,
            aspectRatio: safeRatio,
            sceneDurationSec: dur,
            spec: fbSpec,
            shapeId: `shape-frame-${layerId}`,
          })
        );
      }

      return layerResult;
    });
  };

  const buildProjectFromStoryboardDraft = (draft: any, ratio: AspectRatioMode): ComicProject => {
    if (!draft || !Array.isArray(draft.scenes) || draft.scenes.length === 0) {
      throw new Error('Hasil naskah AI tidak lengkap atau belum berisi daftar adegan.');
    }
    const dir = draft?.projectDirectives;
    const safeRatio: '9:16' | '16:9' =
      dir?.aspectRatio === '16:9' || dir?.aspectRatio === '9:16'
        ? dir.aspectRatio
        : ratio === '16:9'
          ? '16:9'
          : '9:16';
    const resolvedTitle =
      String(draft.projectTitle ?? draft.title ?? '').trim() || 'Proyek Kronik AI';
    const proj = createBlankProject(resolvedTitle, safeRatio);
    proj.globalSubtitleEnabled =
      typeof dir?.subtitleEnabled === 'boolean' ? dir.subtitleEnabled : true;
    if (dir?.visualMode === 'ai-only' || dir?.visualMode === 'real-photo-only' || dir?.visualMode === 'auto') {
      proj.visualMode = dir.visualMode;
    }
    if (typeof dir?.narrationStyle === 'string' && dir.narrationStyle.trim()) {
      proj.ttsStyle = dir.narrationStyle;
    }
    const configuredTtsMap: Partial<Record<TtsProviderId, boolean>> = { 'edge-tts': true };
    (providers?.tts || []).forEach((t) => {
      configuredTtsMap[t.id] = t.configured;
    });
    if (dir?.ttsProvider || dir?.ttsVoice || dir?.voiceGender) {
      const resolvedVoice = resolveEffectiveVoice({
        desiredProvider: dir?.ttsProvider,
        desiredVoice: dir?.ttsVoice,
        voiceGender: dir?.voiceGender,
        configuredProviders: configuredTtsMap,
      });
      proj.ttsProvider = resolvedVoice.provider;
      proj.ttsVoice = resolvedVoice.voice;
    }
    if (typeof draft.comicStylePrompt === 'string' && draft.comicStylePrompt.trim()) {
      proj.comicStylePrompt = draft.comicStylePrompt.trim();
    }
    if (typeof draft.stylePreset === 'string' && draft.stylePreset.trim()) {
      proj.subtitle = draft.stylePreset.trim();
    }
    const subStyle = draft.subtitleStyle;
    proj.scenes = draft.scenes.map((s: any, idx: number) => {
      const sc = createBlankScene(idx, String(s?.title ?? '').trim() || `Adegan ${idx + 1}`);
      if (typeof dir?.subtitleEnabled === 'boolean') {
        sc.subtitle.enabled = dir.subtitleEnabled;
      }
      sc.yearLocation = s.yearLocation ?? '';
      sc.narrationText = s.narrationText ?? '';
      sc.subtitle.text = s.comicCaption ?? s.narrationText?.slice(0, 120) ?? '';
      sc.subtitle.titleTag = `ADEGAN ${String(idx + 1).padStart(2, '0')} · ${(sc.yearLocation || 'KRONIK').toUpperCase()}`;
      if (subStyle) {
        if (subStyle.bgStyle === 'line' || subStyle.bgStyle === 'box') {
          sc.subtitle.bgStyle = subStyle.bgStyle;
        }
        if (typeof subStyle.bgColor === 'string') sc.subtitle.bgColor = subStyle.bgColor;
        if (typeof subStyle.bgOpacity === 'number') {
          sc.subtitle.bgOpacity = Math.max(0, Math.min(1, subStyle.bgOpacity));
        }
        if (typeof subStyle.wordByWord === 'boolean') sc.subtitle.wordByWord = subStyle.wordByWord;
        if (typeof subStyle.activeWordColor === 'string') {
          sc.subtitle.activeWordColor = subStyle.activeWordColor;
        }
        if (
          subStyle.fontFamily === 'sans' ||
          subStyle.fontFamily === 'serif' ||
          subStyle.fontFamily === 'mono'
        ) {
          sc.subtitle.fontFamily = subStyle.fontFamily;
        }
        if (typeof subStyle.borderEnabled === 'boolean') {
          sc.subtitle.borderEnabled = subStyle.borderEnabled;
        }
        if (subStyle.borderStyle) {
          sc.subtitle.borderStyle = normalizeObjectBorderStyle(subStyle.borderStyle, 'solid');
        }
        if (typeof subStyle.borderColor === 'string') {
          sc.subtitle.borderColor = subStyle.borderColor;
        }
        if (typeof subStyle.borderWidth === 'number') {
          sc.subtitle.borderWidth = Math.max(0, Math.min(48, subStyle.borderWidth));
          if (typeof subStyle.borderEnabled !== 'boolean') {
            sc.subtitle.borderEnabled = subStyle.borderWidth > 0;
          }
        } else if (subStyle.borderEnabled && !(sc.subtitle.borderWidth && sc.subtitle.borderWidth > 0)) {
          sc.subtitle.borderWidth = 4;
        }
        if (typeof subStyle.borderOpacity === 'number') {
          sc.subtitle.borderOpacity = Math.max(0, Math.min(1, subStyle.borderOpacity));
        } else if (sc.subtitle.borderEnabled && !(sc.subtitle.borderOpacity && sc.subtitle.borderOpacity > 0)) {
          sc.subtitle.borderOpacity = 0.85;
        }
        if (typeof subStyle.borderRadius === 'number') {
          sc.subtitle.borderRadius = Math.max(0, Math.min(48, subStyle.borderRadius));
        }
        if (typeof subStyle.padding === 'number') {
          sc.subtitle.padding = Math.max(0, Math.min(120, subStyle.padding));
        }
      }
      if (typeof s.atmosphere === 'string') {
        sc.atmosphere = normalizeAtmosphere(s.atmosphere, 'none');
      }
      if (s.transition && typeof s.transition === 'object' && typeof s.transition.mode === 'string') {
        const mode = normalizeSceneTransitionMode(s.transition.mode, 'dissolve');
        sc.transition = {
          mode,
          durationSec:
            typeof s.transition.durationSec === 'number'
              ? s.transition.durationSec
              : mode === 'page-turn'
                ? BOOK_PAGE_TURN_PRESET.durationSec
                : 0.6,
        };
      } else if (typeof s.transition === 'string') {
        const mode = normalizeSceneTransitionMode(s.transition, 'dissolve');
        sc.transition = {
          mode,
          durationSec: mode === 'page-turn' ? BOOK_PAGE_TURN_PRESET.durationSec : 0.6,
        };
      }
      if (typeof s.cameraMotionPreset === 'string') sc.cameraMotionPreset = s.cameraMotionPreset as any;
      if (typeof s.cameraSweepX === 'number') sc.cameraSweepX = Math.max(-12, Math.min(12, s.cameraSweepX));
      if (typeof s.cameraSweepY === 'number') sc.cameraSweepY = Math.max(-8, Math.min(8, s.cameraSweepY));
      if (typeof s.vignetteIntensity === 'number') sc.vignetteIntensity = Math.max(0, Math.min(1, s.vignetteIntensity));
      if (s.colorGrading && typeof s.colorGrading === 'object') {
        sc.colorGrading = {
          brightness: typeof s.colorGrading.brightness === 'number' ? Math.max(0.5, Math.min(1.5, s.colorGrading.brightness)) : 1,
          contrast: typeof s.colorGrading.contrast === 'number' ? Math.max(0.5, Math.min(1.5, s.colorGrading.contrast)) : 1,
          saturation: typeof s.colorGrading.saturation === 'number' ? Math.max(0, Math.min(2, s.colorGrading.saturation)) : 1,
          temperature: typeof s.colorGrading.temperature === 'number' ? Math.max(-1, Math.min(1, s.colorGrading.temperature)) : 0,
          tint: typeof s.colorGrading.tint === 'number' ? Math.max(-1, Math.min(1, s.colorGrading.tint)) : 0,
        };
      }

      // Bangun pecahan subtitle -> shots + placeholder layers + cameraKeyframes bila AI mengembalikan shots[]
      if (Array.isArray(s.shots) && s.shots.length > 0) {
        const wordCount = Math.max(1, (sc.narrationText || '').split(/\s+/).filter(Boolean).length);
        sc.durationSec = Math.max(4, Math.round((wordCount / 2.4 + 0.6) * 10) / 10);
        const totalShotWords = Math.max(
          1,
          s.shots.reduce((acc: number, sh: any) => acc + Math.max(1, String(sh?.narration || '').split(/\s+/).filter(Boolean).length), 0)
        );
        let cursor = 0;
        const plans: any[] = [];
        const layers: SceneLayer[] = [];
        const markers: SceneMarker[] = [];
        const generatedCues: SubtitleCueItem[] = [];
        const cueStamp = Date.now();

        s.shots.forEach((rawShot: any, si: number) => {
          const isLast = si === s.shots.length - 1;
          const sw = Math.max(1, String(rawShot?.narration || '').split(/\s+/).filter(Boolean).length);
          const endSec = isLast
            ? sc.durationSec
            : Math.round(Math.min(sc.durationSec - 0.3, cursor + Math.max(1.2, (sc.durationSec * sw) / totalShotWords)) * 100) / 100;
          const shotNo = String(si + 1).padStart(2, '0');
          const shotId = `shot-${idx + 1}-${si + 1}`;
          const layerId = `layer-shot-${idx + 1}-${si + 1}`;
          const accent = BLUEPRINT_MARKER_COLORS[si % BLUEPRINT_MARKER_COLORS.length];

          // Pecahan subtitle untuk shot ini: pakai subtitlePhrases[] bila tersedia, atau pecah narasi shot <=6 kata
          const rawPhrases = Array.isArray(rawShot?.subtitlePhrases)
            ? rawShot.subtitlePhrases.map((p: unknown) => String(p || '').trim()).filter(Boolean)
            : [];
          const phrases =
            rawPhrases.length > 0
              ? rawPhrases
              : (() => {
                  const shotWords = String(rawShot?.narration || '').trim().split(/\s+/).filter(Boolean);
                  return shotWords.length > 0 ? chunkWords(shotWords, 6).map((g) => g.join(' ')) : [];
                })();

          const shotCueIds: string[] = [];
          if (phrases.length > 0) {
            const totalWeight = phrases.reduce((sum: number, ph: string) => sum + Math.max(4, ph.length), 0);
            let subCursor = cursor;
            phrases.forEach((phText: string, pi: number) => {
              const isLastPhrase = pi === phrases.length - 1;
              const slice = isLastPhrase
                ? Math.max(0.2, endSec - subCursor)
                : Math.max(0.3, (Math.max(4, phText.length) / totalWeight) * Math.max(0.4, endSec - cursor));
              const cStart = Math.round(subCursor * 100) / 100;
              const cEnd = isLastPhrase
                ? Math.round(endSec * 100) / 100
                : Math.round(Math.min(endSec, subCursor + slice) * 100) / 100;
              const cueId = `cue-ai-${idx}-${si}-${pi}-${cueStamp}`;
              generatedCues.push({
                id: cueId,
                start: cStart,
                end: Math.max(cStart + 0.1, cEnd),
                text: phText,
              });
              shotCueIds.push(cueId);
              subCursor = cEnd;
            });
          }

          const cleanKeywords =
            typeof rawShot?.searchKeywords === 'string' && rawShot.searchKeywords.trim()
              ? rawShot.searchKeywords.trim()
              : undefined;

          plans.push({
            id: shotId,
            label: shotNo,
            startSec: cursor,
            endSec,
            narration: String(rawShot?.narration || ''),
            visualDescription: String(rawShot?.visualPrompt || s.visualPrompt || ''),
            ...(cleanKeywords ? { searchKeywords: cleanKeywords } : {}),
            visualType: rawShot?.visualType,
            cameraMovement: rawShot?.cameraMovement,
            transitionOut: rawShot?.transitionOut,
            placeholderLayerId: layerId,
            ...(shotCueIds.length > 0 ? { cueIds: shotCueIds } : {}),
          });

          const layerRole: 'background' | 'object' =
            rawShot?.layerRole === 'object' ? 'object' : 'background';
          const fitMode: 'cover' | 'contain' =
            rawShot?.fitMode === 'cover' || rawShot?.fitMode === 'contain'
              ? rawShot.fitMode
              : layerRole === 'object'
                ? 'contain'
                : 'cover';
          const baseGeom = sanitizeLayerGeometry({
            x: 50,
            y: 50,
            scale: layerRole === 'object' ? 0.56 : 1,
            layerRole,
            fitMode,
            aspectRatio: safeRatio,
          });
          const shotKeyframes = normalizeAnchoredKeyframes({
            rawKfs: rawShot?.keyframes,
            idPrefix: layerId,
            fallback: {
              x: baseGeom.x,
              y: baseGeom.y,
              scale: baseGeom.scale,
              rotation: 0,
              opacity: 1,
            },
            windowFromSec: cursor,
            windowToSec: isLast ? sc.durationSec : endSec,
            sceneDurationSec: sc.durationSec,
            clampMode: layerRole === 'object' ? 'object' : 'background',
            aspectRatio: safeRatio,
          });
          const hasExplicitCameraMove =
            typeof rawShot?.cameraMovement === 'string' &&
            rawShot.cameraMovement.trim() !== '' &&
            rawShot.cameraMovement.trim().toLowerCase() !== 'none' &&
            rawShot.cameraMovement.trim().toLowerCase() !== 'static';
          const motionPreset =
            typeof rawShot?.motionPreset === 'string' &&
            rawShot.motionPreset.trim() &&
            rawShot.motionPreset !== 'none'
              ? (rawShot.motionPreset as any)
              : shotKeyframes.length >= 2 || hasExplicitCameraMove
                ? 'none'
                : pickDefaultShotMotionPreset(si);

          layers.push({
            ...shotPlaceholderLayer({
              id: layerId,
              shotNo,
              visualLabel: isRealPhotoVisualType(rawShot?.visualType) ? 'Foto Nyata' : 'Visual AI',
              description: String(rawShot?.visualPrompt || s.visualPrompt || ''),
              accent,
              aspectRatio: safeRatio,
              startSec: cursor,
              endSec,
              sceneDurationSec: sc.durationSec,
              transitionIn: si > 0 ? { mode: 'fade', durationSec: 0.25 } : { mode: 'none', durationSec: 0 },
              transitionOut: !isLast ? objectTransitionForShot(rawShot?.transitionOut) : { mode: 'none', durationSec: 0 },
              motionPreset,
              motionIntensity: 0.85,
              layerRole,
              fitMode,
              keyframes:
                shotKeyframes.length > 0
                  ? shotKeyframes
                  : [
                      {
                        id: `${layerId}-kf-0`,
                        time: cursor,
                        x: baseGeom.x,
                        y: baseGeom.y,
                        scale: baseGeom.scale,
                        rotation: 0,
                        opacity: 1,
                        easing: 'easeInOut',
                      },
                    ],
            }),
            shotId,
            ...(cleanKeywords ? { searchKeywords: cleanKeywords } : {}),
            ...(typeof rawShot?.visualType === 'string' && rawShot.visualType.trim()
              ? { visualType: rawShot.visualType.trim() }
              : {}),
            ...(String(rawShot?.visualPrompt || '').trim()
              ? { visualDescription: String(rawShot.visualPrompt).trim() }
              : {}),
          });
          if (cursor > 0.05 && cursor < sc.durationSec - 0.05) {
            markers.push({
              id: `marker-shot-${idx + 1}-${si + 1}`,
              timeSec: cursor,
              label: `Shot ${shotNo}`,
              color: accent,
              kind: 'shot',
            });
          }
          cursor = endSec;
        });

        sc.shots = plans;
        sc.layers = layers;
        sc.markers = markers;
        if (generatedCues.length > 0) {
          sc.subtitle.timelineMode = 'manual';
          sc.subtitle.cues = generatedCues;
          sc.markers = rebuildSubtitleMarkers(sc, generatedCues, sc.durationSec);
        }
        const draftBorderShapes: SceneShapeOverlay[] = [];
        const floatingObjLayers = buildFloatingObjectLayersFromDraft({
          idSeed: `${idx + 1}`,
          sceneDurationSec: sc.durationSec,
          aspectRatio: safeRatio,
          cues: sc.subtitle.cues || [],
          shots: plans,
          sceneOverlayObjects: s.overlayObjects,
          perShotRawShots: s.shots,
          outBorderShapes: draftBorderShapes,
        });
        if (floatingObjLayers.length > 0) {
          sc.layers = [...sc.layers, ...floatingObjLayers];
        }
        if (draftBorderShapes.length > 0) {
          sc.shapes = [...(sc.shapes || []), ...draftBorderShapes];
        }
        const kfs = buildCameraKeyframesFromShots(plans, sc.durationSec);
        if (kfs.length > 0) {
          sc.cameraKeyframes = kfs;
          sc.cameraMotionPreset = 'none';
        }
      } else if (typeof s.visualPrompt === 'string' && s.visualPrompt.trim()) {
        const wordCount = Math.max(1, (sc.narrationText || '').split(/\s+/).filter(Boolean).length);
        sc.durationSec = Math.max(4, Math.round((wordCount / 2.4 + 0.6) * 10) / 10);
        const shotId = `shot-${idx + 1}-1`;
        const layerId = `layer-shot-${idx + 1}-1`;
        const desc = s.visualPrompt.trim();
        sc.shots = [
          {
            id: shotId,
            label: '01',
            startSec: 0,
            endSec: sc.durationSec,
            narration: sc.narrationText || '',
            visualDescription: desc,
            placeholderLayerId: layerId,
          },
        ];
        sc.layers = [
          {
            ...shotPlaceholderLayer({
              id: layerId,
              shotNo: '01',
              visualLabel: 'Foto Nyata',
              description: desc,
              accent: BLUEPRINT_MARKER_COLORS[0],
              aspectRatio: safeRatio,
              startSec: 0,
              endSec: sc.durationSec,
              sceneDurationSec: sc.durationSec,
              layerRole: 'background',
              fitMode: 'cover',
              motionPreset: pickDefaultShotMotionPreset(idx),
              motionIntensity: 0.85,
              transitionIn: { mode: 'none', durationSec: 0 },
              transitionOut: { mode: 'none', durationSec: 0 },
            }),
            shotId,
          },
        ];
      }

      if (
        (!sc.subtitle.cues || sc.subtitle.cues.length === 0) &&
        Array.isArray(s.subtitleCues) &&
        s.subtitleCues.length > 0
      ) {
        const validCues = s.subtitleCues
          .filter((c: any) => c && typeof c.start === 'number' && typeof c.end === 'number' && typeof c.text === 'string')
          .map((c: any, ci: number) => ({
            id: `cue-ai-${idx}-${ci}-${Date.now()}`,
            start: Math.max(0, Math.round(c.start * 10) / 10),
            end: Math.max(0, Math.round(c.end * 10) / 10),
            text: String(c.text),
          }))
          .filter((c: any) => c.end > c.start)
          .sort((a: any, b: any) => a.start - b.start);
        if (validCues.length > 0) {
          sc.subtitle.timelineMode = 'manual';
          sc.subtitle.cues = validCues;
          if (sc.shots && sc.shots.length > 0) {
            sc.shots = sc.shots.map((sh) => ({
              ...sh,
              cueIds: validCues
                .filter((c: SubtitleCueItem) => {
                  const mid = (c.start + c.end) / 2;
                  return mid >= sh.startSec - 0.04 && mid <= sh.endSec + 0.04;
                })
                .map((c: SubtitleCueItem) => c.id),
            }));
          }
          sc.markers = rebuildSubtitleMarkers(sc, validCues, sc.durationSec);
        }
      }

      if (
        (!Array.isArray(s.shots) || s.shots.length === 0) &&
        Array.isArray(s.overlayObjects) &&
        s.overlayObjects.length > 0
      ) {
        const fallbackBorderShapes: SceneShapeOverlay[] = [];
        const fallbackObjs = buildFloatingObjectLayersFromDraft({
          idSeed: `${idx + 1}`,
          sceneDurationSec: sc.durationSec,
          aspectRatio: safeRatio,
          cues: sc.subtitle.cues || [],
          shots: sc.shots || [],
          sceneOverlayObjects: s.overlayObjects,
          outBorderShapes: fallbackBorderShapes,
        });
        if (fallbackObjs.length > 0) {
          sc.layers = [...sc.layers, ...fallbackObjs];
        }
        if (fallbackBorderShapes.length > 0) {
          sc.shapes = [...(sc.shapes || []), ...fallbackBorderShapes];
        }
      }

      // Materialisasi textOverlays[] kreatif (kronologi, angka data, badge bukti) dengan sanitasi posisi/ukuran & keyframe berjangkar
      if (Array.isArray(s.textOverlays) && s.textOverlays.length > 0) {
        const sceneCues = sc.subtitle?.cues || [];
        const scenePlans = sc.shots || [];
        const aiTexts: SceneTextOverlay[] = s.textOverlays.map((ov: any, oi: number) => {
          const textStr = String(ov?.text || 'Info');
          const base = createDefaultTextOverlay(textStr, String(ov?.kicker || ''));
          const cueTarget = typeof ov?.cueIndex === 'number' ? sceneCues[ov.cueIndex] : undefined;
          const shotTarget = typeof ov?.shotIndex === 'number' ? scenePlans[ov.shotIndex] : undefined;
          const rawFromSec =
            typeof ov?.visibleFromSec === 'number'
              ? ov.visibleFromSec
              : cueTarget?.start ?? shotTarget?.startSec ?? 0;
          const fromSec = Math.max(0, Math.min(sc.durationSec - 0.2, rawFromSec));
          const toSec =
            typeof ov?.visibleToSec === 'number'
              ? ov.visibleToSec
              : cueTarget?.end ?? (shotTarget ? (shotTarget.endSec >= sc.durationSec - 0.02 ? null : shotTarget.endSec) : null);

          const geom = sanitizeTextOverlayGeometry({
            xPct: ov?.xPct,
            yPct: ov?.yPct,
            widthPct: ov?.widthPct,
            fontSize: ov?.fontSize,
            aspectRatio: safeRatio,
            text: textStr,
          });
          const borderWidth = typeof ov?.borderWidth === 'number' ? Math.max(0, Math.min(48, ov.borderWidth)) : 1;
          const borderEnabled =
            typeof ov?.borderEnabled === 'boolean' ? ov.borderEnabled : borderWidth > 0;
          const borderOpacity =
            typeof ov?.borderOpacity === 'number'
              ? Math.max(0, Math.min(1, ov.borderOpacity))
              : borderEnabled && borderWidth > 0
                ? 0.65
                : 0;
          const textId = `text-ai-${idx}-${oi}`;
          const normalizedKfs = normalizeAnchoredKeyframes({
            rawKfs: ov?.keyframes,
            idPrefix: textId,
            fallback: { x: geom.xPct, y: geom.yPct, scale: 1, rotation: 0, opacity: 1 },
            windowFromSec: fromSec,
            windowToSec: toSec,
            sceneDurationSec: sc.durationSec,
            clampMode: 'text',
            aspectRatio: safeRatio,
          });
          const finalKfs =
            normalizedKfs.length >= 2
              ? normalizedKfs
              : buildAnchoredEntranceKeyframes({
                  idPrefix: textId,
                  x: geom.xPct,
                  y: geom.yPct,
                  scale: 1,
                  fromSec,
                  toSec,
                  sceneDurationSec: sc.durationSec,
                  style: 'slide-up',
                });

          return {
            ...base,
            name: typeof ov?.name === 'string' && ov.name.trim() ? ov.name.trim() : base.name,
            xPct: geom.xPct,
            yPct: geom.yPct,
            widthPct: geom.widthPct,
            fontSize: geom.fontSize,
            fontFamily:
              ov?.fontFamily === 'serif' || ov?.fontFamily === 'mono' || ov?.fontFamily === 'sans'
                ? ov.fontFamily
                : 'sans',
            textAlign:
              ov?.textAlign === 'left' || ov?.textAlign === 'right' || ov?.textAlign === 'center'
                ? ov.textAlign
                : 'center',
            textColor: typeof ov?.textColor === 'string' ? ov.textColor : '#F8FAFC',
            accentColor: typeof ov?.accentColor === 'string' ? ov.accentColor : '#F59E0B',
            bgColor: typeof ov?.bgColor === 'string' ? ov.bgColor : '#090B10',
            bgOpacity: typeof ov?.bgOpacity === 'number' ? Math.max(0, Math.min(1, ov.bgOpacity)) : 0.8,
            borderColor: typeof ov?.borderColor === 'string' ? ov.borderColor : '#F59E0B',
            borderWidth,
            borderEnabled,
            borderStyle: normalizeObjectBorderStyle(ov?.borderStyle, 'solid'),
            borderOpacity,
            borderRadius: typeof ov?.borderRadius === 'number' ? Math.max(0, Math.min(48, ov.borderRadius)) : 10,
            ...(typeof ov?.padding === 'number' ? { padding: Math.max(0, Math.min(160, ov.padding)) } : {}),
            ...(typeof ov?.minHeightPct === 'number' && ov.minHeightPct > 0
              ? { minHeightPct: Math.max(1, Math.min(90, ov.minHeightPct)) }
              : {}),
            visibleFromSec: fromSec,
            visibleToSec: toSec,
            ...(cueTarget ? { cueId: cueTarget.id } : {}),
            ...(shotTarget ? { shotId: shotTarget.id } : {}),
            transitionIn: { mode: 'fade', durationSec: 0.22 },
            transitionOut: { mode: 'fade', durationSec: 0.2 },
            keyframes: finalKfs,
          };
        });
        sc.textOverlays = [...(sc.textOverlays || []), ...aiTexts];
      }

      // Materialisasi shapes[] yang memiliki tujuan jelas (hindari shape hiasan acak)
      const pairingHints: PairingHint[] = [];
      const validShapePurposes = new Set<SceneShapePurpose>([
        'photo_frame',
        'text_backdrop',
        'timeline_divider',
        'focus_callout',
      ]);
      if (Array.isArray(s.shapes) && s.shapes.length > 0) {
        const sceneCues = sc.subtitle?.cues || [];
        const scenePlans = sc.shots || [];
        const aiShapes: SceneShapeOverlay[] = [];
        s.shapes.forEach((sh: any, si: number) => {
          const rawPurpose = typeof sh?.purpose === 'string' ? sh.purpose.trim() : '';
          const validPurpose: SceneShapePurpose | undefined = validShapePurposes.has(
            rawPurpose as SceneShapePurpose
          )
            ? (rawPurpose as SceneShapePurpose)
            : undefined;
          const pairWithName = typeof sh?.pairWith === 'string' ? sh.pairWith.trim() : '';
          const targetLayerId = typeof sh?.targetLayerId === 'string' ? sh.targetLayerId.trim() : '';
          const targetTextId = typeof sh?.targetTextId === 'string' ? sh.targetTextId.trim() : '';
          const shapeKind =
            sh?.shape === 'ellipse' || sh?.shape === 'triangle' || sh?.shape === 'line'
              ? sh.shape
              : 'rectangle';
          const shapeName = typeof sh?.name === 'string' ? sh.name.trim() : '';
          const hasFunctionalIntent =
            Boolean(validPurpose) ||
            Boolean(pairWithName || targetLayerId || targetTextId) ||
            shapeKind === 'line' ||
            /(border|bingkai|frame|panel|backdrop|scrim|timeline|divider|garis|sorot|highlight|callout|fokus)/i.test(
              shapeName.toLowerCase()
            );
          if (!hasFunctionalIntent) return;

          const cueTarget = typeof sh?.cueIndex === 'number' ? sceneCues[sh.cueIndex] : undefined;
          const shotTarget = typeof sh?.shotIndex === 'number' ? scenePlans[sh.shotIndex] : undefined;
          const rawFromSec =
            typeof sh?.visibleFromSec === 'number'
              ? sh.visibleFromSec
              : cueTarget?.start ?? shotTarget?.startSec ?? 0;
          const fromSec = Math.max(0, Math.min(sc.durationSec - 0.2, rawFromSec));
          const toSec =
            typeof sh?.visibleToSec === 'number'
              ? sh.visibleToSec
              : cueTarget?.end ?? (shotTarget ? (shotTarget.endSec >= sc.durationSec - 0.02 ? null : shotTarget.endSec) : null);

          const geom = sanitizeShapeGeometry({
            shape: shapeKind,
            xPct: sh?.xPct,
            yPct: sh?.yPct,
            widthPct: sh?.widthPct,
            heightPct: sh?.heightPct,
            scale: sh?.scale,
            aspectRatio: safeRatio,
          });
          const rotationDeg = typeof sh?.rotationDeg === 'number' ? sh.rotationDeg : 0;
          const shapeKeyId = `shape-ai-${idx}-${si}`;
          const shapeId = `shape-ai-${Date.now()}-${idx}-${si}`;
          const normalizedKfs = normalizeAnchoredKeyframes({
            rawKfs: sh?.keyframes,
            idPrefix: shapeKeyId,
            fallback: { x: geom.xPct, y: geom.yPct, scale: geom.scale, rotation: rotationDeg, opacity: 1 },
            windowFromSec: fromSec,
            windowToSec: toSec,
            sceneDurationSec: sc.durationSec,
            clampMode: 'shape',
            aspectRatio: safeRatio,
          });
          const finalKfs =
            normalizedKfs.length >= 2
              ? normalizedKfs
              : buildAnchoredEntranceKeyframes({
                  idPrefix: shapeKeyId,
                  x: geom.xPct,
                  y: geom.yPct,
                  scale: geom.scale,
                  rotation: rotationDeg,
                  fromSec,
                  toSec,
                  sceneDurationSec: sc.durationSec,
                  style: 'pop',
                });

          if (pairWithName || targetLayerId || targetTextId) {
            pairingHints.push({
              shapeId,
              ...(pairWithName ? { targetName: pairWithName } : {}),
              ...(targetLayerId ? { targetLayerId } : {}),
              ...(targetTextId ? { targetTextId } : {}),
            });
          }

          aiShapes.push({
            id: shapeId,
            name: shapeName || 'Penanda Visual',
            ...(validPurpose
              ? { purpose: validPurpose }
              : shapeKind === 'line'
                ? { purpose: 'timeline_divider' as SceneShapePurpose }
                : {}),
            shape: shapeKind,
            xPct: geom.xPct,
            yPct: geom.yPct,
            widthPct: geom.widthPct,
            heightPct: geom.heightPct,
            rotationDeg,
            scale: geom.scale,
            fillColor: typeof sh?.fillColor === 'string' ? sh.fillColor : '#EF4444',
            fillOpacity: typeof sh?.fillOpacity === 'number' ? Math.max(0, Math.min(1, sh.fillOpacity)) : 0.16,
            strokeColor: typeof sh?.strokeColor === 'string' ? sh.strokeColor : '#EF4444',
            strokeWidth: typeof sh?.strokeWidth === 'number' ? Math.max(0, Math.min(16, sh.strokeWidth)) : 3,
            strokeStyle: normalizeObjectBorderStyle(sh?.strokeStyle, 'solid'),
            strokeOpacity: typeof sh?.strokeOpacity === 'number' ? Math.max(0, Math.min(1, sh.strokeOpacity)) : 0.9,
            ...(typeof sh?.padding === 'number' ? { padding: Math.max(0, Math.min(160, sh.padding)) } : {}),
            borderRadius: typeof sh?.borderRadius === 'number' ? Math.max(0, Math.min(80, sh.borderRadius)) : 10,
            visibleFromSec: fromSec,
            visibleToSec: toSec,
            ...(cueTarget ? { cueId: cueTarget.id } : {}),
            ...(shotTarget ? { shotId: shotTarget.id } : {}),
            ...(targetLayerId ? { linkedLayerId: targetLayerId } : {}),
            ...(targetTextId ? { linkedTextId: targetTextId } : {}),
            transitionIn: { mode: 'fade', durationSec: 0.2 },
            transitionOut: { mode: 'fade', durationSec: 0.2 },
            keyframes: finalKfs,
          });
        });
        sc.shapes = [...(sc.shapes || []), ...aiShapes];
      }

      return resolveSceneLayoutCollisions(sc, safeRatio, pairingHints);
    });
    if (proj.scenes.length > 0) {
      proj.scenes = syncSubtitleStyleAcrossScenes(
        proj.scenes,
        extractSubtitleStyleProps(proj.scenes[0].subtitle)
      );
    }
    return proj;
  };

  const updateQuickStage = (
    id: QuickPipelineStageId,
    patch: Partial<QuickPipelineStageState>
  ) => {
    setQuickStages((prev) => prev.map((st) => (st.id === id ? { ...st, ...patch } : st)));
  };

  const handleCancelQuickCreatePipeline = async () => {
    quickCancelRef.current = true;
  };

  const handleCancelQuickManualRender = async () => {
    quickRenderCancelRef.current = true;
    const jobId = quickRenderJobIdRef.current;
    if (jobId) {
      try {
        await cancelRenderJob(jobId);
      } catch {
        // abaikan jika render sudah berhenti
      }
    }
  };

  const computeQuickPreviewStats = useCallback(
    (proj: ComicProject | null): QuickPreviewStats | null => {
      if (!proj) return null;
      let shotCount = 0;
      let visualReadyCount = 0;
      let visualTotalCount = 0;
      let ttsReadyCount = 0;
      let ttsTotalCount = 0;

      for (const sc of proj.scenes) {
        shotCount += Math.max(1, sc.shots?.length || 0);
        const phLayers = sc.layers.filter((l) => isShotPlaceholderSrc(l.imageSrc));
        if (sc.shots && sc.shots.length > 0) {
          const countedIds = new Set<string>();
          for (const sh of sc.shots) {
            visualTotalCount += 1;
            const linked = sc.layers.find((l) => l.id === sh.placeholderLayerId);
            if (linked) countedIds.add(linked.id);
            if (linked && !isShotPlaceholderSrc(linked.imageSrc) && Boolean(linked.imageSrc)) {
              visualReadyCount += 1;
            }
          }
          const extraFloatingObjects = sc.layers.filter(
            (l) =>
              !countedIds.has(l.id) &&
              (l.id.startsWith('layer-obj-') ||
                (l.layerRole === 'object' && (Boolean(l.shotId) || isShotPlaceholderSrc(l.imageSrc))))
          );
          for (const objLayer of extraFloatingObjects) {
            visualTotalCount += 1;
            if (!isShotPlaceholderSrc(objLayer.imageSrc) && Boolean(objLayer.imageSrc)) {
              visualReadyCount += 1;
            }
          }
        } else if (phLayers.length > 0) {
          visualTotalCount += phLayers.length;
        } else {
          visualTotalCount += 1;
          if (sc.layers.some((l) => l.visible && Boolean(l.imageSrc) && !isShotPlaceholderSrc(l.imageSrc))) {
            visualReadyCount += 1;
          }
        }

        if (sc.narrationText.trim().length > 0) {
          ttsTotalCount += 1;
          if (Boolean(sc.audio?.src)) {
            ttsReadyCount += 1;
          }
        }
      }

      return {
        sceneCount: proj.scenes.length,
        shotCount,
        visualReadyCount,
        visualTotalCount,
        ttsReadyCount,
        ttsTotalCount,
        hasBgm: Boolean(proj.audioSettings?.bgmSrc),
      };
    },
    []
  );

  const quickPreviewStats = useMemo(() => {
    if (!quickPreviewReady && !quickResultVideoUrl) return null;
    if (quickCreatedProjectId && activeProject.id !== quickCreatedProjectId) return null;
    return computeQuickPreviewStats(activeProject);
  }, [quickPreviewReady, quickResultVideoUrl, quickCreatedProjectId, activeProject, computeQuickPreviewStats]);

  const handleRunQuickCreatePipeline = async (config: QuickCreateConfig) => {
    if (quickRunning || quickRenderRunning) return;
    quickCancelRef.current = false;
    quickRenderCancelRef.current = false;
    quickRenderJobIdRef.current = null;
    setIsPlaying(false);
    gaplessAudio.stopAll();
    setQuickRunning(true);
    setQuickError(null);
    setQuickElapsedSec(0);
    setQuickCreatedProjectId(null);
    setQuickCreatedProjectTitle(null);
    setQuickPreviewReady(false);
    setQuickResultVideoUrl(null);
    setQuickResultAspectRatio(config.aspectRatio);
    setQuickStages(createInitialQuickStages());

    let currentStageId: QuickPipelineStageId = 'narration';
    let narrationTicker: number | null = null;

    try {
      const promptDirectives = interpretQuickPromptDirectives(config.topic);
      const requestedRatio: AspectRatioMode =
        promptDirectives.aspectRatio ?? config.aspectRatio;
      const requestedSceneCount = promptDirectives.sceneCount ?? config.sceneCount;
      const requestedVisualMode: VisualSourceMode =
        config.visualMode && config.visualMode !== 'auto'
          ? config.visualMode
          : promptDirectives.visualMode ?? 'auto';
      const requestedNarrationStyle =
        config.narrationStyle ?? promptDirectives.narrationStyle;
      const requestedStyle =
        (config.style && config.style.trim()) || promptDirectives.style || undefined;
      setQuickResultAspectRatio(requestedRatio);

      // Tahap 1: Naskah & Cerita (menulis cerita & narasi per adegan terlebih dahulu)
      currentStageId = 'narration';
      const hasNewsResearch =
        requestedVisualMode !== 'ai-only' &&
        (Boolean(config.newsAutoResearch) || Boolean(config.newsArticles && config.newsArticles.length > 0));
      const narrationSteps = [
        {
          percent: 20,
          activity: hasNewsResearch
            ? 'Membaca artikel berita penuh & mengekstrak fakta terverifikasi...'
            : 'Menerjemahkan instruksi prompt & merancang alur cerita...',
        },
        { percent: 48, activity: 'Menulis naskah narasi yang ritmis untuk setiap adegan...' },
        { percent: 72, activity: 'Menyiapkan gaya visual global & pengaturan suara proyek...' },
      ];
      let narrationStepIdx = 0;
      updateQuickStage('narration', {
        status: 'running',
        percent: narrationSteps[0].percent,
        progressLabel: `${requestedSceneCount} adegan`,
        activity: narrationSteps[0].activity,
        detail: narrationSteps[0].activity,
      });
      narrationTicker = window.setInterval(() => {
        narrationStepIdx = Math.min(narrationSteps.length - 1, narrationStepIdx + 1);
        const step = narrationSteps[narrationStepIdx];
        updateQuickStage('narration', {
          percent: step.percent,
          activity: step.activity,
          detail: step.activity,
        });
      }, 2200);

      await flushPendingSave();
      let draft: Awaited<ReturnType<typeof generateQuickScriptOnServer>>;
      try {
        draft = await generateQuickScriptOnServer({
          topic: config.topic,
          sceneCount: requestedSceneCount,
          style: requestedStyle,
          aspectRatio: requestedRatio,
          narrationStyle: requestedNarrationStyle,
          visualMode: requestedVisualMode,
          ttsVoice: config.ttsVoice ?? promptDirectives.ttsVoice,
          ttsProvider: config.ttsProvider ?? promptDirectives.ttsProvider,
          newsArticles: requestedVisualMode === 'ai-only' ? undefined : config.newsArticles,
          newsAutoResearch: hasNewsResearch,
          newsDateFrom: config.newsDateFrom,
          newsDateTo: config.newsDateTo,
          newsMode: config.newsMode,
        });
      } finally {
        if (narrationTicker !== null) {
          window.clearInterval(narrationTicker);
          narrationTicker = null;
        }
      }
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      updateQuickStage('narration', {
        percent: 86,
        activity: 'Menyusun draf naskah adegan & menyimpan proyek awal...',
        detail: 'Menyusun draf naskah adegan & proyek di server...',
      });
      const aiDirectives = draft?.projectDirectives;
      const resolvedRatio: AspectRatioMode =
        aiDirectives?.aspectRatio === '16:9' || aiDirectives?.aspectRatio === '9:16'
          ? aiDirectives.aspectRatio
          : requestedRatio;
      setQuickResultAspectRatio(resolvedRatio);

      const builtProj = buildProjectFromStoryboardDraft(
        {
          ...(draft && typeof draft === 'object' ? draft : {}),
          projectTitle:
            String((draft as any)?.projectTitle ?? (draft as any)?.title ?? '').trim() ||
            config.topic.trim(),
        },
        resolvedRatio
      );
      const effectiveVisualMode: VisualSourceMode =
        config.visualMode && config.visualMode !== 'auto'
          ? config.visualMode
          : promptDirectives.visualMode ?? aiDirectives?.visualMode ?? builtProj.visualMode ?? 'auto';
      builtProj.visualMode = effectiveVisualMode;
      builtProj.globalSubtitleEnabled = true;

      // Pastikan gaya subtitle seragam di semua adegan sejak awal
      const baseSubtitleStyle = builtProj.scenes[0]?.subtitle
        ? extractSubtitleStyleProps(builtProj.scenes[0].subtitle)
        : {};
      builtProj.scenes = syncSubtitleStyleAcrossScenes(builtProj.scenes, baseSubtitleStyle);

      const configuredTtsMap: Partial<Record<TtsProviderId, boolean>> = { 'edge-tts': true };
      (providers?.tts || []).forEach((t) => {
        configuredTtsMap[t.id] = t.configured;
      });
      const resolvedVoice = resolveEffectiveVoice({
        desiredProvider:
          config.ttsProvider ?? promptDirectives.ttsProvider ?? aiDirectives?.ttsProvider,
        desiredVoice:
          config.ttsVoice ?? promptDirectives.ttsVoice ?? aiDirectives?.ttsVoice,
        voiceGender: promptDirectives.voiceGender ?? aiDirectives?.voiceGender,
        language: promptDirectives.language,
        configuredProviders: configuredTtsMap,
      });
      builtProj.ttsProvider = resolvedVoice.provider;
      builtProj.ttsVoice = resolvedVoice.voice;

      const resolvedNarStyle =
        config.narrationStyle ?? promptDirectives.narrationStyle ?? aiDirectives?.narrationStyle;
      if (resolvedNarStyle) builtProj.ttsStyle = resolvedNarStyle;
      if (promptDirectives.aiImageProvider ?? config.aiImageProvider) {
        builtProj.aiImageProvider = promptDirectives.aiImageProvider ?? config.aiImageProvider!;
      }
      if (effectiveVisualMode === 'ai-only') {
        builtProj.freeImageProvider = 'auto';
      } else if (promptDirectives.freeImageProvider ?? config.freeImageProvider) {
        builtProj.freeImageProvider =
          promptDirectives.freeImageProvider ?? config.freeImageProvider;
      }

      const saved = await createProjectOnServer(builtProj.title, resolvedRatio, builtProj);
      setProjects((prev) => [saved, ...prev]);
      setActiveProjectId(saved.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);
      globalTimeRef.current = 0;
      setQuickCreatedProjectId(saved.id);
      setQuickCreatedProjectTitle(saved.title);

      const working = structuredClone(saved);
      const directiveBadge = aiDirectives?.interpretationSummary || promptDirectives.interpretationSummary;
      updateQuickStage('narration', {
        status: 'done',
        percent: 100,
        progressLabel: `${working.scenes.length} adegan`,
        activity: undefined,
        detail: `${working.scenes.length} adegan naskah cerita selesai ditulis (${saved.title})${
          directiveBadge ? ` · ${directiveBadge}` : ''
        }.`,
      });
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      // Tahap 2: Voiceover (TTS) — unduh 1-batch seluruh narasi & pecah otomatis per adegan agar hemat kuota
      currentStageId = 'voiceover';
      const voiceScenes = working.scenes.filter((sc) => sc.narrationText.trim().length > 0);
      const voiceTotal = Math.max(1, voiceScenes.length);
      let ttsOk = 0;
      let usedBatchCache = false;
      updateQuickStage('voiceover', {
        status: 'running',
        percent: 15,
        progressLabel: `0/${voiceTotal} adegan`,
        activity:
          voiceScenes.length >= 2
            ? `Mengunduh 1-batch voiceover (${working.ttsProvider} · ${working.ttsVoice}) untuk ${voiceTotal} adegan & memecah klip suara...`
            : `Membuat voiceover (${working.ttsVoice}) untuk ${voiceTotal} adegan...`,
        detail: `Menghasilkan audio narasi (${working.ttsVoice}) untuk ${voiceTotal} adegan...`,
      });
      if (voiceScenes.length >= 2) {
        try {
          const batchRes = await generateBatchTtsOnServer({
            projectId: working.id,
            scenes: voiceScenes.map((sc) => ({
              sceneId: sc.id,
              title: sc.title,
              text: sc.narrationText,
            })),
            provider: working.ttsProvider,
            voice: working.ttsVoice,
            style: working.ttsStyle,
          });
          if (quickCancelRef.current) throw new Error('__CANCELLED__');
          usedBatchCache = Boolean(batchRes.cached);
          const segMap = new Map(batchRes.segments.map((seg) => [seg.sceneId, seg]));
          working.audioSettings = {
            ...working.audioSettings,
            narrationMode: 'per-scene-gapless',
            masterVoSrc: batchRes.masterAudioUrl,
            masterVoName: `Narasi 1-Batch (${batchRes.segments.length} adegan)`,
            masterVoDurationSec: batchRes.masterDurationSec,
            masterVoBatchCacheKey: batchRes.cacheKey ?? null,
          };
          for (const sc of working.scenes) {
            const seg = segMap.get(sc.id);
            if (!seg) continue;
            sc.audio = {
              src: seg.audioUrl,
              durationSec: seg.durationSec,
              volume: 1,
              sourceType: 'tts',
              provider: batchRes.provider,
              voice: batchRes.voice,
              style: working.ttsStyle,
              wordTimings: seg.wordTimings,
            };
            ttsOk += 1;
          }
        } catch (batchErr) {
          if (batchErr instanceof Error && batchErr.message === '__CANCELLED__') throw batchErr;
          // Fallback per-adegan bila batch upstream gagal
          let voiceDone = 0;
          for (let vi = 0; vi < working.scenes.length; vi++) {
            if (quickCancelRef.current) throw new Error('__CANCELLED__');
            const sc = working.scenes[vi];
            if (!sc.narrationText.trim()) continue;
            voiceDone += 1;
            updateQuickStage('voiceover', {
              status: 'running',
              percent: Math.max(25, Math.round((voiceDone / voiceTotal) * 100)),
              progressLabel: `${voiceDone}/${voiceTotal} adegan`,
              activity: `Fallback voiceover adegan ${voiceDone}/${voiceTotal}: "${sc.title}"...`,
            });
            try {
              const tts = await generateTtsOnServer({
                projectId: working.id,
                sceneId: sc.id,
                text: sc.narrationText,
                provider: working.ttsProvider,
                voice: working.ttsVoice,
                style: working.ttsStyle,
              });
              sc.audio = {
                src: tts.audioUrl,
                durationSec: tts.durationSec,
                volume: 1,
                sourceType: 'tts',
                provider: tts.provider,
                voice: tts.voice,
                style: working.ttsStyle,
                wordTimings: tts.wordTimings,
              };
              ttsOk += 1;
            } catch {
              // lanjutkan adegan berikutnya
            }
          }
        }
      } else if (voiceScenes.length === 1) {
        const sc = voiceScenes[0];
        try {
          const tts = await generateTtsOnServer({
            projectId: working.id,
            sceneId: sc.id,
            text: sc.narrationText,
            provider: working.ttsProvider,
            voice: working.ttsVoice,
            style: working.ttsStyle,
          });
          sc.audio = {
            src: tts.audioUrl,
            durationSec: tts.durationSec,
            volume: 1,
            sourceType: 'tts',
            provider: tts.provider,
            voice: tts.voice,
            style: working.ttsStyle,
            wordTimings: tts.wordTimings,
          };
          ttsOk = 1;
        } catch {
          // dilewati
        }
      }
      updateQuickStage('voiceover', {
        status: 'done',
        percent: 100,
        progressLabel: `${ttsOk}/${voiceTotal} suara`,
        activity: undefined,
        detail: `${ttsOk}/${voiceTotal} adegan tersinkron dari ${
          usedBatchCache ? 'cache server (0 kuota API)' : '1-batch download & auto-split'
        }.`,
      });
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      // Tahap 3: Pecah Subtitle — pecah narasi menjadi subtitle yang terkunci presisi ke durasi & wordTimings voiceover
      currentStageId = 'subtitle';
      const totalScenesForSub = Math.max(1, working.scenes.length);
      updateQuickStage('subtitle', {
        status: 'running',
        percent: 15,
        progressLabel: `0/${totalScenesForSub} adegan`,
        activity: 'Memecah narasi menjadi potongan subtitle sesuai waktu ucapan voiceover...',
        detail: 'Memecah narasi menjadi subtitle sesuai waktu ucapan voiceover...',
      });
      let totalCues = 0;
      const subtitleEnabled =
        (promptDirectives.subtitleEnabled ?? aiDirectives?.subtitleEnabled) !== false;
      working.globalSubtitleEnabled = true;

      const sharedSubOverride: Partial<SubtitleConfig> = {
        enabled: subtitleEnabled,
        ...(promptDirectives.subtitleBgStyle ? { bgStyle: promptDirectives.subtitleBgStyle } : {}),
        ...(typeof promptDirectives.wordByWord === 'boolean'
          ? { wordByWord: promptDirectives.wordByWord }
          : {}),
      };

      for (let sIdx = 0; sIdx < working.scenes.length; sIdx++) {
        if (quickCancelRef.current) throw new Error('__CANCELLED__');
        const sc = working.scenes[sIdx];
        const audioDur = sc.audio?.durationSec && sc.audio.durationSec > 0 ? sc.audio.durationSec : 0;
        const wordCount = Math.max(1, (sc.narrationText || '').split(/\s+/).filter(Boolean).length);
        const fittedDur =
          audioDur > 0 && working.audioSettings.autoFitSceneDuration !== false
            ? Math.max(2, Math.round((audioDur + 0.35) * 10) / 10)
            : Math.max(4, sc.durationSec || Math.round((wordCount / 2.4 + 0.6) * 10) / 10);

        const maxWords = Math.max(3, Math.min(7, sc.subtitle?.maxWordsPerLine || 6));
        const timedCues = buildCuesFromTextByWords(
          sc.narrationText || sc.subtitle?.text || sc.title,
          fittedDur,
          maxWords,
          sc.audio?.wordTimings,
          audioDur || undefined
        );

        const sceneWithCues: ComicScene = {
          ...sc,
          durationSec: fittedDur,
          subtitle: {
            ...sc.subtitle,
            ...sharedSubOverride,
            timelineMode: timedCues.length > 0 ? 'manual' : sc.subtitle?.timelineMode,
            cues: timedCues,
            text:
              sc.subtitle?.text?.trim() ||
              sc.narrationText?.trim() ||
              sc.title,
            titleTag:
              sc.subtitle?.titleTag?.trim() ||
              `ADEGAN ${String(sIdx + 1).padStart(2, '0')} · ${(sc.yearLocation || 'KRONIK').toUpperCase()}`,
          },
          markers: rebuildSubtitleMarkers(sc, timedCues, fittedDur),
        };

        working.scenes[sIdx] = sceneWithCues;
        totalCues += timedCues.length;
        updateQuickStage('subtitle', {
          percent: Math.round(((sIdx + 1) / totalScenesForSub) * 100),
          progressLabel: `${sIdx + 1}/${totalScenesForSub} adegan`,
          activity: `Adegan ${sIdx + 1}/${totalScenesForSub}: ${timedCues.length} pecahan subtitle tersinkron (${fittedDur.toFixed(1)} dtk).`,
        });
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      working.scenes = syncSubtitleStyleAcrossScenes(working.scenes, sharedSubOverride);

      updateQuickStage('subtitle', {
        status: 'done',
        percent: 100,
        progressLabel: `${totalCues} subtitle`,
        activity: undefined,
        detail: `${totalCues} pecahan subtitle terkunci akurat pada timing voiceover asli.`,
      });
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      // Tahap 4: Shot & Sisipan Kontekstual AI — AI menentukan titik potong shot & objek sisipan berdasar konteks tiap subtitle
      currentStageId = 'shots';
      updateQuickStage('shots', {
        status: 'running',
        percent: 25,
        progressLabel: `${working.scenes.length} adegan`,
        activity: 'AI menganalisis konteks tiap pecahan subtitle untuk pergantian shot & objek sisipan...',
        detail: 'AI merancang pergantian shot & sisipan kontekstual selaras timing subtitle...',
      });

      const cuePlanningInputs = working.scenes.map((sc, sIdx) => ({
        sceneIndex: sIdx,
        sceneId: sc.id,
        title: sc.title,
        yearLocation: sc.yearLocation,
        narrationText: sc.narrationText,
        durationSec: sc.durationSec,
        cues: (sc.subtitle?.cues || []).map((c, ci) => ({
          cueIndex: ci,
          start: c.start,
          end: c.end,
          text: c.text,
        })),
      }));

      const shotPlanRes = await planShotsFromCuesOnServer({
        topic: config.topic,
        style: requestedStyle || working.comicStylePrompt,
        aspectRatio: resolvedRatio,
        visualMode: effectiveVisualMode,
        scenes: cuePlanningInputs,
      });
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      let plannedShotsCount = 0;
      let plannedInsertsCount = 0;
      for (let sIdx = 0; sIdx < working.scenes.length; sIdx++) {
        const sc = working.scenes[sIdx];
        const aiPlan =
          shotPlanRes.scenes?.find((p) => p.sceneId === sc.id) ??
          shotPlanRes.scenes?.find((p) => p.sceneIndex === sIdx) ??
          shotPlanRes.scenes?.[sIdx];
        const plannedScene = applyAiShotAndInsertPlanToScene({
          scene: sc,
          sceneIndex: sIdx,
          aspectRatio: resolvedRatio === '16:9' ? '16:9' : '9:16',
          plan: aiPlan,
          topic: config.topic,
        });
        working.scenes[sIdx] = plannedScene;
        plannedShotsCount += plannedScene.shots?.length ?? 0;
        plannedInsertsCount +=
          plannedScene.layers.filter((l) => l.layerRole === 'object' || l.id.startsWith('layer-obj-')).length +
          (plannedScene.textOverlays?.filter((t) => t.id.startsWith('text-ctx-')).length ?? 0);
      }

      updateQuickStage('shots', {
        status: 'done',
        percent: 100,
        progressLabel: `${plannedShotsCount} shot · ${plannedInsertsCount} sisipan`,
        activity: undefined,
        detail: `${plannedShotsCount} shot selaras narasi & ${plannedInsertsCount} objek sisipan kontekstual siap diisi visual.`,
      });
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      // Tahap 5: Visual & Animasi — isi foto nyata/ilustrasi AI & keyframe untuk setiap shot dan sisipan
      currentStageId = 'animation';
      type QuickVisualTask = {
        sceneIdx: number;
        layerId: string | null;
        prompt: string;
        narrationSlice: string;
        keywords: string;
        visualType?: string;
        label: string;
        storyContext: VisualStoryContext;
      };
      const visualTasks: QuickVisualTask[] = [];
      working.scenes.forEach((sc, si) => {
        const draftSc = draft.scenes[si] ?? {};
        const cueTextById = new Map((sc.subtitle?.cues || []).map((c) => [c.id, c.text]));
        const phLayers = sc.layers.filter((l) => isShotPlaceholderSrc(l.imageSrc));
        if (phLayers.length > 0) {
          phLayers.forEach((ph, pi) => {
            const isFloatingObj = ph.layerRole === 'object' || ph.id.startsWith('layer-obj-');
            const shot = (sc.shots || []).find(
              (sh) => sh.placeholderLayerId === ph.id || (ph.shotId && sh.id === ph.shotId)
            );
            const cueText = ph.cueId ? cueTextById.get(ph.cueId) : undefined;
            const narrationSlice = ph.anchorPhrase || cueText || shot?.narration || sc.narrationText || sc.title;
            const derivedKeywords = deriveNarrationSearchKeywords({
              shotNarration: shot?.narration,
              cueText: ph.anchorPhrase || cueText,
              aiSearchKeywords: ph.searchKeywords || shot?.searchKeywords,
              sceneNarration: sc.narrationText,
              topic: config.topic,
            });
            visualTasks.push({
              sceneIdx: si,
              layerId: ph.id,
              prompt: ph.visualDescription || shot?.visualDescription || draftSc.visualPrompt || narrationSlice,
              narrationSlice,
              keywords: derivedKeywords,
              visualType: ph.visualType || shot?.visualType,
              label: isFloatingObj
                ? `Adegan ${si + 1}/${working.scenes.length} · ${ph.name || `Sisipan ${pi + 1}`}`
                : `Adegan ${si + 1}/${working.scenes.length} · Shot ${shot?.label || pi + 1}`,
              storyContext: buildVisualStoryContext({
                project: working,
                scene: sc,
                sceneIndex: si,
                layer: ph,
                shot,
                shotNarration: narrationSlice,
              }),
            });
          });
        } else {
          const derivedKeywords = deriveNarrationSearchKeywords({
            shotNarration: sc.narrationText,
            sceneNarration: sc.narrationText,
            topic: config.topic,
          });
          visualTasks.push({
            sceneIdx: si,
            layerId: null,
            prompt: draftSc.visualPrompt || sc.narrationText,
            narrationSlice: sc.narrationText || sc.title,
            keywords: derivedKeywords,
            label: `Adegan ${si + 1}/${working.scenes.length}`,
            storyContext: buildVisualStoryContext({
              project: working,
              scene: sc,
              sceneIndex: si,
              layer: { layerRole: 'background' },
            }),
          });
        }
      });

      const visualTotal = Math.max(1, visualTasks.length);
      const isAiOnlyVisual = effectiveVisualMode === 'ai-only';
      const isRealPhotoOnlyVisual = effectiveVisualMode === 'real-photo-only';
      const effectiveIncludeNewsPhotos =
        !isAiOnlyVisual &&
        (aiDirectives?.includeNewsPhotos ?? config.includeNewsPhotos ?? true);
      const usingNewsMode =
        !isAiOnlyVisual &&
        (Boolean(effectiveIncludeNewsPhotos) ||
          Boolean(working.freeImageProvider?.startsWith('news-')));
      updateQuickStage('animation', {
        status: 'running',
        percent: 5,
        progressLabel: `0/${visualTotal} visual`,
        activity: isAiOnlyVisual
          ? `Menyiapkan ${visualTotal} ilustrasi AI penuh (tanpa foto asli)...`
          : `Menyiapkan ${visualTotal} slot visual sesuai konteks subtitle & shot...`,
        detail: isAiOnlyVisual
          ? 'Membuat ilustrasi komik/AI penuh tanpa foto asli...'
          : usingNewsMode
            ? 'Mencari foto berita & arsip sesuai kata kunci subtitle...'
            : 'Mengisi foto nyata, ilustrasi AI, dan keyframe sesuai konteks narasi...',
      });

      let visualOk = 0;
      const excludeSourceUrls: string[] = [];
      const verifiedNewsPhotos: Array<{ url: string; title: string; sourceLabel: string }> = [];
      const seenVerifiedPhotoUrls = new Set<string>();
      if (!isAiOnlyVisual) {
        for (const art of [...(draft.sourceNewsArticles || []), ...(config.newsArticles || [])]) {
          for (const pUrl of art.images || []) {
            const clean = String(pUrl || '').trim();
            const norm = clean.split('?')[0];
            if (!/^https?:\/\//i.test(clean) || seenVerifiedPhotoUrls.has(norm)) continue;
            seenVerifiedPhotoUrls.add(norm);
            verifiedNewsPhotos.push({
              url: clean,
              title: art.title || config.topic,
              sourceLabel: art.sourceLabel || 'Berita',
            });
          }
        }
      }

      const pickNextVerifiedArticlePhoto = async (
        task: QuickVisualTask,
        sceneId: string
      ): Promise<string> => {
        if (verifiedNewsPhotos.length === 0) return '';
        const tokens = `${task.keywords} ${task.narrationSlice}`
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 3);
        const unused = verifiedNewsPhotos.filter(
          (p) => !excludeSourceUrls.includes(p.url) && !excludeSourceUrls.includes(p.url.split('?')[0])
        );
        if (unused.length === 0) return '';
        const ranked = [...unused].sort((a, b) => {
          const score = (item: typeof a) => {
            const hay = `${item.title} ${item.url}`.toLowerCase();
            return tokens.reduce((acc, tok) => (hay.includes(tok) ? acc + 1 : acc), 0);
          };
          return score(b) - score(a);
        });
        for (const cand of ranked.slice(0, 2)) {
          excludeSourceUrls.push(cand.url);
          try {
            const dl = await downloadFreeImageOnServer({
              projectId: working.id,
              sceneId,
              sourceUrl: cand.url,
            });
            if (dl?.imageUrl) return dl.imageUrl;
          } catch {
            // Lanjut ke kandidat foto artikel berikutnya atau cascade standar
          }
        }
        return '';
      };

      for (let ti = 0; ti < visualTasks.length; ti++) {
        if (quickCancelRef.current) throw new Error('__CANCELLED__');
        const task = visualTasks[ti];
        const sc = working.scenes[task.sceneIdx];
        const useRealPhoto = isAiOnlyVisual
          ? false
          : isRealPhotoOnlyVisual
            ? true
            : prefersRealPhotoForVisual({
                visualType: task.visualType,
                projectStyle: requestedStyle || working.comicStylePrompt,
              });
        updateQuickStage('animation', {
          percent: Math.max(6, Math.round(((ti + 0.25) / visualTotal) * 100)),
          progressLabel: `${ti + 1}/${visualTotal} visual`,
          activity: `${task.label}: ${
            useRealPhoto
              ? usingNewsMode
                ? `Mencari foto berita & arsip ("${task.keywords}")...`
                : `Mencari foto nyata ("${task.keywords}")...`
              : 'Membuat ilustrasi AI...'
          }`,
          detail: `${task.label} (${useRealPhoto ? `Kata kunci: ${task.keywords}` : 'Ilustrasi AI'})...`,
        });

        let imgUrl = '';
        let usedFallback = false;
        if (useRealPhoto && usingNewsMode && verifiedNewsPhotos.length > 0) {
          imgUrl = await pickNextVerifiedArticlePhoto(task, sc.id);
        }
        if (!imgUrl) {
          const resolved = await resolveVisualWithCascade({
            projectId: working.id,
            sceneId: sc.id,
            narrationText: task.narrationSlice,
            prompt: task.prompt,
            keywords: task.keywords,
            stylePrompt: working.comicStylePrompt,
            aspectRatio: working.aspectRatio,
            provider: working.aiImageProvider,
            freeImageProvider: working.freeImageProvider,
            includeNewsPhotos: effectiveIncludeNewsPhotos,
            preferRealPhoto: useRealPhoto,
            strictMode: isAiOnlyVisual ? 'ai' : isRealPhotoOnlyVisual ? 'free-stock' : undefined,
            excludeSourceUrls,
            fallbackTitle: config.topic,
            storyContext: task.storyContext,
          });
          imgUrl = resolved.imageUrl;
          usedFallback = resolved.usedFallback;
        }

        if (imgUrl) {
          visualOk += 1;
          if (task.layerId) {
            sc.layers = sc.layers.map((l) =>
              l.id === task.layerId
                ? {
                    ...l,
                    imageSrc: imgUrl,
                    mediaType: 'image',
                    visible: true,
                    fitMode:
                      l.layerRole === 'object' || l.id.startsWith('layer-obj-')
                        ? 'contain'
                        : 'cover',
                  }
                : l
            );
          } else {
            const newLayer = createDefaultLayer(
              `ai-layer-${Date.now()}-${task.sceneIdx}`,
              `Visual (${sc.title})`,
              imgUrl,
              'cover',
              pickDefaultShotMotionPreset(task.sceneIdx),
              'background'
            );
            sc.layers = [newLayer, ...sc.layers];
          }
          updateQuickStage('animation', {
            percent: Math.round(((ti + 1) / visualTotal) * 100),
            progressLabel: `${ti + 1}/${visualTotal} visual`,
            activity: `${task.label}: ${
              usedFallback
                ? useRealPhoto
                  ? 'Ilustrasi AI cadangan terpasang'
                  : 'Visual cadangan terpasang'
                : useRealPhoto
                  ? 'Foto nyata terpasang'
                  : 'Ilustrasi AI terpasang'
            }.`,
          });
        } else {
          updateQuickStage('animation', {
            percent: Math.round(((ti + 1) / visualTotal) * 100),
            progressLabel: `${ti + 1}/${visualTotal} visual`,
            activity: `${task.label}: Visual belum tersedia, lanjut ke shot berikutnya...`,
          });
        }
      }

      // Pastikan gaya subtitle seragam di semua adegan setelah seluruh struktur terbentuk
      working.scenes = syncSubtitleStyleAcrossScenes(working.scenes, {});

      updateQuickStage('animation', {
        status: 'done',
        percent: 100,
        progressLabel: `${visualOk}/${visualTasks.length} visual`,
        activity: undefined,
        detail: `${visualOk}/${visualTasks.length} visual shot & sisipan kontekstual terpasang.`,
      });
      if (quickCancelRef.current) throw new Error('__CANCELLED__');

      // Tahap 6: Musik Latar & Mixing — berhenti di Preview Interaktif (tanpa auto-render)
      currentStageId = 'audio';
      const bgmEnabled = (promptDirectives.bgmEnabled ?? aiDirectives?.bgmEnabled) !== false;
      const targetBgmVol =
        promptDirectives.bgmVolume ?? aiDirectives?.bgmVolume ?? 0.22;
      if (!bgmEnabled) {
        updateQuickStage('audio', {
          status: 'running',
          percent: 65,
          progressLabel: 'Tanpa BGM',
          activity: 'Menyimpan proyek tanpa musik latar sesuai instruksi prompt...',
          detail: 'Menyimpan audio narasi saja (tanpa musik latar)...',
        });
        working.audioSettings = {
          ...working.audioSettings,
          bgmSrc: '',
          bgmName: null,
          bgmVolume: 0,
        };
        try {
          const finalized = await saveProjectOnServer(working);
          setProjects((prev) => prev.map((p) => (p.id === finalized.id ? finalized : p)));
        } catch {
          setProjects((prev) => prev.map((p) => (p.id === working.id ? working : p)));
        }
        updateQuickStage('audio', {
          status: 'done',
          percent: 100,
          progressLabel: 'Narasi Saja',
          activity: undefined,
          detail: 'Audio narasi siap tanpa musik latar (sesuai prompt). Preview siap diputar.',
        });
      } else {
        updateQuickStage('audio', {
          status: 'running',
          percent: 30,
          progressLabel: '1/2 langkah',
          activity: 'Memilih & membuat musik latar otomatis sesuai suasana adegan...',
          detail: 'Membuat musik latar otomatis sesuai suasana & memasang ducking...',
        });
        try {
          const bgm = await generateAutoBgmOnServer({
            projectId: working.id,
            style: requestedStyle || working.comicStylePrompt,
            atmosphere: working.scenes[0]?.atmosphere,
          });
          working.audioSettings = {
            ...working.audioSettings,
            bgmSrc: bgm.audioUrl,
            bgmName: bgm.filename,
            bgmVolume: targetBgmVol,
            bgmLoop: true,
            bgmDucking: true,
            duckingRatio: 8,
            bgmFadeInSec: 1.2,
            bgmFadeOutSec: 2.0,
          };
          updateQuickStage('audio', {
            percent: 80,
            progressLabel: '2/2 langkah',
            activity: `Memasang ducking narasi untuk ${bgm.filename} & menyimpan preview...`,
          });
          try {
            const finalized = await saveProjectOnServer(working);
            setProjects((prev) => prev.map((p) => (p.id === finalized.id ? finalized : p)));
          } catch {
            setProjects((prev) => prev.map((p) => (p.id === working.id ? working : p)));
          }
          updateQuickStage('audio', {
            status: 'done',
            percent: 100,
            progressLabel: 'BGM + Ducking',
            activity: undefined,
            detail: `${bgm.filename} aktif dengan ducking narasi. Preview siap diputar.`,
          });
        } catch {
          updateQuickStage('audio', {
            percent: 80,
            progressLabel: '2/2 langkah',
            activity: 'Menyimpan audio narasi & proyek siap preview...',
          });
          try {
            const finalized = await saveProjectOnServer(working);
            setProjects((prev) => prev.map((p) => (p.id === finalized.id ? finalized : p)));
          } catch {
            setProjects((prev) => prev.map((p) => (p.id === working.id ? working : p)));
          }
          updateQuickStage('audio', {
            status: 'done',
            percent: 100,
            progressLabel: 'Narasi Saja',
            activity: undefined,
            detail: 'Audio narasi siap (tanpa musik latar tambahan). Preview siap diputar.',
          });
        }
      }
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);
      globalTimeRef.current = 0;
      setQuickPreviewReady(true);
    } catch (err) {
      if (narrationTicker !== null) {
        window.clearInterval(narrationTicker);
        narrationTicker = null;
      }
      const msg = err instanceof Error ? err.message : 'Proses pembuatan preview gagal.';
      if (msg === '__CANCELLED__') {
        updateQuickStage(currentStageId, {
          status: 'cancelled',
          detail: 'Dibatalkan oleh pengguna.',
        });
        setQuickError('Proses dibatalkan. Proyek yang sudah terbentuk tetap tersimpan di Mode Studio.');
      } else {
        updateQuickStage(currentStageId, {
          status: 'error',
          detail: msg,
        });
        setQuickError(msg);
      }
    } finally {
      setQuickRunning(false);
    }
  };

  const handleRepairQuickCreateMissing = async () => {
    if (quickRunning || quickRepairingMissing || quickRenderRunning) return;
    setQuickRepairingMissing(true);
    setQuickError(null);
    const working = structuredClone(activeProject);
    let repairedTts = 0;
    let repairedVisual = 0;
    let ttsChanged = false;

    try {
      // 1. Lengkapi TTS yang masih kosong (1-batch jika >= 2 adegan)
      const missingVoiceScenes = working.scenes.filter(
        (sc) => sc.narrationText.trim().length > 0 && !sc.audio?.src
      );
      if (missingVoiceScenes.length >= 2) {
        try {
          const batchRes = await generateBatchTtsOnServer({
            projectId: working.id,
            scenes: missingVoiceScenes.map((sc) => ({
              sceneId: sc.id,
              title: sc.title,
              text: sc.narrationText,
            })),
            provider: working.ttsProvider,
            voice: working.ttsVoice,
            style: working.ttsStyle,
          });
          const updated = applyBatchSegmentsToProject(working, {
            masterAudioUrl: batchRes.masterAudioUrl,
            masterDurationSec: batchRes.masterDurationSec,
            cacheKey: batchRes.cacheKey ?? null,
            provider: batchRes.provider,
            voice: batchRes.voice,
            segments: batchRes.segments,
          });
          working.audioSettings = updated.audioSettings;
          working.scenes = updated.scenes;
          repairedTts = batchRes.segments.length;
          ttsChanged = true;
        } catch {
          // Fallback satuan di bawah
        }
      }

      if (!ttsChanged) {
        for (let i = 0; i < working.scenes.length; i++) {
          const sc = working.scenes[i];
          if (!sc.narrationText.trim() || sc.audio?.src) continue;
          try {
            const tts = await generateTtsOnServer({
              projectId: working.id,
              sceneId: sc.id,
              text: sc.narrationText,
              provider: working.ttsProvider,
              voice: working.ttsVoice,
              style: working.ttsStyle,
            });
            sc.audio = {
              src: tts.audioUrl,
              durationSec: tts.durationSec,
              volume: 1,
              sourceType: 'tts',
              provider: tts.provider,
              voice: tts.voice,
              style: working.ttsStyle,
              wordTimings: tts.wordTimings,
            };
            repairedTts += 1;
            ttsChanged = true;
          } catch {
            // lanjutkan adegan berikutnya
          }
        }
        if (ttsChanged) {
          working.scenes = working.scenes.map((sc) =>
            syncSceneFromWordTimings(sc, {
              fitDurationFromAudio: working.audioSettings.autoFitSceneDuration,
            })
          );
        }
      }

      // 2. Lengkapi visual placeholder / adegan tanpa gambar
      const excludeSourceUrls: string[] = [];
      for (let si = 0; si < working.scenes.length; si++) {
        const sc = working.scenes[si];
        const phLayers = sc.layers.filter((l) => isShotPlaceholderSrc(l.imageSrc));
        if (phLayers.length > 0) {
          for (const ph of phLayers) {
            const shot = (sc.shots || []).find(
              (sh) => sh.placeholderLayerId === ph.id || (ph.shotId && sh.id === ph.shotId)
            );
            const cueText = ph.cueId
              ? (sc.subtitle?.cues || []).find((c) => c.id === ph.cueId)?.text
              : undefined;
            const narrationSlice = cueText || shot?.narration || sc.narrationText;
            const prompt = ph.visualDescription || shot?.visualDescription || narrationSlice;
            const derivedKw = deriveNarrationSearchKeywords({
              shotNarration: shot?.narration,
              cueText,
              aiSearchKeywords: ph.searchKeywords || shot?.searchKeywords,
              sceneNarration: sc.narrationText,
              topic: working.title,
            });
            const repairIsAiOnly = working.visualMode === 'ai-only';
            const repairIsRealOnly = working.visualMode === 'real-photo-only';
            const useRealPhoto = repairIsAiOnly
              ? false
              : repairIsRealOnly
                ? true
                : prefersRealPhotoForVisual({
                    visualType: ph.visualType || shot?.visualType,
                    projectStyle: working.comicStylePrompt,
                  });
            const { imageUrl: imgUrl } = await resolveVisualWithCascade({
              projectId: working.id,
              sceneId: sc.id,
              narrationText: narrationSlice,
              prompt,
              keywords: derivedKw,
              stylePrompt: working.comicStylePrompt,
              aspectRatio: working.aspectRatio,
              provider: working.aiImageProvider,
              freeImageProvider: working.freeImageProvider,
              includeNewsPhotos: !repairIsAiOnly,
              preferRealPhoto: useRealPhoto,
              strictMode: repairIsAiOnly ? 'ai' : repairIsRealOnly ? 'free-stock' : undefined,
              excludeSourceUrls,
              fallbackTitle: working.title,
              storyContext: buildVisualStoryContext({
                project: working,
                scene: sc,
                sceneIndex: si,
                layer: ph,
                shot,
                shotNarration: narrationSlice,
              }),
            });
            if (imgUrl) {
              repairedVisual += 1;
              sc.layers = sc.layers.map((l) =>
                l.id === ph.id
                  ? {
                      ...l,
                      imageSrc: imgUrl,
                      mediaType: 'image',
                      visible: true,
                      fitMode:
                        l.layerRole === 'object' || l.id.startsWith('layer-obj-')
                          ? 'contain'
                          : 'cover',
                    }
                  : l
              );
            }
          }
        } else if (!sc.layers.some((l) => l.visible && Boolean(l.imageSrc) && !isShotPlaceholderSrc(l.imageSrc))) {
          const derivedKw = deriveNarrationSearchKeywords({
            shotNarration: sc.narrationText,
            sceneNarration: sc.narrationText,
            topic: working.title,
          });
          const repairIsAiOnly = working.visualMode === 'ai-only';
          const repairIsRealOnly = working.visualMode === 'real-photo-only';
          const { imageUrl: imgUrl } = await resolveVisualWithCascade({
            projectId: working.id,
            sceneId: sc.id,
            narrationText: sc.narrationText,
            prompt: sc.narrationText || sc.title,
            keywords: derivedKw,
            stylePrompt: working.comicStylePrompt,
            aspectRatio: working.aspectRatio,
            provider: working.aiImageProvider,
            freeImageProvider: working.freeImageProvider,
            includeNewsPhotos: !repairIsAiOnly,
            preferRealPhoto: repairIsAiOnly
              ? false
              : repairIsRealOnly
                ? true
                : prefersRealPhotoForVisual({ projectStyle: working.comicStylePrompt }),
            strictMode: repairIsAiOnly ? 'ai' : repairIsRealOnly ? 'free-stock' : undefined,
            excludeSourceUrls,
            fallbackTitle: working.title,
            storyContext: buildVisualStoryContext({
              project: working,
              scene: sc,
              sceneIndex: si,
              layer: { layerRole: 'background' },
            }),
          });
          if (imgUrl) {
            repairedVisual += 1;
            sc.layers = [
              createDefaultLayer(
                `ai-layer-${Date.now()}-${si}`,
                `Visual (${sc.title})`,
                imgUrl,
                'cover',
                pickDefaultShotMotionPreset(si),
                'background'
              ),
              ...sc.layers,
            ];
          }
        }
      }

      const saved = await saveProjectOnServer(working);
      setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));

      const stats = computeQuickPreviewStats(saved);
      if (stats) {
        updateQuickStage('voiceover', {
          detail: `${stats.ttsReadyCount}/${Math.max(1, stats.ttsTotalCount)} adegan memiliki voiceover narasi.`,
        });
        updateQuickStage('animation', {
          detail: `${stats.visualReadyCount}/${Math.max(1, stats.visualTotalCount)} visual & animasi keyframe terpasang.`,
        });
      }
      if (repairedTts === 0 && repairedVisual === 0) {
        setQuickError('Provider AI atau gambar sedang sibuk/limit. Coba lagi sebentar atau lengkapi lewat Mode Studio.');
      }
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Gagal melengkapi bagian yang kosong.');
    } finally {
      setQuickRepairingMissing(false);
    }
  };

  const handleStartQuickManualRender = async (
    format: 'mp4' | 'webm',
    quality: 'standard' | 'hd'
  ) => {
    if (quickRunning || quickRenderRunning || quickRepairingMissing) return;
    quickRenderCancelRef.current = false;
    quickRenderJobIdRef.current = null;
    setIsPlaying(false);
    gaplessAudio.stopAll();
    setQuickError(null);
    setQuickRenderRunning(true);
    setQuickRenderProgress(5);
    setQuickRenderEtaSec(null);
    setQuickRenderMessage(`Memulai render ${format.toUpperCase()} (${quality === 'hd' ? '1080p' : '720p'})...`);
    setQuickResultAspectRatio(activeProject.aspectRatio);
    setQuickResultFormat(format);

    try {
      const startedJob = await startRenderOnServer(
        activeProject,
        format,
        quality,
        activeProject.aspectRatio
      );
      quickRenderJobIdRef.current = startedJob.id;

      let latestJob = startedJob;
      while (
        latestJob.status === 'queued' ||
        latestJob.status === 'rendering' ||
        latestJob.status === 'encoding'
      ) {
        if (quickRenderCancelRef.current) {
          await cancelRenderJob(latestJob.id).catch(() => undefined);
          throw new Error('__RENDER_CANCELLED__');
        }
        await new Promise((r) => window.setTimeout(r, 600));
        if (quickRenderCancelRef.current) {
          await cancelRenderJob(latestJob.id).catch(() => undefined);
          throw new Error('__RENDER_CANCELLED__');
        }
        latestJob = await pollRenderJob(latestJob.id);
        setQuickRenderProgress(Math.max(5, Math.min(99, latestJob.progress || 5)));
        setQuickRenderMessage(latestJob.message || 'Sedang merender video...');
        setQuickRenderEtaSec(typeof latestJob.etaSec === 'number' ? latestJob.etaSec : null);
      }

      if (latestJob.status === 'done' && latestJob.outputUrl) {
        setQuickResultVideoUrl(latestJob.outputUrl);
        setQuickRenderProgress(100);
        setQuickRenderMessage(`Render ${format.toUpperCase()} selesai.`);
      } else if (latestJob.status === 'cancelled') {
        throw new Error('__RENDER_CANCELLED__');
      } else {
        throw new Error(latestJob.error || 'Render video di server gagal diselesaikan.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Render video gagal.';
      if (msg === '__RENDER_CANCELLED__') {
        setQuickError('Render dibatalkan oleh pengguna.');
      } else {
        setQuickError(msg);
      }
    } finally {
      quickRenderJobIdRef.current = null;
      setQuickRenderRunning(false);
    }
  };

  const handleCreateAiProject = async (
    topic: string,
    sceneCount: number,
    ratio: AspectRatioMode,
    style?: string,
    narrationStyle?: NarrationStyleId
  ) => {
    setBusyState({ message: 'Menulis naskah & koreografi kreatif dengan AI...', percent: 10 });
    try {
      await flushPendingSave();
      const draft = await generateStoryboardOnServer({
        topic,
        sceneCount,
        style,
        aspectRatio: ratio,
        narrationStyle,
      });
      setBusyState({ message: 'Menyusun adegan, shot, overlay & animasi...', percent: 24 });
      const proj = buildProjectFromStoryboardDraft(
        {
          ...(draft && typeof draft === 'object' ? draft : {}),
          projectTitle:
            String((draft as any)?.projectTitle ?? (draft as any)?.title ?? '').trim() ||
            topic.trim(),
        },
        ratio
      );
      if (narrationStyle) proj.ttsStyle = narrationStyle;
      const saved = await createProjectOnServer(proj.title, ratio, proj);
      setProjects((prev) => [saved, ...prev]);
      setActiveProjectId(saved.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);

      // Perkaya proyek: generate TTS, sinkronisasi word timings, & isi gambar per shot (foto nyata vs AI)
      const working = structuredClone(saved);
      const totalSteps =
        working.scenes.length +
        working.scenes.reduce((acc, sc) => {
          const count = sc.layers.filter((l) => isShotPlaceholderSrc(l.imageSrc)).length;
          return acc + (count > 0 ? count : 1);
        }, 0);
      let completedSteps = 0;
      const excludeSourceUrls: string[] = [];
      const updateAiProgress = (msg: string) => {
        setBusyState({
          message: msg,
          percent: Math.min(96, Math.round(28 + (completedSteps / Math.max(1, totalSteps)) * 68)),
          current: completedSteps + 1,
          total: totalSteps,
        });
      };

      const aiNarratedScenes = working.scenes.filter((sc) => sc.narrationText.trim().length > 0);
      if (aiNarratedScenes.length >= 2) {
        updateAiProgress(
          `Mengunduh 1-batch suara TTS (${aiNarratedScenes.length} adegan) & memecah sinkronisasi...`
        );
        try {
          const batchRes = await generateBatchTtsOnServer({
            projectId: saved.id,
            scenes: aiNarratedScenes.map((sc) => ({
              sceneId: sc.id,
              title: sc.title,
              text: sc.narrationText,
            })),
            provider: working.ttsProvider,
            voice: working.ttsVoice,
            style: working.ttsStyle,
          });
          const updated = applyBatchSegmentsToProject(working, {
            masterAudioUrl: batchRes.masterAudioUrl,
            masterDurationSec: batchRes.masterDurationSec,
            cacheKey: batchRes.cacheKey ?? null,
            provider: batchRes.provider,
            voice: batchRes.voice,
            segments: batchRes.segments,
          });
          working.audioSettings = updated.audioSettings;
          working.scenes = updated.scenes;
          completedSteps += working.scenes.length;
        } catch {
          // fallback per adegan di loop di bawah
        }
      }

      for (let i = 0; i < working.scenes.length; i++) {
        let sc = working.scenes[i];
        const draftScene: any = draft.scenes[i] ?? {};
        if (!sc.audio?.src && sc.narrationText.trim()) {
          updateAiProgress(`Menghasilkan narasi suara adegan ${i + 1}/${working.scenes.length}...`);
          try {
            const tts = await generateTtsOnServer({
              projectId: saved.id,
              sceneId: sc.id,
              text: sc.narrationText,
              provider: working.ttsProvider,
              voice: working.ttsVoice,
              style: working.ttsStyle,
            });
            sc.audio = {
              src: tts.audioUrl,
              durationSec: tts.durationSec,
              volume: 1,
              sourceType: 'tts',
              provider: tts.provider,
              voice: tts.voice,
              style: working.ttsStyle,
              wordTimings: tts.wordTimings,
            };
            sc = syncSceneFromWordTimings(sc, {
              fitDurationFromAudio: working.audioSettings.autoFitSceneDuration,
            });
            working.scenes[i] = sc;
          } catch {
            // Abaikan kegagalan TTS; pengguna dapat membuatnya manual.
          }
          completedSteps += 1;
        }

        const phLayers = sc.layers.filter((l) => isShotPlaceholderSrc(l.imageSrc));
        if (phLayers.length > 0) {
          for (let pi = 0; pi < phLayers.length; pi++) {
            const ph = phLayers[pi];
            const isFloatingObj = ph.layerRole === 'object' || ph.id.startsWith('layer-obj-');
            const shot = isFloatingObj
              ? (sc.shots || []).find((sh) => sh.placeholderLayerId === ph.id)
              : (sc.shots || []).find(
                  (sh) => sh.placeholderLayerId === ph.id || (ph.shotId && sh.id === ph.shotId)
                );
            const promptText =
              ph.visualDescription || shot?.visualDescription || draftScene.visualPrompt || sc.narrationText;
            const aiIsAiOnly = working.visualMode === 'ai-only';
            const aiIsRealOnly = working.visualMode === 'real-photo-only';
            const useRealPhoto = aiIsAiOnly
              ? false
              : aiIsRealOnly
                ? true
                : prefersRealPhotoForVisual({
                    visualType: ph.visualType || shot?.visualType,
                    projectStyle: style || working.comicStylePrompt,
                  });
            updateAiProgress(
              useRealPhoto
                ? `Mencari foto nyata adegan ${i + 1} (${pi + 1}/${phLayers.length})...`
                : `Membuat ilustrasi adegan ${i + 1} (${pi + 1}/${phLayers.length})...`
            );
            const { imageUrl: imgUrl } = await resolveVisualWithCascade({
              projectId: saved.id,
              sceneId: sc.id,
              narrationText: sc.narrationText,
              prompt: promptText,
              keywords: ph.searchKeywords || shot?.searchKeywords,
              stylePrompt: working.comicStylePrompt,
              aspectRatio: working.aspectRatio,
              provider: working.aiImageProvider,
              freeImageProvider: working.freeImageProvider,
              includeNewsPhotos: !aiIsAiOnly,
              preferRealPhoto: useRealPhoto,
              strictMode: aiIsAiOnly ? 'ai' : aiIsRealOnly ? 'free-stock' : undefined,
              excludeSourceUrls,
              fallbackTitle: sc.title,
              storyContext: buildVisualStoryContext({
                project: working,
                scene: sc,
                sceneIndex: i,
                layer: ph,
                shot,
              }),
            });
            if (imgUrl) {
              sc.layers = sc.layers.map((l) =>
                l.id === ph.id
                  ? {
                      ...l,
                      imageSrc: imgUrl,
                      mediaType: 'image',
                      visible: true,
                      fitMode:
                        l.layerRole === 'object' || l.id.startsWith('layer-obj-')
                          ? 'contain'
                          : 'cover',
                    }
                  : l
              );
            }
            completedSteps += 1;
          }
        } else {
          const aiIsAiOnly = working.visualMode === 'ai-only';
          const aiIsRealOnly = working.visualMode === 'real-photo-only';
          const preferPhoto = aiIsAiOnly
            ? false
            : aiIsRealOnly
              ? true
              : prefersRealPhotoForVisual({
                  projectStyle: style || working.comicStylePrompt,
                });
          updateAiProgress(
            preferPhoto
              ? `Mencari foto nyata adegan ${i + 1}/${working.scenes.length}...`
              : `Membuat ilustrasi adegan ${i + 1}/${working.scenes.length}...`
          );
          const { imageUrl } = await resolveVisualWithCascade({
            projectId: saved.id,
            sceneId: sc.id,
            narrationText: sc.narrationText,
            prompt: draftScene.visualPrompt || sc.narrationText,
            stylePrompt: working.comicStylePrompt,
            aspectRatio: working.aspectRatio,
            provider: working.aiImageProvider,
            freeImageProvider: working.freeImageProvider,
            includeNewsPhotos: !aiIsAiOnly,
            preferRealPhoto: preferPhoto,
            strictMode: aiIsAiOnly ? 'ai' : aiIsRealOnly ? 'free-stock' : undefined,
            excludeSourceUrls,
            fallbackTitle: sc.title,
            storyContext: buildVisualStoryContext({
              project: working,
              scene: sc,
              sceneIndex: i,
              layer: { layerRole: 'background' },
            }),
          });
          if (imageUrl) {
            const layerId = `ai-layer-${Date.now()}-${i}`;
            const newLayer = createDefaultLayer(
              layerId,
              `Visual (${sc.title})`,
              imageUrl,
              'cover',
              pickDefaultShotMotionPreset(i),
              'background'
            );
            sc.layers = [newLayer, ...sc.layers];
          }
          completedSteps += 1;
        }
      }

      setBusyState({ message: 'Menyimpan proyek AI ke server...', percent: 98 });
      try {
        const finalized = await saveProjectOnServer(working);
        setProjects((prev) => prev.map((p) => (p.id === finalized.id ? finalized : p)));
      } catch {
        setProjects((prev) => prev.map((p) => (p.id === working.id ? working : p)));
      }
    } finally {
      setBusyState(null);
    }
  };

  const handleDuplicateProject = async (proj: ComicProject) => {
    setBusyState({ message: `Menggandakan proyek "${proj.title}"...`, percent: 35 });
    try {
      await flushPendingSave();
      const clone: ComicProject = {
        ...structuredClone(proj),
        id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: `${proj.title} (Salinan)`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setBusyState({ message: `Menyimpan salinan "${clone.title}"...`, percent: 75 });
      const saved = await createProjectOnServer(clone.title, clone.aspectRatio, clone);
      setProjects((prev) => [saved, ...prev]);
      setActiveProjectId(saved.id);
      setActiveSceneIndex(0);
      setGlobalTimeSec(0);
    } finally {
      setBusyState(null);
    }
  };

  const handleDeleteProject = async (id: string) => {
    setBusyState({ message: 'Menghapus proyek dari server...', percent: 40 });
    try {
      await flushPendingSave();
      await deleteProjectOnServer(id);
      setProjects((prev) => {
        const filtered = prev.filter((p) => p.id !== id);
        if (id === activeProjectId && filtered.length > 0) {
          setActiveProjectId(filtered[0].id);
          setActiveSceneIndex(0);
          setGlobalTimeSec(0);
        }
        return filtered;
      });
    } finally {
      setBusyState(null);
    }
  };

  const handleAssistantSend = async (
    message: string,
    context: unknown,
    history?: Array<{ role: 'user' | 'assistant'; content: string }>
  ): Promise<{ reply: string; status?: string; rawResponse?: string }> => {
    await flushPendingSave();
    const conversation = [
      ...(Array.isArray(history) ? history : []),
      { role: 'user' as const, content: message },
    ];
    const res = await sendStudioAssistantMessage({
      messages: conversation,
      context,
    });

    const applyAssistantShotsToScene = (
      sc: ComicScene,
      ratio: AspectRatioMode,
      rawShots?: AssistantAction['shots'],
      fallbackVisualDesc?: string,
      rawOverlayObjects?: AssistantAction['overlayObjects']
    ): ComicScene => {
      const normalizedShots =
        Array.isArray(rawShots) && rawShots.length > 0
          ? rawShots
          : fallbackVisualDesc?.trim()
            ? [
                {
                  label: '01',
                  narration: sc.narrationText || '',
                  visualDescription: fallbackVisualDesc.trim(),
                },
              ]
            : [];
      const hasSceneOverlayObjects =
        Array.isArray(rawOverlayObjects) && rawOverlayObjects.length > 0;
      const safeRatioEarly: '9:16' | '16:9' = ratio === '16:9' ? '16:9' : '9:16';
      if (normalizedShots.length === 0) {
        if (hasSceneOverlayObjects) {
          const appendedBorders: SceneShapeOverlay[] = [];
          const appendedObjs = buildFloatingObjectLayersFromDraft({
            idSeed: `ai-${Date.now()}`,
            sceneDurationSec: Math.max(2, sc.durationSec || 5),
            aspectRatio: ratio,
            cues: sc.subtitle?.cues || [],
            shots: sc.shots || [],
            sceneOverlayObjects: rawOverlayObjects,
            outBorderShapes: appendedBorders,
          });
          if (appendedObjs.length > 0 || appendedBorders.length > 0) {
            return resolveSceneLayoutCollisions(
              {
                ...sc,
                layers: [...sc.layers, ...appendedObjs],
                shapes: [...(sc.shapes || []), ...appendedBorders],
              },
              safeRatioEarly
            );
          }
        }
        return resolveSceneLayoutCollisions(sc, safeRatioEarly);
      }

      const safeRatio: '9:16' | '16:9' = ratio === '16:9' ? '16:9' : '9:16';
      const dur = Math.max(2, sc.durationSec || 5);
      const sceneCues = Array.isArray(sc.subtitle?.cues) ? sc.subtitle.cues : [];
      const sceneCueMap = new Map(sceneCues.map((c) => [c.id, c]));
      const totalWords = Math.max(
        1,
        normalizedShots.reduce(
          (acc, sh) => acc + Math.max(1, String(sh?.narration || '').split(/\s+/).filter(Boolean).length),
          0
        )
      );
      let cursor = 0;
      const plans: NonNullable<ComicScene['shots']> = [];
      const nextShotLayers: SceneLayer[] = [];
      const nextShotMarkers: SceneMarker[] = [];
      const existingShotLayerIds = new Set(
        (sc.shots || []).map((s) => s.placeholderLayerId).filter((id): id is string => Boolean(id))
      );

      normalizedShots.forEach((rawShot, si) => {
        const isLast = si === normalizedShots.length - 1;
        const explicitCueIds = [
          ...(Array.isArray(rawShot?.cueIds)
            ? rawShot.cueIds.filter((id) => sceneCueMap.has(id))
            : []),
          ...(Array.isArray(rawShot?.cueIndices)
            ? rawShot.cueIndices
                .map((ci) => sceneCues[ci]?.id)
                .filter((id): id is string => Boolean(id))
            : []),
        ];
        const uniqueExplicitCueIds = Array.from(new Set(explicitCueIds));
        const resolvedExplicitCues = uniqueExplicitCueIds
          .map((id) => sceneCueMap.get(id))
          .filter((c): c is SubtitleCueItem => Boolean(c))
          .sort((a, b) => a.start - b.start);

        const sw = Math.max(1, String(rawShot?.narration || '').split(/\s+/).filter(Boolean).length);
        const startSec =
          resolvedExplicitCues.length > 0
            ? si === 0
              ? Math.min(0, resolvedExplicitCues[0].start)
              : resolvedExplicitCues[0].start
            : cursor;
        const endSec =
          resolvedExplicitCues.length > 0
            ? isLast
              ? Math.max(dur, resolvedExplicitCues[resolvedExplicitCues.length - 1].end)
              : Math.max(startSec + 0.15, resolvedExplicitCues[resolvedExplicitCues.length - 1].end)
            : isLast
              ? dur
              : Math.round(Math.min(dur - 0.3, cursor + Math.max(1.2, (dur * sw) / totalWords)) * 100) / 100;

        const matchedCueIds =
          uniqueExplicitCueIds.length > 0
            ? resolvedExplicitCues.map((c) => c.id)
            : sceneCues
                .filter((c) => {
                  const mid = (c.start + c.end) / 2;
                  return mid >= startSec - 0.04 && mid <= endSec + 0.04;
                })
                .map((c) => c.id);

        const shotNo = rawShot?.label?.trim() || String(si + 1).padStart(2, '0');
        const prevShot = sc.shots?.[si];
        const prevLayer =
          (prevShot?.placeholderLayerId
            ? sc.layers.find((l) => l.id === prevShot.placeholderLayerId)
            : undefined) ?? sc.layers[si];
        const hasRealPrevMedia = Boolean(
          prevLayer && prevLayer.imageSrc && !isShotPlaceholderSrc(prevLayer.imageSrc)
        );
        const shotId = prevShot?.id || `shot-ai-${Date.now()}-${si + 1}`;
        const layerId = prevLayer?.id || `layer-shot-ai-${Date.now()}-${si + 1}`;
        const desc = String(
          rawShot?.visualDescription || rawShot?.visualPrompt || fallbackVisualDesc || ''
        ).trim();
        const searchKw =
          typeof rawShot?.searchKeywords === 'string' && rawShot.searchKeywords.trim()
            ? rawShot.searchKeywords.trim()
            : undefined;
        const narrationText =
          String(rawShot?.narration || '').trim() ||
          resolvedExplicitCues.map((c) => c.text.trim()).filter(Boolean).join(' ');
        const accent = BLUEPRINT_MARKER_COLORS[si % BLUEPRINT_MARKER_COLORS.length];

        const transitionOutStr =
          typeof rawShot?.transitionOut === 'string'
            ? rawShot.transitionOut
            : rawShot?.transitionOut &&
                typeof rawShot.transitionOut === 'object' &&
                typeof rawShot.transitionOut.mode === 'string'
              ? rawShot.transitionOut.mode
              : undefined;

        plans.push({
          id: shotId,
          label: shotNo,
          startSec,
          endSec,
          narration: narrationText,
          visualDescription: desc,
          ...(searchKw ? { searchKeywords: searchKw } : {}),
          visualType: rawShot?.visualType,
          cameraMovement: rawShot?.cameraMovement,
          transitionOut: transitionOutStr,
          placeholderLayerId: layerId,
          ...(matchedCueIds.length > 0 ? { cueIds: matchedCueIds } : {}),
        });

        const layerRole: 'background' | 'object' =
          rawShot?.layerRole === 'object' ? 'object' : 'background';
        const fitMode: 'cover' | 'contain' =
          rawShot?.fitMode === 'cover' || rawShot?.fitMode === 'contain'
            ? rawShot.fitMode
            : layerRole === 'object'
              ? 'contain'
              : 'cover';
        const baseGeom = sanitizeLayerGeometry({
          x: 50,
          y: 50,
          scale: layerRole === 'object' ? 0.56 : 1,
          layerRole,
          fitMode,
          aspectRatio: safeRatio,
        });
        const shotKfs = normalizeAnchoredKeyframes({
          rawKfs: (rawShot as any)?.keyframes,
          idPrefix: layerId,
          fallback: {
            x: baseGeom.x,
            y: baseGeom.y,
            scale: baseGeom.scale,
            rotation: 0,
            opacity: 1,
          },
          windowFromSec: startSec,
          windowToSec: isLast ? dur : endSec,
          sceneDurationSec: dur,
          clampMode: layerRole === 'object' ? 'object' : 'background',
          aspectRatio: safeRatio,
        });
        const hasCameraMove =
          typeof rawShot?.cameraMovement === 'string' &&
          rawShot.cameraMovement.trim() !== '' &&
          rawShot.cameraMovement.trim().toLowerCase() !== 'none' &&
          rawShot.cameraMovement.trim().toLowerCase() !== 'static';
        const resolvedMotion =
          typeof (rawShot as any)?.motionPreset === 'string' &&
          (rawShot as any).motionPreset.trim() &&
          (rawShot as any).motionPreset !== 'none'
            ? ((rawShot as any).motionPreset as any)
            : shotKfs.length >= 2 || hasCameraMove
              ? 'none'
              : pickDefaultShotMotionPreset(si);

        if (hasRealPrevMedia && prevLayer) {
          existingShotLayerIds.add(prevLayer.id);
          nextShotLayers.push({
            ...prevLayer,
            shotId,
            layerRole,
            fitMode,
            visibleFromSec: startSec,
            visibleToSec: isLast ? null : endSec,
            motionPreset: resolvedMotion,
            ...(shotKfs.length > 0 ? { keyframes: shotKfs } : {}),
          });
        } else {
          if (prevLayer) existingShotLayerIds.add(prevLayer.id);
          nextShotLayers.push({
            ...shotPlaceholderLayer({
              id: layerId,
              shotNo,
              visualLabel: isRealPhotoVisualType(rawShot?.visualType) ? 'Foto Nyata' : 'Visual AI',
              description: desc || narrationText,
              accent,
              aspectRatio: safeRatio,
              startSec,
              endSec,
              sceneDurationSec: dur,
              transitionIn: rawShot?.transitionIn
                ? objectTransitionForShot(rawShot.transitionIn)
                : si > 0
                  ? { mode: 'fade', durationSec: 0.25 }
                  : { mode: 'none', durationSec: 0 },
              transitionOut: !isLast
                ? objectTransitionForShot(rawShot?.transitionOut)
                : { mode: 'none', durationSec: 0 },
              motionPreset: resolvedMotion,
              motionIntensity: 0.85,
              layerRole,
              fitMode,
              keyframes:
                shotKfs.length > 0
                  ? shotKfs
                  : [
                      {
                        id: `${layerId}-kf-0`,
                        time: startSec,
                        x: baseGeom.x,
                        y: baseGeom.y,
                        scale: baseGeom.scale,
                        rotation: 0,
                        opacity: 1,
                        easing: 'easeInOut',
                      },
                    ],
            }),
            shotId,
          });
        }

        if (startSec > 0.05 && startSec < dur - 0.05) {
          nextShotMarkers.push({
            id: `marker-shot-ai-${Date.now()}-${si + 1}`,
            timeSec: startSec,
            label: `Shot ${shotNo}`,
            color: accent,
            kind: 'shot',
          });
        }
        cursor = endSec;
      });

      const preservedOtherLayers = sc.layers.filter((l) => !existingShotLayerIds.has(l.id));
      const floatingBorderShapes: SceneShapeOverlay[] = [];
      const floatingObjLayers = buildFloatingObjectLayersFromDraft({
        idSeed: `ai-${Date.now()}`,
        sceneDurationSec: dur,
        aspectRatio: safeRatio,
        cues: sceneCues,
        shots: plans,
        sceneOverlayObjects: rawOverlayObjects,
        perShotRawShots: normalizedShots as unknown[],
        outBorderShapes: floatingBorderShapes,
      });
      const preservedSubMarkers = (sc.markers || []).filter((m) => m.kind === 'subtitle');
      const kfs = buildCameraKeyframesFromShots(plans, dur);

      return resolveSceneLayoutCollisions(
        {
          ...sc,
          shots: plans,
          layers: [...nextShotLayers, ...floatingObjLayers, ...preservedOtherLayers],
          shapes: [...(sc.shapes || []), ...floatingBorderShapes],
          markers: [...nextShotMarkers, ...preservedSubMarkers].sort((a, b) => a.timeSec - b.timeSec),
          ...(kfs.length > 0 ? { cameraKeyframes: kfs, cameraMotionPreset: 'none' as const } : {}),
        },
        safeRatio
      );
    };

    const resolveCueTargetForAction = (
      sc: ComicScene | undefined,
      action: AssistantAction
    ): { cueId: string; startSec: number; endSec: number } | null => {
      if (!sc) return null;
      const cues = Array.isArray(sc.subtitle?.cues) ? sc.subtitle.cues : [];
      if (cues.length === 0) return null;
      if (typeof action.cueId === 'string' && action.cueId.trim()) {
        const found = cues.find((c) => c.id === action.cueId);
        if (found) return { cueId: found.id, startSec: found.start, endSec: found.end };
      }
      if (typeof action.cueIndex === 'number' && action.cueIndex >= 0 && action.cueIndex < cues.length) {
        const found = cues[action.cueIndex];
        if (found) return { cueId: found.id, startSec: found.start, endSec: found.end };
      }
      return null;
    };

    const resolveShotTargetForAction = (
      sc: ComicScene | undefined,
      action: AssistantAction
    ): { shotId: string; startSec: number; endSec: number } | null => {
      if (!sc) return null;
      const shots = Array.isArray(sc.shots) ? sc.shots : [];
      if (shots.length === 0) return null;
      if (typeof action.shotId === 'string' && action.shotId.trim()) {
        const found = shots.find((sh) => sh.id === action.shotId);
        if (found) return { shotId: found.id, startSec: found.startSec, endSec: found.endSec };
      }
      if (typeof action.shotIndex === 'number' && action.shotIndex >= 0 && action.shotIndex < shots.length) {
        const found = shots[action.shotIndex];
        if (found) return { shotId: found.id, startSec: found.startSec, endSec: found.endSec };
      }
      return null;
    };

    const actionErrors: string[] = [];
    for (const action of res.actions || []) {
      try {
        switch (action.type) {
          case 'create_project': {
            const aiTopic =
              action.topic?.trim() ||
              (action.sceneCount && action.sceneCount > 1 && action.title?.trim()
                ? action.title.trim()
                : '');
            if (aiTopic) {
              await handleCreateAiProject(
                aiTopic,
                action.sceneCount && action.sceneCount > 0 ? action.sceneCount : 4,
                action.aspectRatio === '16:9' ? '16:9' : '9:16',
                action.style
              );
            } else {
              await handleCreateBlankProject(
                action.title || 'Proyek Baru',
                action.aspectRatio === '16:9' ? '16:9' : '9:16'
              );
            }
            break;
          }
          case 'delete_project':
            if (action.projectId) await handleDeleteProject(action.projectId);
            break;
          case 'rename_project':
            if (action.title) {
              updateActiveProject((p) => ({ ...p, title: action.title as string }));
            }
            break;
          case 'select_scene':
            if (typeof action.sceneIndex === 'number') {
              setActiveSceneIndex(
                Math.max(0, Math.min(action.sceneIndex, (activeProject?.scenes.length ?? 1) - 1))
              );
            }
            break;
          case 'add_scene': {
            const count =
              typeof action.sceneCount === 'number' && action.sceneCount > 0
                ? action.sceneCount
                : 1;
            if (count === 1) {
              handleAddScene();
              // Jika AI mengirim konten bersama add_scene, terapkan ke adegan terakhir setelah ditambah
              const hasContent =
                typeof action.title === 'string' ||
                typeof action.text === 'string' ||
                typeof (action as any).narrationText === 'string' ||
                typeof (action as any).yearLocation === 'string' ||
                typeof action.visualDescription === 'string' ||
                (Array.isArray(action.shots) && action.shots.length > 0) ||
                (Array.isArray(action.overlayObjects) && action.overlayObjects.length > 0);
              if (hasContent) {
                updateActiveProject((proj) => {
                  const scenes = [...proj.scenes];
                  const last = scenes.length - 1;
                  let sc = scenes[last];
                  if (!sc) return proj;
                  if (typeof action.title === 'string') sc = { ...sc, title: action.title };
                  if (typeof (action as any).yearLocation === 'string') {
                    sc = { ...sc, yearLocation: (action as any).yearLocation };
                  }
                  const narration =
                    typeof (action as any).narrationText === 'string'
                      ? (action as any).narrationText
                      : typeof action.text === 'string'
                        ? action.text
                        : undefined;
                  if (typeof narration === 'string') {
                    sc = {
                      ...sc,
                      narrationText: narration,
                      subtitle: { ...sc.subtitle, enabled: true, text: narration.slice(0, 180) },
                    };
                  }
                  sc = applyAssistantShotsToScene(
                    sc,
                    proj.aspectRatio,
                    action.shots,
                    action.visualDescription,
                    action.overlayObjects
                  );
                  scenes[last] = sc;
                  return { ...proj, scenes };
                });
              }
            } else {
              handleAddScenes(count);
            }
            break;
          }
          case 'duplicate_scene':
            if (typeof action.sceneIndex === 'number') handleDuplicateScene(action.sceneIndex);
            else handleDuplicateScene(activeSceneIndex);
            break;
          case 'delete_scene':
            if (typeof action.sceneIndex === 'number') handleDeleteScene(action.sceneIndex);
            else handleDeleteScene(activeSceneIndex);
            break;
          case 'move_scene':
            if (typeof action.sceneIndex === 'number' && (action.direction === -1 || action.direction === 1)) {
              handleMoveScene(action.sceneIndex, action.direction);
            }
            break;
          case 'update_scene':
          case 'set_narration':
          case 'set_subtitle':
          case 'set_title': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              if (action.type === 'set_narration') {
                sc.narrationText = action.text ?? sc.narrationText;
                sc.subtitle = { ...sc.subtitle, enabled: true, text: action.text ?? sc.subtitle.text };
              } else if (action.type === 'set_subtitle') {
                sc.subtitle = { ...sc.subtitle, enabled: true, text: action.text ?? sc.subtitle.text };
              } else if (action.type === 'set_title') {
                sc.title = action.text ?? sc.title;
                const tc = (sc.textOverlays || []).find((t: any) => t.id === '__title_card__');
                if (tc) {
                  tc.enabled = true;
                  tc.text = sc.title;
                } else {
                  sc.textOverlays = [...(sc.textOverlays || []), { id: '__title_card__', ...createDefaultTitleCard(sc.title), enabled: true, text: sc.title }];
                }
              } else if (action.type === 'update_scene') {
                if (typeof action.title === 'string') {
                  sc.title = action.title;
                  const tc = (sc.textOverlays || []).find((t: any) => t.id === '__title_card__');
                  if (tc) {
                    tc.enabled = true;
                    tc.text = action.title;
                  } else {
                    sc.textOverlays = [...(sc.textOverlays || []), { id: '__title_card__', ...createDefaultTitleCard(action.title), enabled: true, text: action.title }];
                  }
                }
                if (typeof (action as any).yearLocation === 'string') sc.yearLocation = (action as any).yearLocation;
                if (typeof action.text === 'string') {
                  sc.narrationText = action.text;
                  sc.subtitle = { ...sc.subtitle, enabled: true, text: action.text.slice(0, 180) };
                }
                if (action.patch) {
                  if (typeof action.patch.title === 'string') {
                    sc.title = action.patch.title;
                    const tc = (sc.textOverlays || []).find((t: any) => t.id === '__title_card__');
                    if (tc) {
                      tc.enabled = true;
                      tc.text = action.patch.title;
                    } else {
                      sc.textOverlays = [...(sc.textOverlays || []), { id: '__title_card__', ...createDefaultTitleCard(action.patch.title), enabled: true, text: action.patch.title }];
                    }
                  }
                  if (typeof action.patch.yearLocation === 'string') sc.yearLocation = action.patch.yearLocation;
                  if (typeof action.patch.narrationText === 'string') {
                    sc.narrationText = action.patch.narrationText;
                    sc.subtitle = { ...sc.subtitle, enabled: true, text: String(action.patch.narrationText).slice(0, 180) };
                  }
                  if (typeof action.patch.durationSec === 'number') sc.durationSec = action.patch.durationSec;
                  if (action.patch.atmosphere) {
                    sc.atmosphere = normalizeAtmosphere(action.patch.atmosphere, sc.atmosphere);
                  }
                  if (typeof (action.patch as any).atmosphereIntensity === 'number') {
                    sc.atmosphereIntensity = Math.max(0.1, Math.min(2.5, (action.patch as any).atmosphereIntensity));
                  }
                  if (action.patch.transition) {
                    const nextMode = normalizeSceneTransitionMode(action.patch.transition, 'dissolve');
                    sc.transition = {
                      mode: nextMode,
                      durationSec:
                        nextMode === 'page-turn'
                          ? BOOK_PAGE_TURN_PRESET.durationSec
                          : resolveSceneTransition(sc.transition).durationSec || 0.6,
                    };
                  }
                  if (typeof action.patch.cameraMotionPreset === 'string') {
                    sc.cameraMotionPreset = action.patch.cameraMotionPreset as any;
                  }
                  if (typeof action.patch.vignetteIntensity === 'number') {
                    sc.vignetteIntensity = Math.max(0, Math.min(1, action.patch.vignetteIntensity));
                  }
                  if (action.patch.colorGrading && typeof action.patch.colorGrading === 'object') {
                    const cg = action.patch.colorGrading as Record<string, unknown>;
                    const cur = sc.colorGrading ?? { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 };
                    sc.colorGrading = {
                      brightness: typeof cg.brightness === 'number' ? Math.max(0.5, Math.min(1.5, cg.brightness)) : cur.brightness,
                      contrast: typeof cg.contrast === 'number' ? Math.max(0.5, Math.min(1.5, cg.contrast)) : cur.contrast,
                      saturation: typeof cg.saturation === 'number' ? Math.max(0, Math.min(2, cg.saturation)) : cur.saturation,
                      temperature: typeof cg.temperature === 'number' ? Math.max(-1, Math.min(1, cg.temperature)) : cur.temperature,
                      tint: typeof cg.tint === 'number' ? Math.max(-1, Math.min(1, cg.tint)) : cur.tint,
                    };
                  }
                }
                const visualDesc =
                  action.visualDescription ??
                  (typeof (action.patch as any)?.visualDescription === 'string'
                    ? String((action.patch as any).visualDescription)
                    : undefined);
                scenes[idx] = applyAssistantShotsToScene(
                  sc,
                  proj.aspectRatio,
                  action.shots,
                  visualDesc,
                  action.overlayObjects
                );
                return { ...proj, scenes };
              }
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'set_shots': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              scenes[idx] = applyAssistantShotsToScene(
                sc,
                proj.aspectRatio,
                action.shots,
                action.visualDescription ?? action.text,
                action.overlayObjects
              );
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_all_scenes': {
            const patch = action.patch ?? {};
            updateActiveProject((proj) => ({
              ...proj,
              scenes: proj.scenes.map((sc) => {
                const next = { ...sc };
                if (typeof patch.durationSec === 'number') {
                  next.durationSec = Math.max(1.5, patch.durationSec);
                }
                if (patch.atmosphere) {
                  next.atmosphere = normalizeAtmosphere(patch.atmosphere, sc.atmosphere);
                }
                if (typeof (patch as any).atmosphereIntensity === 'number') {
                  next.atmosphereIntensity = Math.max(0.1, Math.min(2.5, (patch as any).atmosphereIntensity));
                }
                if (patch.transition) {
                  const nextMode = normalizeSceneTransitionMode(patch.transition, 'dissolve');
                  next.transition = {
                    mode: nextMode,
                    durationSec:
                      nextMode === 'page-turn'
                        ? BOOK_PAGE_TURN_PRESET.durationSec
                        : resolveSceneTransition(sc.transition).durationSec || 0.6,
                  };
                }
                if (typeof patch.cameraMotionPreset === 'string') {
                  next.cameraMotionPreset = patch.cameraMotionPreset as any;
                }
                if (typeof patch.vignetteIntensity === 'number') {
                  next.vignetteIntensity = Math.max(0, Math.min(1, patch.vignetteIntensity));
                }
                if (patch.colorGrading && typeof patch.colorGrading === 'object') {
                  const cg = patch.colorGrading as Record<string, unknown>;
                  const cur = sc.colorGrading ?? { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 };
                  next.colorGrading = {
                    brightness: typeof cg.brightness === 'number' ? Math.max(0.5, Math.min(1.5, cg.brightness)) : cur.brightness,
                    contrast: typeof cg.contrast === 'number' ? Math.max(0.5, Math.min(1.5, cg.contrast)) : cur.contrast,
                    saturation: typeof cg.saturation === 'number' ? Math.max(0, Math.min(2, cg.saturation)) : cur.saturation,
                    temperature: typeof cg.temperature === 'number' ? Math.max(-1, Math.min(1, cg.temperature)) : cur.temperature,
                    tint: typeof cg.tint === 'number' ? Math.max(-1, Math.min(1, cg.tint)) : cur.tint,
                  };
                }
                return next;
              }),
            }));
            break;
          }
          case 'set_camera': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const next = { ...sc };
              if (action.camera && typeof action.camera === 'object') {
                const cur = next.camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
                next.camera = {
                  panX: typeof action.camera.panX === 'number' ? action.camera.panX : cur.panX,
                  panY: typeof action.camera.panY === 'number' ? action.camera.panY : cur.panY,
                  zoom: typeof action.camera.zoom === 'number' ? action.camera.zoom : cur.zoom,
                  tilt: typeof action.camera.tilt === 'number' ? action.camera.tilt : cur.tilt,
                };
              }
              if (Array.isArray(action.cameraKeyframes) && action.cameraKeyframes.length > 0) {
                next.cameraKeyframes = action.cameraKeyframes
                  .map((k, ki) => ({
                    id: `cam-kf-ai-${Date.now()}-${ki}`,
                    time: Math.max(0, typeof k.time === 'number' ? k.time : ki * 2),
                    panX: typeof k.panX === 'number' ? k.panX : 0,
                    panY: typeof k.panY === 'number' ? k.panY : 0,
                    zoom: typeof k.zoom === 'number' ? k.zoom : 1,
                    tilt: typeof k.tilt === 'number' ? k.tilt : 0,
                    easing: (k.easing as KeyframeEasing) || 'easeInOut',
                  }))
                  .sort((a, b) => a.time - b.time);
              }
              if (typeof action.cameraMotionPreset === 'string') {
                next.cameraMotionPreset = action.cameraMotionPreset as any;
              }
              scenes[idx] = next;
              return { ...proj, scenes };
            });
            break;
          }
          case 'add_layer': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            let imageSrc = (action as any).imageSrc as string | undefined;
            const keywords =
              typeof action.searchKeywords === 'string' && action.searchKeywords.trim()
                ? action.searchKeywords.trim()
                : typeof action.searchQuery === 'string' && action.searchQuery.trim()
                  ? action.searchQuery.trim()
                  : undefined;
            const query =
              (action as any).topic || (action as any).text || action.title || keywords || '';
            const projNow = activeProjectRef.current;
            const targetSc = projNow?.scenes[idx];
            if (!imageSrc && (query || keywords) && projNow && targetSc) {
              const strictMode =
                action.visualMode === 'ai'
                  ? 'ai'
                  : action.visualMode === 'free-stock'
                    ? 'free-stock'
                    : undefined;
              const preferRealPhoto =
                strictMode === 'ai'
                  ? false
                  : strictMode === 'free-stock'
                    ? true
                    : prefersRealPhotoForVisual({ projectStyle: projNow.comicStylePrompt });
              setBusyMessage(
                preferRealPhoto
                  ? `Mencari foto nyata untuk objek adegan ${idx + 1}...`
                  : `Membuat visual AI untuk objek adegan ${idx + 1}...`
              );
              try {
                const { imageUrl } = await resolveVisualWithCascade({
                  projectId: projNow.id,
                  sceneId: targetSc.id,
                  narrationText: targetSc.narrationText,
                  prompt: String(query || targetSc.title),
                  keywords,
                  stylePrompt: projNow.comicStylePrompt,
                  aspectRatio: projNow.aspectRatio,
                  provider: projNow.aiImageProvider,
                  freeImageProvider: projNow.freeImageProvider,
                  preferRealPhoto,
                  strictMode,
                  fallbackTitle: targetSc.title,
                  storyContext: buildVisualStoryContext({
                    project: projNow,
                    scene: targetSc,
                    sceneIndex: idx,
                    layer: {
                      name: action.title || undefined,
                      layerRole:
                        (action as any).layerRole === 'background' ? 'background' : 'object',
                    },
                    shotNarration: String(query || ''),
                  }),
                });
                imageSrc = imageUrl || undefined;
              } finally {
                setBusyMessage(null);
              }
            }
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const safeRatio: '9:16' | '16:9' = proj.aspectRatio === '16:9' ? '16:9' : '9:16';
              const sceneDur = Math.max(0.5, sc.durationSec || 7);
              const layerId = `layer-ai-${Date.now()}`;
              const layerRole =
                (action as any).layerRole === 'background' || (action as any).layerRole === 'object'
                  ? (action as any).layerRole
                  : 'object';
              const motionPreset =
                typeof (action as any).motionPreset === 'string' &&
                (action as any).motionPreset.trim() &&
                (action as any).motionPreset !== 'none'
                  ? (action as any).motionPreset
                  : layerRole === 'object'
                    ? 'float'
                    : 'none';
              const fitMode =
                (action as any).fitMode === 'cover' || (action as any).fitMode === 'contain'
                  ? (action as any).fitMode
                  : layerRole === 'background'
                    ? 'cover'
                    : 'contain';
              const newLayer = createDefaultLayer(
                layerId,
                action.title || 'Layer AI',
                imageSrc || '',
                fitMode,
                motionPreset,
                layerRole
              );
              if (query) newLayer.visualDescription = String(query);
              if (keywords) newLayer.searchKeywords = keywords;
              const cueTarget = resolveCueTargetForAction(sc, action);
              const shotTarget = resolveShotTargetForAction(sc, action);
              if (typeof (action as any).visible === 'boolean') newLayer.visible = (action as any).visible;
              if (typeof (action as any).blendMode === 'string') newLayer.blendMode = (action as any).blendMode as any;
              if (cueTarget && shotTarget) {
                newLayer.cueId = cueTarget.cueId;
                newLayer.shotId = shotTarget.shotId;
                newLayer.visibleFromSec =
                  typeof action.visibleFromSec === 'number'
                    ? Math.max(0, action.visibleFromSec)
                    : Math.max(shotTarget.startSec, cueTarget.startSec);
                newLayer.visibleToSec =
                  action.visibleToSec !== undefined
                    ? action.visibleToSec
                    : Math.max(cueTarget.endSec, shotTarget.endSec);
              } else if (cueTarget) {
                newLayer.cueId = cueTarget.cueId;
                newLayer.visibleFromSec =
                  typeof action.visibleFromSec === 'number'
                    ? Math.max(0, action.visibleFromSec)
                    : cueTarget.startSec;
                newLayer.visibleToSec =
                  action.visibleToSec !== undefined ? action.visibleToSec : cueTarget.endSec;
              } else if (shotTarget) {
                newLayer.shotId = shotTarget.shotId;
                newLayer.visibleFromSec =
                  typeof action.visibleFromSec === 'number'
                    ? Math.max(0, action.visibleFromSec)
                    : shotTarget.startSec;
                newLayer.visibleToSec =
                  action.visibleToSec !== undefined ? action.visibleToSec : shotTarget.endSec;
              } else {
                if (typeof action.visibleFromSec === 'number') {
                  newLayer.visibleFromSec = Math.max(0, action.visibleFromSec);
                }
                if (action.visibleToSec !== undefined) newLayer.visibleToSec = action.visibleToSec;
              }
              if (action.transitionIn?.mode) {
                newLayer.transitionIn = {
                  mode: action.transitionIn.mode as any,
                  durationSec: typeof action.transitionIn.durationSec === 'number' ? action.transitionIn.durationSec : 0.35,
                };
              } else if (layerRole === 'object') {
                newLayer.transitionIn = { mode: 'zoom-in', durationSec: 0.35 };
              }
              if (action.transitionOut?.mode) {
                newLayer.transitionOut = {
                  mode: action.transitionOut.mode as any,
                  durationSec: typeof action.transitionOut.durationSec === 'number' ? action.transitionOut.durationSec : 0.35,
                };
              } else if (layerRole === 'object') {
                newLayer.transitionOut = { mode: 'fade', durationSec: 0.26 };
              }
              const rawX =
                typeof (action as any).x === 'number'
                  ? (action as any).x
                  : typeof (action as any).xPct === 'number'
                    ? (action as any).xPct
                    : 50;
              const rawY =
                typeof (action as any).y === 'number'
                  ? (action as any).y
                  : typeof (action as any).yPct === 'number'
                    ? (action as any).yPct
                    : layerRole === 'object'
                      ? 42
                      : 50;
              const geom = sanitizeLayerGeometry({
                x: rawX,
                y: rawY,
                scale: typeof (action as any).scale === 'number' ? (action as any).scale : undefined,
                layerRole,
                fitMode,
                aspectRatio: safeRatio,
              });
              const rot = typeof (action as any).rotation === 'number' ? (action as any).rotation : 0;
              const op = typeof (action as any).opacity === 'number' ? (action as any).opacity : 1;
              const fromSec = Math.max(0, newLayer.visibleFromSec ?? 0);
              const toSec = newLayer.visibleToSec ?? null;
              const kfs = normalizeAnchoredKeyframes({
                rawKfs: (action as any).keyframes,
                idPrefix: layerId,
                fallback: { x: geom.x, y: geom.y, scale: geom.scale, rotation: rot, opacity: op },
                windowFromSec: fromSec,
                windowToSec: toSec,
                sceneDurationSec: sceneDur,
                clampMode: layerRole === 'object' ? 'object' : 'background',
                aspectRatio: safeRatio,
              });
              newLayer.keyframes =
                kfs.length >= 2
                  ? kfs
                  : kfs.length === 1 && layerRole === 'background'
                    ? kfs
                    : buildAnchoredEntranceKeyframes({
                        idPrefix: layerId,
                        x: kfs[0]?.x ?? geom.x,
                        y: kfs[0]?.y ?? geom.y,
                        scale: kfs[0]?.scale ?? geom.scale,
                        rotation: kfs[0]?.rotation ?? rot,
                        fromSec,
                        toSec,
                        sceneDurationSec: sceneDur,
                        style: layerRole === 'object' ? 'pop' : 'fade-scale',
                      });
              const rawActionAny = action as any;
              if (typeof rawActionAny.borderColor === 'string') newLayer.borderColor = rawActionAny.borderColor;
              if (rawActionAny.borderStyle) {
                newLayer.borderStyle = normalizeObjectBorderStyle(rawActionAny.borderStyle, 'solid');
              }
              if (typeof rawActionAny.borderWidth === 'number') {
                newLayer.borderWidth = Math.max(0, Math.min(48, rawActionAny.borderWidth));
              }
              if (typeof rawActionAny.borderEnabled === 'boolean') {
                newLayer.borderEnabled = rawActionAny.borderEnabled;
                if (rawActionAny.borderEnabled && !(newLayer.borderWidth && newLayer.borderWidth > 0)) {
                  newLayer.borderWidth = 4;
                }
              } else if (typeof rawActionAny.borderWidth === 'number') {
                newLayer.borderEnabled = rawActionAny.borderWidth > 0;
              }
              if (typeof rawActionAny.borderOpacity === 'number') {
                newLayer.borderOpacity = Math.max(0, Math.min(1, rawActionAny.borderOpacity));
              } else if (newLayer.borderEnabled && newLayer.borderOpacity == null) {
                newLayer.borderOpacity = 0.9;
              }
              if (typeof rawActionAny.borderRadius === 'number') {
                newLayer.borderRadius = Math.max(0, Math.min(240, rawActionAny.borderRadius));
              }
              if (typeof rawActionAny.padding === 'number') {
                newLayer.padding = Math.max(0, Math.min(160, rawActionAny.padding));
              }
              if (typeof rawActionAny.paddingBgColor === 'string') {
                newLayer.paddingBgColor = rawActionAny.paddingBgColor;
              }
              if (typeof rawActionAny.paddingBgOpacity === 'number') {
                newLayer.paddingBgOpacity = Math.max(0, Math.min(1, rawActionAny.paddingBgOpacity));
              }
              sc.layers = [...sc.layers, newLayer];
              const fbSpec = layerRole === 'object' ? extractFrameBorderSpec(action) : null;
              const hints: PairingHint[] = [];
              if (fbSpec && !newLayer.borderEnabled && typeof newLayer.padding !== 'number') {
                const borderShape = buildSyncedBorderShapeForLayer({
                  layer: newLayer,
                  aspectRatio: safeRatio,
                  sceneDurationSec: sceneDur,
                  spec: fbSpec,
                  shapeId: `shape-frame-${layerId}`,
                });
                sc.shapes = [...(sc.shapes || []), borderShape];
                hints.push({ shapeId: borderShape.id, targetLayerId: newLayer.id });
              }
              scenes[idx] = resolveSceneLayoutCollisions(sc, safeRatio, hints);
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_layer': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const safeRatio: '9:16' | '16:9' = proj.aspectRatio === '16:9' ? '16:9' : '9:16';
              const sceneDur = Math.max(0.5, sc.durationSec || 7);
              const li =
                typeof action.layerIndex === 'number'
                  ? action.layerIndex
                  : sc.layers.findIndex((l) => l.id === action.layerId);
              if (li < 0 || li >= sc.layers.length) return proj;
              const layer = { ...sc.layers[li] };
              const p = (action.layerPatch || {}) as Record<string, any>;
              if (typeof p.name === 'string') layer.name = p.name;
              if (typeof p.visible === 'boolean') layer.visible = p.visible;
              if (p.fitMode === 'cover' || p.fitMode === 'contain') layer.fitMode = p.fitMode as any;
              if (typeof p.blendMode === 'string') layer.blendMode = p.blendMode as any;
              if (p.layerRole === 'background' || p.layerRole === 'object') layer.layerRole = p.layerRole;
              if (typeof p.motionPreset === 'string') layer.motionPreset = p.motionPreset as any;
              if (typeof p.motionIntensity === 'number') layer.motionIntensity = p.motionIntensity;
              if (typeof p.borderColor === 'string') layer.borderColor = p.borderColor;
              if (p.borderStyle) {
                layer.borderStyle = normalizeObjectBorderStyle(p.borderStyle, 'solid');
              }
              if (typeof p.borderWidth === 'number') {
                layer.borderWidth = Math.max(0, Math.min(48, p.borderWidth));
                if (typeof p.borderEnabled !== 'boolean') layer.borderEnabled = p.borderWidth > 0;
              }
              if (typeof p.borderEnabled === 'boolean') {
                layer.borderEnabled = p.borderEnabled;
                if (p.borderEnabled && !(layer.borderWidth && layer.borderWidth > 0)) {
                  layer.borderWidth = 4;
                }
              }
              if (typeof p.borderOpacity === 'number') {
                layer.borderOpacity = Math.max(0, Math.min(1, p.borderOpacity));
              }
              if (typeof p.borderRadius === 'number') {
                layer.borderRadius = Math.max(0, Math.min(240, p.borderRadius));
              }
              if (typeof p.padding === 'number') {
                layer.padding = Math.max(0, Math.min(160, p.padding));
              }
              if (typeof p.paddingBgColor === 'string') {
                layer.paddingBgColor = p.paddingBgColor;
              }
              if (typeof p.paddingBgOpacity === 'number') {
                layer.paddingBgOpacity = Math.max(0, Math.min(1, p.paddingBgOpacity));
              }
              if (typeof p.visibleFromSec === 'number') layer.visibleFromSec = Math.max(0, p.visibleFromSec);
              if (p.visibleToSec !== undefined) layer.visibleToSec = p.visibleToSec;
              if (p.transitionIn && typeof p.transitionIn === 'object' && p.transitionIn.mode) {
                layer.transitionIn = {
                  mode: p.transitionIn.mode,
                  durationSec: typeof p.transitionIn.durationSec === 'number' ? p.transitionIn.durationSec : 0.35,
                };
              }
              if (p.transitionOut && typeof p.transitionOut === 'object' && p.transitionOut.mode) {
                layer.transitionOut = {
                  mode: p.transitionOut.mode,
                  durationSec: typeof p.transitionOut.durationSec === 'number' ? p.transitionOut.durationSec : 0.35,
                };
              }
              const role = layer.layerRole ?? (layer.fitMode === 'cover' ? 'background' : 'object');
              const rawKeyframes = Array.isArray(p.keyframes)
                ? p.keyframes
                : Array.isArray(action.keyframes)
                  ? action.keyframes
                  : null;
              if (rawKeyframes && rawKeyframes.length > 0) {
                const baseKf = layer.keyframes?.[0] ?? {
                  x: 50,
                  y: 50,
                  scale: role === 'object' ? 0.56 : 1,
                  rotation: 0,
                  opacity: 1,
                };
                layer.keyframes = normalizeAnchoredKeyframes({
                  rawKfs: rawKeyframes,
                  idPrefix: layer.id,
                  fallback: {
                    x: baseKf.x,
                    y: baseKf.y,
                    scale: baseKf.scale,
                    rotation: baseKf.rotation,
                    opacity: baseKf.opacity,
                  },
                  windowFromSec: Math.max(0, layer.visibleFromSec ?? 0),
                  windowToSec: layer.visibleToSec ?? null,
                  sceneDurationSec: sceneDur,
                  clampMode: role === 'object' ? 'object' : 'background',
                  aspectRatio: safeRatio,
                });
              } else {
                const geom = sanitizeLayerGeometry({
                  x: typeof p.x === 'number' ? p.x : layer.keyframes?.[0]?.x,
                  y: typeof p.y === 'number' ? p.y : layer.keyframes?.[0]?.y,
                  scale: typeof p.scale === 'number' ? p.scale : layer.keyframes?.[0]?.scale,
                  layerRole: role,
                  fitMode: layer.fitMode ?? (role === 'background' ? 'cover' : 'contain'),
                  aspectRatio: safeRatio,
                });
                const kfPatch: Partial<import('./shared/comicTypes').LayerKeyframe> = {};
                if (typeof p.x === 'number') kfPatch.x = geom.x;
                if (typeof p.y === 'number') kfPatch.y = geom.y;
                if (typeof p.scale === 'number') kfPatch.scale = geom.scale;
                if (typeof p.scaleX === 'number') kfPatch.scaleX = Math.max(0, Math.min(10, p.scaleX));
                if (typeof p.scaleY === 'number') kfPatch.scaleY = Math.max(0, Math.min(10, p.scaleY));
                if (typeof p.opacity === 'number') kfPatch.opacity = p.opacity;
                if (typeof p.rotation === 'number') kfPatch.rotation = p.rotation;
                if (Object.keys(kfPatch).length > 0) {
                  const t = Math.max(0, layer.visibleFromSec ?? 0);
                  const existing = [...(layer.keyframes || [])].sort((a, b) => a.time - b.time);
                  const idxK = existing.findIndex((k) => Math.abs(k.time - t) < 0.05);
                  if (idxK >= 0) {
                    existing[idxK] = { ...existing[idxK], ...kfPatch };
                  } else {
                    const base = existing[0] || { id: `kf-${Date.now()}`, time: t, x: 50, y: 50, scale: geom.scale, rotation: 0, opacity: 1, easing: 'easeInOut' as const };
                    existing.push({ ...base, id: `kf-ai-${Date.now()}`, time: t, ...kfPatch });
                  }
                  layer.keyframes = existing.sort((a, b) => a.time - b.time);
                }
              }
              sc.layers[li] = layer;
              scenes[idx] = resolveSceneLayoutCollisions(sc, safeRatio);
              return { ...proj, scenes };
            });
            break;
          }
          case 'delete_layer': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const li =
                typeof action.layerIndex === 'number'
                  ? action.layerIndex
                  : sc.layers.findIndex((l) => l.id === action.layerId);
              if (li < 0 || li >= sc.layers.length) return proj;
              sc.layers = sc.layers.filter((_, i) => i !== li);
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'move_layer': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            const dir = action.direction === -1 ? -1 : 1;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const li =
                typeof action.layerIndex === 'number'
                  ? action.layerIndex
                  : sc.layers.findIndex((l) => l.id === action.layerId);
              const ni = li + dir;
              if (li < 0 || ni < 0 || ni >= sc.layers.length) return proj;
              const arr = [...sc.layers];
              const [moved] = arr.splice(li, 1);
              arr.splice(ni, 0, moved);
              sc.layers = arr;
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'set_subtitle_position': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const posPatch = {
                ...(typeof action.xPct === 'number' ? { xPct: action.xPct } : {}),
                ...(typeof action.yPct === 'number' ? { yPct: action.yPct } : {}),
                ...(typeof action.widthPct === 'number' ? { widthPct: action.widthPct } : {}),
                ...(typeof action.heightPct === 'number' ? { heightPct: action.heightPct } : {}),
                ...(typeof action.fontSize === 'number' ? { fontSize: action.fontSize } : {}),
              };
              const scenes = syncSubtitleStyleAcrossScenes([...proj.scenes], posPatch);
              if (!scenes[idx]) return proj;
              return { ...proj, scenes };
            });
            break;
          }
          case 'set_title_position': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              let tc: any = (sc.textOverlays || []).find((t: any) => t.id === '__title_card__');
              if (!tc) {
                tc = { id: '__title_card__', ...createDefaultTitleCard(sc.title) } as any;
                sc.textOverlays = [...(sc.textOverlays || []), tc];
              }
              tc.enabled = true;
              if (typeof action.xPct === 'number') tc.xPct = action.xPct;
              if (typeof action.yPct === 'number') tc.yPct = action.yPct;
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'generate_tts': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            setActiveSceneIndex(Math.max(0, Math.min(idx, (activeProject?.scenes.length ?? 1) - 1)));
            await handleGenerateSceneTts();
            break;
          }
          case 'generate_image': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            const projNow = activeProjectRef.current;
            const targetScene = projNow?.scenes[idx];
            if (!targetScene || !projNow) break;
            const keywords =
              typeof action.searchKeywords === 'string' && action.searchKeywords.trim()
                ? action.searchKeywords.trim()
                : typeof action.searchQuery === 'string' && action.searchQuery.trim()
                  ? action.searchQuery.trim()
                  : undefined;
            setBusyMessage(`Membuat visual AI adegan ${idx + 1}...`);
            try {
              const isMainBgAssist = !targetScene.layers.some(
                (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
              );
              const { imageUrl } = await resolveVisualWithCascade({
                projectId: projNow.id,
                sceneId: targetScene.id,
                narrationText: targetScene.narrationText,
                prompt: action.text || targetScene.narrationText || targetScene.title,
                keywords,
                stylePrompt: projNow.comicStylePrompt,
                aspectRatio: projNow.aspectRatio,
                provider: projNow.aiImageProvider,
                freeImageProvider: projNow.freeImageProvider,
                preferRealPhoto: false,
                strictMode: 'ai',
                fallbackTitle: targetScene.title,
                storyContext: buildVisualStoryContext({
                  project: projNow,
                  scene: targetScene,
                  sceneIndex: idx,
                  layer: { layerRole: isMainBgAssist ? 'background' : 'object' },
                  shotNarration: action.text || undefined,
                }),
              });
              if (!imageUrl) {
                actionErrors.push(`Adegan ${idx + 1}: gagal membuat visual atau foto cadangan.`);
                break;
              }
              const layerId = `ai-layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              updateActiveProject((proj) => {
                const scenes = [...proj.scenes];
                const sc = scenes[idx];
                if (!sc) return proj;
                const isMainBackground = !sc.layers.some(
                  (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
                );
                const newLayer = createDefaultLayer(
                  layerId,
                  `Visual AI (${sc.title})`,
                  imageUrl,
                  isMainBackground ? 'cover' : 'contain',
                  isMainBackground ? pickDefaultShotMotionPreset(idx) : 'none',
                  isMainBackground ? 'background' : 'object'
                );
                sc.layers = isMainBackground ? [newLayer, ...sc.layers] : [...sc.layers, newLayer];
                scenes[idx] = isMainBackground
                  ? sc
                  : resolveSceneLayoutCollisions(sc, proj.aspectRatio);
                return { ...proj, scenes };
              });
              setSelectedLayerId(layerId);
              setActiveSceneIndex(idx);
            } finally {
              setBusyMessage(null);
            }
            await new Promise((resolve) => setTimeout(resolve, 600));
            break;
          }
          case 'search_free_image': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            const projNow = activeProjectRef.current;
            const sc = projNow?.scenes[idx];
            if (!projNow || !sc) break;
            const keywords =
              typeof action.searchKeywords === 'string' && action.searchKeywords.trim()
                ? action.searchKeywords.trim()
                : typeof action.searchQuery === 'string' && action.searchQuery.trim()
                  ? action.searchQuery.trim()
                  : undefined;
            setBusyMessage(`Mencari foto nyata untuk adegan ${idx + 1}...`);
            try {
              const { imageUrl } = await resolveVisualWithCascade({
                projectId: projNow.id,
                sceneId: sc.id,
                narrationText: sc.narrationText,
                prompt: action.text || sc.title || '',
                keywords,
                stylePrompt: projNow.comicStylePrompt,
                aspectRatio: projNow.aspectRatio,
                provider: projNow.aiImageProvider,
                freeImageProvider: projNow.freeImageProvider,
                preferRealPhoto: true,
                strictMode: 'free-stock',
                fallbackTitle: sc.title,
              });
              if (!imageUrl) throw new Error('Tidak ditemukan foto atau gambar cadangan.');
              updateActiveProject((proj) => {
                const scenes = [...proj.scenes];
                const s = scenes[idx];
                if (!s) return proj;
                const layerId = `freeimg-${Date.now()}`;
                const isBg = !s.layers.some(
                  (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
                );
                const newLayer = createDefaultLayer(
                  layerId,
                  `Foto nyata (${s.title})`,
                  imageUrl,
                  isBg ? 'cover' : 'contain',
                  isBg ? pickDefaultShotMotionPreset(idx) : 'none',
                  isBg ? 'background' : 'object'
                );
                s.layers = isBg ? [newLayer, ...s.layers] : [...s.layers, newLayer];
                scenes[idx] = isBg
                  ? s
                  : resolveSceneLayoutCollisions(s, proj.aspectRatio);
                return { ...proj, scenes };
              });
            } catch (err) {
              setErrorMessage(err instanceof Error ? err.message : 'Gagal mencari foto nyata.');
              actionErrors.push(`Adegan ${idx + 1}: ${err instanceof Error ? err.message : 'gagal cari foto'}`);
            } finally {
              setBusyMessage(null);
            }
            break;
          }
          case 'update_subtitle': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              let scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const p = { ...((action.patch || {}) as Record<string, any>) };
              if (p.borderStyle) {
                p.borderStyle = normalizeObjectBorderStyle(p.borderStyle, 'solid');
              }
              if (typeof p.borderEnabled === 'boolean' && p.borderEnabled && typeof p.borderWidth !== 'number' && !(sc.subtitle?.borderWidth && sc.subtitle.borderWidth > 0)) {
                p.borderWidth = 4;
              }
              if (typeof p.borderEnabled === 'boolean' && p.borderEnabled && typeof p.borderOpacity !== 'number' && !(sc.subtitle?.borderOpacity && sc.subtitle.borderOpacity > 0)) {
                p.borderOpacity = 0.85;
              }
              sc.subtitle = { ...sc.subtitle, ...p } as any;
              scenes[idx] = sc;
              const sharedPatch = extractSubtitleStyleProps(p as any);
              if (Object.keys(sharedPatch).length > 0) {
                scenes = syncSubtitleStyleAcrossScenes(scenes, sharedPatch);
              }
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_title_card': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              let tc: any = (sc.textOverlays || []).find((t: any) => t.id === '__title_card__');
              if (!tc) {
                tc = { id: '__title_card__', ...createDefaultTitleCard(sc.title) } as any;
                sc.textOverlays = [...(sc.textOverlays || []), tc];
              }
              Object.assign(tc, action.patch || {}, { enabled: true });
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_project': {
            const p = (action.patch || {}) as Record<string, unknown>;
            updateActiveProject((proj) => ({
              ...proj,
              ...(typeof p.title === 'string' ? { title: p.title } : {}),
              ...(p.aspectRatio === '9:16' || p.aspectRatio === '16:9' ? { aspectRatio: p.aspectRatio } : {}),
              ...(typeof p.globalSubtitleEnabled === 'boolean' ? { globalSubtitleEnabled: p.globalSubtitleEnabled } : {}),
              ...(p.audioSettings && typeof p.audioSettings === 'object' ? { audioSettings: { ...proj.audioSettings, ...(p.audioSettings as any) } } : {}),
            }));
            break;
          }
          case 'add_text': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const safeRatio: '9:16' | '16:9' = proj.aspectRatio === '16:9' ? '16:9' : '9:16';
              const sceneDur = Math.max(0.5, sc.durationSec || 7);
              const cueTarget = resolveCueTargetForAction(sc, action);
              const shotTarget = resolveShotTargetForAction(sc, action);
              const textStr = action.text || action.title || 'Teks Baru';
              const ov = createDefaultTextOverlay(
                textStr,
                action.kicker ?? action.title ?? ''
              );
              if (typeof action.label === 'string' && action.label.trim()) ov.name = action.label.trim();
              const geom = sanitizeTextOverlayGeometry({
                xPct: action.xPct,
                yPct: action.yPct,
                widthPct: action.widthPct,
                fontSize: action.fontSize,
                aspectRatio: safeRatio,
                text: textStr,
              });
              ov.xPct = geom.xPct;
              ov.yPct = geom.yPct;
              ov.widthPct = geom.widthPct;
              ov.fontSize = geom.fontSize;
              if (action.fontFamily === 'serif' || action.fontFamily === 'sans' || action.fontFamily === 'mono') {
                ov.fontFamily = action.fontFamily;
              }
              if (action.textAlign === 'left' || action.textAlign === 'center' || action.textAlign === 'right') {
                ov.textAlign = action.textAlign;
              }
              if (typeof action.bold === 'boolean') ov.bold = action.bold;
              if (typeof action.italic === 'boolean') ov.italic = action.italic;
              if (typeof action.textColor === 'string') ov.textColor = action.textColor;
              if (typeof action.accentColor === 'string') ov.accentColor = action.accentColor;
              if (typeof action.bgColor === 'string') ov.bgColor = action.bgColor;
              if (typeof action.bgOpacity === 'number') ov.bgOpacity = Math.max(0, Math.min(1, action.bgOpacity));
              if (typeof action.borderColor === 'string') ov.borderColor = action.borderColor;
              if ((action as any).borderStyle) {
                ov.borderStyle = normalizeObjectBorderStyle((action as any).borderStyle, 'solid');
              }
              if (typeof action.borderWidth === 'number') {
                ov.borderWidth = Math.max(0, Math.min(48, action.borderWidth));
                ov.borderEnabled = action.borderWidth > 0;
                ov.borderOpacity = action.borderWidth > 0 ? 0.65 : 0;
              }
              if (typeof (action as any).borderEnabled === 'boolean') {
                ov.borderEnabled = (action as any).borderEnabled;
                if ((action as any).borderEnabled && !(ov.borderWidth && ov.borderWidth > 0)) {
                  ov.borderWidth = 3;
                }
              }
              if (typeof (action as any).borderOpacity === 'number') {
                ov.borderOpacity = Math.max(0, Math.min(1, (action as any).borderOpacity));
              }
              if (typeof action.borderRadius === 'number') ov.borderRadius = action.borderRadius;
              if (typeof (action as any).padding === 'number') {
                ov.padding = Math.max(0, Math.min(160, (action as any).padding));
              }
              if (typeof (action as any).minHeightPct === 'number' && (action as any).minHeightPct > 0) {
                ov.minHeightPct = Math.max(1, Math.min(90, (action as any).minHeightPct));
              }
              if (action.transitionIn?.mode) {
                ov.transitionIn = {
                  mode: action.transitionIn.mode as any,
                  durationSec: typeof action.transitionIn.durationSec === 'number' ? action.transitionIn.durationSec : 0.3,
                };
              }
              if (action.transitionOut?.mode) {
                ov.transitionOut = {
                  mode: action.transitionOut.mode as any,
                  durationSec: typeof action.transitionOut.durationSec === 'number' ? action.transitionOut.durationSec : 0.25,
                };
              }
              if (cueTarget) {
                ov.cueId = cueTarget.cueId;
                ov.visibleFromSec =
                  typeof action.visibleFromSec === 'number'
                    ? action.visibleFromSec
                    : cueTarget.startSec;
                ov.visibleToSec =
                  action.visibleToSec !== undefined ? action.visibleToSec : cueTarget.endSec;
              } else if (shotTarget) {
                ov.shotId = shotTarget.shotId;
                ov.visibleFromSec =
                  typeof action.visibleFromSec === 'number'
                    ? action.visibleFromSec
                    : shotTarget.startSec;
                ov.visibleToSec =
                  action.visibleToSec !== undefined ? action.visibleToSec : shotTarget.endSec;
              } else {
                if (typeof action.visibleFromSec === 'number') ov.visibleFromSec = action.visibleFromSec;
                if (action.visibleToSec !== undefined) ov.visibleToSec = action.visibleToSec;
              }
              const fromSec = Math.max(0, ov.visibleFromSec ?? 0);
              const toSec = ov.visibleToSec ?? null;
              const initScale = typeof action.scale === 'number' ? Math.max(0.2, Math.min(2.2, action.scale)) : 1;
              const initRot = typeof action.rotation === 'number' ? action.rotation : 0;
              const initOp = typeof action.opacity === 'number' ? Math.max(0, Math.min(1, action.opacity)) : 1;
              const kfs = normalizeAnchoredKeyframes({
                rawKfs: action.keyframes,
                idPrefix: ov.id,
                fallback: { x: ov.xPct, y: ov.yPct, scale: initScale, rotation: initRot, opacity: initOp },
                windowFromSec: fromSec,
                windowToSec: toSec,
                sceneDurationSec: sceneDur,
                clampMode: 'text',
                aspectRatio: safeRatio,
              });
              ov.keyframes =
                kfs.length >= 2
                  ? kfs
                  : buildAnchoredEntranceKeyframes({
                      idPrefix: ov.id,
                      x: kfs[0]?.x ?? ov.xPct,
                      y: kfs[0]?.y ?? ov.yPct,
                      scale: kfs[0]?.scale ?? initScale,
                      rotation: kfs[0]?.rotation ?? initRot,
                      fromSec,
                      toSec,
                      sceneDurationSec: sceneDur,
                      style: 'slide-up',
                    });
              sc.textOverlays = [...(sc.textOverlays || []), ov];
              scenes[idx] = resolveSceneLayoutCollisions(sc, safeRatio);
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_text': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const safeRatio: '9:16' | '16:9' = proj.aspectRatio === '16:9' ? '16:9' : '9:16';
              const sceneDur = Math.max(0.5, sc.durationSec || 7);
              const p = { ...(action.patch || {}) } as any;
              sc.textOverlays = (sc.textOverlays || []).map((t) => {
                if (action.textId && t.id !== action.textId) return t;
                const next = { ...t, ...p };
                if (
                  typeof p.xPct === 'number' ||
                  typeof p.yPct === 'number' ||
                  typeof p.widthPct === 'number' ||
                  typeof p.fontSize === 'number'
                ) {
                  const geom = sanitizeTextOverlayGeometry({
                    xPct: next.xPct,
                    yPct: next.yPct,
                    widthPct: next.widthPct,
                    fontSize: next.fontSize,
                    aspectRatio: safeRatio,
                    text: next.text,
                  });
                  next.xPct = geom.xPct;
                  next.yPct = geom.yPct;
                  next.widthPct = geom.widthPct;
                  next.fontSize = geom.fontSize;
                }
                if (p.borderStyle) {
                  next.borderStyle = normalizeObjectBorderStyle(p.borderStyle, 'solid');
                }
                if (typeof p.borderWidth === 'number') {
                  next.borderWidth = Math.max(0, Math.min(48, p.borderWidth));
                  if (typeof p.borderEnabled !== 'boolean') next.borderEnabled = p.borderWidth > 0;
                  if (typeof p.borderOpacity !== 'number') next.borderOpacity = p.borderWidth > 0 ? 0.65 : 0;
                }
                if (typeof p.borderEnabled === 'boolean') {
                  next.borderEnabled = p.borderEnabled;
                  if (p.borderEnabled && !(next.borderWidth && next.borderWidth > 0)) {
                    next.borderWidth = 3;
                  }
                }
                if (typeof p.borderOpacity === 'number') {
                  next.borderOpacity = Math.max(0, Math.min(1, p.borderOpacity));
                }
                if (typeof p.padding === 'number') {
                  next.padding = Math.max(0, Math.min(160, p.padding));
                }
                if (typeof p.minHeightPct === 'number') {
                  next.minHeightPct = Math.max(0, Math.min(90, p.minHeightPct));
                }
                const rawKfs = Array.isArray(p.keyframes) ? p.keyframes : Array.isArray(action.keyframes) ? action.keyframes : null;
                if (rawKfs && rawKfs.length > 0) {
                  next.keyframes = normalizeAnchoredKeyframes({
                    rawKfs,
                    idPrefix: t.id,
                    fallback: {
                      x: next.xPct ?? 50,
                      y: next.yPct ?? 20,
                      scale: 1,
                      rotation: 0,
                      opacity: 1,
                    },
                    windowFromSec: Math.max(0, next.visibleFromSec ?? 0),
                    windowToSec: next.visibleToSec ?? null,
                    sceneDurationSec: sceneDur,
                    clampMode: 'text',
                    aspectRatio: safeRatio,
                  });
                }
                return next;
              });
              scenes[idx] = resolveSceneLayoutCollisions(sc, safeRatio);
              return { ...proj, scenes };
            });
            break;
          }
          case 'delete_text': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            if (!action.textId) break;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              sc.textOverlays = (sc.textOverlays || []).filter((t) => t.id !== action.textId);
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'add_shape': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            const rawPurpose = typeof action.purpose === 'string' ? action.purpose.trim() : '';
            const validPurposes = new Set<SceneShapePurpose>([
              'photo_frame',
              'text_backdrop',
              'timeline_divider',
              'focus_callout',
            ]);
            const validPurpose: SceneShapePurpose | undefined = validPurposes.has(
              rawPurpose as SceneShapePurpose
            )
              ? (rawPurpose as SceneShapePurpose)
              : undefined;
            const targetLayerId = typeof action.targetLayerId === 'string' ? action.targetLayerId.trim() : '';
            const targetTextId = typeof action.targetTextId === 'string' ? action.targetTextId.trim() : '';
            const pairWithName = typeof action.pairWith === 'string' ? action.pairWith.trim() : '';
            const shapeKind = action.shape || 'rectangle';
            const labelLower = (action.label || '').trim().toLowerCase();
            const hasPurposefulIntent =
              Boolean(validPurpose) ||
              Boolean(pairWithName || targetLayerId || targetTextId) ||
              shapeKind === 'line' ||
              /(border|bingkai|frame|panel|backdrop|scrim|timeline|divider|garis|sorot|highlight|callout|fokus)/i.test(
                labelLower
              );
            if (!hasPurposefulIntent) {
              // Abaikan shape acak tanpa tujuan jelas
              break;
            }
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const safeRatio: '9:16' | '16:9' = proj.aspectRatio === '16:9' ? '16:9' : '9:16';
              const sceneDur = Math.max(0.5, sc.durationSec || 7);
              const cueTarget = resolveCueTargetForAction(sc, action);
              const shotTarget = resolveShotTargetForAction(sc, action);
              const fromSec = Math.max(
                0,
                typeof action.visibleFromSec === 'number'
                  ? action.visibleFromSec
                  : cueTarget?.startSec ?? shotTarget?.startSec ?? 0
              );
              const toSec =
                action.visibleToSec !== undefined
                  ? action.visibleToSec
                  : cueTarget?.endSec ?? shotTarget?.endSec ?? null;
              const shapeId = `shape-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
              const geom = sanitizeShapeGeometry({
                shape: shapeKind,
                xPct: action.xPct,
                yPct: action.yPct,
                widthPct: action.widthPct,
                heightPct: action.heightPct,
                scale: action.scale,
                aspectRatio: safeRatio,
              });
              const rotationDeg = typeof action.rotation === 'number' ? action.rotation : 0;
              const initOp = typeof action.opacity === 'number' ? Math.max(0, Math.min(1, action.opacity)) : 1;
              const kfs = normalizeAnchoredKeyframes({
                rawKfs: action.keyframes,
                idPrefix: shapeId,
                fallback: {
                  x: geom.xPct,
                  y: geom.yPct,
                  scale: geom.scale,
                  rotation: rotationDeg,
                  opacity: initOp,
                },
                windowFromSec: fromSec,
                windowToSec: toSec ?? null,
                sceneDurationSec: sceneDur,
                clampMode: 'shape',
                aspectRatio: safeRatio,
              });
              const finalKfs =
                kfs.length >= 2
                  ? kfs
                  : buildAnchoredEntranceKeyframes({
                      idPrefix: shapeId,
                      x: kfs[0]?.x ?? geom.xPct,
                      y: kfs[0]?.y ?? geom.yPct,
                      scale: kfs[0]?.scale ?? geom.scale,
                      rotation: kfs[0]?.rotation ?? rotationDeg,
                      fromSec,
                      toSec: toSec ?? null,
                      sceneDurationSec: sceneDur,
                      style: 'pop',
                    });
              const shape: SceneShapeOverlay = {
                id: shapeId,
                name: action.label || 'Penanda Visual',
                ...(validPurpose
                  ? { purpose: validPurpose }
                  : shapeKind === 'line'
                    ? { purpose: 'timeline_divider' as SceneShapePurpose }
                    : {}),
                shape: shapeKind,
                xPct: geom.xPct,
                yPct: geom.yPct,
                widthPct: geom.widthPct,
                heightPct: geom.heightPct,
                rotationDeg,
                scale: geom.scale,
                fillColor: action.fillColor || '#EF4444',
                fillOpacity: typeof action.fillOpacity === 'number' ? Math.max(0, Math.min(1, action.fillOpacity)) : 0.16,
                strokeColor: action.strokeColor || '#EF4444',
                strokeWidth: typeof action.strokeWidth === 'number' ? Math.max(0, Math.min(16, action.strokeWidth)) : 3,
                strokeStyle: normalizeObjectBorderStyle((action as any).strokeStyle, 'solid'),
                strokeOpacity: typeof action.strokeOpacity === 'number' ? Math.max(0, Math.min(1, action.strokeOpacity)) : 0.95,
                ...(typeof (action as any).padding === 'number'
                  ? { padding: Math.max(0, Math.min(160, (action as any).padding)) }
                  : {}),
                borderRadius: typeof action.borderRadius === 'number' ? action.borderRadius : 14,
                ...(cueTarget ? { cueId: cueTarget.cueId } : {}),
                ...(shotTarget ? { shotId: shotTarget.shotId } : {}),
                ...(targetLayerId ? { linkedLayerId: targetLayerId } : {}),
                ...(targetTextId ? { linkedTextId: targetTextId } : {}),
                visibleFromSec: fromSec,
                visibleToSec: toSec ?? null,
                transitionIn: action.transitionIn?.mode
                  ? {
                      mode: action.transitionIn.mode as any,
                      durationSec:
                        typeof action.transitionIn.durationSec === 'number'
                          ? action.transitionIn.durationSec
                          : 0.25,
                    }
                  : { mode: 'fade', durationSec: 0.2 },
                transitionOut: action.transitionOut?.mode
                  ? {
                      mode: action.transitionOut.mode as any,
                      durationSec:
                        typeof action.transitionOut.durationSec === 'number'
                          ? action.transitionOut.durationSec
                          : 0.25,
                    }
                  : { mode: 'fade', durationSec: 0.2 },
                keyframes: finalKfs,
              };
              sc.shapes = [...(sc.shapes || []), shape];
              const hints: PairingHint[] =
                pairWithName || targetLayerId || targetTextId
                  ? [
                      {
                        shapeId,
                        ...(pairWithName ? { targetName: pairWithName } : {}),
                        ...(targetLayerId ? { targetLayerId } : {}),
                        ...(targetTextId ? { targetTextId } : {}),
                      },
                    ]
                  : [];
              scenes[idx] = resolveSceneLayoutCollisions(sc, safeRatio, hints);
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_shape': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const safeRatio: '9:16' | '16:9' = proj.aspectRatio === '16:9' ? '16:9' : '9:16';
              const sceneDur = Math.max(0.5, sc.durationSec || 7);
              const p = { ...(action.patch || {}) } as any;
              const hints: PairingHint[] = [];
              sc.shapes = (sc.shapes || []).map((sh) => {
                if (sh.id !== action.shapeId) return sh;
                const next = {
                  ...sh,
                  ...p,
                  ...(p.strokeStyle ? { strokeStyle: normalizeObjectBorderStyle(p.strokeStyle, 'solid') } : {}),
                };
                const pairWithName =
                  typeof p.pairWith === 'string'
                    ? p.pairWith.trim()
                    : typeof action.pairWith === 'string'
                      ? action.pairWith.trim()
                      : '';
                const targetLayerId =
                  typeof p.targetLayerId === 'string'
                    ? p.targetLayerId.trim()
                    : typeof action.targetLayerId === 'string'
                      ? action.targetLayerId.trim()
                      : '';
                const targetTextId =
                  typeof p.targetTextId === 'string'
                    ? p.targetTextId.trim()
                    : typeof action.targetTextId === 'string'
                      ? action.targetTextId.trim()
                      : '';
                if (targetLayerId) next.linkedLayerId = targetLayerId;
                if (targetTextId) next.linkedTextId = targetTextId;
                if (pairWithName || targetLayerId || targetTextId) {
                  hints.push({
                    shapeId: sh.id,
                    ...(pairWithName ? { targetName: pairWithName } : {}),
                    ...(targetLayerId ? { targetLayerId } : {}),
                    ...(targetTextId ? { targetTextId } : {}),
                  });
                }
                if (
                  typeof p.xPct === 'number' ||
                  typeof p.yPct === 'number' ||
                  typeof p.widthPct === 'number' ||
                  typeof p.heightPct === 'number' ||
                  typeof p.scale === 'number'
                ) {
                  const geom = sanitizeShapeGeometry({
                    shape: next.shape,
                    xPct: next.xPct,
                    yPct: next.yPct,
                    widthPct: next.widthPct,
                    heightPct: next.heightPct,
                    scale: next.scale,
                    aspectRatio: safeRatio,
                  });
                  next.xPct = geom.xPct;
                  next.yPct = geom.yPct;
                  next.widthPct = geom.widthPct;
                  next.heightPct = geom.heightPct;
                  next.scale = geom.scale;
                }
                const rawKfs = Array.isArray(p.keyframes) ? p.keyframes : Array.isArray(action.keyframes) ? action.keyframes : null;
                if (rawKfs && rawKfs.length > 0) {
                  next.keyframes = normalizeAnchoredKeyframes({
                    rawKfs,
                    idPrefix: sh.id,
                    fallback: {
                      x: next.xPct ?? 50,
                      y: next.yPct ?? 44,
                      scale: typeof next.scale === 'number' ? next.scale : 1,
                      rotation: next.rotationDeg ?? 0,
                      opacity: 1,
                    },
                    windowFromSec: Math.max(0, next.visibleFromSec ?? 0),
                    windowToSec: next.visibleToSec ?? null,
                    sceneDurationSec: sceneDur,
                    clampMode: 'shape',
                    aspectRatio: safeRatio,
                  });
                }
                return next;
              });
              scenes[idx] = resolveSceneLayoutCollisions(sc, safeRatio, hints);
              return { ...proj, scenes };
            });
            break;
          }
          case 'delete_shape': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            if (!action.shapeId) break;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              sc.shapes = (sc.shapes || []).filter((sh) => sh.id !== action.shapeId);
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'add_marker': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const kind = action.markerKind === 'subtitle' ? 'subtitle' : 'shot';
              const nextMarker: SceneMarker = {
                id: `marker-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                timeSec: Math.max(0, Math.min(sc.durationSec, Number(action.timeSec) || 0)),
                label: action.label || (kind === 'subtitle' ? 'Patokan Sub' : 'Patokan'),
                color: action.color || (kind === 'subtitle' ? '#38BDF8' : '#F59E0B'),
                kind,
              };
              sc.markers = [...(sc.markers || []), nextMarker].sort((a, b) => a.timeSec - b.timeSec);
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'delete_marker': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            if (!action.markerId) break;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              sc.markers = (sc.markers || []).filter((m) => m.id !== action.markerId);
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'sync_subtitles_tts': {
            if (typeof action.sceneIndex === 'number') {
              const target = activeProjectRef.current?.scenes[action.sceneIndex];
              if (target) handleSyncSceneWithTts(target.id);
            } else {
              handleSyncAllScenesWithTts();
            }
            break;
          }
          case 'split_subtitles': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const dur = Math.max(
                0.5,
                getEffectiveSceneDuration(sc, proj.audioSettings.autoFitSceneDuration)
              );
              const sourceText =
                (typeof action.text === 'string' && action.text.trim()) ||
                (typeof action.narrationText === 'string' && action.narrationText.trim()) ||
                sc.narrationText ||
                sc.subtitle?.text ||
                '';
              let nextCues: SubtitleCueItem[] = [];
              const rawCues = Array.isArray(action.cues)
                ? action.cues.filter((c) => c && typeof c.text === 'string' && c.text.trim())
                : [];
              if (rawCues.length > 0) {
                const allTimed = rawCues.every(
                  (c) =>
                    typeof c.start === 'number' &&
                    typeof c.end === 'number' &&
                    c.end > c.start
                );
                const stamp = Date.now();
                if (allTimed) {
                  nextCues = rawCues
                    .map((c, ci) => ({
                      id: `cue-ai-${stamp}-${ci}`,
                      start: Math.max(0, Math.round((c.start as number) * 100) / 100),
                      end: Math.max(0.1, Math.round((c.end as number) * 100) / 100),
                      text: c.text.trim(),
                    }))
                    .sort((a, b) => a.start - b.start);
                } else {
                  const totalWeight = rawCues.reduce(
                    (sum, c) => sum + Math.max(4, c.text.trim().length),
                    0
                  );
                  let cur = 0;
                  nextCues = rawCues.map((c, ci) => {
                    const isLast = ci === rawCues.length - 1;
                    const txt = c.text.trim();
                    const slice = isLast
                      ? Math.max(0.2, dur - cur)
                      : Math.max(0.3, (Math.max(4, txt.length) / totalWeight) * dur);
                    const start = Math.round(cur * 100) / 100;
                    const end = isLast
                      ? Math.round(dur * 100) / 100
                      : Math.round(Math.min(dur, cur + slice) * 100) / 100;
                    cur = end;
                    return {
                      id: `cue-ai-${stamp}-${ci}`,
                      start,
                      end: Math.max(start + 0.1, end),
                      text: txt,
                    };
                  });
                }
              } else if (action.splitMode === 'words' || typeof action.maxWords === 'number') {
                nextCues = buildCuesFromTextByWords(
                  sourceText,
                  dur,
                  action.maxWords ?? 6,
                  sc.audio?.wordTimings,
                  sc.audio?.durationSec
                );
              } else {
                nextCues = buildSentenceCuesFromText(
                  sourceText,
                  dur,
                  sc.audio?.wordTimings,
                  sc.audio?.durationSec
                );
              }
              if (nextCues.length === 0) return proj;

              let nextScene: ComicScene = {
                ...sc,
                subtitle: {
                  ...sc.subtitle,
                  enabled: true,
                  timelineMode: 'manual',
                  cues: nextCues,
                },
                markers: rebuildSubtitleMarkers(sc, nextCues, dur),
              };
              if (action.createShots) {
                const shotPatch = rebuildShotsFromCueGroups(
                  nextScene,
                  nextCues,
                  nextCues.map((c) => [c.id]),
                  proj.aspectRatio,
                  dur
                );
                nextScene = { ...nextScene, ...shotPatch };
              } else if (nextScene.shots && nextScene.shots.length > 0) {
                nextScene.shots = nextScene.shots.map((sh) => ({
                  ...sh,
                  cueIds: nextCues
                    .filter((c) => {
                      const mid = (c.start + c.end) / 2;
                      return mid >= sh.startSec - 0.04 && mid <= sh.endSec + 0.04;
                    })
                    .map((c) => c.id),
                }));
              }
              scenes[idx] = nextScene;
              return { ...proj, scenes };
            });
            break;
          }
          case 'set_shots_from_cues': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const dur = Math.max(
                0.5,
                getEffectiveSceneDuration(sc, proj.audioSettings.autoFitSceneDuration)
              );
              const cues =
                sc.subtitle?.cues && sc.subtitle.cues.length > 0
                  ? sc.subtitle.cues
                  : buildSentenceCuesFromText(
                      sc.narrationText || sc.subtitle?.text || '',
                      dur,
                      sc.audio?.wordTimings,
                      sc.audio?.durationSec
                    );
              if (cues.length === 0) return proj;

              const baseScene: ComicScene =
                sc.subtitle?.cues && sc.subtitle.cues.length > 0
                  ? sc
                  : {
                      ...sc,
                      subtitle: {
                        ...sc.subtitle,
                        enabled: true,
                        timelineMode: 'manual',
                        cues,
                      },
                      markers: rebuildSubtitleMarkers(sc, cues, dur),
                    };

              let cueGroups: string[][] = [];
              const rawGroups = Array.isArray(action.cueGroups) ? action.cueGroups : [];
              if (rawGroups.length > 0) {
                const usedIndices = new Set<number>();
                rawGroups.forEach((g) => {
                  const ids = (Array.isArray(g?.cueIndices) ? g.cueIndices : [])
                    .filter(
                      (ci) =>
                        typeof ci === 'number' &&
                        ci >= 0 &&
                        ci < cues.length &&
                        !usedIndices.has(ci)
                    )
                    .map((ci) => {
                      usedIndices.add(ci);
                      return cues[ci].id;
                    });
                  if (ids.length > 0) cueGroups.push(ids);
                });
                cues.forEach((c, ci) => {
                  if (!usedIndices.has(ci)) cueGroups.push([c.id]);
                });
              } else {
                cueGroups = cues.map((c) => [c.id]);
              }

              const patch = rebuildShotsFromCueGroups(
                baseScene,
                cues,
                cueGroups,
                proj.aspectRatio,
                dur
              );
              if (rawGroups.length > 0 && Array.isArray(patch.shots)) {
                patch.shots = patch.shots.map((sh, gi) => {
                  const g = rawGroups[gi];
                  if (!g) return sh;
                  return {
                    ...sh,
                    ...(typeof g.visualDescription === 'string' && g.visualDescription.trim()
                      ? { visualDescription: g.visualDescription.trim() }
                      : {}),
                    ...(typeof g.visualType === 'string' ? { visualType: g.visualType } : {}),
                    ...(typeof g.cameraMovement === 'string'
                      ? { cameraMovement: g.cameraMovement }
                      : {}),
                    ...(typeof g.transitionOut === 'string' ? { transitionOut: g.transitionOut } : {}),
                  };
                });
                if (Array.isArray(patch.layers)) {
                  const phOverrideMap = new Map(
                    patch.shots
                      .filter((s) => s.placeholderLayerId && s.visualDescription)
                      .map((s) => [s.placeholderLayerId as string, s.visualDescription])
                  );
                  patch.layers = patch.layers.map((l) => {
                    const descOverride = phOverrideMap.get(l.id);
                    if (!descOverride || !isShotPlaceholderSrc(l.imageSrc)) return l;
                    const shotObj = patch.shots?.find((s) => s.placeholderLayerId === l.id);
                    if (!shotObj) return l;
                    const idxShot = patch.shots?.indexOf(shotObj) ?? 0;
                    return shotPlaceholderLayer({
                      id: l.id,
                      shotNo: shotObj.label,
                      visualLabel: 'Shot Narasi',
                      description: descOverride,
                      accent: BLUEPRINT_MARKER_COLORS[idxShot % BLUEPRINT_MARKER_COLORS.length],
                      aspectRatio: proj.aspectRatio,
                      startSec: shotObj.startSec,
                      endSec: shotObj.endSec,
                      sceneDurationSec: dur,
                      transitionIn: l.transitionIn,
                      transitionOut: l.transitionOut,
                      motionPreset: l.motionPreset,
                    });
                  });
                }
              }

              scenes[idx] = { ...baseScene, ...patch };
              return { ...proj, scenes };
            });
            break;
          }
          case 'insert_template': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            const nameNeedle = String(
              action.templateName || action.title || action.label || ''
            )
              .trim()
              .toLowerCase();
            const matchedTpl =
              (action.templateId
                ? objectTemplates.find((t) => t.id === action.templateId)
                : undefined) ??
              (nameNeedle
                ? objectTemplates.find((t) => t.name.toLowerCase() === nameNeedle) ??
                  objectTemplates.find((t) => t.name.toLowerCase().includes(nameNeedle))
                : undefined);
            if (!matchedTpl) {
              actionErrors.push(
                `Template objek "${action.templateName || action.templateId || 'tanpa nama'}" tidak ditemukan.`
              );
              break;
            }
            const projNow = activeProjectRef.current;
            const targetScene = projNow?.scenes[idx];
            if (!projNow || !targetScene) break;
            const cueTarget = resolveCueTargetForAction(targetScene, action);
            const dur = Math.max(
              0.5,
              getEffectiveSceneDuration(targetScene, projNow.audioSettings.autoFitSceneDuration)
            );
            const startSec =
              typeof action.visibleFromSec === 'number'
                ? Math.max(0, action.visibleFromSec)
                : cueTarget?.startSec ?? 0;
            const endSec =
              typeof action.visibleToSec === 'number'
                ? Math.max(startSec + 0.1, action.visibleToSec)
                : cueTarget?.endSec ?? dur;
            const payload = matchedTpl.payload;
            const stamp = Date.now();
            const rand = Math.random().toString(36).slice(2, 6);
            const usedGroupIds = new Set(
              payload.objects.map((o) => o.data.groupId).filter((x): x is string => Boolean(x))
            );
            const groupMap = new Map<string, string>();
            const newGroups = payload.groups
              .filter((g) => usedGroupIds.has(g.id))
              .map((g, gi) => {
                const gid = `group-ai-tpl-${stamp}-${gi}-${rand}`;
                groupMap.set(g.id, gid);
                return { ...g, id: gid, ...(cueTarget ? { cueId: cueTarget.cueId } : {}) };
              });
            const addedLayers: SceneLayer[] = [];
            const addedTexts: SceneTextOverlay[] = [];
            const addedShapes: SceneShapeOverlay[] = [];
            payload.objects.forEach((obj, oi) => {
              const oid = `${obj.kind}-ai-tpl-${stamp}-${oi}-${rand}`;
              const gid = obj.data.groupId ? groupMap.get(obj.data.groupId) ?? null : null;
              const clone = {
                ...structuredClone(obj.data),
                id: oid,
                groupId: gid,
                visibleFromSec: Math.round(startSec * 100) / 100,
                visibleToSec: Math.round(endSec * 100) / 100,
                ...(cueTarget ? { cueId: cueTarget.cueId } : {}),
              };
              if (obj.kind === 'layer') addedLayers.push(clone);
              else if (obj.kind === 'text') addedTexts.push(clone);
              else addedShapes.push(clone);
            });
            updateActiveProject((proj) => ({
              ...proj,
              scenes: proj.scenes.map((sc, si) =>
                si === idx
                  ? {
                      ...sc,
                      groups: [...(sc.groups || []), ...newGroups],
                      layers: [...sc.layers, ...addedLayers],
                      textOverlays: [...(sc.textOverlays || []), ...addedTexts],
                      shapes: [...(sc.shapes || []), ...addedShapes],
                    }
                  : sc
              ),
            }));
            break;
          }
          case 'batch_generate_tts': {
            await handleBatchGenerateAllTts(action.onlyMissing ?? true);
            break;
          }
          case 'batch_generate_visuals': {
            const vMode =
              action.visualMode === 'free-stock'
                ? 'free-stock'
                : action.visualMode === 'ai'
                  ? 'ai'
                  : 'auto';
            await handleBatchGenerateAllShotVisuals(vMode);
            break;
          }
          default:
            break;
        }
      } catch (err) {
        actionErrors.push(err instanceof Error ? err.message : `Gagal aksi ${action.type}`);
      }
    }

    const errNote = actionErrors.length > 0 ? `\n\nCatatan: ${actionErrors.join(' | ')}` : '';
    return {
      reply: `${res.reply}${errNote}`,
      status: res.statusLog && res.statusLog.length > 0 ? res.statusLog.join(' | ') : undefined,
      rawResponse: res.rawResponse,
    };
  };

  const selectedText =
    activeTab === 'text' && selectedTextId
      ? (activeScene?.textOverlays || []).find((t) => t.id === selectedTextId) ?? null
      : null;
  const selectedLayer =
    selectedText
      ? null
      : activeScene?.layers.find((l) => l.id === selectedLayerId) ??
        activeScene?.layers[0] ??
        null;
  const timelineSelectedLayer =
    selectedText
      ? ({
          id: selectedText.id,
          name: selectedText.text || 'Teks',
          keyframes: selectedText.keyframes || [],
        } as any)
      : selectedLayer;

  const sceneRailNode = (
            <SceneRail
              scenes={activeProject.scenes}
              project={activeProject}
              providers={providers}
              activeSceneIndex={activeSceneIndex}
              selectedLayerId={selectedLayerId}
              selectedTextId={selectedTextId}
              selectedAudioId={selectedAudioId}
              selectedShapeId={selectedShapeId}
              selectedGroupId={selectedGroupId}
              activeTab={activeTab}
              aspectRatio={activeProject.aspectRatio}
              autoFitDuration={activeProject.audioSettings.autoFitSceneDuration}
              busyMessage={busyMessage}
              busyPercent={busyPercent}
              onSelectScene={handleSelectScene}
              onSelectSceneDetail={handleSelectSceneDetail}
              onSelectLayerInScene={handleSelectLayerInScene}
              onSelectSubtitleInScene={handleSelectSubtitleInScene}
              onSelectAudioInScene={handleSelectAudioInScene}
              onSelectTextInScene={handleSelectTextInScene}
              onAddTextInScene={handleAddTextOverlay}
              onSelectShapeInScene={handleSelectShapeInScene}
              onAddShapeInScene={handleAddShapeOverlay}
              onSelectGroupInScene={handleSelectGroupInScene}
              onCopySelection={handleCopySelection}
              onCopyGroup={handleCopyGroup}
              onSaveGroupTemplate={handleSaveGroupTemplate}
              onPasteClipboardInScene={handlePasteClipboardInScene}
              clipboardHasContent={!!clipboardPayload}
              objectTemplates={objectTemplates}
              onSaveObjectTemplate={handleSaveObjectTemplate}
              onInsertObjectTemplateInScene={handleInsertObjectTemplateInScene}
              onDeleteObjectTemplate={handleDeleteObjectTemplate}
              onRenameObjectTemplate={handleRenameObjectTemplate}
              onUpdateSubtitleCues={handleUpdateSubtitleCuesInScene}
              railTab={sceneRailTab}
              onRailTabChange={setSceneRailTab}
              onJumpToSubtitleCue={handleJumpToSubtitleCue}
              onAddSubtitleCue={handleAddSubtitleCue}
              onAddGroupInScene={handleAddGroup}
              onToggleGroupCollapsed={(groupId) => {
                const group = (activeProject.scenes[activeSceneIndex]?.groups || []).find(
                  (g) => g.id === groupId
                );
                if (group) handleUpdateGroup(groupId, { collapsed: !group.collapsed });
              }}
              onDeleteGroupInScene={handleDeleteGroup}
              onAddScene={handleAddScene}
              onDuplicateScene={handleDuplicateScene}
              onDuplicateVariant={handleDuplicateVariant}
              onMoveScene={handleMoveScene}
              onReorderScenes={handleReorderScenes}
              onReorderLayers={handleReorderLayers}
              onReorderTextOverlays={handleReorderTextOverlays}
              onAddObjectInScene={handleAddObjectInScene}
              onAddAudioObjectInScene={handleAddAudioObjectInScene}
              onDeleteScene={handleDeleteScene}
              
              onCollapseSidebar={() => setLeftCollapsed(true)}
              onGenerateTtsForScene={handleGenerateTtsForScene}
              onApplyCachedAudioToScene={handleApplyCachedAudioToScene}
              onApplySavedNarration={handleApplySavedNarrationToProject}
              onBatchGenerateAllTts={handleBatchGenerateAllTts}
              onBatchGenerateAllVisuals={handleBatchGenerateAllShotVisuals}
              onSyncAllScenesWithTts={handleSyncAllScenesWithTts}
              batchRunning={batchRunning}
              onCancelBatch={() => { batchCancelRef.current = true; }}
              onUpdateProject={(patch) =>
                updateActiveProject((proj) => ({ ...proj, ...patch }))
              }
              onUseAsset={handleUseAsset}
              onOpenManualSplit={(opts) =>
                setManualSplitModal({
                  open: true,
                  audioUrl: opts?.audioUrl ?? null,
                  cacheKey: opts?.cacheKey ?? null,
                })
              }
            />
  );

  const inspectorNode = (
            <InspectorPanel
              project={activeProject}
              scene={activeScene}
              providers={providers}
              activeTab={activeTab}
              selectedLayerId={selectedLayerId}
              selectedAudioId={selectedAudioId}
              selectedKeyframeId={selectedKeyframeId}
              localTimeSec={localTimeSec}
              isPlaying={isPlaying}
              timeRef={globalTimeRef}
              busyMessage={busyMessage}
              busyPercent={busyPercent}
              errorMessage={errorMessage}
               onClearError={() => setErrorMessage(null)}
              onChangeTab={setActiveTab}
              focusAnimationNonce={openAnimationNonce}
              focusPropertiesNonce={focusPropertiesNonce}
              onSelectLayer={setSelectedLayerId}
              onUpdateScene={updateActiveScene}
              onUpdateProject={(patch) =>
                updateActiveProject((proj) => {
                  if (patch.globalSubtitleEnabled === true && activeScene) {
                    const sharedLayout = extractSubtitleStyleProps(activeScene.subtitle);
                    return {
                      ...proj,
                      ...patch,
                      scenes: syncSubtitleStyleAcrossScenes(proj.scenes, sharedLayout),
                    };
                  }
                  return { ...proj, ...patch };
                })
              }
              onUploadBackgroundImage={handleUploadBackgroundImage}
              onUploadLayerImages={handleUploadLayerImages}
              onReplaceLayerImage={handleReplaceLayerImage}
              onGenerateAiImage={handleGenerateAiImage}
              onUpdateLayer={handleUpdateLayer}
              onMoveLayer={handleMoveLayer}
              onReorderLayer={handleReorderLayer}
              onDeleteLayer={handleDeleteLayer}
              onUpsertKeyframeAtTime={handleUpsertKeyframeAtTime}
              onUpdateKeyframeTime={handleUpdateKeyframeTime}
              onResetKeyframes={handleResetKeyframes}
              onSelectKeyframe={setSelectedKeyframeId}
              onDeleteKeyframe={handleDeleteKeyframe}
              onUpdateObjectKeyframes={handleUpdateObjectKeyframes}
              cameraEditMode={cameraEditMode}
              onToggleCameraEditMode={() => {
                setCameraEditMode((v) => {
                  const next = !v;
                  if (next) {
                    setPanMode(false);
                    setMultiSelection([]);
                    setSelectedLayerId(null);
                    setSelectedTextId(null);
                    setSelectedShapeId(null);
                    setSelectedAudioId(null);
                    setSelectedGroupId(null);
                    setActiveTab('scene');
                    setOpenAnimationNonce((n) => n + 1);
                  }
                  return next;
                });
              }}
              selectedCameraKfId={selectedCameraKfId}
              autoKeyframe={autoKeyframe}
              onScrubLocal={handleScrubLocal}
              onSelectCameraKeyframe={setSelectedCameraKfId}
              onUpsertCameraKeyframe={handleUpsertCameraKeyframeAtTime}
              onDeleteCameraKeyframe={handleDeleteCameraKeyframe}
              onClearCameraKeyframes={handleClearCameraKeyframes}
              onUpdateSubtitle={handleUpdateSubtitle}
              onApplySubtitleGlobal={handleApplySubtitleGlobal}
              selectedTextId={selectedTextId}
              selectedShapeId={selectedShapeId}
              selectedGroupId={selectedGroupId}
              onSelectText={setSelectedTextId}
              onUpdateTextOverlay={handleUpdateTextOverlay}
              onAddTextOverlay={handleAddTextOverlay}
              onDeleteTextOverlay={handleDeleteTextOverlay}
              onAddShapeOverlay={handleAddShapeOverlay}
              onAddShapePreset={handleAddShapePreset}
              onUpdateShape={handleUpdateShape}
              onDeleteShape={handleDeleteShape}
              onAddGroup={handleAddGroup}
              onUpdateGroup={handleUpdateGroup}
              onDeleteGroup={handleDeleteGroup}
              onAssignObjectToGroup={handleAssignObjectToGroup}
              onMoveGroup={(groupId, dx, dy) => {
                const scene = activeProject.scenes[activeSceneIndex];
                if (!scene) return;
                const members: CanvasGroupMember[] = [
                  ...scene.layers.filter((l) => l.groupId === groupId).map((l) => {
                    const tr = evaluateLayerAtTime(l, scene, localTimeSec, scene.durationSec);
                    return { type: 'layer' as const, id: l.id, xPct: tr.xPct, yPct: tr.yPct, scale: tr.scale, scaleX: tr.scaleX, scaleY: tr.scaleY };
                  }),
                  ...(scene.textOverlays || []).filter((t) => t.groupId === groupId).map((t) => {
                    const kf = t.keyframes && t.keyframes.length > 0 ? evaluateKeyframesAtTime(t.keyframes, localTimeSec) : null;
                    return { type: 'text' as const, id: t.id, xPct: kf?.xPct ?? t.xPct, yPct: kf?.yPct ?? t.yPct, widthPct: t.widthPct ?? 86, scale: kf?.scale ?? 1, scaleX: kf?.scaleX ?? 1, scaleY: kf?.scaleY ?? 1 };
                  }),
                  ...(scene.shapes || []).filter((s) => s.groupId === groupId).map((s) => {
                    const kf = s.keyframes && s.keyframes.length > 0 ? evaluateKeyframesAtTime(s.keyframes, localTimeSec) : null;
                    return { type: 'shape' as const, id: s.id, xPct: kf?.xPct ?? s.xPct, yPct: kf?.yPct ?? s.yPct, widthPct: s.widthPct, heightPct: s.heightPct, scale: kf?.scale ?? s.scale ?? 1, scaleX: kf?.scaleX ?? 1, scaleY: kf?.scaleY ?? 1 };
                  }),
                ];
                handleDragGroupMembers(members, dx, dy);
              }}
              onScaleGroup={(groupId, factorX, factorY) => {
                const scene = activeProject.scenes[activeSceneIndex];
                if (!scene) return;
                const members: CanvasGroupMember[] = [
                  ...scene.layers.filter((l) => l.groupId === groupId).map((l) => {
                    const tr = evaluateLayerAtTime(l, scene, localTimeSec, scene.durationSec);
                    return { type: 'layer' as const, id: l.id, xPct: tr.xPct, yPct: tr.yPct, scale: tr.scale, scaleX: tr.scaleX, scaleY: tr.scaleY };
                  }),
                  ...(scene.textOverlays || []).filter((t) => t.groupId === groupId).map((t) => {
                    const kf = t.keyframes && t.keyframes.length > 0 ? evaluateKeyframesAtTime(t.keyframes, localTimeSec) : null;
                    return { type: 'text' as const, id: t.id, xPct: kf?.xPct ?? t.xPct, yPct: kf?.yPct ?? t.yPct, widthPct: t.widthPct ?? 86, scale: kf?.scale ?? 1, scaleX: kf?.scaleX ?? 1, scaleY: kf?.scaleY ?? 1 };
                  }),
                  ...(scene.shapes || []).filter((s) => s.groupId === groupId).map((s) => {
                    const kf = s.keyframes && s.keyframes.length > 0 ? evaluateKeyframesAtTime(s.keyframes, localTimeSec) : null;
                    return { type: 'shape' as const, id: s.id, xPct: kf?.xPct ?? s.xPct, yPct: kf?.yPct ?? s.yPct, widthPct: s.widthPct, heightPct: s.heightPct, scale: kf?.scale ?? s.scale ?? 1, scaleX: kf?.scaleX ?? 1, scaleY: kf?.scaleY ?? 1 };
                  }),
                ];
                handleResizeGroupMembers(members, factorX, factorY);
              }}
              onRotateGroup={handleRotateGroupMembers}
              onSetGroupOpacity={handleSetGroupOpacity}
              onApplySceneVisualToAll={handleApplySceneVisualToAll}
              onApplySceneVisualToFollowing={handleApplySceneVisualToFollowing}
              onApplyAudioVolumeToAll={handleApplyAudioToAll}
              onApplyTitleToAll={handleApplyTitleToAll}
              onPreviewTransition={handlePreviewTransition}
              onDuplicateLayer={handleDuplicateLayer}
              onApplyLayerMotionToAll={handleApplyLayerMotionToAll}
              onApplyObjectTransitionsToAll={handleApplyObjectTransitionsToAll}
              onGenerateVisualForLayer={handleGenerateVisualForLayer}
              onOpenVisualSearchGen={(opts) => {
                const targetSceneId = opts?.sceneId || activeScene?.id || activeProject.scenes[0]?.id;
                if (!targetSceneId) return;
                setVisualSearchGenModal({
                  open: true,
                  sceneId: targetSceneId,
                  layerId: opts?.layerId,
                  shotId: opts?.shotId,
                  defaultTab: opts?.defaultTab || 'search',
                  initialQuery: opts?.initialQuery,
                  initialPrompt: opts?.initialPrompt,
                  targetLabel: opts?.targetLabel,
                });
              }}
              onSyncSceneWithTts={handleSyncSceneWithTts}
              onGenerateSceneTts={handleGenerateSceneTts}
              onGenerateTtsForScene={handleGenerateTtsForScene}
              onUploadSceneVo={handleUploadSceneVo}
              onUploadSceneSfx={async (file) => {
                const res = await uploadProjectMedia(activeProject.id, file);
                return res.url;
              }}
              onRemoveSceneAudio={() =>
                updateActiveScene({
                  audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
                })
              }
              onUploadBgm={handleUploadBgm}
              onAddAudioObject={handleAddAudioObject}
              onUpdateAudioObject={handleUpdateAudioObject}
              onDeleteAudioObject={handleDeleteAudioObject}
              onUploadMasterVo={handleUploadMasterVo}
              onAlignObjects={handleAlignObjects}
              onCollapseSidebar={() => setRightCollapsed(true)}
              onOpenManualAudioSplit={(opts) =>
                setManualSplitModal({
                  open: true,
                  audioUrl: opts?.audioUrl ?? null,
                  cacheKey: opts?.cacheKey ?? null,
                })
              }
              onBatchGenerateTts={(onlyMissing = true) => handleBatchGenerateAllTts(onlyMissing)}
              onApplyCachedAudioToScene={handleApplyCachedAudioToScene}
              onApplySavedNarration={handleApplySavedNarrationToProject}
            />
  );

  const applyWorkspace = useCallback(
    (workspace: WorkspacePresetId) => {
      setTimelineFullscreen(false);
      setActiveWorkspace(workspace);
      setTimelineShowAllTracks(false);
      if (workspace === 'subtitle') {
        setCameraEditMode(false);
        enterSubtitleWorkspace();
        return;
      }

      setLayoutMode('default');
      if (workspace === 'prep' || workspace === 'simple') {
        setLeftCollapsed(true);
        setRightCollapsed(true);
        setDockHidden(true);
        return;
      }

      if (workspace === 'assembly') {
        setLeftCollapsed(false);
        setLeftPaneWidth(368);
        setSceneRailTab('narration');
        setRightCollapsed(false);
        setRightPaneWidth(DEFAULT_RIGHT_PANE_WIDTH);
        setActiveTab('scene');
        setFocusPropertiesNonce((n) => n + 1);
        setDockHidden(true);
        return;
      }

      if (workspace === 'studio') {
        setLeftCollapsed(false);
        setLeftPaneWidth(DEFAULT_LEFT_PANE_WIDTH);
        setSceneRailTab('scenes');
        setRightCollapsed(false);
        setRightPaneWidth(DEFAULT_RIGHT_PANE_WIDTH);
        setFocusPropertiesNonce((n) => n + 1);
        setDockHidden(false);
        setDockHeight(300);
        return;
      }

      if (workspace === 'animation') {
        setLeftCollapsed(false);
        setLeftPaneWidth(244);
        setSceneRailTab('scenes');
        setRightCollapsed(false);
        setRightPaneWidth(340);
        if (
          !selectedLayerId &&
          !selectedTextId &&
          !selectedShapeId &&
          !selectedGroupId &&
          activeScene?.layers?.[0]
        ) {
          setSelectedLayerId(activeScene.layers[0].id);
          setActiveTab('layers');
        } else if (selectedTextId) {
          setActiveTab('text');
        } else if (selectedShapeId) {
          setActiveTab('shape');
        } else if (selectedGroupId) {
          setActiveTab('group');
        } else if (selectedLayerId) {
          setActiveTab('layers');
        } else {
          setActiveTab('scene');
        }
        setOpenAnimationNonce((n) => n + 1);
        setDockHidden(false);
        const targetH =
          typeof window !== 'undefined'
            ? Math.min(400, Math.max(320, Math.round(window.innerHeight * 0.44)))
            : 360;
        setDockHeight(targetH);
        return;
      }

      if (workspace === 'audio') {
        setLeftCollapsed(false);
        setLeftPaneWidth(DEFAULT_LEFT_PANE_WIDTH);
        setSceneRailTab('narration');
        setRightCollapsed(false);
        setRightPaneWidth(DEFAULT_RIGHT_PANE_WIDTH);
        setSelectedLayerId(null);
        setSelectedTextId(null);
        setSelectedShapeId(null);
        setActiveTab('audio');
        setFocusPropertiesNonce((n) => n + 1);
        setDockHidden(false);
        setDockHeight(340);
        return;
      }

      if (workspace === 'export') {
        setLeftCollapsed(true);
        setRightCollapsed(false);
        setRightPaneWidth(380);
        setDockHidden(false);
        setDockHeight(185);
      }
    },
    [
      activeScene,
      enterSubtitleWorkspace,
      selectedGroupId,
      selectedLayerId,
      selectedShapeId,
      selectedTextId,
    ]
  );

  const reviewExportNode = (
    <ReviewExportPane
      project={activeProject}
      activeScene={activeScene}
      activeSceneIndex={activeSceneIndex}
      totalDurationSec={totalDurationSec}
      onChangeAspectRatio={(ratio) =>
        updateActiveProject((p) => ({ ...p, aspectRatio: ratio }))
      }
      onAutoFixProject={handleAutoFixProject}
      onJumpToIssue={(sceneIdx, targetTab) => {
        if (sceneIdx !== null && sceneIdx >= 0 && sceneIdx < activeProject.scenes.length) {
          handleSelectScene(sceneIdx);
        }
        if (targetTab === 'audio') {
          applyWorkspace('audio');
          return;
        }
        if (targetTab === 'subtitle') {
          applyWorkspace('subtitle');
          return;
        }
        if (targetTab === 'narration') {
          applyWorkspace('assembly');
          setActiveTab('narration');
          return;
        }
        applyWorkspace('studio');
        setActiveTab(targetTab);
      }}
      onPlayFromStart={() => {
        setIsPlaying(false);
        handleScrubGlobal(0);
        window.setTimeout(() => setIsPlaying(true), 60);
      }}
      onOpenFullscreenPreview={() => setCanvasFullscreen(true)}
      onOpenRenderModal={() => setRenderModalOpen(true)}
      onExportSrt={handleExportSrt}
      onExportVtt={handleExportVtt}
      onExportProjectJson={handleExportProjectJson}
      onSwitchToInspector={() => applyWorkspace('studio')}
      onReportError={(msg) => setErrorMessage(msg)}
    />
  );

  const subtitleWorkspaceNode = (
    <SubtitleWorkspacePane
      project={activeProject}
      scene={activeScene}
      activeSceneIndex={activeSceneIndex}
      localTimeSec={localTimeSec}
      effectiveSceneDuration={
        activeSpan?.durationSec ??
        getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration)
      }
      showSafeZones={showSafeZones}
      onSelectScene={handleSelectScene}
      onScrubLocal={handleScrubLocal}
      onUpdateScene={updateActiveScene}
      onUpdateProject={(patch) =>
        updateActiveProject((proj) => {
          if (patch.globalSubtitleEnabled === true && activeScene) {
            const sharedLayout = extractSubtitleStyleProps(activeScene.subtitle);
            return {
              ...proj,
              ...patch,
              scenes: syncSubtitleStyleAcrossScenes(proj.scenes, sharedLayout),
            };
          }
          return { ...proj, ...patch };
        })
      }
      onUpdateSubtitle={handleUpdateSubtitle}
      onApplySubtitleGlobal={handleApplySubtitleGlobal}
      onSyncSubtitleWithAudio={() => handleSyncSceneWithTts(activeScene?.id)}
      onToggleSafeZones={() => setShowSafeZones((v) => !v)}
      onExportSrt={handleExportSrt}
      onExportVtt={handleExportVtt}
      onSwitchToInspector={() => applyWorkspace('studio')}
      onCollapseSidebar={() => setRightCollapsed(true)}
    />
  );

  const activeSceneEffectiveDuration =
    activeSpan?.durationSec ??
    getEffectiveSceneDuration(activeScene, activeProject.audioSettings.autoFitSceneDuration);
  const isCameraSelected =
    activeTab === 'scene' &&
    !selectedLayerId &&
    !selectedTextId &&
    !selectedShapeId &&
    !selectedAudioId &&
    !selectedGroupId;
  const canAddKeyframeFromTransport = Boolean(
    selectedShapeId || selectedTextId || selectedLayerId || isCameraSelected
  );

  const canvasNode = (
          <div
            className={
              canvasFullscreen
                ? 'fixed inset-0 z-40 flex flex-col bg-[#090B10]'
                : 'relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#090B10] lg:h-full'
            }
          >
            {/* Program Monitor Header Bar */}
            <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[#242938] bg-[#11141C] px-3 text-[11px]">
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                  Monitor
                </span>
                <span className="text-slate-600">·</span>
                <span className="truncate font-medium text-slate-200">
                  #{String(activeSceneIndex + 1).padStart(2, '0')} {activeScene?.title}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateActiveProject((p) => ({
                      ...p,
                      aspectRatio: p.aspectRatio === '9:16' ? '16:9' : '9:16',
                    }))
                  }
                  title="Ganti rasio kanvas (9:16 / 16:9)"
                  className="inline-flex h-6 items-center rounded border border-[#242938] bg-[#181C27] px-2 font-mono text-[10px] font-semibold text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
                >
                  {activeProject.aspectRatio}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGuides((v) => !v)}
                  aria-pressed={showGuides}
                  title="Tampilkan / sembunyikan grid komposisi"
                  className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors ${
                    showGuides
                      ? 'border-[#6366F1]/60 bg-[#6366F1]/15 text-indigo-300'
                      : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Grid3X3 className="h-3 w-3" />
                  <span className="hidden sm:inline">Grid</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSafeZones((v) => !v)}
                  aria-pressed={showSafeZones}
                  title="Tampilkan / sembunyikan batas aman layar"
                  className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors ${
                    showSafeZones
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Frame className="h-3 w-3" />
                  <span className="hidden sm:inline">Safe</span>
                </button>
                {activeWorkspace !== 'subtitle' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCameraEditMode((v) => {
                        const next = !v;
                        if (next) {
                          setPanMode(false);
                          setMultiSelection([]);
                          setSelectedLayerId(null);
                          setSelectedTextId(null);
                          setSelectedShapeId(null);
                          setSelectedAudioId(null);
                          setSelectedGroupId(null);
                          setActiveTab('scene');
                          setOpenAnimationNonce((n) => n + 1);
                        }
                        return next;
                      });
                    }}
                    aria-pressed={cameraEditMode}
                    title="Mode Kamera Kanvas: seret monitor untuk Pan X/Y dan scroll untuk Zoom"
                    className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors ${
                      cameraEditMode
                        ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                        : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Camera className="h-3 w-3" />
                    <span className="hidden sm:inline">Kamera</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCanvasFullscreen((v) => !v)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
                  title={canvasFullscreen ? 'Keluar layar penuh monitor' : 'Layar penuh monitor'}
                >
                  {canvasFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            {/* Canvas Object Alignment, Snap & Zoom Editing Bar */}
            <div
              data-testid="canvas-edit-toolbar"
              className="flex h-8 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[#242938] bg-[#0D1017] px-2.5 text-[10px]"
            >
              <div className="flex shrink-0 items-center gap-0.5">
                {alignableItems.length >= 2 && (
                  <div className="mr-1 inline-flex shrink-0 overflow-hidden rounded border border-[#242938] bg-[#141824]">
                    <button
                      type="button"
                      onClick={() => setAlignScope('selection')}
                      aria-pressed={alignScope === 'selection'}
                      title="Ratakan antar objek yang dipilih"
                      className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                        alignScope === 'selection'
                          ? 'bg-[#6366F1] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Seleksi
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlignScope('canvas')}
                      aria-pressed={alignScope === 'canvas'}
                      title="Ratakan objek terhadap tepi/pusat kanvas"
                      className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                        alignScope === 'canvas'
                          ? 'bg-[#6366F1] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Kanvas
                    </button>
                  </div>
                )}

                {(
                  [
                    ['left', 'Rata Kiri', AlignStartVertical],
                    ['center-x', 'Tengah Horizontal', AlignCenterVertical],
                    ['right', 'Rata Kanan', AlignEndVertical],
                    ['top', 'Rata Atas', AlignStartHorizontal],
                    ['center-y', 'Tengah Vertikal', AlignCenterHorizontal],
                    ['bottom', 'Rata Bawah', AlignEndHorizontal],
                    ['center-both', 'Pusat Kanvas / Seleksi', Crosshair],
                  ] as const
                ).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={alignableItems.length === 0}
                    onClick={() => handleAlignObjects(mode)}
                    aria-label={label}
                    title={
                      alignableItems.length === 0
                        ? `${label} (pilih objek di kanvas terlebih dahulu)`
                        : label
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-slate-300 transition-colors hover:border-[#242938] hover:bg-[#181C27] hover:text-indigo-300 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}

                <span className="mx-0.5 h-3.5 w-px shrink-0 bg-[#242938]" />

                <button
                  type="button"
                  disabled={alignableItems.length < (alignScope === 'canvas' ? 2 : 3)}
                  onClick={() => handleAlignObjects('dist-x')}
                  aria-label="Sebar Horizontal"
                  title={
                    alignableItems.length < (alignScope === 'canvas' ? 2 : 3)
                      ? 'Sebar Horizontal (pilih minimal 3 objek atau 2 objek ke kanvas)'
                      : 'Sebar Horizontal'
                  }
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-slate-300 transition-colors hover:border-[#242938] hover:bg-[#181C27] hover:text-indigo-300 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <AlignHorizontalSpaceBetween className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={alignableItems.length < (alignScope === 'canvas' ? 2 : 3)}
                  onClick={() => handleAlignObjects('dist-y')}
                  aria-label="Sebar Vertikal"
                  title={
                    alignableItems.length < (alignScope === 'canvas' ? 2 : 3)
                      ? 'Sebar Vertikal (pilih minimal 3 objek atau 2 objek ke kanvas)'
                      : 'Sebar Vertikal'
                  }
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-slate-300 transition-colors hover:border-[#242938] hover:bg-[#181C27] hover:text-indigo-300 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <AlignVerticalSpaceBetween className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSnapEnabled((v) => !v)}
                  aria-pressed={snapEnabled}
                  aria-label="Snap Objek"
                  title="Aktifkan / matikan snap objek saat geser & resize (tahan Alt untuk abaikan sementara)"
                  className={`inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 font-medium transition-colors whitespace-nowrap ${
                    snapEnabled
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Magnet className="h-3 w-3" />
                  <span className="hidden md:inline">Snap</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setPanMode((v) => {
                      const next = !v;
                      if (next) setCameraEditMode(false);
                      return next;
                    })
                  }
                  aria-pressed={panMode}
                  aria-label="Mode Geser Kanvas"
                  title="Mode Pan (Hand): seret kanvas yang di-zoom, atau tahan tombol tengah mouse"
                  className={`inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 font-medium transition-colors whitespace-nowrap ${
                    panMode
                      ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-200'
                      : 'border-[#242938] bg-[#181C27] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Hand className="h-3 w-3" />
                  <span className="hidden md:inline">Pan</span>
                </button>

                <span className="mx-0.5 h-3.5 w-px shrink-0 bg-[#242938]" />

                <div className="inline-flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setStageZoom((z) => stepStageZoom(z, -1))}
                    aria-label="Perkecil Zoom Kanvas"
                    title="Perkecil Zoom Kanvas (Ctrl/Cmd + -)"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
                  >
                    <ZoomOut className="h-3 w-3" />
                  </button>
                  <select
                    data-testid="stage-zoom-select"
                    value={String(stageZoom)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setStageZoom(v === 'fit' ? 'fit' : Number(v));
                    }}
                    aria-label="Zoom kanvas"
                    title="Zoom tampilan kanvas (Ctrl/Cmd + Scroll)"
                    className="h-6 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[10px] tabular-nums text-slate-200 focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="fit">Fit</option>
                    {stageZoom !== 'fit' &&
                      !STAGE_ZOOM_PRESETS.some((z) => Math.abs(z - stageZoom) < 0.005) && (
                        <option value={String(stageZoom)}>
                          {formatStageZoomLabel(stageZoom)}
                        </option>
                      )}
                    {STAGE_ZOOM_PRESETS.map((preset) => (
                      <option key={preset} value={String(preset)}>
                        {Math.round(preset * 100)}%
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setStageZoom((z) => stepStageZoom(z, 1))}
                    aria-label="Perbesar Zoom Kanvas"
                    title="Perbesar Zoom Kanvas (Ctrl/Cmd + +)"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
                  >
                    <ZoomIn className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageZoom('fit')}
                    aria-label="Reset Zoom ke Fit"
                    title="Paskan kanvas ke layar (Ctrl/Cmd + 0)"
                    className={`inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 font-medium transition-colors whitespace-nowrap ${
                      stageZoom === 'fit'
                        ? 'border-[#6366F1]/50 bg-[#6366F1]/15 text-indigo-200'
                        : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-[#6366F1]/60 hover:text-indigo-300'
                    }`}
                  >
                    <Maximize className="h-3 w-3" />
                    <span>Fit</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="relative flex min-h-0 flex-1 w-full flex-col overflow-hidden bg-[#090B10]">
              <StageViewport
                scene={activeScene}
                previousScene={
                  activeSceneIndex > 0
                    ? activeProject.scenes[activeSceneIndex - 1] ?? null
                    : null
                }
                previousSceneLocalTimeSec={
                  activeSceneIndex > 0
                    ? spans[activeSceneIndex - 1]?.durationSec ?? 0
                    : 0
                }
                aspectRatio={activeProject.aspectRatio}
                localTimeSec={localTimeSec}
                isPlaying={isPlaying}
                playbackRate={playbackRate}
                globalTimeRef={globalTimeRef}
                sceneStartSec={activeSpan?.startSec ?? 0}
                sceneDurationSec={activeSpan?.durationSec ?? activeScene.durationSec}
                selectedLayerId={selectedLayerId}
                selectedTextId={selectedTextId}
                selectedShapeId={selectedShapeId}
                selectedGroupId={selectedGroupId}
                activeTab={activeTab}
                stageZoom={stageZoom}
                onChangeStageZoom={setStageZoom}
                snapEnabled={snapEnabled}
                panMode={panMode}
                onMediaAspectsChange={setStageMediaAspects}
                showGuides={showGuides}
                showSafeZones={showSafeZones}
                subtitleFocus={activeWorkspace === 'subtitle'}
                cameraEditMode={cameraEditMode}
                onUpdateCameraDirect={handleUpdateCameraDirect}
                onSelectLayer={(id) => {
                  setMultiSelection([]);
                  setSelectedLayerId(id);
                  setSelectedTextId(null);
                  setSelectedAudioId(null);
                  setSelectedShapeId(null);
                  setActiveTab('layers');
                }}
                onSelectText={(id) => {
                  setMultiSelection([]);
                  setSelectedTextId(id);
                  setSelectedLayerId(null);
                  setSelectedAudioId(null);
                  setSelectedShapeId(null);
                  setActiveTab('text');
                }}
                onSelectShape={(id) => {
                  setMultiSelection([]);
                  setSelectedShapeId(id);
                  setSelectedLayerId(null);
                  setSelectedTextId(null);
                  setSelectedAudioId(null);
                  setActiveTab('shape');
                }}
                onSelectSubtitle={() => {
                  setSelectedLayerId(null);
                  setSelectedTextId(null);
                  setSelectedAudioId(null);
                  setSelectedShapeId(null);
                  setActiveTab('subtitle');
                }}
                onClearSelection={() => {
                  setMultiSelection([]);
                  setSelectedLayerId(null);
                  setSelectedTextId(null);
                  setSelectedAudioId(null);
                  setSelectedShapeId(null);
                  setSelectedGroupId(null);
                  setActiveTab((prev) => (prev === 'subtitle' ? 'layers' : prev));
                }}
                onDragShapePosition={(shapeId, xPct, yPct) => {
                  handleUpsertKeyframeAtTime(shapeId, { x: xPct, y: yPct }, undefined, false, true);
                }}
                onResizeShape={(shapeId, patch) => {
                  const shapeObj = (activeScene?.shapes || []).find((s) => s.id === shapeId);
                  if (shapeObj && (shapeObj.keyframes?.length ?? 0) > 0 && (patch.xPct != null || patch.yPct != null)) {
                    handleUpsertKeyframeAtTime(
                      shapeId,
                      {
                        ...(patch.xPct != null ? { x: patch.xPct } : {}),
                        ...(patch.yPct != null ? { y: patch.yPct } : {}),
                      },
                      undefined,
                      false,
                      true,
                      { widthPct: patch.widthPct, heightPct: patch.heightPct }
                    );
                  } else {
                    handleUpdateShape(shapeId, patch);
                  }
                }}
                onResizeText={(textId, patch) => {
                  const textObj = (activeScene?.textOverlays || []).find((t) => t.id === textId);
                  if (textObj && (textObj.keyframes?.length ?? 0) > 0 && patch.xPct != null) {
                    handleUpsertKeyframeAtTime(
                      textId,
                      { x: patch.xPct },
                      undefined,
                      false,
                      true,
                      { widthPct: patch.widthPct }
                    );
                  } else {
                    handleUpdateTextOverlay(textId, patch);
                  }
                }}
                onResizeTextScale={(textId, scale) =>
                  handleUpsertKeyframeAtTime(textId, { scale }, undefined, false, true)
                }
                onResizeTextScaleRatios={(textId, scale, scaleX, scaleY, xPct, yPct) =>
                  handleUpsertKeyframeAtTime(
                    textId,
                    { scale, scaleX, scaleY, x: xPct, y: yPct },
                    undefined,
                    false,
                    true
                  )
                }
                onResizeSubtitle={(patch) => handleUpdateSubtitle(patch)}
                onResizeLayerScale={(layerId, scale) =>
                  handleUpsertKeyframeAtTime(layerId, { scale }, undefined, false, true)
                }
                onResizeLayerScaleRatios={(layerId, scale, scaleX, scaleY, xPct, yPct) =>
                  handleUpsertKeyframeAtTime(
                    layerId,
                    { scale, scaleX, scaleY, x: xPct, y: yPct },
                    undefined,
                    false,
                    true
                  )
                }
                onDragGroupMembers={handleDragGroupMembers}
                onResizeGroupMembers={handleResizeGroupMembers}
                multiSelection={multiSelection}
                onToggleCanvasSelection={handleToggleCanvasSelection}
                onDragLayerPosition={(layerId, xPct, yPct) =>
                  handleUpsertKeyframeAtTime(layerId, { x: xPct, y: yPct }, undefined, false, true)
                }
                onDragSubtitlePosition={(xPct, yPct) =>
                  handleUpdateSubtitle({ xPct, yPct })
                }
                onDragTitlePosition={(xPct, yPct) => {
                  if (!activeScene) return;
                  const current =
                    (activeScene.textOverlays || []).find((t: any) => t.id === '__title_card__') ?? createDefaultTitleCard(activeScene.title);
                  const kfs = current.keyframes || [];
                  const roundedT = Math.round(localTimeSec * 10) / 10;
                  const existing = kfs.find((k) => Math.abs(k.time - roundedT) < 0.15);
                  let nextKfs: LayerKeyframe[];
                  if (existing) {
                    nextKfs = kfs.map((k) =>
                      k.id === existing.id ? { ...k, x: xPct, y: yPct } : k
                    );
                  } else {
                    const base =
                      kfs.length > 0 ? evaluateKeyframesAtTime(kfs, roundedT) : null;
                    const newKf: LayerKeyframe = {
                      id: `title-kf-${Date.now()}`,
                      time: roundedT,
                      x: xPct,
                      y: yPct,
                      scale: base?.scale ?? 1,
                      rotation: base?.rotationDeg ?? 0,
                      opacity: base?.opacity ?? 1,
                      easing: 'easeInOut',
                    };
                    nextKfs = [...kfs, newKf].sort((a, b) => a.time - b.time);
                  }
                  const nextOverlay = { ...current, id: '__title_card__', enabled: true, xPct, yPct, keyframes: nextKfs };
                  const nextList = (activeScene.textOverlays || []).some((t: any) => t.id === '__title_card__')
                    ? (activeScene.textOverlays || []).map((t: any) => (t.id === '__title_card__' ? { ...t, ...nextOverlay } : t))
                    : [...(activeScene.textOverlays || []), nextOverlay];
                  updateActiveScene({ textOverlays: nextList });
                }}
                onDragTextPosition={(textId, xPct, yPct) => {
                  if (!activeScene) return;
                  handleUpsertKeyframeAtTime(textId, { x: xPct, y: yPct }, undefined, false, true);
                }}
              />
            </div>

            {/* Unified NLE Transport & Stage Quick-Insert Bar */}
            <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#242938] bg-[#11141C] px-3 py-1.5">
              {!canvasFullscreen && (
                <div className="hidden items-center gap-1 xl:flex">
                  {activeWorkspace !== 'subtitle' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAddTextOverlay()}
                        title="Tambah objek teks ke adegan"
                        className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 whitespace-nowrap shrink-0"
                      >
                        <Type className="h-3 w-3" />
                        <span>+ Teks</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddShapeOverlay()}
                        title="Tambah bentuk vektor ke adegan"
                        className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 whitespace-nowrap shrink-0"
                      >
                        <Shapes className="h-3 w-3" />
                        <span>+ Bentuk</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canAddKeyframeFromTransport}
                        onClick={() => {
                          const targetId = selectedShapeId ?? selectedTextId ?? selectedLayerId;
                          if (targetId) {
                            handleUpsertKeyframeAtTime(targetId, {}, localTimeSec, true);
                          } else if (isCameraSelected) {
                            handleUpsertCameraKeyframeAtTime({}, localTimeSec, true);
                            setOpenAnimationNonce((n) => n + 1);
                          }
                        }}
                        title={
                          isCameraSelected
                            ? 'Tambah keyframe kamera di playhead (K)'
                            : 'Tambah keyframe objek terpilih di playhead (K)'
                        }
                        className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-amber-300 transition-colors hover:border-amber-500/60 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <Diamond className="h-3 w-3" />
                        <span>+ KF</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleAddMarkerAtTime(
                        localTimeSec,
                        activeWorkspace === 'subtitle' ? 'subtitle' : 'shot'
                      )
                    }
                    title={
                      activeWorkspace === 'subtitle'
                        ? 'Tambah patokan subtitle di playhead (M / Shift+M)'
                        : 'Tambah patokan shot di playhead (M)'
                    }
                    className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 transition-colors hover:border-amber-500/60 hover:text-amber-300 whitespace-nowrap shrink-0"
                  >
                    <Flag className="h-3 w-3" />
                    <span>{activeWorkspace === 'subtitle' ? '+ Patokan Sub' : '+ Patokan'}</span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSelectScene(Math.max(0, activeSceneIndex - 1))}
                  title="Adegan sebelumnya"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleScrubLocal(localTimeSec - 0.1)}
                  title="Mundur 0.1 detik ([)"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  title={isPlaying ? 'Jeda (Space)' : 'Putar (Space)'}
                  className="inline-flex h-7 items-center gap-1.5 rounded bg-[#6366F1] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#4F46E5] whitespace-nowrap shrink-0"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isPlaying ? 'Jeda' : 'Putar'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleScrubLocal(localTimeSec + 0.1)}
                  title="Maju 0.1 detik (])"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleReplayScene}
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
                  title="Putar ulang adegan ini"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectScene(Math.min(activeProject.scenes.length - 1, activeSceneIndex + 1))}
                  title="Adegan berikutnya"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={activeSceneIndex}
                  onChange={(e) => handleSelectScene(Number(e.target.value))}
                  aria-label="Pilih adegan"
                  className="h-7 max-w-[140px] rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-slate-200 focus:border-[#6366F1] focus:outline-none"
                >
                  {(activeProject?.scenes ?? []).map((sc, idx) => (
                    <option key={sc.id} value={idx}>
                      #{String(idx + 1).padStart(2, '0')} {sc.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setLoopMode((prev) => (prev === 'scene' ? 'off' : 'scene'))}
                  aria-pressed={loopMode === 'scene'}
                  title="Ulangi pemutaran adegan ini terus-menerus"
                  className={`inline-flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-[10px] font-medium transition-colors whitespace-nowrap ${
                    loopMode === 'scene'
                      ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-200'
                      : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  <Repeat1 className="h-3.5 w-3.5" />
                  <span>Loop Adegan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLoopMode((prev) => (prev === 'all' ? 'off' : 'all'))}
                  aria-pressed={loopMode === 'all'}
                  title="Ulangi pemutaran seluruh adegan proyek"
                  className={`inline-flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-[10px] font-medium transition-colors whitespace-nowrap ${
                    loopMode === 'all'
                      ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-200'
                      : 'border-[#242938] bg-[#181C27] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" />
                  <span>Loop Semua</span>
                </button>
                <select
                  value={playbackRate}
                  onChange={(e) => handleChangePlaybackRate(Number(e.target.value))}
                  aria-label="Kecepatan putar"
                  title="Kecepatan pemutaran"
                  className="h-7 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[10px] font-medium text-slate-200 focus:border-[#6366F1] focus:outline-none"
                >
                  <option value={0.25}>0.25x</option>
                  <option value={0.5}>0.5x</option>
                  <option value={0.75}>0.75x</option>
                  <option value={1}>1.0x</option>
                  <option value={1.25}>1.25x</option>
                  <option value={1.5}>1.5x</option>
                  <option value={2}>2.0x</option>
                </select>
                <span className="font-mono text-[11px] tabular-nums text-amber-300">
                  {formatMonitorTimecode(localTimeSec)}
                  <span className="text-slate-500"> / {formatMonitorTimecode(activeSceneEffectiveDuration)}</span>
                </span>
                <span className="hidden font-mono text-[10px] tabular-nums text-slate-500 sm:inline">
                  ({formatMonitorTimecode(globalTimeSec)} / {formatMonitorTimecode(totalDurationSec)})
                </span>
                <button
                  type="button"
                  onClick={() => setShortcutHelpOpen(true)}
                  title="Pintasan keyboard (?)"
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-100"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
  );

  const timelineDockNode = (
      <div
        ref={dockRef}
        className={
          timelineFullscreen
            ? 'fixed inset-0 z-50 flex w-full flex-col bg-[#11141C]'
            : layoutMode === 'canvas-left' || layoutMode === 'subtitle'
              ? 'flex w-full shrink-0 flex-col border-t border-[#242938] bg-[#11141C]'
              : 'sticky bottom-0 z-30 flex w-full shrink-0 flex-col border-t border-[#242938] bg-[#11141C] lg:static'
        }
        style={timelineFullscreen || dockHidden ? undefined : { height: dockHeight }}
      >
        {dockHidden ? (
          <div className="flex w-full items-center justify-between gap-3 bg-[#11141C] px-3 py-1.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectScene(Math.max(0, activeSceneIndex - 1))}
                aria-label="Adegan Sebelumnya"
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-200 hover:bg-slate-800"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex h-7 items-center gap-1.5 rounded bg-[#6366F1] px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#4F46E5]"
              >
                {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{isPlaying ? 'Jeda' : 'Putar'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectScene(Math.min(activeProject.scenes.length - 1, activeSceneIndex + 1))}
                aria-label="Adegan Berikutnya"
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-200 hover:bg-slate-800"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono text-[10px] tabular-nums text-slate-400">
                {formatMonitorTimecode(globalTimeSec)} / {formatMonitorTimecode(totalDurationSec)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDockHidden(false)}
              title="Tampilkan kembali dock timeline"
              className="inline-flex h-7 items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
            >
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Tampilkan Timeline</span>
            </button>
          </div>
        ) : (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Ubah tinggi dock timeline"
              title={timelineFullscreen ? 'Mode layar penuh timeline' : 'Tarik untuk mengubah tinggi dock · klik dua kali untuk layar penuh'}
              onPointerDown={timelineFullscreen ? undefined : beginDockResize}
              onDoubleClick={timelineFullscreen ? undefined : () => setTimelineFullscreen(true)}
              className={`group relative flex h-5 w-full shrink-0 touch-none select-none items-center justify-center border-b border-[#242938] bg-[#141824] ${timelineFullscreen ? '' : 'cursor-row-resize'}`}
            >
              <span className="h-1 w-14 rounded-full bg-slate-600 transition-colors group-hover:bg-[#6366F1]" />
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setTimelineFullscreen((v) => {
                  const next = !v;
                  if (next) setDockHidden(false);
                  return next;
                })}
                aria-label={timelineFullscreen ? 'Keluar layar penuh timeline' : 'Layar penuh timeline'}
                title={timelineFullscreen ? 'Keluar layar penuh' : 'Layar penuh timeline'}
                className="absolute right-8 top-1/2 inline-flex h-4 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[#181C27] hover:text-indigo-300"
              >
                {timelineFullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setDockHidden(true)}
                aria-label="Sembunyikan timeline"
                title="Sembunyikan timeline"
                className="absolute right-2 top-1/2 inline-flex h-4 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[#181C27] hover:text-indigo-300"
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 pb-1">
              <TimelinePanel
                scenes={activeProject.scenes}
                spans={spans}
                totalDurationSec={totalDurationSec}
                globalTimeSec={globalTimeSec}
                activeSceneIndex={activeSceneIndex}
                localTimeSec={localTimeSec}
                activeSceneDuration={
                  activeSpan?.durationSec ??
                  getEffectiveSceneDuration(
                    activeScene,
                    activeProject.audioSettings.autoFitSceneDuration
                  )
                }
                isPlaying={isPlaying}
                loopMode={loopMode}
                playbackRate={playbackRate}
                onChangePlaybackRate={handleChangePlaybackRate}
                selectedLayer={timelineSelectedLayer as any}
                selectedTextId={selectedTextId}
                selectedShapeId={selectedShapeId}
                selectedKeyframeId={selectedKeyframeId}
                onSelectLayerId={(id: string) => { setSelectedLayerId(id); setSelectedTextId(null); setSelectedShapeId(null); setSelectedAudioId(null); setActiveTab('layers'); }}
                onSelectTextId={(id: string) => { setSelectedTextId(id); setSelectedLayerId(null); setSelectedShapeId(null); setSelectedAudioId(null); setActiveTab('text'); }}
                onSelectShapeId={(id: string) => { setSelectedShapeId(id); setSelectedLayerId(null); setSelectedTextId(null); setSelectedAudioId(null); setActiveTab('shape'); }}
                onSelectGroupId={(id: string) => { setSelectedGroupId(id); setSelectedLayerId(null); setSelectedTextId(null); setSelectedShapeId(null); setSelectedAudioId(null); setActiveTab('group'); }}
                onSelectAudioId={(id: string) => { setSelectedLayerId(null); setSelectedTextId(null); setSelectedAudioId(id); setActiveTab('audio'); }}
                onUpdateAudioObject={handleUpdateAudioObject}
                onUpdateObjectVisibility={(objectId, type, patch) => {
                  if (type === 'layer') {
                    handleUpdateLayer(objectId, patch as any);
                  } else if (type === 'shape') {
                    handleUpdateShape(objectId, patch as any);
                  } else {
                    handleUpdateTextOverlay(objectId, patch as any);
                  }
                }}
                onToggleObjectVisible={(type, id) => {
                  if (type === 'layer') {
                    const layer = activeScene?.layers.find((l) => l.id === id);
                    handleUpdateLayer(id, { visible: !(layer?.visible ?? true) } as any);
                  } else {
                    const t = activeScene?.textOverlays?.find((o: any) => o.id === id);
                    if (t) handleUpdateTextOverlay(id, { enabled: !t.enabled } as any);
                  }
                }}
                onToggleAudioMute={(id) => {
                  const a = (activeScene?.audioObjects || []).find((o: any) => o.id === id);
                  if (a) handleUpdateAudioObject(id, { muted: !a.muted });
                }}
                onDeleteObject={(type, id) => {
                  if (type === 'layer') handleDeleteLayer(id);
                  if (type === 'text') handleDeleteTextOverlay(id);
                  if (type === 'shape') handleDeleteShape(id);
                  if (type === 'audio') handleDeleteAudioObject(id);
                }}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onReplayScene={handleReplayScene}
                onReorderObject={handleReorderTimelineObject}
                onChangeLoopMode={setLoopMode}
                onScrubGlobal={handleScrubGlobal}
                onScrubLocal={handleScrubLocal}
                onSelectScene={handleSelectScene}
                onAddKeyframeAtCurrent={() => {
                  if (selectedShapeId) handleUpsertKeyframeAtTime(selectedShapeId, {}, undefined, true);
                  else if (selectedTextId) handleUpsertKeyframeAtTime(selectedTextId, {}, undefined, true);
                  else if (selectedLayer) handleUpsertKeyframeAtTime(selectedLayer.id, {}, undefined, true);
                }}
                onAddKeyframeAtTime={(objectId, timeSec) => {
                  handleUpsertKeyframeAtTime(objectId, {}, timeSec, true);
                }}
                onUpdateKeyframeTime={handleUpdateKeyframeTime}
                onResetKeyframes={() => {
                  if (selectedLayer) handleResetKeyframes(selectedLayer.id);
                }}
                onClearKeyframes={handleClearKeyframes}
                onSelectKeyframe={(kf) => setSelectedKeyframeId(kf.id)}
                onDeleteKeyframe={handleDeleteKeyframe}
                onUpdateSubtitleCues={handleUpdateSubtitleCues}
                markers={activeScene?.markers ?? []}
                onAddMarkerAtTime={handleAddMarkerAtTime}
                onAddMarkersBatch={handleAddMarkersBatch}
                onUpdateMarker={handleUpdateMarker}
                onDeleteMarker={handleDeleteMarker}
                onJumpStop={handleJumpTimelineStop}
                isCameraSelected={isCameraSelected}
                selectedCameraKfId={selectedCameraKfId}
                onSelectCamera={() => {
                  setMultiSelection([]);
                  setSelectedLayerId(null);
                  setSelectedTextId(null);
                  setSelectedShapeId(null);
                  setSelectedAudioId(null);
                  setSelectedGroupId(null);
                  setActiveTab('scene');
                  setOpenAnimationNonce((n) => n + 1);
                }}
                onAddCameraKeyframeAtTime={(timeSec) => {
                  handleUpsertCameraKeyframeAtTime({}, timeSec, true);
                  setOpenAnimationNonce((n) => n + 1);
                }}
                onUpdateCameraKeyframeTime={handleUpdateCameraKeyframeTime}
                onSelectCameraKeyframe={(kf) => {
                  setSelectedCameraKfId(kf.id);
                  setOpenAnimationNonce((n) => n + 1);
                }}
                onDeleteCameraKeyframe={handleDeleteCameraKeyframe}
                onClearCameraKeyframes={handleClearCameraKeyframes}
                onUpdateTransitionDuration={handleChangeTransitionDuration}
                autoKeyframe={autoKeyframe}
                onToggleAutoKeyframe={() => setAutoKeyframe((v) => !v)}
                onToggleGroupCollapsed={(groupId) => {
                  const group = (activeProject.scenes[activeSceneIndex]?.groups || []).find(
                    (g) => g.id === groupId
                  );
                  if (group) handleUpdateGroup(groupId, { collapsed: !group.collapsed });
                }}
                onKeyframeSelect={() => setOpenAnimationNonce((n) => n + 1)}
                onAddGroupKeyframeAtTime={handleAddGroupKeyframeAtTime}
                onUpdateGroupKeyframeTime={handleUpdateGroupKeyframeTime}
                onDeleteGroupKeyframeAtTime={handleDeleteGroupKeyframeAtTime}
                subtitleOnly={activeWorkspace === 'subtitle' && !timelineShowAllTracks}
                workspaceFocusKind={
                  activeWorkspace === 'subtitle'
                    ? 'subtitle'
                    : activeWorkspace === 'animation'
                      ? 'animation'
                      : null
                }
                focusMode={
                  timelineShowAllTracks
                    ? 'all'
                    : activeWorkspace === 'subtitle'
                      ? 'subtitle'
                      : activeWorkspace === 'animation'
                        ? 'animation'
                        : 'all'
                }
                showAllTracks={timelineShowAllTracks}
                onToggleShowAllTracks={() => setTimelineShowAllTracks((v) => !v)}
                snapEnabled={snapEnabled}
                onToggleSnap={() => setSnapEnabled((v) => !v)}
              />
            </div>
          </>
        )}
      </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#090B10] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Calm 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#242938] bg-[#11141C]">
        <div className="flex h-12 w-full items-center justify-between gap-6 px-4">
          {/* Zone 1: Brand + Project Switcher + Subtle History */}
          <div className="flex min-w-0 shrink-0 items-center gap-2.5">
            <span className="font-serif text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
              Kronik Studio
            </span>
            <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
              /
            </span>
            <button
              type="button"
              onClick={() => openProjectModal('list')}
              className="hidden max-w-[190px] items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-[#181C27] hover:text-slate-100 sm:inline-flex"
              title="Daftar & ganti proyek (Ctrl+O)"
            >
              <span className="truncate">{activeProject.title}</span>
              <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
            </button>
            {(saveLabel === 'Menyimpan...' || saveLabel === 'Gagal simpan' || saveFlash) && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] whitespace-nowrap ${
                  saveLabel === 'Gagal simpan'
                    ? 'text-rose-400'
                    : saveFlash
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                }`}
              >
                {saveLabel === 'Menyimpan...' && (
                  <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
                )}
                {saveLabel === 'Menyimpan...'
                  ? 'Menyimpan…'
                  : saveFlash
                    ? 'Tersimpan'
                    : 'Gagal simpan'}
              </span>
            )}
            <div className="hidden items-center gap-0.5 pl-1 md:flex">
              <button
                type="button"
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-[#181C27] hover:text-slate-100"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-[#181C27] hover:text-slate-100"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Zone 2: Clean Workflow Navigation */}
          <nav
            aria-label="Alur kerja editor"
            role="tablist"
            className="hidden items-center gap-0.5 md:flex"
          >
            {(
              [
                { id: 'simple', label: 'Buat Cepat', title: 'Mode Simpel 1-Klik: Input Topik hingga Preview Siap Putar' },
                { id: 'prep', label: 'Persiapan', title: 'Checklist Persiapan Aset, Narasi, VO & Subtitle' },
                { id: 'assembly', label: 'Naskah', title: 'Workspace Naskah & Storyboard' },
                { id: 'studio', label: 'Studio', title: 'Workspace Studio (3 Kolom)' },
                { id: 'animation', label: 'Animasi', title: 'Workspace Animasi & Keyframe' },
                { id: 'subtitle', label: 'Subtitle', title: 'Workspace Subtitle & Cue' },
                { id: 'audio', label: 'Audio', title: 'Workspace Audio & Mixing' },
                { id: 'export', label: 'Ekspor', title: 'Workspace Review & Ekspor' },
              ] as const
            ).map((ws) => {
              const isActive = activeWorkspace === ws.id && layoutMode !== 'canvas-left';
              return (
                <button
                  key={ws.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  title={ws.title}
                  onClick={() => applyWorkspace(ws.id)}
                  className={`inline-flex h-8 items-center rounded-md px-2.5 lg:px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#1B2030] text-slate-100'
                      : 'text-slate-400 hover:bg-[#181C27]/70 hover:text-slate-200'
                  }`}
                >
                  {ws.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Quiet Utilities + Single Primary CTA */}
          <div ref={topMenuRef} className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const targetScene = activeScene ?? activeProject.scenes[0];
                if (!targetScene) return;
                setVisualSearchGenModal({
                  open: true,
                  sceneId: targetScene.id,
                  defaultTab: 'news',
                  targetLabel: targetScene.title,
                });
              }}
              title="Cari Berita Terkini & Foto (Indonesia & Dunia)"
              className="hidden h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200 sm:inline-flex whitespace-nowrap shrink-0"
            >
              <Newspaper className="h-3.5 w-3.5 text-indigo-300" />
              <span className="hidden xl:inline">Berita &amp; Foto</span>
            </button>

            <button
              type="button"
              onClick={() => setChatOpen((v) => !v)}
              aria-pressed={chatOpen}
              title="Buka / tutup Asisten AI"
              className={`hidden h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors sm:inline-flex whitespace-nowrap shrink-0 ${
                chatOpen
                  ? 'bg-[#1B2030] text-indigo-300'
                  : 'text-slate-300 hover:bg-[#181C27] hover:text-slate-100'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Asisten AI</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenTopMenu((v) => (v === 'more' ? null : 'more'))}
                aria-haspopup="menu"
                aria-expanded={openTopMenu === 'more'}
                aria-label="Menu proyek, tampilan, dan alat"
                title="Menu proyek, tampilan & alat"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  openTopMenu === 'more'
                    ? 'bg-[#1B2030] text-slate-100'
                    : 'text-slate-400 hover:bg-[#181C27] hover:text-slate-100'
                }`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {openTopMenu === 'more' && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-1.5 w-60 rounded-lg border border-[#242938] bg-[#141824] p-1.5 shadow-2xl"
                >
                  <p className="px-2.5 py-1 text-[10px] font-semibold text-slate-500">Proyek & Berkas</p>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openProjectModal('create');
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <Plus className="h-3.5 w-3.5 text-slate-400" /> Proyek Baru
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openProjectModal('list');
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-slate-400" /> Daftar Proyek…
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void handleManualSave();
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <span className="flex items-center gap-2">
                      <Save className="h-3.5 w-3.5 text-slate-400" /> Simpan Sekarang
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">Ctrl+S</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportModalOpen(true);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <Upload className="h-3.5 w-3.5 text-slate-400" /> Impor JSON
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleExportProjectJson();
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-400" /> Ekspor JSON
                  </button>

                  <div className="my-1.5 border-t border-[#242938]" />
                  <p className="px-2.5 py-1 text-[10px] font-semibold text-slate-500">Tampilan & Panel</p>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLeftCollapsed((v) => !v);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <span>Panel Adegan</span>
                    <span className="text-[11px] text-indigo-300">{!leftCollapsed ? '✓' : ''}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRightCollapsed((v) => !v);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <span>Panel Inspector</span>
                    <span className="text-[11px] text-indigo-300">{!rightCollapsed ? '✓' : ''}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDockHidden((v) => !v);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <span>Timeline Bawah</span>
                    <span className="text-[11px] text-indigo-300">{!dockHidden ? '✓' : ''}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      updateActiveProject((p) => ({
                        ...p,
                        aspectRatio: p.aspectRatio === '9:16' ? '16:9' : '9:16',
                      }));
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <span>Rasio Kanvas</span>
                    <span className="font-mono text-[11px] text-slate-400">{activeProject.aspectRatio}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (activeWorkspace === 'export' || activeWorkspace === 'prep' || activeWorkspace === 'simple') setActiveWorkspace('studio');
                      setLayoutMode((m) => (m === 'canvas-left' ? 'default' : 'canvas-left'));
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <span>Layout 2 Kolom</span>
                    <span className="text-[11px] text-indigo-300">
                      {layoutMode === 'canvas-left' ? '✓' : ''}
                    </span>
                  </button>

                  <div className="my-1.5 border-t border-[#242938]" />
                  <p className="px-2.5 py-1 text-[10px] font-semibold text-slate-500">Alat & Ekspor</p>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const targetScene = activeScene ?? activeProject.scenes[0];
                      if (targetScene) {
                        setVisualSearchGenModal({
                          open: true,
                          sceneId: targetScene.id,
                          defaultTab: 'news',
                          targetLabel: targetScene.title,
                        });
                      }
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <Newspaper className="h-3.5 w-3.5 text-indigo-300" /> Berita &amp; Foto Terkini
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAssetLibraryOpen(true);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-slate-400" /> Pustaka Aset
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPromptModalOpen(true);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <Bot className="h-3.5 w-3.5 text-slate-400" /> Prompt AI
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShortcutHelpOpen(true);
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <HelpCircle className="h-3.5 w-3.5 text-slate-400" /> Pintasan Keyboard
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleExportSrt();
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <FileText className="h-3.5 w-3.5 text-slate-400" /> Unduh Subtitle (.srt)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleExportVtt();
                      setOpenTopMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-[#1B2030]"
                  >
                    <FileText className="h-3.5 w-3.5 text-slate-400" /> Unduh Subtitle (.vtt)
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setRenderModalOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#6366F1] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] whitespace-nowrap shrink-0"
            >
              <Film className="h-3.5 w-3.5" />
              <span>Render Video</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile quick bar for Project & Workspace */}
      <div className="flex items-center justify-between gap-3 border-b border-[#242938] bg-[#11141C] px-4 py-1.5 text-xs md:hidden">
        <button
          type="button"
          onClick={() => openProjectModal('list')}
          className="flex min-w-0 items-center gap-1 truncate font-medium text-slate-200 hover:text-indigo-300"
        >
          <span className="truncate">{activeProject.title}</span>
          <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
        </button>
        <select
          value={activeWorkspace}
          onChange={(e) => applyWorkspace(e.target.value as WorkspacePresetId)}
          aria-label="Workspace editor"
          className="h-7 shrink-0 rounded-md border border-[#242938] bg-[#181C27] px-2 text-xs font-medium text-slate-200 focus:border-[#6366F1] focus:outline-none"
        >
          <option value="simple">Buat Cepat</option>
          <option value="prep">Persiapan</option>
          <option value="assembly">Naskah</option>
          <option value="studio">Studio</option>
          <option value="animation">Animasi</option>
          <option value="subtitle">Subtitle</option>
          <option value="audio">Audio</option>
          <option value="export">Ekspor</option>
        </select>
      </div>

      {/* Global Progress Bar & Status HUD (terlihat di semua workspace) */}
      {busyState && (
        <div className="relative z-30 border-b border-indigo-700/40 bg-[#141824] px-4 py-1.5 text-xs text-indigo-200">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
              <span className="truncate font-medium">{busyState.message}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              {typeof busyState.current === 'number' && typeof busyState.total === 'number' && (
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {busyState.current}/{busyState.total}
                </span>
              )}
              {typeof busyState.percent === 'number' && (
                <span className="font-mono text-[11px] font-semibold text-indigo-300 tabular-nums">
                  {Math.round(busyState.percent)}%
                </span>
              )}
              {batchRunning && (
                <button
                  type="button"
                  onClick={() => { batchCancelRef.current = true; }}
                  className="rounded border border-rose-500/40 bg-rose-950/60 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/70"
                >
                  Batalkan
                </button>
              )}
            </div>
          </div>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#090B10]">
            {typeof busyState.percent === 'number' ? (
              <div
                className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-150 will-change-transform"
                style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, busyState.percent / 100))})` }}
              />
            ) : (
              <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
            )}
          </div>
        </div>
      )}

      {/* Main Docked NLE Workstation */}
      <main
        className={
          (layoutMode === 'canvas-left' || layoutMode === 'subtitle')
            ? 'relative flex w-full min-h-0 flex-1 flex-col gap-0 lg:flex-row'
            : 'relative flex w-full min-h-0 flex-1 flex-col'
        }
      >
        {activeWorkspace === 'simple' && layoutMode === 'default' ? (
          <QuickCreatePane
            providers={providers}
            running={quickRunning}
            stages={quickStages}
            overallPercent={quickOverallPercent}
            elapsedSec={quickElapsedSec}
            errorMessage={quickError}
            createdProjectTitle={quickCreatedProjectTitle}
            previewReady={
              quickPreviewReady &&
              (!quickCreatedProjectId || activeProject.id === quickCreatedProjectId)
            }
            previewStats={quickPreviewStats}
            previewAspectRatio={activeProject.aspectRatio || quickResultAspectRatio}
            previewStageNode={
              activeScene ? (
                <StageViewport
                  scene={activeScene}
                  previousScene={
                    activeSceneIndex > 0
                      ? activeProject.scenes[activeSceneIndex - 1] ?? null
                      : null
                  }
                  previousSceneLocalTimeSec={
                    activeSceneIndex > 0
                      ? spans[activeSceneIndex - 1]?.durationSec ?? 0
                      : 0
                  }
                  aspectRatio={activeProject.aspectRatio}
                  localTimeSec={localTimeSec}
                  isPlaying={isPlaying}
                  playbackRate={playbackRate}
                  globalTimeRef={globalTimeRef}
                  sceneStartSec={activeSpan?.startSec ?? 0}
                  sceneDurationSec={activeSpan?.durationSec ?? activeScene.durationSec}
                  selectedLayerId={null}
                  selectedTextId={null}
                  selectedShapeId={null}
                  selectedGroupId={null}
                  activeTab="scene"
                  stageZoom="fit"
                  compactPreview
                  showGuides={false}
                  showSafeZones={false}
                  cameraEditMode={false}
                  onSelectLayer={() => {}}
                  onSelectText={() => {}}
                  onDragLayerPosition={() => {}}
                  onDragTextPosition={() => {}}
                  onDragSubtitlePosition={() => {}}
                  onDragTitlePosition={() => {}}
                />
              ) : null
            }
            isPlaying={isPlaying}
            globalTimeSec={globalTimeSec}
            totalDurationSec={totalDurationSec}
            sceneLabels={activeProject.scenes.map((sc, idx) => ({
              index: idx,
              title: sc.title,
              startSec: spans[idx]?.startSec ?? 0,
            }))}
            activeSceneIndex={activeSceneIndex}
            repairingMissing={quickRepairingMissing}
            renderRunning={quickRenderRunning}
            renderProgress={quickRenderProgress}
            renderMessage={quickRenderMessage}
            renderEtaSec={quickRenderEtaSec}
            resultVideoUrl={quickResultVideoUrl}
            resultFormat={quickResultFormat}
            attachedNewsSources={attachedNewsSources}
            attachedNewsTopic={attachedNewsTopic}
            attachedNewsPresetId={attachedNewsPresetId}
            attachedNewsMode={attachedNewsMode}
            onRemoveAttachedNewsSource={(url) =>
              setAttachedNewsSources((prev) => prev.filter((item) => item.url !== url))
            }
            onClearAttachedNewsSources={() => {
              setAttachedNewsSources([]);
              setAttachedNewsTopic(null);
            }}
            onOpenNewsPicker={() => {
              const fallbackScene = activeScene ?? activeProject.scenes[0];
              setVisualSearchGenModal({
                open: true,
                sceneId: fallbackScene?.id || 'scene-1',
                defaultTab: 'news',
                pickerMode: 'news-kronik',
                targetLabel: 'Riset Berita untuk Video Kronik',
              });
            }}
            onStartPipeline={handleRunQuickCreatePipeline}
            onCancelPipeline={handleCancelQuickCreatePipeline}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeekGlobal={handleScrubGlobal}
            onSelectScene={(idx) => {
              const targetSpan = spans[idx];
              if (targetSpan) {
                handleScrubGlobal(targetSpan.startSec);
              } else {
                handleSelectScene(idx);
              }
            }}
            onRepairMissing={handleRepairQuickCreateMissing}
            onStartManualRender={handleStartQuickManualRender}
            onCancelManualRender={handleCancelQuickManualRender}
            onOpenInStudio={() => {
              setIsPlaying(false);
              applyWorkspace('studio');
            }}
            onDownloadSrt={handleExportSrt}
          />
        ) : activeWorkspace === 'prep' && layoutMode === 'default' ? (
          <PrepWorkspacePane
            project={activeProject}
            activeSceneIndex={activeSceneIndex}
            batchRunning={batchRunning}
            busyMessage={busyMessage}
            busyPercent={busyPercent}
            errorMessage={errorMessage}
            onClearError={() => setErrorMessage(null)}
            onSelectScene={handleSelectScene}
            onJumpToWorkspace={(sceneIdx, workspace, tab) => {
              handleSelectScene(sceneIdx);
              applyWorkspace(workspace);
              if (tab) setActiveTab(tab);
            }}
            onUpdateSceneById={handleUpdateSceneById}
            onUploadSceneVisual={handleUploadSceneVisualForScene}
            onGenerateSceneVisual={handleGenerateSceneVisualForScene}
            onOpenAssetLibraryForScene={(sceneId, layerId, shotId, cueOpts) => {
              setAssetPickerTarget({
                sceneId,
                layerId,
                shotId,
                ...(cueOpts
                  ? {
                      cueId: cueOpts.cueId,
                      cueStartSec: cueOpts.cueStartSec,
                      cueEndSec: cueOpts.cueEndSec,
                      audioOnly: cueOpts.audioOnly,
                    }
                  : {}),
              });
              setAssetLibraryOpen(true);
            }}
            objectTemplates={objectTemplates.map((t) => ({
              id: t.id,
              name: t.name,
              objectCount: t.payload.objects.length,
              aspectRatio: activeProject.aspectRatio,
              previewObjects: t.payload.objects,
            }))}
            onUploadCueVisualObject={handleUploadCueVisualObject}
            onUploadCueAudioObject={handleUploadCueAudioObject}
            onInsertObjectTemplateForCue={handleInsertObjectTemplateForCue}
            onRemoveCueAttachment={handleRemoveCueAttachment}
            onUploadSceneVo={handleUploadVoForScene}
            onGenerateSceneTts={handleGenerateTtsForScene}
            onSyncSceneSubtitle={handleSyncSceneWithTts}
            onImportSubtitleFile={handleImportSubtitleFileForTarget}
            onUploadBgm={handleUploadBgm}
            onBatchGenerateTts={(onlyMissing = true) => handleBatchGenerateAllTts(onlyMissing)}
            onApplyCachedAudioToScene={handleApplyCachedAudioToScene}
            onApplySavedNarration={handleApplySavedNarrationToProject}
            onBatchGenerateVisuals={handleBatchGenerateAllShotVisuals}
            onAutoFixProject={handleAutoFixProject}
            onEnableAllSubtitles={handleEnableAllSubtitles}
            onAddScene={handleAddScene}
            providers={providers}
            onUpdateProject={(patch) => updateActiveProject((proj) => ({ ...proj, ...patch }))}
            onOpenVisualSearchGen={(opts) => {
              setVisualSearchGenModal({
                open: true,
                sceneId: opts.sceneId,
                layerId: opts.layerId,
                shotId: opts.shotId,
                defaultTab: opts.defaultTab || 'search',
                initialQuery: opts.initialQuery,
                initialPrompt: opts.initialPrompt,
                targetLabel: opts.targetLabel,
              });
            }}
            onOpenManualAudioSplit={(opts) =>
              setManualSplitModal({
                open: true,
                audioUrl: opts?.audioUrl ?? null,
                cacheKey: opts?.cacheKey ?? null,
              })
            }
          />
        ) : (layoutMode === 'canvas-left' || layoutMode === 'subtitle') ? (
            <>
              <div
                className={`flex min-h-0 min-w-0 flex-1 flex-col border-b border-[#242938] lg:h-full lg:flex-none lg:border-b-0 lg:border-r lg:max-w-[calc(100%-360px)] ${
                  activeProject.aspectRatio === '9:16'
                    ? 'lg:aspect-[9/16]'
                    : 'lg:aspect-[16/9]'
                }`}
              >
                {canvasNode}
              </div>
              <div className="flex min-h-0 w-full shrink-0 flex-col bg-[#11141C] lg:min-w-[320px] lg:flex-1 lg:shrink">
                {(leftCollapsed || rightCollapsed) && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#242938] bg-[#141824] px-2 py-1">
                    {leftCollapsed && (
                      <button
                        type="button"
                        onClick={() => setLeftCollapsed(false)}
                        className="inline-flex h-7 items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/50 hover:text-indigo-300"
                      >
                        <PanelLeftOpen className="h-3.5 w-3.5" />
                        <span>Panel Adegan</span>
                      </button>
                    )}
                    {rightCollapsed && (
                      <button
                        type="button"
                        onClick={() => setRightCollapsed(false)}
                        className="inline-flex h-7 items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/50 hover:text-indigo-300"
                      >
                        <PanelRightOpen className="h-3.5 w-3.5" />
                        <span>Panel Inspector</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                  {!leftCollapsed && (
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-[#242938] lg:border-b-0 lg:border-r">
                      {sceneRailNode}
                    </div>
                  )}
                  {!rightCollapsed && (
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                      {activeWorkspace === 'export'
                        ? reviewExportNode
                        : activeWorkspace === 'subtitle'
                          ? subtitleWorkspaceNode
                          : inspectorNode}
                    </div>
                  )}
                </div>
                {timelineDockNode}
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:items-stretch">
              {leftCollapsed ? (
                <div className="hidden w-8 shrink-0 flex-col items-center border-r border-[#242938] bg-[#11141C] py-2 lg:flex">
                  <button
                    type="button"
                    onClick={() => setLeftCollapsed(false)}
                    title="Tampilkan panel adegan (Ctrl+B)"
                    aria-label="Tampilkan panel adegan"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
                  >
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div
                    style={{ ['--left-pane-w' as string]: `${leftPaneWidth}px` }}
                    className="flex min-h-0 w-full flex-col border-b border-[#242938] bg-[#11141C] lg:h-full lg:w-[var(--left-pane-w)] lg:shrink-0 lg:border-b-0"
                  >
                    {sceneRailNode}
                  </div>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Ubah lebar panel adegan"
                    title="Tarik untuk mengubah lebar panel · klik dua kali untuk ukuran awal"
                    onPointerDown={beginLeftPaneResize}
                    onDoubleClick={() => setLeftPaneWidth(DEFAULT_LEFT_PANE_WIDTH)}
                    className="hidden w-1 shrink-0 cursor-col-resize bg-[#242938] transition-colors hover:bg-[#6366F1] lg:block"
                  />
                </>
              )}

              {canvasNode}

              {rightCollapsed ? (
                <div className="hidden w-8 shrink-0 flex-col items-center border-l border-[#242938] bg-[#11141C] py-2 lg:flex">
                  <button
                    type="button"
                    onClick={() => setRightCollapsed(false)}
                    title="Tampilkan panel inspector (Ctrl+Shift+B)"
                    aria-label="Tampilkan panel inspector"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
                  >
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Ubah lebar panel inspector"
                    title="Tarik untuk mengubah lebar panel · klik dua kali untuk ukuran awal"
                    onPointerDown={beginRightPaneResize}
                    onDoubleClick={() => setRightPaneWidth(DEFAULT_RIGHT_PANE_WIDTH)}
                    className="hidden w-1 shrink-0 cursor-col-resize bg-[#242938] transition-colors hover:bg-[#6366F1] lg:block"
                  />
                  <div
                    style={{ ['--right-pane-w' as string]: `${rightPaneWidth}px` }}
                    className="flex min-h-0 w-full flex-col border-t border-[#242938] bg-[#11141C] lg:h-full lg:w-[var(--right-pane-w)] lg:shrink-0 lg:border-t-0"
                  >
                    {activeWorkspace === 'export'
                      ? reviewExportNode
                      : activeWorkspace === 'subtitle'
                        ? subtitleWorkspaceNode
                        : inspectorNode}
                  </div>
                </>
              )}
            </div>
          )}
      </main>
      <AiChatBox
        project={activeProject}
        activeSceneIndex={activeSceneIndex}
        objectTemplates={objectTemplates.map((t) => ({
          id: t.id,
          name: t.name,
          objectCount: t.payload.objects.length,
        }))}
        onSend={handleAssistantSend}
        open={chatOpen}
        onOpenChange={setChatOpen}
      />

      {layoutMode === 'default' && activeWorkspace !== 'prep' && activeWorkspace !== 'simple' && timelineDockNode}

      <ProjectModal
        isOpen={projectModalOpen}
        projects={projects}
        activeProjectId={activeProject.id}
        providers={providers}
        initialSection={projectModalSection}
        onClose={() => setProjectModalOpen(false)}
        onSelectProject={async (id) => {
          const targetProj = projects.find((p) => p.id === id);
          setIsPlaying(false);
          setBusyState({
            message: targetProj
              ? `Memuat proyek "${targetProj.title}"...`
              : 'Memuat proyek...',
            percent: 35,
          });
          try {
            await flushPendingSave();
            setBusyState({
              message: targetProj
                ? `Menyiapkan adegan "${targetProj.title}"...`
                : 'Menyiapkan adegan proyek...',
              percent: 80,
            });
            setActiveProjectId(id);
            setActiveSceneIndex(0);
            setGlobalTimeSec(0);
            await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
          } finally {
            setBusyState(null);
          }
        }}
        onCreateBlankProject={handleCreateBlankProject}
        onCreateTemplateProject={handleCreateTemplateProject}
        onCreateAiProject={handleCreateAiProject}
        onCreateFromPlainNarration={handleCreateFromPlainNarration}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        activeProject={activeProject}
        onApplyTemplateProject={handleApplyTemplateProject}
      />

      <RenderModal
        isOpen={renderModalOpen}
        project={activeProject}
        activeScene={activeScene}
        onAutoFixProject={handleAutoFixProject}
        onClose={() => setRenderModalOpen(false)}
      />
      {promptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-lg border border-[#242938] bg-[#11141C] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Prompt AI Master (copy)</h2>
              <button
                type="button"
                onClick={() => { setPromptModalOpen(false); setPromptCopyNote(null); }}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>
            <textarea
              readOnly
              value={MASTER_AI_PROMPT}
              className="mb-3 h-96 w-full resize-none rounded border border-[#242938] bg-[#090B10] p-2 text-xs text-slate-200"
            />
            <button
              type="button"
              onClick={async () => {
                setPromptCopyStatus('loading');
                setPromptCopyNote(null);
                let ok = false;
                try {
                  if (navigator.clipboard && window.isSecureContext) {
                    await navigator.clipboard.writeText(MASTER_AI_PROMPT);
                    ok = true;
                  }
                } catch {
                  ok = false;
                }
                if (!ok) {
                  try {
                    const ta = document.createElement('textarea');
                    ta.value = MASTER_AI_PROMPT;
                    ta.style.position = 'fixed';
                    ta.style.left = '-9999px';
                    ta.style.top = '0';
                    document.body.appendChild(ta);
                    ta.focus();
                    ta.select();
                    ok = document.execCommand('copy');
                    document.body.removeChild(ta);
                  } catch {
                    ok = false;
                  }
                }
                if (ok) {
                  setPromptCopyStatus('success');
                  setSaveFlash(true);
                  window.setTimeout(() => setSaveFlash(false), 1500);
                  window.setTimeout(() => setPromptCopyStatus('idle'), 2000);
                } else {
                  setPromptCopyStatus('error');
                  setPromptCopyNote('Gagal menyalin otomatis. Silakan pilih teks di kotak lalu tekan Ctrl+C.');
                  window.setTimeout(() => setPromptCopyStatus('idle'), 2500);
                }
              }}
              disabled={promptCopyStatus === 'loading'}
              className="inline-flex h-9 items-center justify-center rounded border border-[#6366F1]/50 bg-[#6366F1]/15 px-3 text-xs font-semibold text-indigo-300 hover:bg-[#6366F1]/25"
            >
              {promptCopyStatus === 'loading'
                ? 'Menyalin...'
                : promptCopyStatus === 'success'
                  ? 'Tersalin ✓'
                  : promptCopyStatus === 'error'
                    ? 'Gagal ✗'
                    : 'Copy Prompt'}
            </button>
            {promptCopyNote && (
              <p className="mt-2 text-xs text-amber-300">{promptCopyNote}</p>
            )}
          </div>
        </div>
      )}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="flex w-full max-w-2xl flex-col rounded-lg border border-[#242938] bg-[#11141C] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportTab('json')}
                  className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                    importTab === 'json'
                      ? 'bg-[#6366F1] text-white'
                      : 'bg-[#181C27] text-slate-300 hover:text-white'
                  }`}
                >
                  Impor JSON / Blueprint
                </button>
                <button
                  type="button"
                  onClick={() => setImportTab('narration')}
                  className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                    importTab === 'narration'
                      ? 'bg-[#6366F1] text-white'
                      : 'bg-[#181C27] text-slate-300 hover:text-white'
                  }`}
                >
                  Tempel Narasi Polos (1-Klik)
                </button>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>
            {importTab === 'json' ? (
              <>
                <p className="mb-2 text-xs text-slate-400">
                  Tempel JSON proyek di bawah, atau pilih file .json. Naskah produksi
                  (&quot;scenes&quot; berisi &quot;shots&quot;) otomatis diubah menjadi adegan, shot, kamera, subtitle, dan patokan waktu.
                </p>
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="{ ... }"
                  className="mb-3 h-64 w-full resize-none rounded border border-[#242938] bg-[#090B10] p-2 text-xs text-slate-200"
                />
                <div className="flex items-center justify-between gap-2">
                  <input
                    ref={importFileRef}
                    type="file"
                    accept="application/json,.json"
                    disabled={importBusy}
                    className="text-xs text-slate-300 disabled:opacity-50"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImportProjectJson(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={importBusy || !importText.trim()}
                    onClick={() => void importProjectFromText(importText)}
                    className="inline-flex items-center gap-1.5 rounded bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                  >
                    {importBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{importBusy ? 'Mengimpor...' : 'Import dari Teks'}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Tempel teks narasi polos (pisahkan adegan dengan baris kosong/paragraf). Sistem otomatis memecah menjadi multi-adegan, multi-shot, cue subtitle, patokan waktu, dan animasi kamera.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={narrationImportTitle}
                    onChange={(e) => setNarrationImportTitle(e.target.value)}
                    placeholder="Judul proyek (opsional)"
                    className="sm:col-span-2 rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <select
                    value={narrationImportRatio}
                    onChange={(e) => setNarrationImportRatio(e.target.value as AspectRatioMode)}
                    className="rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="9:16">9:16 Vertikal</option>
                    <option value="16:9">16:9 Lanskap</option>
                  </select>
                </div>
                <textarea
                  value={narrationImportText}
                  onChange={(e) => setNarrationImportText(e.target.value)}
                  placeholder={"Paragraf 1...\n\nParagraf 2...\n\nParagraf 3..."}
                  className="h-52 w-full resize-none rounded border border-[#242938] bg-[#090B10] p-2.5 text-xs leading-relaxed text-slate-200"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={narrationImportAutoTts}
                      onChange={(e) => setNarrationImportAutoTts(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                    />
                    Langsung buat suara TTS &amp; sinkronkan cue subtitle
                  </label>
                  <button
                    type="button"
                    disabled={!narrationImportText.trim() || batchRunning}
                    onClick={async () => {
                      const rawText = narrationImportText.trim();
                      if (!rawText) return;
                      const title = narrationImportTitle.trim() || 'Proyek Narasi Cepat';
                      setImportModalOpen(false);
                      setNarrationImportText('');
                      setNarrationImportTitle('');
                      await handleCreateFromPlainNarration({
                        title,
                        rawText,
                        aspectRatio: narrationImportRatio,
                        autoGenerateTts: narrationImportAutoTts,
                      });
                    }}
                    className="rounded bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-40"
                  >
                    Buat Proyek dari Narasi
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <ShortcutHelpModal
        isOpen={shortcutHelpOpen}
        onClose={() => setShortcutHelpOpen(false)}
      />
      <AssetLibraryModal
        isOpen={assetLibraryOpen}
        onClose={() => {
          setAssetPickerTarget(null);
          setAssetLibraryOpen(false);
        }}
        onInsert={handleInsertAsset}
        visualOnly={Boolean(assetPickerTarget && !assetPickerTarget.audioOnly)}
        audioOnly={Boolean(assetPickerTarget?.audioOnly)}
        targetLabel={(() => {
          if (!assetPickerTarget) return null;
          const scIdx = activeProject.scenes.findIndex((s) => s.id === assetPickerTarget.sceneId);
          const sc = scIdx >= 0 ? activeProject.scenes[scIdx] : undefined;
          if (!sc) return null;
          const scenePrefix = `Adegan ${String(scIdx + 1).padStart(2, '0')} (${sc.title})`;
          if (
            assetPickerTarget.cueId &&
            typeof assetPickerTarget.cueStartSec === 'number' &&
            typeof assetPickerTarget.cueEndSec === 'number'
          ) {
            return `${scenePrefix} · Pecahan Sub (${assetPickerTarget.cueStartSec.toFixed(1)}d–${assetPickerTarget.cueEndSec.toFixed(1)}d)`;
          }
          if (assetPickerTarget.shotId) {
            const sh = (sc.shots || []).find((s) => s.id === assetPickerTarget.shotId);
            if (sh) return `${scenePrefix} · Shot ${sh.label}`;
          }
          return scenePrefix;
        })()}
      />

      {visualSearchGenModal && (() => {
        const modalScene =
          activeProject.scenes.find((s) => s.id === visualSearchGenModal.sceneId) ??
          activeScene ??
          activeProject.scenes[0];
        if (!modalScene) return null;
        const modalLayer = visualSearchGenModal.layerId
          ? modalScene.layers.find((l) => l.id === visualSearchGenModal.layerId)
          : undefined;
        const modalShot = visualSearchGenModal.shotId
          ? (modalScene.shots || []).find((sh) => sh.id === visualSearchGenModal.shotId)
          : undefined;
        return (
          <VisualSearchGenModal
            open={visualSearchGenModal.open}
            onClose={() => setVisualSearchGenModal(null)}
            projectId={activeProject.id}
            sceneId={modalScene.id}
            shotId={visualSearchGenModal.shotId}
            sceneTitle={modalScene.title}
            narrationText={modalScene.narrationText}
            stylePrompt={activeProject.comicStylePrompt}
            aspectRatio={activeProject.aspectRatio}
            providers={providers}
            defaultTab={visualSearchGenModal.defaultTab}
            pickerMode={visualSearchGenModal.pickerMode || 'visual'}
            initialQuery={visualSearchGenModal.initialQuery}
            initialPrompt={visualSearchGenModal.initialPrompt}
            targetLabel={visualSearchGenModal.targetLabel}
            initialFreeProvider={activeProject.freeImageProvider ?? 'auto'}
            initialAiProvider={activeProject.aiImageProvider}
            storyContext={buildVisualStoryContext({
              project: activeProject,
              scene: modalScene,
              layer: modalLayer,
              shot: modalShot,
              shotNarration: visualSearchGenModal.initialPrompt,
            })}
            onChangeFreeProvider={(provider) =>
              updateActiveProject((proj) => ({ ...proj, freeImageProvider: provider }))
            }
            onChangeAiProvider={(provider) =>
              updateActiveProject((proj) => ({ ...proj, aiImageProvider: provider }))
            }
            onApplyImage={(imageUrl, meta) => {
              const targetSceneId = visualSearchGenModal.sceneId;
              const targetLayerId = visualSearchGenModal.layerId;
              const targetShotId = visualSearchGenModal.shotId;
              const targetLabel = visualSearchGenModal.targetLabel;
              updateActiveProject((proj) => ({
                ...proj,
                scenes: proj.scenes.map((sc) => {
                  if (sc.id !== targetSceneId) return sc;
                  const nextSc = applyVisualToScene(sc, {
                    url: imageUrl,
                    mediaType: 'image',
                    labelName: meta?.title?.slice(0, 48) || targetLabel || sc.title,
                    targetLayerId,
                    shotId: targetShotId,
                  }).scene;
                  return resolveSceneLayoutCollisions(nextSc, proj.aspectRatio);
                }),
              }));
            }}
            onApplyImageAsNewLayer={(imageUrl, meta) => {
              const targetSceneId = visualSearchGenModal.sceneId;
              const targetLabel = visualSearchGenModal.targetLabel;
              updateActiveProject((proj) => ({
                ...proj,
                scenes: proj.scenes.map((sc) => {
                  if (sc.id !== targetSceneId) return sc;
                  const applied = applyVisualToScene(sc, {
                    url: imageUrl,
                    mediaType: 'image',
                    labelName: meta?.title?.slice(0, 48) || targetLabel || sc.title,
                    appendAsLayer: true,
                  });
                  return resolveSceneLayoutCollisions(applied.scene, proj.aspectRatio);
                }),
              }));
            }}
            onApplyNewsNarration={(article) => {
              const targetSceneId = visualSearchGenModal.sceneId;
              const dateTag = article.publishedAt
                ? new Date(article.publishedAt).toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : '';
              const nextNarration = [article.title, article.summary].filter(Boolean).join('. ');
              updateActiveProject((proj) => ({
                ...proj,
                scenes: proj.scenes.map((sc) => {
                  if (sc.id !== targetSceneId) return sc;
                  return {
                    ...sc,
                    title: article.title.slice(0, 80),
                    yearLocation: [article.sourceLabel, dateTag].filter(Boolean).join(' · ') || sc.yearLocation,
                    narrationText: nextNarration,
                    comicCaption: article.title.slice(0, 110),
                  };
                }),
              }));
              setVisualSearchGenModal(null);
            }}
            onCreateKronikFromNews={(articles, mode) => {
              if (!articles || articles.length === 0) return;
              const selectedMode: NewsKronikMode = mode || 'auto';
              const firstTitle = articles[0]?.title?.trim() || 'Liputan Berita Terkini';
              const derivedTopic =
                articles.length === 1
                  ? firstTitle
                  : selectedMode === 'chronology'
                    ? `Kronologi: ${firstTitle} (berdasarkan ${articles.length} laporan berita)`
                    : selectedMode === 'multi-perspective'
                      ? `Perbandingan sudut pandang media tentang: ${firstTitle}`
                      : selectedMode === 'daily-digest'
                        ? `Rangkuman berita terkini: ${articles
                            .slice(0, 2)
                            .map((a) => a.title)
                            .join(' & ')}`
                        : `${firstTitle} (${articles.length} sumber berita)`;
              setAttachedNewsSources(articles);
              setAttachedNewsTopic(derivedTopic);
              setAttachedNewsMode(selectedMode);
              setAttachedNewsPresetId((n) => n + 1);
              applyWorkspace('simple');
              setVisualSearchGenModal(null);
            }}
          />
        );
      })()}

      {manualSplitModal?.open && (
        <ManualAudioSplitModal
          isOpen={manualSplitModal.open}
          project={activeProject}
          initialAudioUrl={manualSplitModal.audioUrl}
          initialCacheKey={manualSplitModal.cacheKey}
          onClose={() => setManualSplitModal(null)}
          onApplySplit={handleApplyManualAudioSplit}
        />
      )}

      {initialLoadState.loading && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#090B10]/95 p-6 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#242938] bg-[#11141C] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[#6366F1]/40 bg-[#6366F1]/15">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
            </div>
            <h2 className="font-serif text-lg font-semibold text-slate-100">
              Kronik Studio
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {initialLoadState.message}
            </p>
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#090B10]">
              <div
                className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-300 will-change-transform"
                style={{ transform: `scaleX(${Math.max(0.08, Math.min(1, initialLoadState.percent / 100))})` }}
              />
            </div>
            <p className="mt-2 font-mono text-[11px] text-indigo-300 tabular-nums">
              {Math.round(initialLoadState.percent)}%
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
