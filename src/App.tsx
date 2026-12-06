/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Film,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Bot,
  MessageCircle,
  MoreHorizontal,
  Redo2,
  Save,
  Undo2,
  Upload,
  Download,
  FileText,
} from 'lucide-react';
import type {
  AspectRatioMode,
  ComicProject,
  ComicScene,
  LayerKeyframe,
  ProviderStatus,
  SceneLayer,
  SubtitleConfig,
} from './shared/comicTypes';
import { isVideoSrc } from './shared/layerMedia';
import { MASTER_AI_PROMPT } from './shared/masterPrompt';
import {
  createBlankProject,
  createBlankScene,
  createDefaultLayer,
  createDefaultTitleCard,
  createLeningradSeedProject,
} from './shared/defaultProject';
import { evaluateKeyframesAtTime, getEffectiveSceneDuration } from './shared/motionEngine';
import { resolveSceneTransition } from './shared/sceneTransitions';
import { buildSrt, buildVtt, srtFileName, vttFileName } from './utils/subtitleExport';
import { buildProjectTimeline, gaplessAudio } from './utils/gaplessAudioScheduler';
import {
  createProjectOnServer,
  deleteProjectOnServer,
  fetchAllProjects,
  fetchProviderCatalog,
  generateComicImageOnServer,
  searchFreeImageOnServer,
  generateStoryboardOnServer,
  generateTtsOnServer,
  saveProjectOnServer,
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

const LEFT_SPAN_CLASSES: Record<number, string> = {
  0: '',
  1: 'lg:col-span-1',
  3: 'lg:col-span-3',
};

const RIGHT_SPAN_CLASSES: Record<number, string> = {
  0: '',
  1: 'lg:col-span-1',
  4: 'lg:col-span-4',
};

const CENTER_SPAN_CLASSES: Record<number, string> = {
  5: 'lg:col-span-5',
  7: 'lg:col-span-7',
  8: 'lg:col-span-8',
  9: 'lg:col-span-9',
  10: 'lg:col-span-10',
  12: 'lg:col-span-12',
};

const PANEL_STORAGE_KEY = 'kronik-studio:panels';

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

function panelToggleClass(active: boolean) {
  return `inline-flex h-8 w-8 items-center justify-center rounded border transition-colors ${
    active
      ? 'border-indigo-500/60 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20'
      : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-100'
  }`;
}

/** Strip compact pengganti panel samping saat di-collapse, untuk membuka kembali. */
function CollapsedRail({
  side,
  label,
  onExpand,
  spanClass,
}: {
  side: 'left' | 'right';
  label: string;
  onExpand: () => void;
  spanClass: string;
}) {
  const Icon = side === 'left' ? PanelLeftOpen : PanelRightOpen;
  return (
    <div className={`min-w-0 ${spanClass} flex items-start justify-center`}>
      <button
        type="button"
        onClick={onExpand}
        title={`Tampilkan panel ${label.toLowerCase()}`}
        aria-label={`Tampilkan panel ${label.toLowerCase()}`}
        className="sticky top-20 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#0F172A] text-slate-400 transition-colors hover:border-indigo-500/50 hover:bg-indigo-500/10 hover:text-indigo-300"
      >
        <Icon className="h-4 w-4 shrink-0" />
      </button>
    </div>
  );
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
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'layers' | 'scene' | 'narration' | 'subtitle' | 'audio'
  >('scene');

  const [isPlaying, setIsPlaying] = useState(false);
  const [loopMode, setLoopMode] = useState<'off' | 'scene' | 'all'>('off');
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(1);
  playbackRateRef.current = playbackRate;
  const [globalTimeSec, setGlobalTimeSec] = useState(0);

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saveLabel, setSaveLabel] = useState<'Tersimpan' | 'Menyimpan...' | 'Gagal simpan'>('Tersimpan');


  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [renderModalOpen, setRenderModalOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [openTopMenu, setOpenTopMenu] = useState<string | null>(null);
  const topMenuRef = useRef<HTMLDivElement | null>(null);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [promptCopyStatus, setPromptCopyStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);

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
  const [leftCollapsed, setLeftCollapsed] = useState(savedPanelState.left);
  const [rightCollapsed, setRightCollapsed] = useState(savedPanelState.right);
  const [saveFlash, setSaveFlash] = useState(false);
  const [dockHeight, setDockHeight] = useState(300);
  const [dockHidden, setDockHidden] = useState(false);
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

  // Kolom editor tengah melebar otomatis saat panel samping ditutup (grid 12 kolom).
  const leftSpan = leftCollapsed ? 0 : 3;
  const rightSpan = rightCollapsed ? 0 : 4;
  const centerSpan = 12 - leftSpan - rightSpan;

  // Load projects and provider status from Node.js server
  useEffect(() => {
    void (async () => {
      try {
        const [loadedProjects, catalog] = await Promise.all([
          fetchAllProjects(),
          fetchProviderCatalog(),
        ]);
        setProviders(catalog);
        if (loadedProjects.length > 0) {
          setProjects(loadedProjects);
          setActiveProjectId(loadedProjects[0].id);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Gagal memuat proyek dari server.'
        );
      }
    })();
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );
  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;

  const activeScene = useMemo(
    () =>
      activeProject.scenes[
        Math.min(activeSceneIndex, Math.max(0, activeProject.scenes.length - 1))
      ] ?? activeProject.scenes[0],
    [activeProject, activeSceneIndex]
  );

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

  // Ensure a layer is selected when scene changes
  useEffect(() => {
    if (!activeScene) return;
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
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object' && Array.isArray((parsed as any).scenes)) {
          const imported = parsed as ComicProject;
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
            return {
              ...sc,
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
                borderColor: typeof sub.borderColor === 'string' ? sub.borderColor : '#F1F5F9',
                borderWidth: asNum(sub.borderWidth, 1),
                borderOpacity: asNum(sub.borderOpacity, 0.16),
                borderRadius: asNum(sub.borderRadius, 6),
              },
              titleCard: {
                enabled: typeof tc.enabled === 'boolean' ? tc.enabled : false,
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
              },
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
          setErrorMessage(null);
          setImportModalOpen(false);
          setImportText('');
          return;
        }
        setErrorMessage('Format JSON tidak dikenali. Gunakan export proyek atau actions.');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Gagal membaca JSON.');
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
    const maxHeight = Math.max(220, window.innerHeight * 0.75);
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

  // Jaga agar dock tetap masuk akal ketika jendela diperkecil.
  useEffect(() => {
    const handleResize = () => {
      setDockHeight((h) => Math.min(h, Math.max(200, window.innerHeight * 0.75)));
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
        target?.isContentEditable;
      if (event.key === '?' && !isInput) {
        event.preventDefault();
        setShortcutHelpOpen((v) => !v);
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
  }, [handleManualSave, openProjectModal, handleUndo, handleRedo]);

  const updateActiveScene = useCallback(
    (patch: Partial<ComicScene>) => {
      if (!activeScene) return;
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) =>
          sc.id === activeScene.id ? { ...sc, ...patch } : sc
        ),
      }));
    },
    [activeScene, updateActiveProject]
  );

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
      return;
    }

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
      setActiveSceneIndex(0);
    }

    void gaplessAudio.startFromTimelinePosition(
      activeProject,
      startPos,
      playbackRateRef.current
    );
    lastTickRef.current = performance.now();
    lastUiSyncRef.current = 0;

    const syncUi = (t: number, force = false) => {
      const now = performance.now();
      if (!force && now - lastUiSyncRef.current < 100) return;
      lastUiSyncRef.current = now;
      setGlobalTimeSec(t);
    };

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      const nextT = globalTimeRef.current + dt * playbackRateRef.current;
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
          setActiveSceneIndex(0);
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
      if (foundSpan && foundSpan.sceneIndex !== activeSceneIndexRef.current) {
        setActiveSceneIndex(foundSpan.sceneIndex);
        syncUi(nextT, true);
      }

      playLoopRef.current = requestAnimationFrame(tick);
    };

    playLoopRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(playLoopRef.current);
    };
  }, [isPlaying, activeProject, spans, totalDurationSec]);

  const handleScrubGlobal = (t: number) => {
    const clamped = Math.max(0, Math.min(totalDurationSec, t));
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

  const handleSelectScene = (idx: number) => {
    setActiveSceneIndex(idx);
    const sp = spans[idx];
    if (sp) {
      setGlobalTimeSec(sp.startSec);
      if (isPlaying) {
        void gaplessAudio.startFromTimelinePosition(
          activeProject,
          sp.startSec,
          playbackRateRef.current
        );
      }
    }
  };

  // Navigasi treeview adegan: pilih adegan lalu tampilkan properti elemen yang diklik.
  const handleSelectSceneDetail = useCallback((idx: number) => {
    handleSelectScene(idx);
    setActiveTab('scene');
  }, [handleSelectScene]);

  const handleSelectLayerInScene = useCallback(
    (sceneIdx: number, layerId: string) => {
      handleSelectScene(sceneIdx);
      setSelectedLayerId(layerId);
      setActiveTab('layers');
    },
    [handleSelectScene]
  );

  const handleSelectSubtitleInScene = useCallback(
    (sceneIdx: number) => {
      handleSelectScene(sceneIdx);
      setActiveTab('subtitle');
    },
    [handleSelectScene]
  );

  // Pratinjau transisi: mulai sedikit sebelum batas adegan agar animasi terlihat utuh.
  const handlePreviewTransition = useCallback(() => {
    if (!activeSpan || activeSceneIndex <= 0) return;
    const trans = resolveSceneTransition(activeScene?.transition);
    if (trans.mode === 'none') return;
    if (previewTransitionTimerRef.current) {
      window.clearTimeout(previewTransitionTimerRef.current);
      previewTransitionTimerRef.current = null;
    }
    const startAt = Math.max(0, activeSpan.startSec - 0.05);
    setIsPlaying(false);
    setGlobalTimeSec(startAt);
    globalTimeRef.current = startAt;
    previewTransitionStartRef.current = startAt;
    window.setTimeout(() => {
      setIsPlaying(true);
      previewTransitionTimerRef.current = window.setTimeout(() => {
        setIsPlaying(false);
        const endAt = activeSpan.startSec + trans.durationSec + 0.05;
        setGlobalTimeSec(endAt);
        globalTimeRef.current = endAt;
        previewTransitionTimerRef.current = null;
        previewTransitionStartRef.current = null;
      }, Math.round((trans.durationSec + 0.4) * 1000));
    }, 60);
  }, [activeScene, activeSceneIndex, activeSpan]);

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
    setBusyMessage('Mengunggah media latar adegan...');
    try {
      const res = await uploadProjectMedia(activeProject.id, file);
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
          mediaType === 'video' ? 'none' : 'ken-zoom-in',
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
      setBusyMessage(null);
    }
  };

  const handleReplaceLayerImage = async (layerId: string, file: File) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyMessage('Mengganti media layer...');
    try {
      const res = await uploadProjectMedia(activeProject.id, file);
      const mediaType = isVideoSrc(res.url) || file.type.startsWith('video/') ? 'video' : 'image';
      handleUpdateLayer(layerId, { imageSrc: res.url, mediaType, visible: true });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengganti media layer.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUploadLayerImages = async (files: FileList) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyMessage(`Mengunggah ${files.length} objek gambar...`);
    try {
      const uploadedLayers: SceneLayer[] = [];
      for (const file of Array.from(files)) {
        const res = await uploadProjectMedia(activeProject.id, file);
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
      setBusyMessage(null);
    }
  };

  const handleGenerateAiImage = async (customPrompt?: string) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyMessage('Membuat ilustrasi komik AI...');
    try {
      const res = await generateComicImageOnServer({
        projectId: activeProject.id,
        sceneId: activeScene.id,
        narrationText: activeScene.narrationText,
        customVisualPrompt: customPrompt,
        stylePrompt: activeProject.comicStylePrompt,
        aspectRatio: activeProject.aspectRatio,
        provider: activeProject.aiImageProvider,
      });

      const layerId = `ai-layer-${Date.now()}`;
      const isMainBackground = !activeScene.layers.some(
        (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
      );
      const newLayer = createDefaultLayer(
        layerId,
        `Ilustrasi AI (${activeScene.title})`,
        res.imageUrl,
        isMainBackground ? 'cover' : 'contain',
        'ken-zoom-in',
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
    if (!activeScene) return;
    const layerId = `asset-layer-${Date.now()}`;
    const isBg = !activeScene.layers.some(
      (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
    );
    const newLayer = createDefaultLayer(
      layerId,
      asset.filename,
      asset.url,
      isBg ? 'cover' : 'contain',
      'ken-zoom-in',
      isBg ? 'background' : 'object'
    );
    updateActiveScene({
      layers: isBg ? [newLayer, ...activeScene.layers] : [...activeScene.layers, newLayer],
    });
    setSelectedLayerId(layerId);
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

  // Hapus layer/objek yang dipilih di canvas dengan tombol Delete/Backspace.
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
      if (!selectedLayerId || !activeScene) return;
      event.preventDefault();
      handleDeleteLayer(selectedLayerId);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedLayerId,
    activeScene,
    handleDeleteLayer,
    projectModalOpen,
    renderModalOpen,
    importModalOpen,
    assetLibraryOpen,
    promptModalOpen,
    shortcutHelpOpen,
  ]);

  const handleUpsertKeyframeAtTime = (
    layerId: string,
    patch: Partial<LayerKeyframe>,
    timeOverride?: number
  ) => {
    if (!activeScene) return;
    const layer = activeScene.layers.find((l) => l.id === layerId);
    if (!layer) return;

    const roundedT = Math.round((timeOverride ?? localTimeSec) * 10) / 10;
    const existing = layer.keyframes.find((k) => Math.abs(k.time - roundedT) < 0.15);

    if (existing) {
      const nextKfs = layer.keyframes.map((k) =>
        k.id === existing.id ? { ...k, ...patch } : k
      );
      handleUpdateLayer(layerId, { keyframes: nextKfs });
      setSelectedKeyframeId(existing.id);
    } else {
      const base = evaluateKeyframesAtTime(layer.keyframes, roundedT);
      const newKf: LayerKeyframe = {
        id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        time: roundedT,
        x: patch.x ?? Math.round(base.xPct * 10) / 10,
        y: patch.y ?? Math.round(base.yPct * 10) / 10,
        scale: patch.scale ?? Math.round(base.scale * 100) / 100,
        rotation: patch.rotation ?? Math.round(base.rotationDeg),
        opacity: patch.opacity ?? Math.round(base.opacity * 100) / 100,
        easing: patch.easing ?? 'easeInOut',
      };
      const nextKfs = [...layer.keyframes, newKf].sort((a, b) => a.time - b.time);
      handleUpdateLayer(layerId, { keyframes: nextKfs });
      setSelectedKeyframeId(newKf.id);
    }
  };

  const handleUpdateKeyframeTime = (
    layerId: string,
    keyframeId: string,
    timeSec: number
  ) => {
    if (!activeScene) return;
    const layer = activeScene.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const sceneDuration = getEffectiveSceneDuration(
      activeScene,
      activeProject.audioSettings.autoFitSceneDuration
    );
    const clamped = Math.max(0, Math.min(sceneDuration, timeSec));
    const nextKfs = layer.keyframes
      .map((k) =>
        k.id === keyframeId
          ? { ...k, time: Math.round(clamped * 100) / 100 }
          : k
      )
      .sort((a, b) => a.time - b.time);
    handleUpdateLayer(layerId, { keyframes: nextKfs });
  };

  const handleDeleteKeyframe = (kfId: string) => {
    if (!activeScene || !selectedLayerId) return;
    const layer = activeScene.layers.find((l) => l.id === selectedLayerId);
    if (!layer || layer.keyframes.length <= 1) return;
    const nextKfs = layer.keyframes.filter((k) => k.id !== kfId);
    handleUpdateLayer(selectedLayerId, { keyframes: nextKfs });
    setSelectedKeyframeId(nextKfs[0]?.id ?? null);
  };

  const handleResetKeyframes = (layerId: string) => {
    if (!activeScene) return;
    const resetKf: LayerKeyframe = {
      id: `${layerId}-kf-reset-${Date.now()}`,
      time: 0,
      x: 50,
      y: 50,
      scale: 1,
      rotation: 0,
      opacity: 1,
      easing: 'easeInOut',
    };
    handleUpdateLayer(layerId, { keyframes: [resetKf] });
    setSelectedKeyframeId(resetKf.id);
    handleScrubLocal(0);
  };

  const handleUpdateSubtitle = (patch: Partial<SubtitleConfig>) => {
    if (!activeScene) return;
    if (activeProject.globalSubtitleEnabled) {
      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) => ({
          ...sc,
          subtitle: { ...sc.subtitle, ...patch },
        })),
      }));
    } else {
      updateActiveScene({
        subtitle: { ...activeScene.subtitle, ...patch },
      });
    }
  };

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

  const handleApplySubtitleGlobal = () => {
    if (!activeScene) return;
    const src = activeScene.subtitle;
    const sharedLayout: Partial<SubtitleConfig> = {
      enabled: src.enabled,
      showTitleTag: src.showTitleTag,
      titleFontFamily: src.titleFontFamily,
      xPct: src.xPct,
      yPct: src.yPct,
      widthPct: src.widthPct,
      heightPct: src.heightPct ?? 0,
      fontSize: src.fontSize,
      titleFontSize: src.titleFontSize,
      wordByWord: src.wordByWord,
      maxWordsPerLine: src.maxWordsPerLine,
      fontFamily: src.fontFamily,
      textAlign: src.textAlign,
      textColor: src.textColor,
      bgColor: src.bgColor,
      bgOpacity: src.bgOpacity,
      borderColor: src.borderColor,
      borderWidth: src.borderWidth,
      borderOpacity: src.borderOpacity,
      borderRadius: src.borderRadius,
    };
    updateActiveProject((proj) => ({
      ...proj,
      globalSubtitleEnabled: true,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        subtitle: { ...sc.subtitle, ...sharedLayout },
      })),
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
          transition: src.transition ? { ...src.transition } : sc.transition,
        };
      }),
    }));
  };

  const handleApplyTitleToAll = () => {
    if (!activeScene) return;
    const src = activeScene.titleCard;
    if (!src) return;
    updateActiveProject((proj) => ({
      ...proj,
      scenes: proj.scenes.map((sc) => ({
        ...sc,
        titleCard: sc.titleCard ? { ...sc.titleCard, ...src } : sc.titleCard,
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
            motionPreset: src.motionPreset,
            motionIntensity: src.motionIntensity,
            keyframes: structuredClone(src.keyframes),
            blendMode: src.blendMode,
            particleEffect: src.particleEffect,
          };
        }),
      })),
    }));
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
      });
      gaplessAudio.invalidateUrl(res.audioUrl);
      const nextDuration = activeProject.audioSettings.autoFitSceneDuration
        ? Math.max(targetScene.durationSec, Math.ceil((res.durationSec + 0.45) * 10) / 10)
        : targetScene.durationSec;

      updateActiveProject((proj) => ({
        ...proj,
        scenes: proj.scenes.map((sc) =>
          sc.id === sceneId
            ? {
                ...sc,
                durationSec: nextDuration,
                audio: {
                  src: res.audioUrl,
                  durationSec: res.durationSec,
                  volume: 1,
                  sourceType: 'tts',
                  provider: res.provider,
                  voice: res.voice,
                  wordTimings: res.wordTimings,
                },
              }
            : sc
        ),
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
      });
      gaplessAudio.invalidateUrl(res.audioUrl);
      const nextDuration = activeProject.audioSettings.autoFitSceneDuration
        ? Math.max(activeScene.durationSec, Math.ceil((res.durationSec + 0.45) * 10) / 10)
        : activeScene.durationSec;

      updateActiveScene({
        durationSec: nextDuration,
        audio: {
          src: res.audioUrl,
          durationSec: res.durationSec,
          volume: 1,
          sourceType: 'tts',
          provider: res.provider,
          voice: res.voice,
          wordTimings: res.wordTimings,
        },
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menghasilkan suara narasi.'
      );
    } finally {
      setBusyMessage(null);
    }
  };


  const handleUploadSceneVo = async (file: File) => {
    if (!activeScene) return;
    setErrorMessage(null);
    setBusyMessage('Mengunggah voice over adegan...');
    try {
      const res = await uploadProjectMedia(activeProject.id, file);
      const nextDuration = activeProject.audioSettings.autoFitSceneDuration
        ? Math.max(activeScene.durationSec, Math.ceil((res.durationSec + 0.45) * 10) / 10)
        : activeScene.durationSec;

      updateActiveScene({
        durationSec: nextDuration,
        audio: {
          src: res.url,
          durationSec: res.durationSec,
          volume: 1,
          sourceType: 'uploaded',
        },
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah VO.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUploadBgm = async (file: File) => {
    setErrorMessage(null);
    setBusyMessage('Mengunggah musik latar...');
    try {
      const res = await uploadProjectMedia(activeProject.id, file);
      updateActiveProject((proj) => ({
        ...proj,
        audioSettings: {
          ...proj.audioSettings,
          bgmSrc: res.url,
          bgmName: res.filename,
        },
      }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal mengunggah BGM.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUploadMasterVo = async (file: File) => {
    setErrorMessage(null);
    setBusyMessage('Mengunggah master voice over...');
    try {
      const res = await uploadProjectMedia(activeProject.id, file);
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
      setBusyMessage(null);
    }
  };

  // Multi-scene operations
  const handleAddScene = () => {
    const newScene = createBlankScene(activeProject.scenes.length);
    updateActiveProject((proj) => ({
      ...proj,
      scenes: [...proj.scenes, newScene],
    }));
    setActiveSceneIndex(activeProject.scenes.length);
  };

  const handleAddScenes = (count: number) => {
    const n = Math.max(1, Math.round(count || 1));
    updateActiveProject((proj) => {
      const next = [...proj.scenes];
      for (let i = 0; i < n; i += 1) {
        next.push(createBlankScene(next.length));
      }
      return { ...proj, scenes: next };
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
    await flushPendingSave();
    const created = await createProjectOnServer(title, ratio);
    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setActiveSceneIndex(0);
    setGlobalTimeSec(0);
  };

  const handleCreateTemplateProject = async (
    templateId: string,
    title: string,
    ratio: AspectRatioMode
  ) => {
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
    const saved = await createProjectOnServer(proj.title, ratio, proj);
    setProjects((prev) => [saved, ...prev]);
    setActiveProjectId(saved.id);
    setActiveSceneIndex(0);
    setGlobalTimeSec(0);
  };

  // Terapkan template pribadi yang tersimpan di server sebagai project baru.
  const handleApplyTemplateProject = async (templateProject: ComicProject) => {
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
  };

  const handleCreateAiProject = async (
    topic: string,
    sceneCount: number,
    ratio: AspectRatioMode
  ) => {
    await flushPendingSave();
    const draft = await generateStoryboardOnServer({ topic, sceneCount });
    const proj = createBlankProject(draft.projectTitle, ratio);
    proj.scenes = draft.scenes.map((s: any, idx: number) => {
      const sc = createBlankScene(idx, s.title ?? `Adegan ${idx + 1}`);
      sc.yearLocation = s.yearLocation ?? '';
      sc.narrationText = s.narrationText ?? '';
      sc.subtitle.text = s.comicCaption ?? s.narrationText?.slice(0, 120) ?? '';
      sc.subtitle.titleTag = `ADEGAN ${String(idx + 1).padStart(2, '0')} · ${(sc.yearLocation || 'KRONIK').toUpperCase()}`;
      // Terapkan saran AI untuk suasana, transisi, kamera, vignette
      if (typeof s.atmosphere === 'string' && ['none','rain','dust','fog','embers'].includes(s.atmosphere)) {
        sc.atmosphere = s.atmosphere as any;
      }
      if (s.transition && typeof s.transition === 'object' && typeof s.transition.type === 'string') {
        sc.transition = s.transition;
      } else if (typeof s.transition === 'string' && ['fade','slide','zoom','wipe'].includes(s.transition)) {
        sc.transition = { mode: s.transition as any, durationSec: 0.8 };
      }
      if (typeof s.cameraSweepX === 'number') sc.cameraSweepX = Math.max(-12, Math.min(12, s.cameraSweepX));
      if (typeof s.cameraSweepY === 'number') sc.cameraSweepY = Math.max(-8, Math.min(8, s.cameraSweepY));
      if (typeof s.vignetteIntensity === 'number') sc.vignetteIntensity = Math.max(0, Math.min(1, s.vignetteIntensity));
      // Cue subtitle manual dari AI (jika ada)
      if (Array.isArray(s.subtitleCues) && s.subtitleCues.length > 0) {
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
        }
      }
      return sc;
    });
    const saved = await createProjectOnServer(proj.title, ratio, proj);
    setProjects((prev) => [saved, ...prev]);
    setActiveProjectId(saved.id);
    setActiveSceneIndex(0);
    setGlobalTimeSec(0);

    // Perkaya proyek: generate TTS & gambar komik per adegan (best-effort, tidak membatalkan pembuatan).
    const working = structuredClone(saved);
    for (let i = 0; i < working.scenes.length; i++) {
      const sc = working.scenes[i];
      const draftScene: any = draft.scenes[i] ?? {};
      setBusyMessage(`Menghasilkan narasi suara adegan ${i + 1}/${working.scenes.length}...`);
      try {
        const tts = await generateTtsOnServer({
          projectId: saved.id,
          sceneId: sc.id,
          text: sc.narrationText,
          provider: working.ttsProvider,
          voice: working.ttsVoice,
        });
        sc.audio = {
          src: tts.audioUrl,
          durationSec: tts.durationSec,
          volume: 1,
          sourceType: 'tts',
          provider: tts.provider,
          voice: tts.voice,
          wordTimings: tts.wordTimings,
        };
        if (tts.durationSec > 0) sc.durationSec = Math.max(sc.durationSec, tts.durationSec);
        // Buat cue subtitle otomatis dari word timings bila belum ada cue manual.
        if ((!sc.subtitle.cues || sc.subtitle.cues.length === 0) && Array.isArray(tts.wordTimings) && tts.wordTimings.length > 0) {
          const words = tts.wordTimings;
          const cueSize = 6;
          const cues: Array<{ id: string; start: number; end: number; text: string }> = [];
          for (let w = 0; w < words.length; w += cueSize) {
            const chunk = words.slice(w, w + cueSize);
            cues.push({
              id: `cue-ai-${sc.id}-${w}`,
              start: Math.round(chunk[0].start * 10) / 10,
              end: Math.round(chunk[chunk.length - 1].end * 10) / 10,
              text: chunk.map((x) => x.word).join(' '),
            });
          }
          if (cues.length > 0) {
            sc.subtitle.timelineMode = 'manual';
            sc.subtitle.cues = cues;
          }
        }
      } catch {
        // Abaikan kegagalan TTS; pengguna dapat membuatnya manual.
      }

      setBusyMessage(`Membuat ilustrasi adegan ${i + 1}/${working.scenes.length}...`);
      try {
        const img = await generateComicImageOnServer({
          projectId: saved.id,
          sceneId: sc.id,
          narrationText: sc.narrationText,
          customVisualPrompt: draftScene.visualPrompt,
          stylePrompt: working.comicStylePrompt,
          aspectRatio: working.aspectRatio,
          provider: working.aiImageProvider,
        });
        const layerId = `ai-layer-${Date.now()}-${i}`;
        const isMainBackground = !sc.layers.some(
          (l: any) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
        );
        const newLayer = createDefaultLayer(
          layerId,
          `Ilustrasi AI (${sc.title})`,
          img.imageUrl,
          isMainBackground ? 'cover' : 'contain',
          'ken-zoom-in',
          isMainBackground ? 'background' : 'object'
        );
        sc.layers = isMainBackground ? [newLayer, ...sc.layers] : [...sc.layers, newLayer];
      } catch {
        // Abaikan kegagalan gambar; pengguna dapat membuatnya manual.
      }
    }

    try {
      const finalized = await saveProjectOnServer(working);
      setProjects((prev) => prev.map((p) => (p.id === finalized.id ? finalized : p)));
    } catch {
      // Simpan lokal saja jika gagal.
      setProjects((prev) => prev.map((p) => (p.id === working.id ? working : p)));
    }
    setBusyMessage(null);
  };

  const handleDuplicateProject = async (proj: ComicProject) => {
    await flushPendingSave();
    const clone: ComicProject = {
      ...structuredClone(proj),
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${proj.title} (Salinan)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const saved = await createProjectOnServer(clone.title, clone.aspectRatio, clone);
    setProjects((prev) => [saved, ...prev]);
    setActiveProjectId(saved.id);
    setActiveSceneIndex(0);
    setGlobalTimeSec(0);
  };

  const handleDeleteProject = async (id: string) => {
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

    const actionErrors: string[] = [];
    for (const action of res.actions || []) {
      try {
        switch (action.type) {
          case 'create_project':
            if (action.topic) {
              await handleCreateAiProject(
                action.topic,
                action.sceneCount && action.sceneCount > 0 ? action.sceneCount : 4,
                action.aspectRatio === '16:9' ? '16:9' : '9:16'
              );
            } else {
              await handleCreateBlankProject(
                action.title || 'Proyek Baru',
                action.aspectRatio === '16:9' ? '16:9' : '9:16'
              );
            }
            break;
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
                typeof (action as any).yearLocation === 'string';
              if (hasContent) {
                updateActiveProject((proj) => {
                  const scenes = [...proj.scenes];
                  const last = scenes.length - 1;
                  const sc = scenes[last];
                  if (!sc) return proj;
                  if (typeof action.title === 'string') sc.title = action.title;
                  if (typeof (action as any).yearLocation === 'string') sc.yearLocation = (action as any).yearLocation;
                  const narration =
                    typeof (action as any).narrationText === 'string'
                      ? (action as any).narrationText
                      : typeof action.text === 'string'
                        ? action.text
                        : undefined;
                  if (typeof narration === 'string') {
                    sc.narrationText = narration;
                    sc.subtitle = { ...sc.subtitle, text: narration.slice(0, 180) };
                  }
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
                sc.titleCard = {
                  ...(sc.titleCard ?? createDefaultTitleCard(sc.title)),
                  enabled: true,
                  text: sc.title,
                };
              } else if (action.type === 'update_scene') {
                if (typeof action.title === 'string') {
                  sc.title = action.title;
                  sc.titleCard = {
                    ...(sc.titleCard ?? createDefaultTitleCard(action.title)),
                    enabled: true,
                    text: action.title,
                  };
                }
                if (typeof (action as any).yearLocation === 'string') sc.yearLocation = (action as any).yearLocation;
                if (typeof action.text === 'string') {
                  sc.narrationText = action.text;
                  sc.subtitle = { ...sc.subtitle, enabled: true, text: action.text.slice(0, 180) };
                }
                if (action.patch) {
                  if (typeof action.patch.title === 'string') {
                    sc.title = action.patch.title;
                    sc.titleCard = {
                      ...(sc.titleCard ?? createDefaultTitleCard(action.patch.title)),
                      enabled: true,
                      text: action.patch.title,
                    };
                  }
                  if (typeof action.patch.yearLocation === 'string') sc.yearLocation = action.patch.yearLocation;
                  if (typeof action.patch.narrationText === 'string') {
                    sc.narrationText = action.patch.narrationText;
                    sc.subtitle = { ...sc.subtitle, enabled: true, text: String(action.patch.narrationText).slice(0, 180) };
                  }
                  if (typeof action.patch.durationSec === 'number') sc.durationSec = action.patch.durationSec;
                  if (action.patch.atmosphere) sc.atmosphere = action.patch.atmosphere as any;
                  if (action.patch.transition) sc.transition = action.patch.transition as any;
                }
              }
              scenes[idx] = sc;
              return { ...proj, scenes };
            });
            break;
          }
          case 'update_all_scenes': {
            // Aksi massal, mis. "percepat semua adegan jadi 5 detik".
            const patch = action.patch ?? {};
            updateActiveProject((proj) => ({
              ...proj,
              scenes: proj.scenes.map((sc) => {
                const next = { ...sc };
                if (typeof patch.durationSec === 'number') {
                  next.durationSec = Math.max(1.5, patch.durationSec);
                }
                if (patch.atmosphere) next.atmosphere = patch.atmosphere as any;
                if (patch.transition) {
                  const raw = String(patch.transition);
                  const mapped: Record<string, string> = {
                    fade: 'dissolve',
                    slide: 'slide-left',
                    zoom: 'zoom',
                    wipe: 'slide-right',
                    'camera-pan': 'camera-pan',
                    'page-turn': 'page-turn',
                  };
                  const mode = (mapped[raw] ?? raw) as any;
                  next.transition = {
                    mode,
                    durationSec: resolveSceneTransition(sc.transition).durationSec,
                  };
                }
                return next;
              }),
            }));
            break;
          }
          case 'add_layer': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            // Jika tidak ada imageSrc tetapi ada topic/text, cari gambar gratis otomatis.
            let imageSrc = (action as any).imageSrc as string | undefined;
            const query = (action as any).topic || (action as any).text || action.title;
            if (!imageSrc && query) {
              setBusyMessage(`Mencari gambar untuk objek adegan ${idx + 1}...`);
              try {
                const free = await searchFreeImageOnServer({ query: String(query) });
                imageSrc = free?.imageUrl;
              } catch {
                imageSrc = undefined;
              } finally {
                setBusyMessage(null);
              }
            }
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const layerId = `layer-ai-${Date.now()}`;
              const layerRole =
                (action as any).layerRole === 'background' || (action as any).layerRole === 'object'
                  ? (action as any).layerRole
                  : 'object';
              const motionPreset = (action as any).motionPreset || 'none';
              const fitMode =
                (action as any).fitMode === 'cover' || (action as any).fitMode === 'contain'
                  ? (action as any).fitMode
                  : layerRole === 'background'
                    ? 'cover'
                    : 'contain';
              const defaultScale = layerRole === 'object' ? 0.45 : 1;
              const newLayer = createDefaultLayer(
                layerId,
                action.title || 'Layer AI',
                imageSrc || '',
                fitMode,
                motionPreset,
                layerRole
              );
              if (typeof (action as any).visible === 'boolean') newLayer.visible = (action as any).visible;
              if (typeof (action as any).blendMode === 'string') newLayer.blendMode = (action as any).blendMode as any;
              const xVal =
                typeof (action as any).x === 'number'
                  ? (action as any).x
                  : typeof (action as any).xPct === 'number'
                    ? (action as any).xPct
                    : 50;
              const yVal =
                typeof (action as any).y === 'number'
                  ? (action as any).y
                  : typeof (action as any).yPct === 'number'
                    ? (action as any).yPct
                    : 50;
              let kfs: any[] = [];
              if (Array.isArray((action as any).keyframes) && (action as any).keyframes.length > 0) {
                kfs = (action as any).keyframes.map((k: any, i: number) => ({
                  id: `kf-ai-${Date.now()}-${i}`,
                  time: typeof k.time === 'number' ? k.time : i * 1,
                  x: typeof k.x === 'number' ? k.x : xVal,
                  y: typeof k.y === 'number' ? k.y : yVal,
                  scale: typeof k.scale === 'number' ? k.scale : (typeof (action as any).scale === 'number' ? (action as any).scale : defaultScale),
                  rotation: typeof k.rotation === 'number' ? k.rotation : (typeof (action as any).rotation === 'number' ? (action as any).rotation : 0),
                  opacity: typeof k.opacity === 'number' ? k.opacity : (typeof (action as any).opacity === 'number' ? (action as any).opacity : 1),
                  easing: typeof k.easing === 'string' ? k.easing : 'ease-in-out',
                }));
              } else {
                kfs = [{
                  id: `kf-ai-${Date.now()}`,
                  time: 0,
                  x: xVal,
                  y: yVal,
                  scale: typeof (action as any).scale === 'number' ? (action as any).scale : defaultScale,
                  rotation: typeof (action as any).rotation === 'number' ? (action as any).rotation : 0,
                  opacity: typeof (action as any).opacity === 'number' ? (action as any).opacity : 1,
                  easing: 'ease-in-out',
                }];
              }
              newLayer.keyframes = kfs.sort((a, b) => a.time - b.time);
              sc.layers = [...sc.layers, newLayer];
              scenes[idx] = sc;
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
              const li =
                typeof action.layerIndex === 'number'
                  ? action.layerIndex
                  : sc.layers.findIndex((l) => l.id === action.layerId);
              if (li < 0 || li >= sc.layers.length) return proj;
              const layer = { ...sc.layers[li] };
              const p = (action.layerPatch || {}) as Record<string, unknown>;
              if (typeof p.name === 'string') layer.name = p.name;
              if (typeof p.visible === 'boolean') layer.visible = p.visible;
              if (p.fitMode === 'cover' || p.fitMode === 'contain') layer.fitMode = p.fitMode as any;
              if (typeof p.motionPreset === 'string') layer.motionPreset = p.motionPreset as any;
              // Posisi/scale/opacity/rotation diterapkan lewat keyframe agar kanvas ikut berubah
              const kfPatch: Partial<import('./shared/comicTypes').LayerKeyframe> = {};
              if (typeof p.x === 'number') kfPatch.x = p.x;
              if (typeof p.y === 'number') kfPatch.y = p.y;
              if (typeof p.scale === 'number') kfPatch.scale = p.scale;
              if (typeof p.opacity === 'number') kfPatch.opacity = p.opacity;
              if (typeof p.rotation === 'number') kfPatch.rotation = p.rotation;
              if (Object.keys(kfPatch).length > 0) {
                const t = 0;
                const existing = [...(layer.keyframes || [])].sort((a, b) => a.time - b.time);
                const idxK = existing.findIndex((k) => Math.abs(k.time - t) < 0.05);
                if (idxK >= 0) {
                  existing[idxK] = { ...existing[idxK], ...kfPatch };
                } else {
                  const base = existing[0] || { id: `kf-${Date.now()}`, time: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, easing: 'ease-in-out' as const };
                  existing.push({ ...base, id: `kf-ai-${Date.now()}`, time: t, ...kfPatch });
                }
                layer.keyframes = existing.sort((a, b) => a.time - b.time);
              }
              sc.layers[li] = layer;
              scenes[idx] = sc;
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
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              sc.subtitle = {
                ...sc.subtitle,
                ...(typeof action.xPct === 'number' ? { xPct: action.xPct } : {}),
                ...(typeof action.yPct === 'number' ? { yPct: action.yPct } : {}),
                ...(typeof action.widthPct === 'number' ? { widthPct: action.widthPct } : {}),
                ...(typeof action.heightPct === 'number' ? { heightPct: action.heightPct } : {}),
                ...(typeof action.fontSize === 'number' ? { fontSize: action.fontSize } : {}),
              };
              scenes[idx] = sc;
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
              const cur = sc.titleCard ?? createDefaultTitleCard(sc.title);
              sc.titleCard = {
                ...cur,
                enabled: true,
                ...(typeof action.xPct === 'number' ? { xPct: action.xPct } : {}),
                ...(typeof action.yPct === 'number' ? { yPct: action.yPct } : {}),
              };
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
            setBusyMessage(`Membuat ilustrasi AI adegan ${idx + 1}...`);
            try {
              const res = await generateComicImageOnServer({
                projectId: projNow.id,
                sceneId: targetScene.id,
                narrationText: targetScene.narrationText,
                customVisualPrompt: action.text,
                stylePrompt: projNow.comicStylePrompt,
                aspectRatio: projNow.aspectRatio,
                provider: projNow.aiImageProvider,
              });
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
                  `Ilustrasi AI (${sc.title})`,
                  res.imageUrl,
                  isMainBackground ? 'cover' : 'contain',
                  'ken-zoom-in',
                  isMainBackground ? 'background' : 'object'
                );
                sc.layers = isMainBackground ? [newLayer, ...sc.layers] : [...sc.layers, newLayer];
                scenes[idx] = sc;
                return { ...proj, scenes };
              });
              setSelectedLayerId(layerId);
              setActiveSceneIndex(idx);
            } catch (err) {
              const msg =
                err instanceof Error ? err.message : `Gagal membuat ilustrasi AI adegan ${idx + 1}.`;
              setErrorMessage(msg);
              actionErrors.push(`Adegan ${idx + 1}: ${msg}`);
              // Jika generate AI terkena limit/error, otomatis cari gambar gratis di internet.
              try {
                const free = await searchFreeImageOnServer({
                  query: action.text || targetScene.narrationText || targetScene.title || '',
                });
                if (free?.imageUrl) {
                  updateActiveProject((proj) => {
                    const scenes = [...proj.scenes];
                    const s = scenes[idx];
                    if (!s) return proj;
                    const layerId = `freeimg-${Date.now()}`;
                    const newLayer = createDefaultLayer(
                      layerId,
                      `Gambar gratis (${targetScene.title})`,
                      free.imageUrl,
                      'cover',
                      'none',
                      'background'
                    );
                    const isBg = !s.layers.some(
                      (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
                    );
                    s.layers = isBg ? [newLayer, ...s.layers] : [...s.layers, newLayer];
                    scenes[idx] = s;
                    return { ...proj, scenes };
                  });
                  actionErrors.push(`Adegan ${idx + 1}: generate AI gagal, diganti gambar gratis dari internet.`);
                }
              } catch {
                // Abaikan jika pencarian gratis juga gagal.
              }
            } finally {
              setBusyMessage(null);
            }
            // Beri jeda singkat agar provider gambar tidak terkena rate limit saat banyak adegan.
            await new Promise((resolve) => setTimeout(resolve, 600));
            break;
          }
          case 'search_free_image': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            const sc = activeProjectRef.current?.scenes[idx];
            setBusyMessage(`Mencari gambar gratis untuk adegan ${idx + 1}...`);
            try {
              const free = await searchFreeImageOnServer({ query: action.text || sc?.title || '' });
              if (!free?.imageUrl) throw new Error('Tidak ditemukan gambar gratis.');
              updateActiveProject((proj) => {
                const scenes = [...proj.scenes];
                const s = scenes[idx];
                if (!s) return proj;
                const layerId = `freeimg-${Date.now()}`;
                const newLayer = createDefaultLayer(
                  layerId,
                  `Gambar gratis (${s.title})`,
                  free.imageUrl,
                  'cover',
                  'none',
                  'background'
                );
                const isBg = !s.layers.some(
                  (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
                );
                s.layers = isBg ? [newLayer, ...s.layers] : [...s.layers, newLayer];
                scenes[idx] = s;
                return { ...proj, scenes };
              });
            } catch (err) {
              setErrorMessage(err instanceof Error ? err.message : 'Gagal mencari gambar gratis.');
              actionErrors.push(`Adegan ${idx + 1}: ${err instanceof Error ? err.message : 'gagal cari gambar gratis'}`);
            } finally {
              setBusyMessage(null);
            }
            break;
          }
          case 'update_subtitle': {
            const idx =
              typeof action.sceneIndex === 'number' ? action.sceneIndex : activeSceneIndex;
            updateActiveProject((proj) => {
              const scenes = [...proj.scenes];
              const sc = scenes[idx];
              if (!sc) return proj;
              const p = (action.patch || {}) as Record<string, unknown>;
              sc.subtitle = { ...sc.subtitle, ...p } as any;
              scenes[idx] = sc;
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
              const cur = sc.titleCard ?? createDefaultTitleCard(sc.title);
              sc.titleCard = { ...cur, ...(action.patch || {}), enabled: true } as any;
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

  const selectedLayer =
    activeScene?.layers.find((l) => l.id === selectedLayerId) ??
    activeScene?.layers[0] ??
    null;

  return (
    <div className="flex min-h-screen flex-col bg-[#0F172A] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0F172A]/95 backdrop-blur-sm">
        <div className="flex w-full items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex shrink-0 items-center gap-3">
            <span className="font-serif text-xl font-semibold tracking-tight text-slate-100 whitespace-nowrap">
              Kronik Studio
            </span>
            <span className="hidden h-5 w-px bg-slate-800 sm:block" aria-hidden="true" />
            <button
              type="button"
              onClick={() => openProjectModal('list')}
              className="hidden max-w-[220px] truncate text-xs font-medium text-slate-300 hover:text-indigo-300 sm:block"
              title="Buka daftar proyek"
            >
              {activeProject.title}
            </button>
          </div>

          <nav
            aria-label="Menu utama"
            ref={topMenuRef}
            className="hidden items-center gap-1 text-xs font-medium text-slate-300 md:flex"
          >
            {/* Menu Berkas */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenTopMenu((v) => (v === 'berkas' ? null : 'berkas'))}
                onMouseEnter={() => { if (openTopMenu) setOpenTopMenu('berkas'); }}
                aria-haspopup="menu"
                aria-expanded={openTopMenu === 'berkas'}
                className={`inline-flex h-8 items-center gap-1 rounded px-2.5 transition-colors ${
                  openTopMenu === 'berkas' ? 'bg-slate-800 text-indigo-300' : 'hover:bg-slate-800/60 hover:text-indigo-300'
                }`}
              >
                Berkas
              </button>
              {openTopMenu === 'berkas' && (
                <div role="menu" className="absolute left-0 top-full z-50 mt-1 w-60 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
                  <button type="button" role="menuitem" onClick={() => { openProjectModal('create'); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Plus className="h-3.5 w-3.5" /> Proyek Baru</button>
                  <button type="button" role="menuitem" onClick={() => { openProjectModal('list'); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><FolderOpen className="h-3.5 w-3.5" /> Muat Proyek</button>
                  <button type="button" role="menuitem" onClick={() => { setImportModalOpen(true); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Upload className="h-3.5 w-3.5" /> Impor Proyek JSON</button>
                  <button type="button" role="menuitem" onClick={() => { handleExportProjectJson(); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Download className="h-3.5 w-3.5" /> Ekspor Proyek JSON</button>
                  <div className="my-1 border-t border-slate-800" />
                  <button type="button" role="menuitem" onClick={() => { void handleManualSave(); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Save className="h-3.5 w-3.5" /> Simpan</button>
                </div>
              )}
            </div>

            {/* Menu Sunting */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenTopMenu((v) => (v === 'sunting' ? null : 'sunting'))}
                onMouseEnter={() => { if (openTopMenu) setOpenTopMenu('sunting'); }}
                aria-haspopup="menu"
                aria-expanded={openTopMenu === 'sunting'}
                className={`inline-flex h-8 items-center gap-1 rounded px-2.5 transition-colors ${
                  openTopMenu === 'sunting' ? 'bg-slate-800 text-indigo-300' : 'hover:bg-slate-800/60 hover:text-indigo-300'
                }`}
              >
                Sunting
              </button>
              {openTopMenu === 'sunting' && (
                <div role="menu" className="absolute left-0 top-full z-50 mt-1 w-44 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
                  <button type="button" role="menuitem" onClick={() => { handleUndo(); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Undo2 className="h-3.5 w-3.5" /> Undo (Ctrl+Z)</button>
                  <button type="button" role="menuitem" onClick={() => { handleRedo(); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Redo2 className="h-3.5 w-3.5" /> Redo (Ctrl+Y)</button>
                </div>
              )}
            </div>

            {/* Menu Tampilan */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenTopMenu((v) => (v === 'tampilan' ? null : 'tampilan'))}
                onMouseEnter={() => { if (openTopMenu) setOpenTopMenu('tampilan'); }}
                aria-haspopup="menu"
                aria-expanded={openTopMenu === 'tampilan'}
                className={`inline-flex h-8 items-center gap-1 rounded px-2.5 transition-colors ${
                  openTopMenu === 'tampilan' ? 'bg-slate-800 text-indigo-300' : 'hover:bg-slate-800/60 hover:text-indigo-300'
                }`}
              >
                Tampilan
              </button>
              {openTopMenu === 'tampilan' && (
                <div role="menu" className="absolute left-0 top-full z-50 mt-1 w-52 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
                  <button type="button" role="menuitem" onClick={() => { updateActiveProject((p) => ({ ...p, aspectRatio: p.aspectRatio === '9:16' ? '16:9' : '9:16' })); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800">Rasio: {activeProject.aspectRatio}</button>
                  <button type="button" role="menuitem" onClick={() => { setLeftCollapsed((v) => !v); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800">Panel Adegan</button>
                </div>
              )}
            </div>

            {/* Menu Audio */}
            <button
              type="button"
              onClick={() => setActiveTab('audio')}
              className="inline-flex h-8 items-center rounded px-2.5 transition-colors hover:bg-slate-800/60 hover:text-indigo-300"
            >
              Audio
            </button>

            {/* Menu Alat */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenTopMenu((v) => (v === 'alat' ? null : 'alat'))}
                onMouseEnter={() => { if (openTopMenu) setOpenTopMenu('alat'); }}
                aria-haspopup="menu"
                aria-expanded={openTopMenu === 'alat'}
                className={`inline-flex h-8 items-center gap-1 rounded px-2.5 transition-colors ${
                  openTopMenu === 'alat' ? 'bg-slate-800 text-indigo-300' : 'hover:bg-slate-800/60 hover:text-indigo-300'
                }`}
              >
                Alat
              </button>
              {openTopMenu === 'alat' && (
                <div role="menu" className="absolute left-0 top-full z-50 mt-1 w-52 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
                  <button type="button" role="menuitem" onClick={() => { setPromptModalOpen(true); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Bot className="h-3.5 w-3.5" /> Prompt AI</button>
                  <button type="button" role="menuitem" onClick={() => { setAssetLibraryOpen(true); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><FolderOpen className="h-3.5 w-3.5" /> Pustaka Aset</button>
                  <button type="button" role="menuitem" onClick={() => { setChatOpen((v) => !v); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><MessageCircle className="h-3.5 w-3.5" /> Asisten AI</button>
                </div>
              )}
            </div>

            {/* Menu Ekspor */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenTopMenu((v) => (v === 'ekspor' ? null : 'ekspor'))}
                onMouseEnter={() => { if (openTopMenu) setOpenTopMenu('ekspor'); }}
                aria-haspopup="menu"
                aria-expanded={openTopMenu === 'ekspor'}
                className={`inline-flex h-8 items-center gap-1 rounded px-2.5 transition-colors ${
                  openTopMenu === 'ekspor' ? 'bg-slate-800 text-indigo-300' : 'hover:bg-slate-800/60 hover:text-indigo-300'
                }`}
              >
                Ekspor
              </button>
              {openTopMenu === 'ekspor' && (
                <div role="menu" className="absolute left-0 top-full z-50 mt-1 w-52 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
                  <button type="button" role="menuitem" onClick={() => { handleExportSrt(); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><FileText className="h-3.5 w-3.5" /> Ekspor SRT</button>
                  <button type="button" role="menuitem" onClick={() => { handleExportVtt(); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><FileText className="h-3.5 w-3.5" /> Ekspor VTT</button>
                  <div className="my-1 border-t border-slate-800" />
                  <button type="button" role="menuitem" onClick={() => { setRenderModalOpen(true); setOpenTopMenu(null); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Film className="h-3.5 w-3.5" /> Render MP4 / WebM</button>
                </div>
              )}
            </div>

            {/* Toolbar actions */}
            <div className="ml-2 flex shrink-0 items-center gap-1.5 border-l border-slate-800 pl-2">
              <button
                type="button"
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/60 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-indigo-300"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/60 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-indigo-300"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleManualSave()}
                title="Simpan proyek (Ctrl+S)"
                className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-[11px] font-semibold transition-colors ${
                  saveFlash
                    ? 'border-emerald-600/60 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-indigo-500/50 hover:text-indigo-300'
                }`}
              >
                <Save className="h-3.5 w-3.5" />
                <span>
                  {saveLabel === 'Menyimpan...'
                    ? 'Menyimpan…'
                    : saveFlash
                      ? 'Tersimpan'
                      : 'Simpan'}
                </span>
              </button>
            </div>
          </nav>

          <button
            type="button"
            onClick={() => setRenderModalOpen(true)}
            className="inline-flex min-h-[38px] items-center gap-2 rounded bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] whitespace-nowrap shrink-0"
          >
            <Film className="h-3.5 w-3.5" />
            <span>Render MP4 / WebM</span>
          </button>
        </div>
      </header>

      {/* Mobile quick bar for Project & Ratio */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-[#0F172A] px-4 py-2 text-xs md:hidden">
        <button
          type="button"
          onClick={() => openProjectModal('list')}
          className="truncate font-medium text-indigo-300"
        >
          Proyek: {activeProject.title}
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLeftCollapsed((v) => !v)}
            aria-pressed={leftCollapsed}
            aria-label={`${
              leftCollapsed ? 'Tampilkan' : 'Sembunyikan'
            } panel adegan (Ctrl+B)`}
            title={`${leftCollapsed ? 'Tampilkan' : 'Sembunyikan'} panel adegan (Ctrl+B)`}
            className={panelToggleClass(leftCollapsed)}
          >
            {leftCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveProject((p) => ({
                ...p,
                aspectRatio: p.aspectRatio === '9:16' ? '16:9' : '9:16',
              }))
            }
            className="rounded border border-slate-700 px-2.5 py-1 font-mono text-[11px] whitespace-nowrap shrink-0"
          >
            {activeProject.aspectRatio}
          </button>
          <button
            type="button"
            onClick={() => setRightCollapsed((v) => !v)}
            aria-pressed={rightCollapsed}
            aria-label={`${
              rightCollapsed ? 'Tampilkan' : 'Sembunyikan'
            } panel inspector (Ctrl+Shift+B)`}
            title={`${
              rightCollapsed ? 'Tampilkan' : 'Sembunyikan'
            } panel inspector (Ctrl+Shift+B)`}
            className={panelToggleClass(rightCollapsed)}
          >
            {rightCollapsed ? (
              <PanelRightOpen className="h-4 w-4" />
            ) : (
              <PanelRightClose className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleManualSave()}
            aria-label="Simpan proyek (Ctrl+S)"
            title="Simpan proyek (Ctrl+S)"
            className={panelToggleClass(saveFlash)}
          >
            <Save className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main 3-Column Motion-Comic Maker Workspace */}
      <main className="relative flex w-full min-h-0 flex-1 flex-col px-4 py-4 sm:px-6">
        {leftCollapsed && (
          <button
            type="button"
            onClick={() => setLeftCollapsed(false)}
            title="Tampilkan panel adegan"
            aria-label="Tampilkan panel adegan"
            className="absolute left-2 top-4 z-40 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-[#0F172A] text-slate-400 transition-colors hover:border-indigo-500/50 hover:bg-indigo-500/10 hover:text-indigo-300"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
        <div className="grid grid-cols-1 items-start gap-5 transition-all lg:h-full lg:min-h-0 lg:grid-cols-12 lg:items-stretch">
          {/* Left Rail: Scene Storyboard */}
          <div
            className={`min-w-0 lg:h-full lg:min-h-0 ${LEFT_SPAN_CLASSES[leftSpan]} ${
              leftCollapsed ? 'hidden' : ''
            }`}
          >
            <SceneRail
              scenes={activeProject.scenes}
              project={activeProject}
              providers={providers}
              activeSceneIndex={activeSceneIndex}
              selectedLayerId={selectedLayerId}
              activeTab={activeTab}
              aspectRatio={activeProject.aspectRatio}
              autoFitDuration={activeProject.audioSettings.autoFitSceneDuration}
              busyMessage={busyMessage}
              onSelectScene={handleSelectScene}
              onSelectSceneDetail={handleSelectSceneDetail}
              onSelectLayerInScene={handleSelectLayerInScene}
              onSelectSubtitleInScene={handleSelectSubtitleInScene}
              onAddScene={handleAddScene}
              onDuplicateScene={handleDuplicateScene}
              onDuplicateVariant={handleDuplicateVariant}
              onMoveScene={handleMoveScene}
              onReorderScenes={handleReorderScenes}
              onDeleteScene={handleDeleteScene}
              onBatchDeleteEmpty={handleBatchDeleteEmpty}
              onCollapseSidebar={() => setLeftCollapsed(true)}
              onGenerateTtsForScene={handleGenerateTtsForScene}
              onUpdateProject={(patch) =>
                updateActiveProject((proj) => ({ ...proj, ...patch }))
              }
              onUseAsset={handleUseAsset}
            />
          </div>

          {/* Center: Interactive 9:16 / 16:9 Parallax Stage & Continuous Timeline */}
          <div className={`min-w-0 lg:h-full lg:min-h-0 ${CENTER_SPAN_CLASSES[centerSpan]}`}>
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
              activeTab={activeTab}
              onSelectLayer={(id) => {
                setSelectedLayerId(id);
                setActiveTab('layers');
              }}
              onDragLayerPosition={(layerId, xPct, yPct) =>
                handleUpsertKeyframeAtTime(layerId, { x: xPct, y: yPct })
              }
              onDragSubtitlePosition={(xPct, yPct) =>
                handleUpdateSubtitle({ xPct, yPct })
              }
              onDragTitlePosition={(xPct, yPct) => {
                if (!activeScene) return;
                const current =
                  activeScene.titleCard ?? createDefaultTitleCard(activeScene.title);
                updateActiveScene({
                  titleCard: { ...current, enabled: true, xPct, yPct },
                });
              }}
            />

          </div>

          {/* Right: Tabbed Inspector */}
          <div
            className={`min-w-0 lg:h-full lg:min-h-0 ${RIGHT_SPAN_CLASSES[rightSpan]} ${
              rightCollapsed ? 'hidden' : ''
            }`}
          >
            <InspectorPanel
              project={activeProject}
              scene={activeScene}
              providers={providers}
              activeTab={activeTab}
              selectedLayerId={selectedLayerId}
              selectedKeyframeId={selectedKeyframeId}
              localTimeSec={localTimeSec}
              busyMessage={busyMessage}
                             errorMessage={errorMessage}
               onClearError={() => setErrorMessage(null)}
              onChangeTab={setActiveTab}
              onSelectLayer={setSelectedLayerId}
              onUpdateScene={updateActiveScene}
              onUpdateProject={(patch) =>
                updateActiveProject((proj) => {
                  if (patch.globalSubtitleEnabled === true && activeScene) {
                    const src = activeScene.subtitle;
                    const sharedLayout: Partial<SubtitleConfig> = {
                      enabled: src.enabled,
                      showTitleTag: src.showTitleTag,
                      xPct: src.xPct,
                      yPct: src.yPct,
                      widthPct: src.widthPct,
                      heightPct: src.heightPct ?? 0,
                      fontSize: src.fontSize,
                      fontFamily: src.fontFamily,
                      titleFontFamily: src.titleFontFamily,
                      textAlign: src.textAlign,
                      textColor: src.textColor,
                      bgColor: src.bgColor,
                      bgOpacity: src.bgOpacity,
                      borderColor: src.borderColor,
                      borderWidth: src.borderWidth,
                      borderOpacity: src.borderOpacity,
                      borderRadius: src.borderRadius,
                    };
                    return {
                      ...proj,
                      ...patch,
                      scenes: proj.scenes.map((sc) => ({
                        ...sc,
                        subtitle: { ...sc.subtitle, ...sharedLayout },
                      })),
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
              onUpdateSubtitle={handleUpdateSubtitle}
              onApplySubtitleGlobal={handleApplySubtitleGlobal}
              onApplySceneVisualToAll={handleApplySceneVisualToAll}
              onApplySceneVisualToFollowing={handleApplySceneVisualToFollowing}
              onApplyAudioVolumeToAll={handleApplyAudioToAll}
              onApplyTitleToAll={handleApplyTitleToAll}
              onPreviewTransition={handlePreviewTransition}
              onDuplicateLayer={handleDuplicateLayer}
              onApplyLayerMotionToAll={handleApplyLayerMotionToAll}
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
              onUploadMasterVo={handleUploadMasterVo}
              onCollapseSidebar={() => setRightCollapsed(true)}
            />
          </div>
        </div>
        {rightCollapsed && (
          <button
            type="button"
            onClick={() => setRightCollapsed(false)}
            title="Tampilkan panel inspector"
            aria-label="Tampilkan panel inspector"
            className="absolute right-2 top-4 z-40 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-[#0F172A] text-slate-400 transition-colors hover:border-indigo-500/50 hover:bg-indigo-500/10 hover:text-indigo-300"
          >
            <PanelRightOpen className="h-4 w-4" />
          </button>
        )}
      </main>
      <AiChatBox
        project={activeProject}
        activeSceneIndex={activeSceneIndex}
        onSend={handleAssistantSend}
        open={chatOpen}
        onOpenChange={setChatOpen}
      />

      {/* Dock bawah: pemutar & timeline lebar penuh (menempel di dasar layar) */}
      <div
        ref={dockRef}
        className="sticky bottom-0 z-30 flex w-full shrink-0 flex-col border-t border-slate-800 bg-[#0F172A]/95 backdrop-blur-sm lg:static"
        style={dockHidden ? undefined : { height: dockHeight }}
      >
        {dockHidden ? (
          <div className="flex w-full items-center justify-between gap-3 bg-slate-900/60 px-3 py-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectScene(Math.max(0, activeSceneIndex - 1))}
                aria-label="Adegan Sebelumnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex min-h-[38px] items-center gap-2 rounded bg-[#4F46E5] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3]"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{isPlaying ? 'Jeda' : 'Putar'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectScene(Math.min(activeProject.scenes.length - 1, activeSceneIndex + 1))}
                aria-label="Adegan Berikutnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <span className="text-[11px] tabular-nums text-slate-400">
                {`${String(Math.floor(globalTimeSec / 60)).padStart(2, '0')}:${String(Math.floor(globalTimeSec % 60)).padStart(2, '0')}`}
                {' / '}
                {`${String(Math.floor(totalDurationSec / 60)).padStart(2, '0')}:${String(Math.floor(totalDurationSec % 60)).padStart(2, '0')}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDockHidden(false)}
              title="Tampilkan kembali pemutar & timeline"
              className="inline-flex items-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-300 transition-colors hover:bg-slate-800 hover:text-indigo-300"
            >
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Tampilkan Pemutar &amp; Timeline</span>
            </button>
          </div>
        ) : (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Ubah tinggi dock pemutar dan timeline"
              title="Tarik untuk mengubah tinggi dock · klik dua kali untuk ukuran awal"
              onPointerDown={beginDockResize}
              onDoubleClick={() => setDockHeight(300)}
              className="group relative flex h-6 w-full shrink-0 cursor-row-resize touch-none select-none items-center justify-center border-b border-slate-800/80 bg-slate-900/40"
            >
              <span className="h-1 w-16 rounded-full bg-slate-600 transition-colors group-hover:bg-indigo-500/80" />
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setDockHidden(true)}
                aria-label="Sembunyikan timeline"
                title="Sembunyikan timeline"
                className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-800 hover:text-indigo-300"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="studio-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-2 sm:px-5">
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
            selectedLayer={selectedLayer}
            selectedKeyframeId={selectedKeyframeId}
            onTogglePlay={() => setIsPlaying((p) => !p)}
                          onChangeLoopMode={setLoopMode}
            onScrubGlobal={handleScrubGlobal}
            onScrubLocal={handleScrubLocal}
            onSelectScene={handleSelectScene}
            onAddKeyframeAtCurrent={() => {
              if (selectedLayer) handleUpsertKeyframeAtTime(selectedLayer.id, {});
            }}
            onAddKeyframeAtTime={(timeSec) => {
              if (selectedLayer) {
                handleUpsertKeyframeAtTime(selectedLayer.id, {}, timeSec);
              }
            }}
            onUpdateKeyframeTime={handleUpdateKeyframeTime}
            onResetKeyframes={() => {
              if (selectedLayer) handleResetKeyframes(selectedLayer.id);
            }}
            onSelectKeyframe={(kf) => setSelectedKeyframeId(kf.id)}
            onDeleteKeyframe={handleDeleteKeyframe}
            onUpdateSubtitleCues={handleUpdateSubtitleCues}
            onUpdateTransitionDuration={handleChangeTransitionDuration}
          />
            </div>
          </>
        )}
      </div>

      <ProjectModal
        isOpen={projectModalOpen}
        projects={projects}
        activeProjectId={activeProject.id}
        providers={providers}
        initialSection={projectModalSection}
        onClose={() => setProjectModalOpen(false)}
        onSelectProject={async (id) => {
          setIsPlaying(false);
          await flushPendingSave();
          setActiveProjectId(id);
          setActiveSceneIndex(0);
          setGlobalTimeSec(0);
        }}
        onCreateBlankProject={handleCreateBlankProject}
        onCreateTemplateProject={handleCreateTemplateProject}
        onCreateAiProject={handleCreateAiProject}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-lg border border-slate-700 bg-[#0F172A] p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Prompt AI Master (copy)</h2>
              <button
                type="button"
                onClick={() => setPromptModalOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>
            <textarea
              readOnly
              value={MASTER_AI_PROMPT}
              className="mb-3 h-96 w-full resize-none rounded border border-slate-800 bg-slate-950 p-2 text-xs text-slate-200"
            />
            <button
              type="button"
              onClick={async () => {
                setPromptCopyStatus('loading');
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
                  window.alert('Gagal menyalin. Silakan pilih teks di kotak lalu Ctrl+C.');
                  window.setTimeout(() => setPromptCopyStatus('idle'), 2000);
                }
              }}
              disabled={promptCopyStatus === 'loading'}
              className="inline-flex h-9 items-center justify-center rounded border border-indigo-500/50 bg-indigo-500/10 px-3 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20"
            >
              {promptCopyStatus === 'loading'
                ? 'Menyalin...'
                : promptCopyStatus === 'success'
                  ? 'Tersalin ✓'
                  : promptCopyStatus === 'error'
                    ? 'Gagal ✗'
                    : 'Copy Prompt'}
            </button>
          </div>
        </div>
      )}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="flex w-full max-w-2xl flex-col rounded-lg border border-slate-700 bg-[#0F172A] p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Import Proyek dari JSON</h2>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>
            <p className="mb-2 text-xs text-slate-400">
              Tempel JSON proyek di bawah, atau pilih file .json.
            </p>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="{ ... }"
              className="mb-3 h-64 w-full resize-none rounded border border-slate-800 bg-slate-950 p-2 text-xs text-slate-200"
            />
            <div className="flex items-center justify-between gap-2">
              <input
                ref={importFileRef}
                type="file"
                accept="application/json,.json"
                className="text-xs text-slate-300"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportProjectJson(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => void importProjectFromText(importText)}
                className="rounded bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3730A3]"
              >
                Import dari Teks
              </button>
            </div>
          </div>
        </div>
      )}
      <ShortcutHelpModal
        isOpen={shortcutHelpOpen}
        onClose={() => setShortcutHelpOpen(false)}
      />
      <AssetLibraryModal
        isOpen={assetLibraryOpen}
        onClose={() => setAssetLibraryOpen(false)}
        onInsert={handleInsertAsset}
      />
    </div>
  );
}
