import { useEffect, useRef, useState } from 'react';
import { TtsCachePanel } from './TtsCachePanel';
import { DownloadedNarratorPicker } from './DownloadedNarratorPicker';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Clapperboard, ClipboardPaste, Copy, CopyPlus, FolderOpen, FolderPlus, GripVertical, HardDrive, LayoutTemplate, Image as ImageIcon, Layers, Loader2, Mic, MoreVertical, PanelLeftClose, Play, Plus, Scissors, Sparkles, Square, Trash2, Type as TypeIcon, Upload, Volume2, X } from 'lucide-react';
import {
  deleteAssetFromLibrary,
  fetchAssetLibrary,
  fetchTtsCache,
  generateTtsOnServer,
  updateAssetMetaOnServer,
  uploadAssetToLibrary,
  type AssetLibraryItem,
  type TtsCacheEntryInfo,
} from '../../utils/studioApi';
import {
  playSingleAudioUrl,
  registerSingleAudioElement,
  useSingleAudioPreviewId,
} from '../../utils/singleAudioPreview';
import type { AspectRatioMode, ComicProject, ComicScene, NarrationStyleId, ProviderStatus, TtsProviderId } from '../../shared/comicTypes';
import { getNarrationStyle, NARRATION_STYLES } from '../../shared/narrationStyles';
import { getEffectiveSceneDuration } from '../../shared/motionEngine';
import { isVideoSrc } from '../../shared/layerMedia';
import { countShotPlaceholders } from '../../shared/narrationHelpers';
import { getPresentationShapePresetMeta } from '../../shared/presentationShapes';

const ALL_ASSET_FOLDERS = '__all__';
const NO_ASSET_FOLDER = '__none__';
const AUDIO_FILE_RE = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;
const ASSET_FOLDERS_KEY = 'kronik-studio:asset-folders';

interface SceneRailProps {
  scenes: ComicScene[];
  project: ComicProject;
  providers: ProviderStatus | null;
  activeSceneIndex: number;
  selectedLayerId?: string | null;
  selectedTextId?: string | null;
  selectedAudioId?: string | null;
  selectedShapeId?: string | null;
  selectedGroupId?: string | null;
  activeTab?: string;
  aspectRatio: AspectRatioMode;
  autoFitDuration: boolean;
  busyMessage: string | null;
  busyPercent?: number | null;
  onSelectScene: (idx: number) => void;
  onSelectSceneDetail?: (idx: number) => void;
  onSelectLayerInScene?: (sceneIdx: number, layerId: string) => void;
  onSelectSubtitleInScene?: (sceneIdx: number) => void;
  onSelectAudioInScene?: (sceneIdx: number, audioId: string) => void;
  onSelectTextInScene?: (sceneIdx: number, textId: string) => void;
  onAddTextInScene?: (sceneIdx: number) => void;
  onSelectShapeInScene?: (sceneIdx: number, shapeId: string) => void;
  onAddShapeInScene?: (sceneIdx: number) => void;
  onSelectGroupInScene?: (sceneIdx: number, groupId: string) => void;
  onAddGroupInScene?: (sceneIdx: number) => void;
  onToggleGroupCollapsed?: (groupId: string) => void;
  onCopySelection?: () => void;
  onCopyGroup?: (groupId: string) => void;
  onSaveGroupTemplate?: (groupId: string) => void;
  onPasteClipboardInScene?: (sceneIdx: number) => void;
  clipboardHasContent?: boolean;
  objectTemplates?: { id: string; name: string }[];
  onSaveObjectTemplate?: () => void;
  onInsertObjectTemplateInScene?: (sceneIdx: number, templateId: string) => void;
  onDeleteGroupInScene?: (groupId: string) => void;
  onDeleteObjectTemplate?: (templateId: string) => void;
  onRenameObjectTemplate?: (templateId: string, name: string) => void;
  onUpdateSubtitleCues?: (sceneIdx: number, cues: Array<{ id: string; start: number; end: number; text: string }>) => void;
  railTab?: 'scenes' | 'narration' | 'assets' | 'templates';
  onRailTabChange?: (tab: 'scenes' | 'narration' | 'assets' | 'templates') => void;
  onJumpToSubtitleCue?: (sceneIdx: number, startSec: number) => void;
  onAddSubtitleCue?: (sceneIdx: number) => void;
  onSelectTitleCardInScene?: (sceneIdx: number) => void;
  onAddScene: () => void;
  onDuplicateScene: (idx: number) => void;
  onDuplicateVariant: (idx: number) => void;
  onMoveScene: (idx: number, dir: -1 | 1) => void;
  onReorderScenes?: (fromIdx: number, toIdx: number) => void;
  onReorderLayers?: (sceneIdx: number, fromLayerId: string, toLayerId: string) => void;
  onReorderTextOverlays?: (sceneIdx: number, fromTextId: string, toTextId: string) => void;
  onAddObjectInScene?: (sceneIdx: number, files: FileList) => void;
  onAddAudioObjectInScene?: (sceneIdx: number, file: File) => void;
  onDeleteScene: (idx: number) => void;
  onBatchDeleteEmpty?: () => void;
  onCollapseSidebar?: () => void;
  onGenerateTtsForScene?: (sceneId: string) => void;
  onBatchGenerateAllTts?: (onlyMissing?: boolean) => void;
  onApplyCachedAudioToScene?: (sceneId: string, entry: TtsCacheEntryInfo) => Promise<void> | void;
  onApplySavedNarration?: (entry: TtsCacheEntryInfo) => Promise<void> | void;
  onOpenManualSplit?: (opts?: { audioUrl?: string; cacheKey?: string }) => void;
  onBatchGenerateAllVisuals?: (mode?: 'ai' | 'free-stock') => void;
  onSyncAllScenesWithTts?: () => void;
  batchRunning?: boolean;
  onCancelBatch?: () => void;
  onUpdateProject: (patch: Partial<ComicProject>) => void;
  onUseAsset?: (asset: AssetLibraryItem) => void;
}

export function SceneRail({
  scenes,
  project,
  providers,
  activeSceneIndex,
  selectedLayerId,
  selectedTextId,
  selectedAudioId,
  selectedShapeId,
  selectedGroupId,
  activeTab,
  aspectRatio,
  autoFitDuration,
  busyMessage,
  busyPercent,
  onSelectScene,
  onSelectSceneDetail,
  onSelectLayerInScene,
  onSelectSubtitleInScene,
  onSelectAudioInScene,
  onSelectTextInScene,
  onAddTextInScene,
  onSelectShapeInScene,
  onAddShapeInScene,
  onSelectGroupInScene,
  onAddGroupInScene,
  onToggleGroupCollapsed,
  onCopySelection,
  onCopyGroup,
  onSaveGroupTemplate,
  onPasteClipboardInScene,
  clipboardHasContent,
  objectTemplates,
  onSaveObjectTemplate,
  onInsertObjectTemplateInScene,
  onDeleteGroupInScene,
  onDeleteObjectTemplate,
  onRenameObjectTemplate,
  onUpdateSubtitleCues,
  railTab,
  onRailTabChange,
  onJumpToSubtitleCue,
  onAddSubtitleCue,
  onSelectTitleCardInScene,
  onAddScene,
  onDuplicateScene,
  onDuplicateVariant,
  onMoveScene,
  onReorderScenes,
  onReorderLayers,
  onReorderTextOverlays,
  onAddObjectInScene,
  onAddAudioObjectInScene,
  onDeleteScene,
  onBatchDeleteEmpty,
  onCollapseSidebar,
  onGenerateTtsForScene,
  onBatchGenerateAllTts,
  onApplyCachedAudioToScene,
  onApplySavedNarration,
  onOpenManualSplit,
  onBatchGenerateAllVisuals,
  onSyncAllScenesWithTts,
  batchRunning,
  onCancelBatch,
  onUpdateProject,
  onUseAsset,
}: SceneRailProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [dragObject, setDragObject] = useState<{ sceneIdx: number; type: 'layer' | 'text'; id: string } | null>(null);
  const [overObject, setOverObject] = useState<{ sceneIdx: number; type: 'layer' | 'text'; id: string } | null>(null);
  const objectFileRef = useRef<HTMLInputElement | null>(null);
  const activeSceneRef = useRef<HTMLDivElement | null>(null);
  const objectTargetSceneRef = useRef<number | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);
  const audioTargetSceneRef = useRef<number | null>(null);
  const [tab, setTab] = useState<'scenes' | 'narration' | 'assets' | 'templates'>(railTab ?? 'scenes');
  useEffect(() => {
    if (railTab) setTab(railTab);
  }, [railTab]);
  useEffect(() => {
    onRailTabChange?.(tab);
  }, [tab, onRailTabChange]);
  const [expandedScenes, setExpandedScenes] = useState<Set<number>>(
    () => new Set([activeSceneIndex])
  );
  useEffect(() => {
    setExpandedScenes((prev) => {
      const next = new Set(prev);
      next.add(activeSceneIndex);
      return next;
    });
  }, [activeSceneIndex]);
  // Fokuskan treeview ke adegan aktif (gulir otomatis).
  useEffect(() => {
    activeSceneRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeSceneIndex]);
  const [openSceneMenuIdx, setOpenSceneMenuIdx] = useState<number | null>(null);
  const [openAddMenuSceneIdx, setOpenAddMenuSceneIdx] = useState<number | null>(null);
  const [openActionsMenuSceneIdx, setOpenActionsMenuSceneIdx] = useState<number | null>(null);
  const [openGroupMenuId, setOpenGroupMenuId] = useState<string | null>(null);
  const railRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (
      openSceneMenuIdx === null &&
      openAddMenuSceneIdx === null &&
      openActionsMenuSceneIdx === null &&
      openGroupMenuId === null
    ) {
      return;
    }
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-scene-menu-root="true"]')) return;
      setOpenSceneMenuIdx(null);
      setOpenAddMenuSceneIdx(null);
      setOpenActionsMenuSceneIdx(null);
      setOpenGroupMenuId(null);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenSceneMenuIdx(null);
        setOpenAddMenuSceneIdx(null);
        setOpenActionsMenuSceneIdx(null);
        setOpenGroupMenuId(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openSceneMenuIdx, openAddMenuSceneIdx, openActionsMenuSceneIdx, openGroupMenuId]);

  const [fullNarrationOpen, setFullNarrationOpen] = useState(false);
  const [fullNarrationCopyState, setFullNarrationCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [assets, setAssets] = useState<AssetLibraryItem[]>([]);
  const [assetBusy, setAssetBusy] = useState(false);
  const [assetBusyLabel, setAssetBusyLabel] = useState<string | null>(null);
  const [assetBusyPercent, setAssetBusyPercent] = useState<number | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [assetFolderFilter, setAssetFolderFilter] = useState(ALL_ASSET_FOLDERS);
  const [newAssetFolder, setNewAssetFolder] = useState('');
  const [createdAssetFolders, setCreatedAssetFolders] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(ASSET_FOLDERS_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === 'string') : [];
    } catch {
      return [];
    }
  });
  const assetFileRef = useRef<HTMLInputElement | null>(null);
  const masterAudioRef = useRef<HTMLAudioElement | null>(null);
  const activePreviewId = useSingleAudioPreviewId();
  const [samplingVoice, setSamplingVoice] = useState(false);
  const [narrationCacheOpen, setNarrationCacheOpen] = useState(false);

  const handlePlaySelectedVoiceSample = async () => {
    const samplePreviewId = `voice-sample:${project.ttsProvider}::${project.ttsVoice}`;
    if (activePreviewId === samplePreviewId) {
      playSingleAudioUrl(samplePreviewId, '');
      return;
    }
    setSamplingVoice(true);
    try {
      const cacheRes = await fetchTtsCache();
      const matched = (cacheRes.entries || []).find(
        (e) =>
          e.audioUrl &&
          e.provider === project.ttsProvider &&
          e.voice === project.ttsVoice
      );
      if (matched?.audioUrl) {
        playSingleAudioUrl(samplePreviewId, matched.audioUrl);
        return;
      }
      const sampleRes = await generateTtsOnServer({
        projectId: project.id,
        sceneId: scenes[activeSceneIndex]?.id || scenes[0]?.id || 'sample',
        text: 'Halo, ini adalah contoh suara narasi untuk proyek Anda.',
        provider: project.ttsProvider,
        voice: project.ttsVoice,
        style: project.ttsStyle,
      });
      playSingleAudioUrl(samplePreviewId, sampleRes.audioUrl);
    } catch {
      // Abaikan jika pratinjau sampel gagal
    } finally {
      setSamplingVoice(false);
    }
  };

  const refreshAssets = async (silent = false) => {
    if (!silent) {
      setAssetBusy(true);
      setAssetBusyLabel('Memuat pustaka aset...');
      setAssetBusyPercent(null);
    }
    setAssetError(null);
    try {
      setAssets(await fetchAssetLibrary());
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Gagal memuat aset.');
    } finally {
      if (!silent) {
        setAssetBusy(false);
        setAssetBusyLabel(null);
      }
    }
  };

  useEffect(() => {
    if (tab === 'assets') void refreshAssets();
  }, [tab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ASSET_FOLDERS_KEY, JSON.stringify(createdAssetFolders));
    } catch {
      /* localStorage opsional */
    }
  }, [createdAssetFolders]);

  const handleDeleteAsset = async (filename: string) => {
    if (!window.confirm(`Hapus aset "${filename}"? Tindakan ini tidak bisa dibatalkan.`)) return;
    setAssetBusy(true);
    setAssetBusyLabel(`Menghapus ${filename}...`);
    setAssetBusyPercent(null);
    setAssetError(null);
    try {
      await deleteAssetFromLibrary(filename);
      await refreshAssets(true);
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Gagal menghapus aset.');
    } finally {
      setAssetBusy(false);
      setAssetBusyLabel(null);
    }
  };

  const handleAssetFolderChange = async (filename: string, folder: string) => {
    setAssetError(null);
    try {
      await updateAssetMetaOnServer(filename, { folder });
      await refreshAssets();
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Gagal memindahkan aset ke folder.');
    }
  };

  const handleCreateAssetFolder = () => {
    const name = newAssetFolder.trim();
    if (!name) return;
    setCreatedAssetFolders((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setAssetFolderFilter(name);
    setNewAssetFolder('');
  };
  const sceneAudioRefs = useRef<Record<string, HTMLAudioElement | null>>({});

  const ttsProviderInfo =
    (providers?.tts ?? []).find((p) => p.id === project.ttsProvider) ??
    (providers?.tts ?? [])[0] ??
    null;
  // Pastikan suara yang tersimpan tetap tampil sebagai opsi walau provider
  // belum termuat atau suaranya tidak ada di katalog.
  const assetFolders = Array.from(
    new Set([
      ...createdAssetFolders,
      ...assets
        .map((a) => a.folder?.trim())
        .filter((f): f is string => Boolean(f)),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const filteredAssets = assets.filter((asset) => {
    const assetFolder = asset.folder?.trim() ?? '';
    if (assetFolderFilter === NO_ASSET_FOLDER) return !assetFolder;
    if (assetFolderFilter !== ALL_ASSET_FOLDERS) return assetFolder === assetFolderFilter;
    return true;
  });

  const assetGroups = [
    {
      id: 'image',
      label: 'Gambar',
      icon: <ImageIcon className="h-3 w-3" />,
      items: [] as AssetLibraryItem[],
    },
    {
      id: 'video',
      label: 'Video',
      icon: <Clapperboard className="h-3 w-3" />,
      items: [] as AssetLibraryItem[],
    },
    {
      id: 'audio',
      label: 'Suara',
      icon: <Volume2 className="h-3 w-3" />,
      items: [] as AssetLibraryItem[],
    },
  ];
  filteredAssets.forEach((asset) => {
    const group = AUDIO_FILE_RE.test(asset.filename)
      ? assetGroups[2]
      : isVideoSrc(asset.url)
        ? assetGroups[1]
        : assetGroups[0];
    group.items.push(asset);
  });
  const groupedAssets = assetGroups.filter((group) => group.items.length > 0);

  return (
    <aside ref={railRef} className="relative flex h-full min-h-0 flex-col bg-[#11141C] text-slate-200">
      {/* Tab Bar */}
      <div className="studio-scroll flex shrink-0 overflow-x-auto border-b border-[#242938] bg-[#0B0D12]">
        <button
          type="button"
          onClick={() => setTab('scenes')}
          className={`flex min-h-[40px] min-w-[54px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'scenes'
              ? 'border-[#6366F1] bg-[#11141C] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Clapperboard className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Adegan</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('narration')}
          className={`flex min-h-[40px] min-w-[54px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'narration'
              ? 'border-[#6366F1] bg-[#11141C] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Narasi</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('assets')}
          className={`flex min-h-[40px] min-w-[54px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'assets'
              ? 'border-[#6366F1] bg-[#11141C] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Aset</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('templates')}
          className={`flex min-h-[40px] min-w-[54px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'templates'
              ? 'border-[#6366F1] bg-[#11141C] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Template</span>
        </button>
      </div>
      {busyMessage && (
        <div className="border-b border-indigo-700/40 bg-indigo-950/50 px-3 py-2 text-xs text-indigo-200">
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-300" />
              <span className="min-w-0 truncate">{busyMessage}</span>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {typeof busyPercent === 'number' && (
                <span className="font-mono text-[10px] text-indigo-300 tabular-nums">
                  {Math.round(busyPercent)}%
                </span>
              )}
              {batchRunning && onCancelBatch && (
                <button
                  type="button"
                  onClick={onCancelBatch}
                  className="shrink-0 rounded border border-rose-500/40 bg-rose-950/60 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/70"
                >
                  Batalkan
                </button>
              )}
            </div>
          </div>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-indigo-950">
            {typeof busyPercent === 'number' ? (
              <div
                className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-150 will-change-transform"
                style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, busyPercent / 100))})` }}
              />
            ) : (
              <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
            )}
          </div>
        </div>
      )}

      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242938] px-3 py-1.5">
        <p className="font-mono text-[10px] text-slate-400 tabular-nums">
          {scenes.length} adegan · {aspectRatio}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          {tab === 'scenes' && (
            <button
              type="button"
              onClick={onAddScene}
              className="inline-flex h-6 items-center gap-1 rounded bg-[#6366F1] px-2 text-[10px] font-semibold text-white transition-colors hover:bg-[#4F46E5] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3 w-3" />
              <span>Tambah</span>
            </button>
          )}
          {onCollapseSidebar && (
            <button
              type="button"
              onClick={onCollapseSidebar}
              aria-label="Sembunyikan panel adegan"
              title="Sembunyikan panel adegan (Ctrl+B)"
              className="hidden h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 transition-colors hover:border-slate-600 hover:text-indigo-300 lg:inline-flex"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {tab === 'scenes' && (
        <>
          {(() => {
            const visualStats = countShotPlaceholders(scenes);
            if (visualStats.totalNeeded <= 0 || !onBatchGenerateAllVisuals) return null;
            return (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-[#242938] bg-[#141824] px-3 py-1.5">
                <span className="text-[10px] font-medium text-amber-200">
                  Slot visual kosong: {visualStats.totalNeeded}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => onBatchGenerateAllVisuals('ai')}
                    className="inline-flex h-6 items-center gap-1 rounded bg-[#4F46E5] px-2 text-[10px] font-semibold text-white hover:bg-[#4338CA] disabled:opacity-40 whitespace-nowrap"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Isi Visual AI</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => onBatchGenerateAllVisuals('free-stock')}
                    className="inline-flex h-6 items-center rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40 whitespace-nowrap"
                  >
                    Foto Gratis
                  </button>
                </div>
              </div>
            );
          })()}
          {/* Scene Tree */}
          <div className="studio-scroll min-h-0 space-y-2 overflow-y-auto p-2.5 lg:flex-1">
            {scenes.map((scene, idx) => {
              const isActive = idx === activeSceneIndex;
              const isExpanded = expandedScenes.has(idx);
              const thumbSrc = scene.layers.find((l) => l.visible)?.imageSrc;
              const effDur = getEffectiveSceneDuration(scene, autoFitDuration);
              const objCount =
                scene.layers.length +
                (scene.textOverlays?.length ?? 0) +
                (scene.shapes?.length ?? 0);

              return (
                <div
                  key={scene.id}
                  ref={isActive ? activeSceneRef : undefined}
                  draggable={Boolean(onReorderScenes)}
                  onDragStart={(e) => {
                    if (!onReorderScenes) return;
                    const target = e.target as HTMLElement;
                    const fromObject = target?.closest?.('[data-object-drag="true"]');
                    if (fromObject) return;
                    const handle = target?.closest?.('[data-scene-drag-handle]');
                    if (!handle) {
                      e.preventDefault();
                      return;
                    }
                    setDragIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(idx));
                  }}
                  onDragOver={(e) => {
                    if (!onReorderScenes || dragIdx === null) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (overIdx !== idx) setOverIdx(idx);
                  }}
                  onDragLeave={() => setOverIdx((cur) => (cur === idx ? null : cur))}
                  onDrop={(e) => {
                    if (!onReorderScenes) return;
                    e.preventDefault();
                    const from = dragIdx ?? Number(e.dataTransfer.getData('text/plain'));
                    if (Number.isFinite(from) && from !== idx) onReorderScenes(from, idx);
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  className={`rounded border transition-colors ${
                    overIdx === idx && dragIdx !== null && dragIdx !== idx
                      ? 'border-indigo-400 ring-1 ring-indigo-400/60'
                      : isActive
                        ? 'border-[#6366F1] bg-[#6366F1]/10'
                        : 'border-[#242938] bg-[#181C27] hover:border-slate-600'
                  } ${dragIdx === idx ? 'opacity-60' : ''}`}
                >
                  {/* Scene Row Header */}
                  <div className="flex items-start gap-1 p-1.5">
                    {onReorderScenes && (
                      <button
                        type="button"
                        data-scene-drag-handle="true"
                        aria-label="Seret untuk memindahkan adegan"
                        title="Seret untuk mengubah urutan"
                        className="mt-0.5 cursor-grab rounded p-0.5 text-slate-500 hover:bg-slate-700 hover:text-slate-100 active:cursor-grabbing"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedScenes((prev) => {
                          const next = new Set(prev);
                          if (next.has(idx)) next.delete(idx);
                          else next.add(idx);
                          return next;
                        });
                      }}
                      aria-label={isExpanded ? 'Tutup isi adegan' : 'Buka isi adegan'}
                      title={isExpanded ? 'Ciutkan isi adegan' : 'Lihat objek dalam adegan'}
                      className="mt-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectScene(idx);
                        onSelectSceneDetail?.(idx);
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                    >
                      <div
                        className={`mt-0.5 shrink-0 overflow-hidden rounded-xs border border-[#242938] bg-[#090B10] ${
                          aspectRatio === '9:16' ? 'h-11 w-7' : 'h-8 w-12'
                        }`}
                      >
                        {thumbSrc ? (
                          isVideoSrc(thumbSrc) ? (
                            <video src={thumbSrc} muted className="h-full w-full object-cover" />
                          ) : (
                            <img
                              src={thumbSrc}
                              alt={scene.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[9px] text-slate-600">
                            —
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-medium text-indigo-300 tabular-nums">
                            #{String(idx + 1).padStart(2, '0')} · {effDur.toFixed(1)}s
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {objCount} obj
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-slate-100">
                          {scene.title}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                          <Volume2
                            className={`h-3 w-3 shrink-0 ${
                              scene.audio?.src ? 'text-emerald-400' : 'text-slate-600'
                            }`}
                          />
                          <span className="truncate font-mono tabular-nums">
                            {scene.audio?.src ? `VO ${scene.audio.durationSec.toFixed(1)}s` : 'Tanpa VO'}
                          </span>
                        </div>
                      </div>
                    </button>

                    {/* Single Labeled Scene Actions Menu */}
                    <div
                      className="relative shrink-0"
                      data-scene-menu-root="true"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setOpenAddMenuSceneIdx(null);
                          setOpenActionsMenuSceneIdx(null);
                          setOpenGroupMenuId(null);
                          setOpenSceneMenuIdx((cur) => (cur === idx ? null : idx));
                        }}
                        aria-label={`Opsi adegan ${idx + 1}`}
                        title="Opsi adegan (duplikat, pindah, hapus)"
                        aria-expanded={openSceneMenuIdx === idx}
                        className={`mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
                          openSceneMenuIdx === idx
                            ? 'bg-[#6366F1]/20 text-indigo-200'
                            : 'text-slate-400 hover:bg-slate-700/70 hover:text-slate-100'
                        }`}
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                      {openSceneMenuIdx === idx && (
                        <div
                          role="menu"
                          className="absolute right-0 top-full z-40 mt-1 w-44 rounded border border-[#242938] bg-[#11141C] p-1 shadow-2xl"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onDuplicateScene(idx);
                              setOpenSceneMenuIdx(null);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                          >
                            <Copy className="h-3.5 w-3.5 text-slate-400" />
                            <span>Duplikat Adegan</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onDuplicateVariant(idx);
                              setOpenSceneMenuIdx(null);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                          >
                            <CopyPlus className="h-3.5 w-3.5 text-indigo-300" />
                            <span>Buat Varian Adegan</span>
                          </button>
                          <div className="my-1 border-t border-[#242938]" />
                          <button
                            type="button"
                            role="menuitem"
                            disabled={idx === 0}
                            onClick={() => {
                              onMoveScene(idx, -1);
                              setOpenSceneMenuIdx(null);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27] disabled:opacity-35"
                          >
                            <ArrowUp className="h-3.5 w-3.5 text-slate-400" />
                            <span>Pindah ke Atas</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={idx === scenes.length - 1}
                            onClick={() => {
                              onMoveScene(idx, 1);
                              setOpenSceneMenuIdx(null);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27] disabled:opacity-35"
                          >
                            <ArrowDown className="h-3.5 w-3.5 text-slate-400" />
                            <span>Pindah ke Bawah</span>
                          </button>
                          <div className="my-1 border-t border-[#242938]" />
                          <button
                            type="button"
                            role="menuitem"
                            disabled={scenes.length <= 1}
                            onClick={() => {
                              onDeleteScene(idx);
                              setOpenSceneMenuIdx(null);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-rose-300 hover:bg-rose-950/50 disabled:opacity-35"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus Adegan</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Expanded Scene Hierarchy */}
                  {isExpanded && (
                    <div className="border-t border-[#242938] bg-[#11141C]/60 px-2 pb-2 pt-1.5">
                      {/* Clean Toolbar: + Tambah Objek & Aksi/Template */}
                      <div
                        className="mb-1.5 flex items-center gap-1"
                        data-scene-menu-root="true"
                      >
                        <div className="relative flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenSceneMenuIdx(null);
                              setOpenActionsMenuSceneIdx(null);
                              setOpenGroupMenuId(null);
                              setOpenAddMenuSceneIdx((cur) => (cur === idx ? null : idx));
                            }}
                            aria-expanded={openAddMenuSceneIdx === idx}
                            className="flex h-7 w-full items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-indigo-200 transition-colors hover:border-[#6366F1]/60 hover:bg-[#1D2230] whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" />
                            <span>Tambah Objek</span>
                            <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                          </button>
                          {openAddMenuSceneIdx === idx && (
                            <div
                              role="menu"
                              className="absolute left-0 top-full z-40 mt-1 w-48 rounded border border-[#242938] bg-[#11141C] p-1 shadow-2xl"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenAddMenuSceneIdx(null);
                                  objectTargetSceneRef.current = idx;
                                  objectFileRef.current?.click();
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <Upload className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Gambar / Video</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenAddMenuSceneIdx(null);
                                  onAddTextInScene?.(idx);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <TypeIcon className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Objek Teks</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenAddMenuSceneIdx(null);
                                  onAddShapeInScene?.(idx);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <Square className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Bentuk Vektor</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenAddMenuSceneIdx(null);
                                  audioTargetSceneRef.current = idx;
                                  audioFileRef.current?.click();
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                                <span>Audio / SFX</span>
                              </button>
                              <div className="my-1 border-t border-[#242938]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenAddMenuSceneIdx(null);
                                  onAddGroupInScene?.(idx);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <FolderPlus className="h-3.5 w-3.5 text-slate-400" />
                                <span>Grup Baru</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {clipboardHasContent && (
                          <button
                            type="button"
                            onClick={() => onPasteClipboardInScene?.(idx)}
                            title="Tempel objek yang disalin ke adegan ini"
                            className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-indigo-200 transition-colors hover:border-[#6366F1]/60 hover:bg-[#1D2230] whitespace-nowrap shrink-0"
                          >
                            <ClipboardPaste className="h-3.5 w-3.5" />
                            <span>Tempel</span>
                          </button>
                        )}

                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenSceneMenuIdx(null);
                              setOpenAddMenuSceneIdx(null);
                              setOpenGroupMenuId(null);
                              setOpenActionsMenuSceneIdx((cur) => (cur === idx ? null : idx));
                            }}
                            title="Salin, tempel & template objek"
                            aria-label="Aksi clipboard dan template"
                            aria-expanded={openActionsMenuSceneIdx === idx}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </button>
                          {openActionsMenuSceneIdx === idx && (
                            <div
                              role="menu"
                              className="absolute right-0 top-full z-40 mt-1 w-52 rounded border border-[#242938] bg-[#11141C] p-1 shadow-2xl"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onCopySelection?.();
                                  setOpenActionsMenuSceneIdx(null);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <Copy className="h-3.5 w-3.5 text-slate-400" />
                                <span>Salin Objek Terpilih</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={!clipboardHasContent}
                                onClick={() => {
                                  onPasteClipboardInScene?.(idx);
                                  setOpenActionsMenuSceneIdx(null);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27] disabled:opacity-35"
                              >
                                <ClipboardPaste className="h-3.5 w-3.5 text-slate-400" />
                                <span>Tempel ke Adegan Ini</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onSaveObjectTemplate?.();
                                  setOpenActionsMenuSceneIdx(null);
                                }}
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                              >
                                <FolderPlus className="h-3.5 w-3.5 text-amber-300" />
                                <span>Simpan Terpilih ke Template</span>
                              </button>
                              {(objectTemplates?.length ?? 0) > 0 && (
                                <>
                                  <div className="my-1 border-t border-[#242938]" />
                                  <p className="px-2 py-1 text-[10px] font-medium text-slate-500">
                                    Sisipkan Template
                                  </p>
                                  {objectTemplates?.map((tpl) => (
                                    <button
                                      key={tpl.id}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onInsertObjectTemplateInScene?.(idx, tpl.id);
                                        setOpenActionsMenuSceneIdx(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[11px] text-indigo-200 hover:bg-[#181C27]"
                                    >
                                      <LayoutTemplate className="h-3 w-3 shrink-0" />
                                      <span className="truncate">{tpl.name}</span>
                                    </button>
                                  ))}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Unified Flat Tree Items */}
                      <div className="space-y-0.5 border-l border-[#242938] pl-2">
                        {/* Groups */}
                        {(scene.groups || []).map((group) => {
                          const groupSelected =
                            isActive && selectedGroupId === group.id && activeTab === 'group';
                          const members: Array<{
                            type: 'layer' | 'text' | 'shape';
                            id: string;
                            label: string;
                            badge: string;
                          }> = [
                            ...scene.layers
                              .filter((l) => l.groupId === group.id)
                              .map((l) => ({
                                type: 'layer' as const,
                                id: l.id,
                                label: l.name || 'Objek',
                                badge:
                                  l.layerRole === 'background' ||
                                  (l.layerRole === undefined && l.fitMode === 'cover')
                                    ? 'BG'
                                    : 'OBJ',
                              })),
                            ...(scene.textOverlays || [])
                              .filter((t) => t.groupId === group.id)
                              .map((t) => ({
                                type: 'text' as const,
                                id: t.id,
                                label: t.text || 'Teks',
                                badge: 'TEKS',
                              })),
                            ...(scene.shapes || [])
                              .filter((s) => s.groupId === group.id)
                              .map((s) => ({
                                type: 'shape' as const,
                                id: s.id,
                                label: s.name || 'Bentuk',
                                badge: 'BENTUK',
                              })),
                          ];
                          return (
                            <div key={group.id} className="space-y-0.5">
                              <div
                                className={`flex items-center gap-0.5 rounded px-1 py-0.5 transition-colors ${
                                  groupSelected
                                    ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-inset ring-[#6366F1]/40'
                                    : 'text-slate-300 hover:bg-[#181C27]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onToggleGroupCollapsed?.(group.id)}
                                  aria-label={group.collapsed ? 'Bentangkan grup' : 'Ciutkan grup'}
                                  className="rounded p-0.5 text-slate-400 hover:text-slate-100"
                                >
                                  {group.collapsed ? (
                                    <ChevronRight className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSelectGroupInScene?.(idx, group.id)}
                                  className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-left text-[11px]"
                                >
                                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300/80" />
                                  <span className="min-w-0 flex-1 truncate font-medium">
                                    {group.name || 'Grup'}
                                  </span>
                                  <span className="shrink-0 font-mono text-[9px] text-slate-500 tabular-nums">
                                    {members.length}
                                  </span>
                                </button>
                                <div className="relative shrink-0" data-scene-menu-root="true">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenSceneMenuIdx(null);
                                      setOpenAddMenuSceneIdx(null);
                                      setOpenActionsMenuSceneIdx(null);
                                      setOpenGroupMenuId((cur) =>
                                        cur === group.id ? null : group.id
                                      );
                                    }}
                                    aria-label={`Opsi grup ${group.name || 'Grup'}`}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                                  >
                                    <MoreVertical className="h-3 w-3" />
                                  </button>
                                  {openGroupMenuId === group.id && (
                                    <div
                                      role="menu"
                                      className="absolute right-0 top-full z-40 mt-1 w-44 rounded border border-[#242938] bg-[#11141C] p-1 shadow-2xl"
                                    >
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          onCopyGroup?.(group.id);
                                          setOpenGroupMenuId(null);
                                        }}
                                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                                      >
                                        <Copy className="h-3.5 w-3.5 text-slate-400" />
                                        <span>Salin Grup</span>
                                      </button>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          onSaveGroupTemplate?.(group.id);
                                          setOpenGroupMenuId(null);
                                        }}
                                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-200 hover:bg-[#181C27]"
                                      >
                                        <FolderPlus className="h-3.5 w-3.5 text-amber-300" />
                                        <span>Simpan ke Template</span>
                                      </button>
                                      <div className="my-1 border-t border-[#242938]" />
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          onDeleteGroupInScene?.(group.id);
                                          setOpenGroupMenuId(null);
                                        }}
                                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-rose-300 hover:bg-rose-950/50"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        <span>Hapus Grup & Isi</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              {!group.collapsed && (
                                <div className="ml-3 space-y-0.5 border-l border-[#242938] pl-1.5">
                                  {members.length === 0 ? (
                                    <p className="px-2 py-1 text-[10px] text-slate-500">
                                      Grup kosong — pilih objek lalu atur grupnya di Inspector.
                                    </p>
                                  ) : (
                                    members.map((m) => (
                                      <button
                                        key={`${m.type}-${m.id}`}
                                        type="button"
                                        onClick={() => {
                                          if (m.type === 'layer') onSelectLayerInScene?.(idx, m.id);
                                          else if (m.type === 'text') onSelectTextInScene?.(idx, m.id);
                                          else onSelectShapeInScene?.(idx, m.id);
                                        }}
                                        className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[11px] text-slate-300 transition-colors hover:bg-[#181C27] hover:text-slate-100"
                                      >
                                        {m.type === 'layer' ? (
                                          <Layers className="h-3 w-3 shrink-0 text-slate-400" />
                                        ) : m.type === 'text' ? (
                                          <TypeIcon className="h-3 w-3 shrink-0 text-slate-400" />
                                        ) : (
                                          <Square className="h-3 w-3 shrink-0 text-slate-400" />
                                        )}
                                        <span className="min-w-0 flex-1 truncate">{m.label}</span>
                                        <span className="shrink-0 font-mono text-[9px] text-slate-500">
                                          {m.badge}
                                        </span>
                                      </button>
                                    ))
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {/* Visual Layers */}
                        {scene.layers
                          .filter(
                            (layer) =>
                              !layer.groupId ||
                              !(scene.groups || []).some((g) => g.id === layer.groupId)
                          )
                          .map((layer) => {
                            const selected =
                              isActive && selectedLayerId === layer.id && activeTab === 'layers';
                            const isOver =
                              overObject?.sceneIdx === idx &&
                              overObject.type === 'layer' &&
                              overObject.id === layer.id;
                            const isBg =
                              layer.layerRole === 'background' ||
                              (layer.layerRole === undefined && layer.fitMode === 'cover');
                            return (
                              <button
                                key={layer.id}
                                type="button"
                                draggable={Boolean(onReorderLayers)}
                                onDragStart={(e) => {
                                  if (!onReorderLayers) return;
                                  e.stopPropagation();
                                  setDragObject({ sceneIdx: idx, type: 'layer', id: layer.id });
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', `layer:${layer.id}`);
                                }}
                                onDragOver={(e) => {
                                  if (
                                    !onReorderLayers ||
                                    !dragObject ||
                                    dragObject.sceneIdx !== idx ||
                                    dragObject.type !== 'layer'
                                  )
                                    return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = 'move';
                                  setOverObject({ sceneIdx: idx, type: 'layer', id: layer.id });
                                }}
                                onDrop={(e) => {
                                  if (
                                    !onReorderLayers ||
                                    !dragObject ||
                                    dragObject.sceneIdx !== idx ||
                                    dragObject.type !== 'layer'
                                  )
                                    return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (dragObject.id !== layer.id)
                                    onReorderLayers(idx, dragObject.id, layer.id);
                                  setDragObject(null);
                                  setOverObject(null);
                                }}
                                data-object-drag="true"
                                onDragEnd={() => {
                                  setDragObject(null);
                                  setOverObject(null);
                                }}
                                onClick={() => onSelectLayerInScene?.(idx, layer.id)}
                                className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                  selected
                                    ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-inset ring-[#6366F1]/40'
                                    : 'text-slate-300 hover:bg-[#181C27] hover:text-slate-100'
                                } ${isOver ? 'ring-1 ring-indigo-400/70' : ''}`}
                              >
                                <GripVertical className="h-3 w-3 shrink-0 text-slate-600" />
                                {isBg ? (
                                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                ) : (
                                  <Layers className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                )}
                                <span className="min-w-0 flex-1 truncate">
                                  {layer.name || 'Objek'}
                                </span>
                                <span className="shrink-0 font-mono text-[9px] text-slate-500">
                                  {isBg ? 'LATAR' : 'LAYER'}
                                </span>
                              </button>
                            );
                          })}

                        {/* Text Overlays */}
                        {(scene.textOverlays || [])
                          .filter(
                            (t) =>
                              !t.groupId ||
                              !(scene.groups || []).some((g) => g.id === t.groupId)
                          )
                          .map((t) => {
                            const selected =
                              isActive && selectedTextId === t.id && activeTab === 'text';
                            const isOver =
                              overObject?.sceneIdx === idx &&
                              overObject.type === 'text' &&
                              overObject.id === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                draggable={Boolean(onReorderTextOverlays)}
                                onDragStart={(e) => {
                                  if (!onReorderTextOverlays) return;
                                  e.stopPropagation();
                                  setDragObject({ sceneIdx: idx, type: 'text', id: t.id });
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', `text:${t.id}`);
                                }}
                                onDragOver={(e) => {
                                  if (
                                    !onReorderTextOverlays ||
                                    !dragObject ||
                                    dragObject.sceneIdx !== idx ||
                                    dragObject.type !== 'text'
                                  )
                                    return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = 'move';
                                  setOverObject({ sceneIdx: idx, type: 'text', id: t.id });
                                }}
                                onDrop={(e) => {
                                  if (
                                    !onReorderTextOverlays ||
                                    !dragObject ||
                                    dragObject.sceneIdx !== idx ||
                                    dragObject.type !== 'text'
                                  )
                                    return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (dragObject.id !== t.id)
                                    onReorderTextOverlays(idx, dragObject.id, t.id);
                                  setDragObject(null);
                                  setOverObject(null);
                                }}
                                data-object-drag="true"
                                onDragEnd={() => {
                                  setDragObject(null);
                                  setOverObject(null);
                                }}
                                onClick={() => onSelectTextInScene?.(idx, t.id)}
                                className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                  selected
                                    ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-inset ring-[#6366F1]/40'
                                    : 'text-slate-300 hover:bg-[#181C27] hover:text-slate-100'
                                } ${isOver ? 'ring-1 ring-indigo-400/70' : ''}`}
                              >
                                <GripVertical className="h-3 w-3 shrink-0 text-slate-600" />
                                <TypeIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                <span className="min-w-0 flex-1 truncate">
                                  {t.name?.trim() || t.text || 'Teks'}
                                </span>
                                <span className="shrink-0 font-mono text-[9px] text-slate-500">
                                  TEKS
                                </span>
                              </button>
                            );
                          })}

                        {/* Shapes */}
                        {(scene.shapes || [])
                          .filter(
                            (shape) =>
                              !shape.groupId ||
                              !(scene.groups || []).some((g) => g.id === shape.groupId)
                          )
                          .map((shape) => {
                            const selected =
                              isActive && selectedShapeId === shape.id && activeTab === 'shape';
                            return (
                              <button
                                key={shape.id}
                                type="button"
                                onClick={() => onSelectShapeInScene?.(idx, shape.id)}
                                className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                  selected
                                    ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-inset ring-[#6366F1]/40'
                                    : 'text-slate-300 hover:bg-[#181C27] hover:text-slate-100'
                                }`}
                              >
                                <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                <span className="min-w-0 flex-1 truncate">
                                  {shape.name || 'Bentuk'}
                                </span>
                                <span className="max-w-[82px] shrink-0 truncate font-mono text-[9px] text-slate-500">
                                  {getPresentationShapePresetMeta(shape.shape).label}
                                </span>
                              </button>
                            );
                          })}

                        {/* Audio Objects */}
                        {(scene.audioObjects || []).map((a) => {
                          const selected =
                            isActive && selectedAudioId === a.id && activeTab === 'audio';
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => onSelectAudioInScene?.(idx, a.id)}
                              className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                selected
                                  ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-inset ring-[#6366F1]/40'
                                  : 'text-slate-300 hover:bg-[#181C27] hover:text-slate-100'
                              }`}
                            >
                              <Volume2
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  a.muted ? 'text-slate-600' : 'text-emerald-400'
                                }`}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {a.name || 'Audio'}
                              </span>
                              <span className="shrink-0 font-mono text-[9px] text-slate-500">
                                {a.kind === 'narration'
                                  ? 'VO'
                                  : a.kind === 'sfx'
                                    ? 'SFX'
                                    : a.kind === 'music'
                                      ? 'MUSIK'
                                      : 'AMB'}
                              </span>
                            </button>
                          );
                        })}

                        {/* Subtitle shortcut row */}
                        <button
                          type="button"
                          onClick={() => onSelectSubtitleInScene?.(idx)}
                          className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                            isActive && activeTab === 'subtitle'
                              ? 'bg-[#6366F1]/15 text-indigo-200 ring-1 ring-inset ring-[#6366F1]/40'
                              : 'text-slate-400 hover:bg-[#181C27] hover:text-slate-100'
                          }`}
                        >
                          <TypeIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">Subtitle</span>
                          <span
                            className={`shrink-0 font-mono text-[9px] ${
                              scene.subtitle.enabled ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {scene.subtitle.enabled ? 'AKTIF' : 'MATI'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {tab === 'narration' && (
        <div className="studio-scroll min-h-0 flex-1 divide-y divide-[#242938] overflow-y-auto text-xs">
          {/* Bar Naskah Proyek */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="font-semibold text-slate-200">Naskah Lengkap</p>
              <p className="font-mono text-[10px] tabular-nums text-slate-500">
                {scenes.length} adegan
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFullNarrationOpen(true)}
              className="inline-flex h-7 shrink-0 items-center rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
            >
              Baca Naskah
            </button>
          </div>

          {/* Bagian 1: Pengaturan Narator & Suara Terunduh */}
          <div className="space-y-2.5 px-3.5 py-3">
            <p className="text-[11px] font-semibold text-slate-200">Narator &amp; Gaya Suara</p>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Provider TTS</label>
              <select
                value={project.ttsProvider}
                onChange={(e) => {
                  const nextProv = e.target.value as TtsProviderId;
                  const info = providers?.tts.find((p) => p.id === nextProv);
                  onUpdateProject({
                    ttsProvider: nextProv,
                    ttsVoice: info?.voices[0]?.id ?? project.ttsVoice,
                  });
                }}
                className="h-8 w-full rounded border border-[#242938] bg-[#090B10] px-2.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
              >
                {(providers?.tts ?? []).some((p) => p.id === project.ttsProvider) ? null : (
                  <option value={project.ttsProvider}>{project.ttsProvider}</option>
                )}
                {(providers?.tts ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {!p.configured ? ' (Perlu Key di Secrets)' : ''}
                  </option>
                ))}
              </select>
              {ttsProviderInfo?.quotaLabel && (
                <p className="mt-1 text-[10px] text-slate-500">{ttsProviderInfo.quotaLabel}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Karakter Suara</label>
              <div className="flex items-center gap-1.5">
                <select
                  value={project.ttsVoice}
                  onChange={(e) => onUpdateProject({ ttsVoice: e.target.value })}
                  className="h-8 min-w-0 flex-1 rounded border border-[#242938] bg-[#090B10] px-2.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                >
                  {(ttsProviderInfo?.voices ?? []).some((v) => v.id === project.ttsVoice) ? null : (
                    <option value={project.ttsVoice}>{project.ttsVoice}</option>
                  )}
                  {(ttsProviderInfo?.voices ?? []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                  {(ttsProviderInfo?.voices ?? []).length === 0 && !project.ttsVoice ? (
                    <option value="">Belum ada karakter suara</option>
                  ) : null}
                </select>
                {(() => {
                  const sampleId = `voice-sample:${project.ttsProvider}::${project.ttsVoice}`;
                  const isPlayingSample = activePreviewId === sampleId;
                  return (
                    <button
                      type="button"
                      disabled={samplingVoice || !project.ttsVoice}
                      onClick={() => void handlePlaySelectedVoiceSample()}
                      title="Putar contoh suara narator terpilih"
                      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        isPlayingSample
                          ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                          : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60 hover:text-white'
                      } disabled:opacity-40`}
                    >
                      {samplingVoice ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : isPlayingSample ? (
                        <Square className="h-3 w-3 fill-amber-300" />
                      ) : (
                        <Volume2 className="h-3 w-3 text-indigo-300" />
                      )}
                      <span>{isPlayingSample ? 'Stop' : 'Contoh'}</span>
                    </button>
                  );
                })()}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Gaya Narasi</label>
              <select
                value={project.ttsStyle || 'serius'}
                onChange={(e) =>
                  onUpdateProject({ ttsStyle: e.target.value as NarrationStyleId })
                }
                aria-label="Gaya Narasi Voiceover"
                className="h-8 w-full rounded border border-[#242938] bg-[#090B10] px-2.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
              >
                {NARRATION_STYLES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label} ({st.badge})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-slate-500">
                {getNarrationStyle(project.ttsStyle).shortDesc}
              </p>
            </div>

            <DownloadedNarratorPicker
              compact
              currentProvider={project.ttsProvider}
              currentVoice={project.ttsVoice}
              onSelectVoice={(provider, voice) =>
                onUpdateProject({ ttsProvider: provider, ttsVoice: voice })
              }
              onApplySavedNarration={onApplySavedNarration}
              onOpenManualSplit={
                onOpenManualSplit
                  ? (entry) =>
                      onOpenManualSplit({
                        audioUrl: entry.audioUrl,
                        cacheKey: entry.key,
                      })
                  : undefined
              }
            />
          </div>

          {/* Bagian 2: Aksi Massal Batch & Split */}
          {(() => {
            const narratedScenes = scenes.filter((s) => Boolean(s.narrationText?.trim()));
            const filledCount = narratedScenes.filter((s) => Boolean(s.audio?.src)).length;
            const missingCount = Math.max(0, narratedScenes.length - filledCount);
            return (
              <div className="space-y-2 px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Unduh &amp; Sinkron Batch
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-slate-400">
                    {filledCount}/{narratedScenes.length} terisi
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {onBatchGenerateAllTts && (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => onBatchGenerateAllTts(false)}
                        title="Buat seluruh adegan bernarasi dalam 1 request batch lalu pecah sinkron"
                        className="inline-flex h-8 items-center justify-center gap-1 rounded bg-[#6366F1] px-2 text-[11px] font-semibold text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-40 whitespace-nowrap"
                      >
                        <Mic className="h-3 w-3 shrink-0" />
                        <span>1-Batch Full</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => onBatchGenerateAllTts(true)}
                        title="Hanya mengunduh adegan yang suaranya masih kosong dalam 1 batch"
                        className="inline-flex h-8 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap"
                      >
                        <span>
                          Unduh Kosong{missingCount > 0 ? ` (${missingCount})` : ''}
                        </span>
                      </button>
                    </>
                  )}
                  {onOpenManualSplit && (
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => onOpenManualSplit()}
                      title="Potong manual audio batch atau unggahan ke adegan & subtitle"
                      className="inline-flex h-8 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-amber-200 transition-colors hover:border-amber-500/50 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Scissors className="h-3 w-3 shrink-0" />
                      <span>Split Manual</span>
                    </button>
                  )}
                  {onSyncAllScenesWithTts && (
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={onSyncAllScenesWithTts}
                      title="Sinkronkan subtitle & shot seluruh adegan mengikuti audio VO"
                      className="inline-flex h-8 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-emerald-300 transition-colors hover:border-emerald-500/50 disabled:opacity-40 whitespace-nowrap"
                    >
                      <span>Sinkron Semua</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Bagian 3: Daftar Audio per Adegan */}
          <div className="space-y-2 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-200">Suara per Adegan</span>
              <span className="text-[10px] text-slate-500">1 suara aktif</span>
            </div>

            <div className="divide-y divide-[#242938] rounded-md border border-[#242938] bg-[#0B0D12]">
              {scenes.map((sc, i) => {
                const previewKey = `rail-scene:${sc.id}`;
                const isScenePlaying = activePreviewId === previewKey;
                const isActive = i === activeSceneIndex;
                const hasAudio = Boolean(sc.audio?.src);
                return (
                  <div
                    key={sc.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
                      isActive ? 'bg-[#161A26]' : 'hover:bg-[#121520]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectScene(i)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-[11px] font-medium text-slate-200">
                        {i + 1}. {sc.title || `Adegan ${i + 1}`}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                        {hasAudio
                          ? `${(sc.audio.durationSec || sc.durationSec).toFixed(1)}s · ${sc.audio.voice || project.ttsVoice}`
                          : 'Belum ada suara'}
                      </p>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      {hasAudio && (
                        <button
                          type="button"
                          onClick={() => playSingleAudioUrl(previewKey, sc.audio.src!)}
                          title={
                            isScenePlaying
                              ? 'Hentikan pratinjau suara adegan ini'
                              : 'Putar suara adegan ini'
                          }
                          className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-medium whitespace-nowrap ${
                            isScenePlaying
                              ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                              : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60'
                          }`}
                        >
                          {isScenePlaying ? (
                            <>
                              <Square className="h-2.5 w-2.5 fill-amber-300" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-2.5 w-2.5 text-indigo-300" />
                              <span>Putar</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(busyMessage) || !sc.narrationText?.trim()}
                        onClick={() => onGenerateTtsForScene?.(sc.id)}
                        title={
                          hasAudio
                            ? 'Buat ulang suara TTS adegan ini'
                            : 'Unduh suara TTS adegan ini'
                        }
                        className="inline-flex h-7 items-center rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap"
                      >
                        {hasAudio ? 'Ulang' : 'Buat'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bagian 4: Cache Server (Dapat Dilipat agar Tab Tetap Ringkas) */}
          <div className="px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setNarrationCacheOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 py-1 text-left text-[11px] font-medium text-slate-300 hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-indigo-300" />
                <span>Kelola Cache Suara Server</span>
              </span>
              {narrationCacheOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>

            {narrationCacheOpen && (
              <div className="mt-2.5">
                <TtsCachePanel
                  embedded
                  currentProvider={project.ttsProvider}
                  currentVoice={project.ttsVoice}
                  onSelectNarratorVoice={(provider, voice) =>
                    onUpdateProject({ ttsProvider: provider, ttsVoice: voice })
                  }
                  onApplyEntryToActiveScene={
                    onApplyCachedAudioToScene && scenes[activeSceneIndex]
                      ? (entry) => onApplyCachedAudioToScene(scenes[activeSceneIndex].id, entry)
                      : undefined
                  }
                  onOpenManualSplit={
                    onOpenManualSplit
                      ? (entry) =>
                          onOpenManualSplit({
                            audioUrl: entry.audioUrl,
                            cacheKey: entry.key,
                          })
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'templates' && (
        <div className="studio-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
          <p className="text-[11px] text-slate-400">
            Simpan grup sebagai template, lalu sisipkan ke adegan mana pun.
          </p>
          {(objectTemplates?.length ?? 0) === 0 ? (
            <div className="rounded border border-dashed border-slate-700 bg-slate-950/50 px-3 py-6 text-center text-[11px] text-slate-500">
              Belum ada template. Klik ikon template pada baris grup untuk menyimpannya.
            </div>
          ) : (
            <div className="space-y-2">
              {objectTemplates?.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded border border-slate-800 bg-slate-950/60 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        value={tpl.name}
                        onChange={(e) => onRenameObjectTemplate?.(tpl.id, e.target.value)}
                        className="w-full truncate rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-slate-700 focus:border-slate-600 focus:bg-slate-900 focus:outline-none"
                      />
                      <p className="text-[10px] text-slate-500">Template grup</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteObjectTemplate?.(tpl.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400"
                      title="Hapus template"
                      aria-label="Hapus template"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <select
                      defaultValue={String(activeSceneIndex)}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        if (Number.isFinite(idx)) onInsertObjectTemplateInScene?.(idx, tpl.id);
                      }}
                      className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px] text-slate-300"
                      title="Pilih adegan tujuan"
                    >
                      {scenes.map((s, i) => (
                        <option key={s.id} value={i}>Adegan {i + 1}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => onInsertObjectTemplateInScene?.(activeSceneIndex, tpl.id)}
                      className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-500"
                      title="Sisipkan ke adegan aktif"
                    >
                      <Plus className="h-3 w-3" />
                      Sisipkan
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}


      {tab === 'assets' && (
        <div className="studio-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
          <div className="space-y-2 rounded border border-[#242938] bg-[#181C27] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">Pustaka Aset</span>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800">
                <Upload className="h-3 w-3" />
                <span>Unggah</span>
                <input
                  ref={assetFileRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const files = e.target.files;
                    if (!files || files.length === 0) return;
                    const list = Array.from(files);
                    setAssetBusy(true);
                    setAssetBusyLabel(`Mengunggah ${list.length} aset...`);
                    setAssetBusyPercent(0);
                    setAssetError(null);
                    try {
                      for (let i = 0; i < list.length; i++) {
                        const file = list[i];
                        setAssetBusyLabel(`Mengunggah (${i + 1}/${list.length}): ${file.name}`);
                        const created = await uploadAssetToLibrary(file, (pct) => {
                          setAssetBusyPercent(Math.round((i * 100 + pct) / list.length));
                        });
                        if (
                          assetFolderFilter !== ALL_ASSET_FOLDERS &&
                          assetFolderFilter !== NO_ASSET_FOLDER
                        ) {
                          await updateAssetMetaOnServer(created.filename, {
                            folder: assetFolderFilter,
                          });
                        }
                      }
                      setAssetBusyPercent(100);
                      await refreshAssets(true);
                    } catch (err) {
                      setAssetError(err instanceof Error ? err.message : 'Gagal mengunggah aset.');
                    } finally {
                      setAssetBusy(false);
                      setAssetBusyLabel(null);
                      setAssetBusyPercent(null);
                      if (assetFileRef.current) assetFileRef.current.value = '';
                    }
                  }}
                />
              </label>
            </div>
            <p className="text-[10px] text-slate-500">
              Aset dikelompokkan per jenis file (gambar, video, suara). Buat folder, pindahkan
              aset lewat menu folder di tiap kartu, atau hapus aset yang tidak dipakai.
            </p>
            {assetBusy && (
              <div className="rounded border border-indigo-700/40 bg-indigo-950/50 px-2.5 py-1.5 text-[11px] text-indigo-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-indigo-300" />
                    <span className="truncate">{assetBusyLabel || 'Memproses aset...'}</span>
                  </span>
                  {typeof assetBusyPercent === 'number' && (
                    <span className="font-mono text-[10px] text-indigo-300 tabular-nums">
                      {assetBusyPercent}%
                    </span>
                  )}
                </div>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-indigo-950">
                  {typeof assetBusyPercent === 'number' ? (
                    <div
                      className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-150 will-change-transform"
                      style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, assetBusyPercent / 100))})` }}
                    />
                  ) : (
                    <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
                  )}
                </div>
              </div>
            )}
            {assetError && (
              <p className="text-[10px] text-red-300">{assetError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={assetFolderFilter}
              onChange={(e) => setAssetFolderFilter(e.target.value)}
              aria-label="Filter folder aset"
              className="min-h-[28px] min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-100"
            >
              <option value={ALL_ASSET_FOLDERS}>Semua folder</option>
              <option value={NO_ASSET_FOLDER}>Tanpa folder</option>
              {assetFolders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newAssetFolder}
              onChange={(e) => setNewAssetFolder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateAssetFolder();
                }
              }}
              placeholder="Folder baru…"
              aria-label="Nama folder aset baru"
              className="min-h-[28px] w-28 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={handleCreateAssetFolder}
              disabled={!newAssetFolder.trim()}
              className="inline-flex min-h-[28px] items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <FolderOpen className="h-3 w-3" />
              Folder
            </button>
          </div>

          <div className="space-y-3">
            {assetBusy && assets.length === 0 ? (
              <div className="flex items-center gap-2 rounded border border-slate-800 bg-slate-900/40 px-3 py-4 text-[11px] text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                <span>Memuat aset...</span>
              </div>
            ) : assets.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada aset.</p>
            ) : groupedAssets.length === 0 ? (
              <p className="text-[10px] text-slate-500">Tidak ada aset di folder ini.</p>
            ) : (
              groupedAssets.map((group) => (
                <div key={group.id} className="space-y-1.5">
                  <div className="flex items-center gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {group.icon}
                    <span>{group.label}</span>
                    <span className="font-mono text-slate-500">({group.items.length})</span>
                  </div>
                  {group.items.map((asset) => {
                    const isAudio = group.id === 'audio';
                    const isVideo = group.id === 'video';
                    return (
                      <div key={asset.filename} className="rounded border border-slate-700 bg-slate-900/60 p-2">
                        <p className="mb-1 truncate text-[11px] font-medium text-slate-200" title={asset.filename}>
                          {asset.filename}
                        </p>
                        {isAudio ? (
                          <audio controls src={asset.url} className="h-8 w-full" />
                        ) : isVideo ? (
                          <video src={asset.url} className="h-20 w-full rounded object-cover" muted />
                        ) : (
                          <img src={asset.url} alt={asset.filename} className="h-20 w-full rounded object-cover" />
                        )}
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <select
                            value={asset.folder?.trim() || ''}
                            onChange={(e) => void handleAssetFolderChange(asset.filename, e.target.value)}
                            aria-label={`Folder untuk ${asset.filename}`}
                            className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-slate-300"
                          >
                            <option value="">Tanpa folder</option>
                            {assetFolders.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => onUseAsset?.(asset)}
                            className="shrink-0 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                          >
                            Gunakan
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAsset(asset.filename)}
                            disabled={assetBusy}
                            aria-label={`Hapus aset ${asset.filename}`}
                            title="Hapus aset"
                            className="shrink-0 rounded border border-slate-700 p-1 text-slate-400 hover:border-red-600 hover:text-red-400 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {fullNarrationOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-[#242938] bg-[#11141C] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#242938] px-4 py-3">
              <span className="font-semibold text-slate-100">Narasi Lengkap Proyek</span>
              <button
                type="button"
                onClick={() => {
                  setFullNarrationOpen(false);
                  setFullNarrationCopyState('idle');
                }}
                aria-label="Tutup"
                className="rounded px-2 py-1 text-slate-300 hover:bg-[#181C27]"
              >
                ×
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {project.audioSettings?.masterVoSrc && (
                <div className="rounded border border-[#242938] bg-[#181C27] p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-indigo-300">Suara Master / Batch (Full)</p>
                    <div className="flex items-center gap-1.5">
                      {onOpenManualSplit && (
                        <button
                          type="button"
                          onClick={() => {
                            setFullNarrationOpen(false);
                            onOpenManualSplit({
                              audioUrl: project.audioSettings.masterVoSrc || undefined,
                              cacheKey: project.audioSettings.masterVoBatchCacheKey || undefined,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded border border-amber-600/60 bg-amber-950/40 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-amber-900/50"
                        >
                          <Scissors className="h-3 w-3" />
                          <span>Split Manual</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const el = masterAudioRef.current;
                          if (!el) return;
                          if (!el.paused) {
                            el.pause();
                          } else {
                            registerSingleAudioElement('modal-master-vo', el);
                            el.play().catch(() => {});
                          }
                        }}
                        className="rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                      >
                        {activePreviewId === 'modal-master-vo' ? 'Stop' : 'Putar'}
                      </button>
                    </div>
                  </div>
                  <audio
                    ref={masterAudioRef}
                    controls
                    src={project.audioSettings.masterVoSrc}
                    data-preview-id="modal-master-vo"
                    onPlay={(e) => registerSingleAudioElement('modal-master-vo', e.currentTarget)}
                    className="h-8 w-full"
                  />
                </div>
              )}
              {scenes.map((s, i) => {
                const modalSceneId = `modal-scene-vo:${s.id}`;
                const isModalScenePlaying = activePreviewId === modalSceneId;
                return (
                  <div key={s.id ?? i} className="rounded border border-[#242938] bg-[#181C27] p-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-indigo-300">
                        Adegan {i + 1}{s.title ? ` — ${s.title}` : ''}
                      </p>
                      {s.audio?.src && (
                        <button
                          type="button"
                          onClick={() => {
                            const el = sceneAudioRefs.current[s.id];
                            if (!el) return;
                            if (!el.paused) {
                              el.pause();
                            } else {
                              registerSingleAudioElement(modalSceneId, el);
                              el.play().catch(() => {});
                            }
                          }}
                          className={`rounded border px-2 py-1 text-[10px] font-medium ${
                            isModalScenePlaying
                              ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                              : 'border-[#242938] bg-[#090B10] text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          {isModalScenePlaying ? 'Stop' : 'Putar'}
                        </button>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-100">
                      {(s.narrationText ?? '').trim() || '— (belum ada narasi) —'}
                    </p>
                    {s.audio?.src ? (
                      <audio
                        ref={(el) => {
                          sceneAudioRefs.current[s.id] = el;
                        }}
                        controls
                        src={s.audio.src}
                        data-preview-id={modalSceneId}
                        onPlay={(e) => registerSingleAudioElement(modalSceneId, e.currentTarget)}
                        className="mt-2 h-8 w-full"
                      />
                    ) : (
                      <p className="mt-2 text-[10px] text-slate-500">Belum ada audio.</p>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[#242938] px-4 py-3">
              <span className="text-[11px] text-slate-400">
                {fullNarrationCopyState === 'copied'
                  ? 'Semua narasi berhasil disalin ke clipboard.'
                  : fullNarrationCopyState === 'error'
                    ? 'Gagal menyalin otomatis. Silakan blok teks lalu tekan Ctrl+C.'
                    : ''}
              </span>
              <button
                type="button"
                disabled={scenes.length === 0}
                onClick={async () => {
                  const full = scenes
                    .map((s, i) => `Adegan ${i + 1}${s.title ? ` — ${s.title}` : ''}:\n${(s.narrationText ?? '').trim()}`)
                    .filter((t) => t.trim())
                    .join('\n\n');
                  if (!full) return;
                  let copied = false;
                  try {
                    if (navigator.clipboard && window.isSecureContext) {
                      await navigator.clipboard.writeText(full);
                      copied = true;
                    }
                  } catch {
                    copied = false;
                  }
                  if (!copied) {
                    try {
                      const ta = document.createElement('textarea');
                      ta.value = full;
                      ta.setAttribute('readonly', '');
                      ta.style.position = 'fixed';
                      ta.style.top = '0';
                      ta.style.left = '0';
                      ta.style.opacity = '0';
                      ta.style.pointerEvents = 'none';
                      document.body.appendChild(ta);
                      ta.focus();
                      ta.select();
                      ta.setSelectionRange(0, ta.value.length);
                      copied = document.execCommand('copy');
                      document.body.removeChild(ta);
                    } catch {
                      copied = false;
                    }
                  }
                  setFullNarrationCopyState(copied ? 'copied' : 'error');
                  window.setTimeout(() => {
                    setFullNarrationCopyState('idle');
                  }, 2200);
                }}
                className="inline-flex items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                {fullNarrationCopyState === 'copied' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Semua</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <input
        ref={objectFileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          const idx = objectTargetSceneRef.current;
          if (files && files.length > 0 && idx !== null && onAddObjectInScene) {
            void onAddObjectInScene(idx, files);
          }
          e.target.value = '';
          objectTargetSceneRef.current = null;
        }}
      />
      <input
        ref={audioFileRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          const idx = audioTargetSceneRef.current;
          if (file && idx !== null && onAddAudioObjectInScene) {
            await onAddAudioObjectInScene(idx, file);
          }
          e.target.value = '';
          audioTargetSceneRef.current = null;
        }}
      />
    </aside>
  );
}
