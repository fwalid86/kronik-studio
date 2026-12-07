import { useEffect, useRef, useState } from 'react';
import { TtsCachePanel } from './TtsCachePanel';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Clapperboard, Copy, CopyPlus, FolderOpen, FolderPlus, GripVertical, LayoutTemplate, Image as ImageIcon, Layers, Mic, PanelLeftClose, Plus, Square, Trash2, Type as TypeIcon, Upload, Volume2, X } from 'lucide-react';
import {
  deleteAssetFromLibrary,
  fetchAssetLibrary,
  updateAssetMetaOnServer,
  uploadAssetToLibrary,
  type AssetLibraryItem,
} from '../../utils/studioApi';
import type { AspectRatioMode, ComicProject, ComicScene, ProviderStatus, TtsProviderId } from '../../shared/comicTypes';
import { getEffectiveSceneDuration } from '../../shared/motionEngine';
import { isVideoSrc } from '../../shared/layerMedia';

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
  railTab?: 'scenes' | 'narration' | 'assets' | 'templates' | 'subtitle';
  onRailTabChange?: (tab: 'scenes' | 'narration' | 'assets' | 'templates' | 'subtitle') => void;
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
  const [tab, setTab] = useState<'scenes' | 'narration' | 'assets' | 'templates' | 'subtitle'>(railTab ?? 'scenes');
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
  const [fullNarrationOpen, setFullNarrationOpen] = useState(false);
  const [assets, setAssets] = useState<AssetLibraryItem[]>([]);
  const [assetBusy, setAssetBusy] = useState(false);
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

  const refreshAssets = async () => {
    setAssetBusy(true);
    setAssetError(null);
    try {
      setAssets(await fetchAssetLibrary());
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Gagal memuat aset.');
    } finally {
      setAssetBusy(false);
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
    setAssetError(null);
    try {
      await deleteAssetFromLibrary(filename);
      await refreshAssets();
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Gagal menghapus aset.');
    } finally {
      setAssetBusy(false);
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
    <aside className="relative flex h-full min-h-0 flex-col rounded-lg bg-[#1E293B] p-4 text-slate-200 lg:border lg:border-slate-800">
      {/* Tab Bar */}
      <div className="studio-scroll flex shrink-0 overflow-x-auto border-b border-slate-800 bg-slate-950/60">
        <button
          type="button"
          onClick={() => setTab('scenes')}
          className={`flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'scenes'
              ? 'border-[#4F46E5] bg-[#1E293B] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Clapperboard className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Adegan</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('narration')}
          className={`flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'narration'
              ? 'border-[#4F46E5] bg-[#1E293B] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Narasi</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('subtitle')}
          className={`flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'subtitle'
              ? 'border-[#4F46E5] bg-[#1E293B] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <TypeIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Subtitle</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('assets')}
          className={`flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'assets'
              ? 'border-[#4F46E5] bg-[#1E293B] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Aset</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('templates')}
          className={`flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
            tab === 'templates'
              ? 'border-[#4F46E5] bg-[#1E293B] text-indigo-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Template</span>
        </button>
      </div>
      {busyMessage && (
        <div className="border-b border-indigo-700/40 bg-indigo-950/50 px-4 py-2 text-xs text-indigo-200">
          {busyMessage}
        </div>
      )}

      <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-800 pb-2 pt-2">
        <p className="font-mono text-[10px] text-slate-500 tabular-nums">
          {scenes.length} · {aspectRatio}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          {tab === 'scenes' && (
            <button
              type="button"
              onClick={onAddScene}
              className="inline-flex min-h-[30px] items-center gap-1 rounded bg-[#4F46E5] px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3 w-3" />
              <span>Tambah</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'scenes' && (
        <>
          {/* Scene Tree */}
          <div className="studio-scroll min-h-0 space-y-1.5 overflow-y-auto pr-1 lg:flex-1">
            {scenes.map((scene, idx) => {
              const isActive = idx === activeSceneIndex;
              const isExpanded = expandedScenes.has(idx);
              const thumbSrc = scene.layers.find((l) => l.visible)?.imageSrc;
              const effDur = getEffectiveSceneDuration(scene, autoFitDuration);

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
                        ? 'border-[#4F46E5] bg-slate-800/70'
                        : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                  } ${dragIdx === idx ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-start gap-1.5 p-1.5">
                    {onReorderScenes && (
                      <button
                        type="button"
                        data-scene-drag-handle="true"
                        aria-label="Seret untuk memindahkan adegan"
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
                        className={`mt-0.5 h-10 w-8 shrink-0 overflow-hidden rounded-xs border border-slate-700 bg-slate-950 ${
                          aspectRatio === '9:16' ? 'h-12 w-8' : 'h-8 w-12'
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
                          <span className="font-mono text-[10px] text-indigo-300 tabular-nums">
                            #{String(idx + 1).padStart(2, '0')} · {effDur.toFixed(1)}s
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {scene.layers.length + (scene.textOverlays?.length ?? 0) + (scene.shapes?.length ?? 0)} obj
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
                          <span className="truncate">
                            {scene.audio?.src ? `Audio ${scene.audio.durationSec.toFixed(1)}s` : 'Tanpa audio'}
                          </span>
                        </div>
                      </div>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-slate-800/80 px-1.5 pb-1.5 pt-1">
                      <div className="ml-4 space-y-0.5 border-l border-slate-700/70 pl-2">
                        <button
                          type="button"
                          onClick={() => onSelectSubtitleInScene?.(idx)}
                          className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                            isActive && activeTab === 'subtitle'
                              ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/40'
                              : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                          }`}
                        >
                          <TypeIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="min-w-0 flex-1 truncate">Subtitle</span>
                          <span className={`shrink-0 text-[9px] ${scene.subtitle.enabled ? 'text-emerald-400' : 'text-slate-500'}`}>
                            {scene.subtitle.enabled ? 'ON' : 'OFF'}
                          </span>
                        </button>
                        {(scene.audioObjects || []).length > 0 && (
                          <div className="mt-0.5 rounded border border-slate-800/80 bg-slate-950/40 p-0.5">
                            <p className="px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                              Objek Suara
                            </p>
                            {(scene.audioObjects || []).map((a) => {
                              const selected =
                                isActive &&
                                selectedAudioId === a.id &&
                                activeTab === 'audio';
                              return (
                                <button
                                  key={a.id}
                                  type="button"
                                  onClick={() => onSelectAudioInScene?.(idx, a.id)}
                                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                    selected
                                      ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/40'
                                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                                  }`}
                                >
                                  <Volume2 className={`h-3.5 w-3.5 shrink-0 ${a.muted ? 'text-slate-600' : 'text-emerald-400'}`} />
                                  <span className="min-w-0 flex-1 truncate">
                                    {a.name || 'Audio'}
                                  </span>
                                  <span className="shrink-0 text-[9px] uppercase tracking-wide text-slate-500">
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
                          </div>
                        )}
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
                            <div
                              key={group.id}
                              className={`rounded border p-0.5 ${
                                groupSelected
                                  ? 'border-indigo-500/50 bg-indigo-500/10'
                                  : 'border-slate-800/80 bg-slate-950/40'
                              }`}
                            >
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => onToggleGroupCollapsed?.(group.id)}
                                  aria-label={group.collapsed ? 'Bentangkan grup' : 'Ciutkan grup'}
                                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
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
                                  className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] ${
                                    groupSelected
                                      ? 'text-indigo-200'
                                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                                  }`}
                                >
                                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  <span className="min-w-0 flex-1 truncate">
                                    {group.name || 'Grup'}
                                  </span>
                                  <span className="shrink-0 text-[9px] text-slate-500">
                                    {members.length}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onCopyGroup?.(group.id)}
                                  title="Salin grup ini (beserta isinya)"
                                  aria-label="Salin grup"
                                  className="rounded p-1 text-slate-400 hover:bg-indigo-950 hover:text-indigo-300"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSaveGroupTemplate?.(group.id)}
                                  title="Simpan grup ini sebagai template/aset"
                                  aria-label="Simpan grup sebagai template"
                                  className="rounded p-1 text-slate-400 hover:bg-amber-950 hover:text-amber-300"
                                >
                                  <FolderPlus className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteGroupInScene?.(group.id)}
                                  title="Hapus grup beserta isinya"
                                  aria-label="Hapus grup beserta isinya"
                                  className="rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                              {!group.collapsed && (
                                <div className="ml-3 space-y-0.5 border-l border-slate-700/70 pl-1.5">
                                  {members.length === 0 ? (
                                    <p className="px-2 py-1 text-[10px] text-slate-500">
                                      Belum ada objek. Pilih objek lalu atur grupnya di inspector.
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
                                        className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[11px] text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-slate-100"
                                      >
                                        {m.type === 'layer' ? (
                                          <Layers className="h-3 w-3 shrink-0 text-slate-400" />
                                        ) : m.type === 'text' ? (
                                          <TypeIcon className="h-3 w-3 shrink-0 text-slate-400" />
                                        ) : (
                                          <Square className="h-3 w-3 shrink-0 text-slate-400" />
                                        )}
                                        <span className="min-w-0 flex-1 truncate">{m.label}</span>
                                        <span className="shrink-0 text-[9px] text-slate-500">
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
                        {scene.layers
                          .filter(
                            (layer) =>
                              !layer.groupId ||
                              !(scene.groups || []).some((g) => g.id === layer.groupId)
                          )
                          .map((layer) => {
                          const selected = isActive && selectedLayerId === layer.id && activeTab === 'layers';
                          const isOver = overObject?.sceneIdx === idx && overObject.type === 'layer' && overObject.id === layer.id;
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
                                if (!onReorderLayers || !dragObject || dragObject.sceneIdx !== idx || dragObject.type !== 'layer') return;
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = 'move';
                                setOverObject({ sceneIdx: idx, type: 'layer', id: layer.id });
                              }}
                              onDrop={(e) => {
                                if (!onReorderLayers || !dragObject || dragObject.sceneIdx !== idx || dragObject.type !== 'layer') return;
                                e.preventDefault();
                                e.stopPropagation();
                                if (dragObject.id !== layer.id) onReorderLayers(idx, dragObject.id, layer.id);
                                setDragObject(null);
                                setOverObject(null);
                              }}
                              data-object-drag="true"
                              onDragEnd={() => { setDragObject(null); setOverObject(null); }}
                              onClick={() => onSelectLayerInScene?.(idx, layer.id)}
                              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                selected
                                  ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/40'
                                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                              } ${isOver ? 'ring-1 ring-indigo-400/70' : ''}`}
                            >
                              <GripVertical className="h-3 w-3 shrink-0 text-slate-500" />
                              {layer.layerRole === 'background' || (layer.layerRole === undefined && layer.fitMode === 'cover') ? (
                                <ImageIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <Layers className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )}
                              <span className="min-w-0 flex-1 truncate">{layer.name || 'Objek'}</span>
                              <span className="shrink-0 text-[9px] uppercase tracking-wide text-slate-500">
                                {layer.layerRole === 'background' || (layer.layerRole === undefined && layer.fitMode === 'cover')
                                  ? 'BG'
                                  : 'OBJ'}
                              </span>
                            </button>
                          );
                        })}
                        {(scene.textOverlays || [])
                          .filter(
                            (t) =>
                              !t.groupId ||
                              !(scene.groups || []).some((g) => g.id === t.groupId)
                          )
                          .map((t) => {
                          const selected =
                            isActive &&
                            selectedTextId === t.id &&
                            activeTab === 'text';
                          const isOver = overObject?.sceneIdx === idx && overObject.type === 'text' && overObject.id === t.id;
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
                                if (!onReorderTextOverlays || !dragObject || dragObject.sceneIdx !== idx || dragObject.type !== 'text') return;
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = 'move';
                                setOverObject({ sceneIdx: idx, type: 'text', id: t.id });
                              }}
                              onDrop={(e) => {
                                if (!onReorderTextOverlays || !dragObject || dragObject.sceneIdx !== idx || dragObject.type !== 'text') return;
                                e.preventDefault();
                                e.stopPropagation();
                                if (dragObject.id !== t.id) onReorderTextOverlays(idx, dragObject.id, t.id);
                                setDragObject(null);
                                setOverObject(null);
                              }}
                              data-object-drag="true"
                              onDragEnd={() => { setDragObject(null); setOverObject(null); }}
                              onClick={() => onSelectTextInScene?.(idx, t.id)}
                              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                selected
                                  ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/40'
                                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                              } ${isOver ? 'ring-1 ring-indigo-400/70' : ''}`}
                            >
                              <GripVertical className="h-3 w-3 shrink-0 text-slate-500" />
                              <TypeIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <span className="min-w-0 flex-1 truncate">
                                {t.text || 'Teks'}
                              </span>
                              <span className="shrink-0 text-[9px] text-slate-500">
                                TEKS
                              </span>
                            </button>
                          );
                        })}
                        {(scene.shapes || []).length > 0 && (
                          <div className="mt-0.5 rounded border border-slate-800/80 bg-slate-950/40 p-0.5">
                            <p className="px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                              Objek Bentuk
                            </p>
                            {(scene.shapes || [])
                              .filter(
                                (shape) =>
                                  !shape.groupId ||
                                  !(scene.groups || []).some((g) => g.id === shape.groupId)
                              )
                              .map((shape) => {
                              const selected =
                                isActive &&
                                selectedShapeId === shape.id &&
                                activeTab === 'shape';
                              return (
                                <button
                                  key={shape.id}
                                  type="button"
                                  onClick={() => onSelectShapeInScene?.(idx, shape.id)}
                                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                    selected
                                      ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/40'
                                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                                  }`}
                                >
                                  <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  <span className="min-w-0 flex-1 truncate">
                                    {shape.name || 'Bentuk'}
                                  </span>
                                  <span className="shrink-0 text-[9px] uppercase tracking-wide text-slate-500">
                                    {shape.shape === 'ellipse'
                                      ? 'ELIPS'
                                      : shape.shape === 'triangle'
                                        ? 'SEGITIGA'
                                        : shape.shape === 'line'
                                          ? 'GARIS'
                                          : 'KOTAK'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => onAddGroupInScene?.(idx)}
                          className="mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                          title="Buat grup objek baru"
                        >
                          <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">Grup Baru</span>
                        </button>
                        <div className="mt-1 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={onCopySelection}
                            className="flex min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-1 text-[10px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                            title="Salin objek/grup yang sedang dipilih"
                          >
                            <Copy className="h-3 w-3 shrink-0" />
                            <span className="truncate">Salin</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPasteClipboardInScene?.(idx)}
                            disabled={!clipboardHasContent}
                            className="flex min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-1 text-[10px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300 disabled:opacity-40"
                            title="Tempel objek yang disalin ke adegan ini"
                          >
                            <CopyPlus className="h-3 w-3 shrink-0" />
                            <span className="truncate">Tempel</span>
                          </button>
                          <button
                            type="button"
                            onClick={onSaveObjectTemplate}
                            className="flex min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-1 text-[10px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                            title="Simpan objek/grup terpilih sebagai template aset"
                          >
                            <FolderPlus className="h-3 w-3 shrink-0" />
                            <span className="truncate">Template</span>
                          </button>
                        </div>
                        {(objectTemplates?.length ?? 0) > 0 && (
                          <select
                            value=""
                            onChange={(e) => {
                              const id = e.target.value;
                              if (id) onInsertObjectTemplateInScene?.(idx, id);
                              e.currentTarget.value = '';
                            }}
                            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[10px] text-slate-300"
                            title="Sisipkan template objek ke adegan ini"
                          >
                            <option value="">Sisipkan template…</option>
                            {objectTemplates?.map((tpl) => (
                              <option key={tpl.id} value={tpl.id}>
                                {tpl.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAddShapeInScene?.(idx)}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                            title="Tambah objek bentuk"
                          >
                            <Square className="h-3.5 w-3.5 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">Tambah Bentuk</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddTextInScene?.(idx)}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">Tambah Objek Teks</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              objectTargetSceneRef.current = idx;
                              objectFileRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1 rounded px-2 py-1.5 text-[11px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                            title="Tambah objek gambar/video"
                          >
                            <Upload className="h-3.5 w-3.5 shrink-0" />
                            <span className="hidden sm:inline">Gambar/Video</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              audioTargetSceneRef.current = idx;
                              audioFileRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1 rounded px-2 py-1.5 text-[11px] text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-indigo-300"
                            title="Tambah objek suara"
                          >
                            <Volume2 className="h-3.5 w-3.5 shrink-0" />
                            <span className="hidden sm:inline">Suara</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Action bar */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center justify-end gap-0.5 border-t border-slate-800/80 px-1.5 py-1"
                  >
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveScene(idx, -1)}
                      aria-label="Naikkan adegan"
                      className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === scenes.length - 1}
                      onClick={() => onMoveScene(idx, 1)}
                      aria-label="Turunkan adegan"
                      className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateScene(idx)}
                      aria-label="Duplikat adegan"
                      className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateVariant(idx)}
                      aria-label="Duplikat varian adegan"
                      className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-indigo-300"
                      title="Duplikat Varian"
                    >
                      <CopyPlus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={scenes.length <= 1}
                      onClick={() => onDeleteScene(idx)}
                      aria-label="Hapus adegan"
                      className="rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400 disabled:opacity-30"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {tab === 'narration' && (
        <div className="studio-scroll min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
          <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">Narasi Lengkap Proyek</span>
              <button
                type="button"
                onClick={() => setFullNarrationOpen(true)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
              >
                Baca Narasi Lengkap
              </button>
            </div>
            <p className="text-[10px] text-slate-500">
              Buka modal berisi narasi seluruh adegan, masing-masing dalam kotak terpisah.
            </p>
          </div>

          <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
            <p className="font-semibold text-slate-200">Pengaturan Suara (TTS)</p>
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
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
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
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Pilih Karakter Suara</label>
              <select
                value={project.ttsVoice}
                onChange={(e) => onUpdateProject({ ttsVoice: e.target.value })}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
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
            </div>
          </div>

          <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
            <span className="font-semibold text-slate-200">Suara per Adegan</span>
            <p className="text-[10px] text-slate-500">
              Putar atau hasilkan suara narasi untuk tiap adegan dengan pengaturan suara proyek.
            </p>
            <div className="space-y-2">
              {scenes.map((sc, i) => (
                <div key={sc.id} className="rounded border border-slate-700 bg-slate-900/60 p-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-200">
                      Adegan {i + 1}{sc.title ? ` — ${sc.title}` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => onGenerateTtsForScene?.(sc.id)}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                    >
                      Generate
                    </button>
                  </div>
                  {sc.audio?.src ? (
                    <audio controls src={sc.audio.src} className="h-8 w-full" />
                  ) : (
                    <p className="text-[10px] text-slate-500">Belum ada audio.</p>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="px-1 pb-2">
            <TtsCachePanel />
          </div>
        </div>
      )}

      {tab === 'templates' && (
        <div className="studio-scroll min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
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

      {tab === 'subtitle' && (
        <div className="studio-scroll min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400">
              Edit cue subtitle untuk adegan aktif.
            </p>
            <button
              type="button"
              onClick={() => onAddSubtitleCue?.(activeSceneIndex)}
              className="rounded border border-indigo-700 bg-indigo-600/20 px-2 py-1 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-600/30"
            >
              + Tambah cue
            </button>
          </div>
          {(() => {
            const scene = scenes[activeSceneIndex];
            const cues = (scene?.subtitle?.cues || []) as Array<{ id: string; start: number; end: number; text: string }>;
            return (
              <div className="space-y-2">
                {cues.length === 0 ? (
                  <div className="rounded border border-dashed border-slate-700 bg-slate-950/50 px-3 py-6 text-center text-[11px] text-slate-500">
                    Belum ada cue. Gunakan timeline untuk menambah cue.
                  </div>
                ) : (
                  cues.map((cue) => (
                    <div key={cue.id} className="rounded border border-slate-800 bg-slate-950/60 p-2">
                      <div className="mb-1 flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="font-mono">{cue.start.toFixed(2)}s</span>
                        <span>–</span>
                        <span className="font-mono">{cue.end.toFixed(2)}s</span>
                        <button
                          type="button"
                          onClick={() => onJumpToSubtitleCue?.(activeSceneIndex, cue.start)}
                          className="ml-auto rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                          title="Lompat ke posisi cue"
                        >
                          Ke posisi
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={cue.text}
                        onChange={(e) => {
                          const next = cues.map((c) => (c.id === cue.id ? { ...c, text: e.target.value } : c));
                          onUpdateSubtitleCues?.(activeSceneIndex, next);
                        }}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                      />
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="number"
                          step="0.1"
                          value={cue.start}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            const next = cues.map((c) => (c.id === cue.id ? { ...c, start: v } : c));
                            onUpdateSubtitleCues?.(activeSceneIndex, next);
                          }}
                          className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-100"
                        />
                        <input
                          type="number"
                          step="0.1"
                          value={cue.end}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            const next = cues.map((c) => (c.id === cue.id ? { ...c, end: v } : c));
                            onUpdateSubtitleCues?.(activeSceneIndex, next);
                          }}
                          className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = cues.filter((c) => c.id !== cue.id);
                            onUpdateSubtitleCues?.(activeSceneIndex, next);
                          }}
                          className="ml-auto rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400"
                          title="Hapus cue"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            );
          })()}
        </div>
      )}

      {tab === 'assets' && (
        <div className="studio-scroll min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
          <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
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
                    setAssetBusy(true);
                    setAssetError(null);
                    try {
                      for (const file of Array.from(files)) {
                        const created = await uploadAssetToLibrary(file);
                        if (
                          assetFolderFilter !== ALL_ASSET_FOLDERS &&
                          assetFolderFilter !== NO_ASSET_FOLDER
                        ) {
                          await updateAssetMetaOnServer(created.filename, {
                            folder: assetFolderFilter,
                          });
                        }
                      }
                      await refreshAssets();
                    } catch (err) {
                      setAssetError(err instanceof Error ? err.message : 'Gagal mengunggah aset.');
                    } finally {
                      setAssetBusy(false);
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
              <p className="text-[10px] text-slate-500">Memuat aset...</p>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-700 px-4 py-3">
              <span className="font-semibold text-slate-100">Narasi Lengkap Proyek</span>
              <button
                type="button"
                onClick={() => setFullNarrationOpen(false)}
                aria-label="Tutup"
                className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800"
              >
                ×
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {project.audioSettings?.masterVoSrc && (
                <div className="rounded border border-slate-700 bg-slate-950/70 p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-indigo-300">Suara Master (Full)</p>
                    <button
                      type="button"
                      onClick={() => masterAudioRef.current?.play().catch(() => {})}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                    >
                      Putar
                    </button>
                  </div>
                  <audio ref={masterAudioRef} controls src={project.audioSettings.masterVoSrc} className="h-8 w-full" />
                </div>
              )}
              {scenes.map((s, i) => (
                <div key={s.id ?? i} className="rounded border border-slate-700 bg-slate-950/70 p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-indigo-300">
                      Adegan {i + 1}{s.title ? ` — ${s.title}` : ''}
                    </p>
                    {s.audio?.src && (
                      <button
                        type="button"
                        onClick={() => sceneAudioRefs.current[s.id]?.play().catch(() => {})}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Putar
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
                      className="mt-2 h-8 w-full"
                    />
                  ) : (
                    <p className="mt-2 text-[10px] text-slate-500">Belum ada audio.</p>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end border-t border-slate-700 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  const full = scenes
                    .map((s, i) => `Adegan ${i + 1}${s.title ? ` — ${s.title}` : ''}:\n${(s.narrationText ?? '').trim()}`)
                    .filter((t) => t.trim())
                    .join('\n\n');
                  navigator.clipboard?.writeText(full).catch(() => {});
                }}
                className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Salin Semua
              </button>
            </div>
          </div>
        </div>
      )}

      {onCollapseSidebar && (
        <button
          type="button"
          onClick={onCollapseSidebar}
          aria-label="Sembunyikan panel adegan"
          title="Sembunyikan panel adegan"
          className="absolute right-0 top-1/2 z-10 hidden -translate-y-1/2 translate-x-1/2 rounded-full border border-slate-700 bg-[#1E293B] p-1 text-slate-400 shadow-md transition-colors hover:text-indigo-300 lg:block"
        >
          <PanelLeftClose className="h-3 w-3" />
        </button>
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
