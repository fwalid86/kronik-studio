import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  PanelRightClose,
  Eye,
  EyeOff,
  Globe,
  Smartphone,
  Image as ImageIcon,
  Italic,
  Layers,
  Mic,
  Plus,
  RotateCcw,
  Pause,
  Play,
  Sparkles,
  Trash2,
  SlidersHorizontal,
  Palette,
  Square,
  Strikethrough,
  Underline,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiImageProviderId,
  AtmosphereType,
  ColorGrading,
  ComicProject,
  ComicScene,
  KeyframeEasing,
  LayerKeyframe,
  LayerMotionPreset,
  ProviderStatus,
  SceneGroup,
  SceneLayer,
  SceneShapeKind,
  SceneShapeOverlay,
  SceneTransitionMode,
  SubtitleConfig,
  TitleConfig,
  TtsProviderId,
} from '../../shared/comicTypes';
import { createDefaultTitleCard } from '../../shared/defaultProject';
import { TtsCachePanel } from './TtsCachePanel';
import { resolveLayerMediaType } from '../../shared/layerMedia';
import { evaluateKeyframesAtTime } from '../../shared/motionEngine';
import {
  MAX_SCENE_TRANSITION_SEC,
  MIN_SCENE_TRANSITION_SEC,
  SCENE_TRANSITION_OPTIONS,
  resolveSceneTransition,
} from '../../shared/sceneTransitions';

/** Preset posisi subtitle yang aman dari UI platform vertikal (Reels/Shorts). */
const SUBTITLE_SAFE_ZONE_PRESETS: Array<{
  id: string;
  label: string;
  scope: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  hint: string;
}> = [
  {
    id: 'bawah',
    label: 'Bawah',
    scope: 'Reels · Shorts',
    xPct: 50,
    yPct: 76,
    widthPct: 76,
    hint: 'Tepat di atas caption dan tombol aksi. Aman untuk Instagram Reels dan YouTube Shorts.',
  },
  {
    id: 'bawah-aman',
    label: 'Bawah Ekstra Aman',
    scope: 'TikTok · Reels',
    xPct: 50,
    yPct: 67,
    widthPct: 70,
    hint: 'Naik di atas area caption TikTok yang tinggi; tetap terlihat meski UI platform menutup 18% bawah.',
  },
  {
    id: 'tengah',
    label: 'Tengah',
    scope: 'Semua platform',
    xPct: 50,
    yPct: 50,
    widthPct: 76,
    hint: 'Di tengah frame, bebas dari UI atas maupun bawah.',
  },
  {
    id: 'atas',
    label: 'Atas',
    scope: 'Reels · Shorts',
    xPct: 50,
    yPct: 26,
    widthPct: 76,
    hint: 'Di bawah bilah atas dan area profil, di atas wajah/subjek utama.',
  },
];

/** Clipboard cue subtitle antar adegan (bertahan selama sesi editor). */
let cueClipboard: Array<{ start: number; end: number; text: string }> = [];
/** Clipboard keyframe antar layer/adegan. */
let keyframeClipboard: LayerKeyframe[] = [];

/** Dropdown kecil untuk memasukkan objek ke grup objek adegan. */
function GroupAssignment({
  groups,
  value,
  onChange,
}: {
  groups: SceneGroup[];
  value?: string | null;
  onChange: (groupId: string | null) => void;
}) {
  return (
    <div>
      <label className="mb-1 block text-[11px] text-slate-400">Grup Objek</label>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
      >
        <option value="">Tanpa grup</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name || 'Grup'}
          </option>
        ))}
      </select>
    </div>
  );
}

interface InspectorPanelProps {
  project: ComicProject;
  scene: ComicScene;
  providers: ProviderStatus | null;
  activeTab: 'layers' | 'scene' | 'narration' | 'subtitle' | 'text' | 'audio' | 'shape' | 'group';
  selectedLayerId: string | null;
  selectedTextId: string | null;
  selectedShapeId?: string | null;
  selectedGroupId?: string | null;
  selectedAudioId?: string | null;
  selectedKeyframeId: string | null;
  localTimeSec: number;
  isPlaying?: boolean;
  timeRef?: { current: number };
  busyMessage: string | null;
  errorMessage: string | null;
  onClearError?: () => void;
  onChangeTab: (tab: 'layers' | 'scene' | 'narration' | 'subtitle' | 'text' | 'audio' | 'shape' | 'group') => void;
  onSelectLayer: (layerId: string) => void;
  onUpdateScene: (patch: Partial<ComicScene>) => void;
  onUpdateProject: (patch: Partial<ComicProject>) => void;
  onUploadBackgroundImage: (file: File) => void;
  onUploadLayerImages: (files: FileList) => void;
  onReplaceLayerImage: (layerId: string, file: File) => void;
  onGenerateAiImage: (customPrompt?: string) => void;
  onUpdateLayer: (layerId: string, patch: Partial<SceneLayer>) => void;
  onMoveLayer: (layerId: string, dir: -1 | 1) => void;
  onReorderLayer?: (fromIdx: number, toIdx: number) => void;
  onDeleteLayer: (layerId: string) => void;
  onUpsertKeyframeAtTime: (layerId: string, patch: Partial<LayerKeyframe>) => void;
  onUpdateKeyframeTime?: (layerId: string, keyframeId: string, timeSec: number) => void;
  onResetKeyframes: (layerId: string) => void;
  onUpdateSubtitle: (patch: Partial<SubtitleConfig>) => void;
  onApplySubtitleGlobal: () => void;
  onSelectText: (textId: string) => void;
  onUpdateTextOverlay: (textId: string, patch: Partial<TitleConfig>) => void;
  onAddTextOverlay: () => void;
  onDeleteTextOverlay: (textId: string) => void;
  onAddShapeOverlay?: () => void;
  onUpdateShape?: (shapeId: string, patch: Partial<SceneShapeOverlay>) => void;
  onDeleteShape?: (shapeId: string) => void;
  onAddGroup?: () => void;
  onUpdateGroup?: (groupId: string, patch: Partial<SceneGroup>) => void;
  onDeleteGroup?: (groupId: string) => void;
  onMoveGroup?: (groupId: string, dx: number, dy: number) => void;
  onScaleGroup?: (groupId: string, factorX: number, factorY: number) => void;
  onRotateGroup?: (groupId: string, deltaDeg: number) => void;
  onSetGroupOpacity?: (groupId: string, opacity: number) => void;
  onAssignObjectToGroup?: (
    type: 'layer' | 'text' | 'shape',
    objectId: string,
    groupId: string | null
  ) => void;
  onApplySceneVisualToAll?: () => void;
  onApplySceneVisualToFollowing?: () => void;
  onApplyAudioVolumeToAll?: () => void;
  onApplyTitleToAll?: () => void;
  onPreviewTransition?: () => void;
  onDuplicateLayer?: (layerId: string) => void;
  onApplyLayerMotionToAll?: (layerId: string) => void;
  onGenerateSceneTts: () => void;
  onGenerateTtsForScene?: (sceneId: string) => void;

  onUploadSceneVo: (file: File) => void;
  onUploadSceneSfx?: (file: File) => Promise<string>;
  onAddAudioObject?: (file: File, kind?: 'narration' | 'sfx' | 'music' | 'ambience') => Promise<void> | void;
  onUpdateAudioObject?: (audioId: string, patch: Partial<any>) => void;
  onDeleteAudioObject?: (audioId: string) => void;
  onRemoveSceneAudio: () => void;
  onUploadBgm: (file: File) => Promise<string>;
  onUploadMasterVo: (file: File) => void;
  onCollapseSidebar?: () => void;
  focusAnimationNonce?: number;
}

export function InspectorPanel({
  project,
  scene,
  providers,
  activeTab,
  selectedLayerId,
  selectedTextId,
  selectedShapeId,
  selectedGroupId,
  selectedAudioId,
  selectedKeyframeId,
  localTimeSec,
  isPlaying,
  timeRef,
  busyMessage,
  errorMessage,
  onClearError,
  onChangeTab,
  onSelectLayer,
  onUpdateScene,
  onUpdateProject,
  onUploadBackgroundImage,
  onUploadLayerImages,
  onReplaceLayerImage,
  onGenerateAiImage,
  onUpdateLayer,
  onMoveLayer,
  onReorderLayer,
  onDeleteLayer,
  onUpsertKeyframeAtTime,
  onUpdateKeyframeTime,
  onResetKeyframes,
  onUpdateSubtitle,
  onApplySubtitleGlobal,
  onSelectText,
  onUpdateTextOverlay,
  onAddTextOverlay,
  onDeleteTextOverlay,
  onAddShapeOverlay,
  onUpdateShape,
  onDeleteShape,
  onAddGroup,
  onUpdateGroup,
  onDeleteGroup,
  onMoveGroup,
  onScaleGroup,
  onRotateGroup,
  onSetGroupOpacity,
  onAssignObjectToGroup,
  onApplySceneVisualToAll,
  onApplySceneVisualToFollowing,
  onApplyAudioVolumeToAll,
  onApplyTitleToAll,
  onPreviewTransition,
  onDuplicateLayer,
  onApplyLayerMotionToAll,
  onGenerateSceneTts,
  onGenerateTtsForScene,
  onUploadSceneVo,
  onUploadSceneSfx,
  onAddAudioObject,
  onUpdateAudioObject,
  onDeleteAudioObject,
  onRemoveSceneAudio,
  onUploadBgm,
  onUploadMasterVo,
  onCollapseSidebar,
  focusAnimationNonce,
}: InspectorPanelProps) {
  const [customAiPrompt, setCustomAiPrompt] = useState('');
  const [narrationSplitOpen, setNarrationSplitOpen] = useState(false);
  // Saat play, localTimeSec dari App hanya di-sync tiap ~100ms; pakai ref waktu
  // agar nilai property (interpolasi keyframe) tetap sesuai posisi playhead.
  const [playTime, setPlayTime] = useState(localTimeSec);
  useEffect(() => {
    if (!isPlaying || !timeRef) {
      setPlayTime(localTimeSec);
      return;
    }
    let raf = 0;
    const tick = () => {
      setPlayTime(timeRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, timeRef, localTimeSec]);
  const effectiveTimeSec = isPlaying && timeRef ? playTime : localTimeSec;
  const [myGradingPresets, setMyGradingPresets] = useState<Array<{ name: string; cg: ColorGrading; vignette?: number }>>(() => {
    try {
      const raw = localStorage.getItem('kronik.colorGradingPresets');
      if (raw) return JSON.parse(raw);
    } catch {
      /* ignore */
    }
    return [];
  });
  const [newPresetName, setNewPresetName] = useState('');
  const [narrationSelection, setNarrationSelection] = useState('');
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const [narrationPlaying, setNarrationPlaying] = useState(false);
  const [panelTab, setPanelTab] = useState<'properties' | 'animation' | 'style'>(
    'properties'
  );
  useEffect(() => {
    if (focusAnimationNonce && focusAnimationNonce > 0) {
      setPanelTab('animation');
    }
  }, [focusAnimationNonce]);

  const selectedLayer =
    scene.layers.find((l) => l.id === selectedLayerId) ?? scene.layers[0] ?? null;
  const selectedText = (scene.textOverlays || []).find(
    (t) => t.id === selectedTextId
  ) ?? null;
  const selectedAudioObject =
    (scene.audioObjects || []).find((a) => a.id === selectedAudioId) ?? null;
  const selectedShape =
    (scene.shapes || []).find((s) => s.id === selectedShapeId) ?? null;
  const selectedGroup =
    (scene.groups || []).find((g) => g.id === selectedGroupId) ?? null;

  const groupPrev = useRef({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
  useEffect(() => {
    groupPrev.current = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  }, [selectedGroupId]);

  /** Objek yang sedang aktif menentukan isi tab Properti / Animasi / Style. */
  type SelectionKind = 'scene' | 'layer' | 'text' | 'subtitle' | 'audio' | 'shape' | 'group';
  const selectionKind: SelectionKind =
    activeTab === 'group'
      ? 'group'
      : activeTab === 'shape'
        ? 'shape'
        : activeTab === 'audio'
        ? 'audio'
        : activeTab === 'subtitle'
          ? 'subtitle'
          : activeTab === 'scene'
            ? 'scene'
            : activeTab === 'text' && selectedTextId
              ? 'text'
              : selectedLayerId
                ? 'layer'
                : selectedTextId
                  ? 'text'
                  : 'scene';
  const isSceneContext = selectionKind === 'scene' || selectionKind === 'audio';
  const selectionLabel =
    selectionKind === 'layer'
      ? `Layer: ${selectedLayer?.name ?? '—'}`
      : selectionKind === 'text'
        ? `Teks: ${selectedText?.text?.trim() || 'Tanpa teks'}`
        : selectionKind === 'subtitle'
          ? `Subtitle: ${scene.title}`
          : selectionKind === 'shape'
            ? `Bentuk: ${selectedShape?.name ?? 'Bentuk'}`
            : selectionKind === 'group'
              ? `Grup: ${selectedGroup?.name ?? 'Grup'}`
              : selectionKind === 'audio'
                ? `Audio: ${scene.title}`
                : `Adegan: ${scene.title}`;

    const groupMembers = selectedGroup
      ? [
          ...scene.layers
            .filter((l) => l.groupId === selectedGroup.id)
            .map((l) => ({ type: 'layer' as const, id: l.id, label: l.name || 'Objek' })),
          ...(scene.textOverlays || [])
            .filter((t) => t.groupId === selectedGroup.id)
            .map((t) => ({ type: 'text' as const, id: t.id, label: t.text || 'Teks' })),
          ...(scene.shapes || [])
            .filter((s) => s.groupId === selectedGroup.id)
            .map((s) => ({ type: 'shape' as const, id: s.id, label: s.name || 'Bentuk' })),
        ]
      : [];
    const groupCandidates = (selectedGroup
      ? [
          ...scene.layers
            .filter((l) => !l.groupId || !(scene.groups || []).some((g) => g.id === l.groupId))
            .map((l) => ({ type: 'layer' as const, id: l.id, label: l.name || 'Objek' })),
          ...(scene.textOverlays || [])
            .filter(
              (t) =>
                t.id !== '__title_card__' &&
                (!t.groupId || !(scene.groups || []).some((g) => g.id === t.groupId))
            )
            .map((t) => ({ type: 'text' as const, id: t.id, label: t.text || 'Teks' })),
          ...(scene.shapes || [])
            .filter((s) => !s.groupId || !(scene.groups || []).some((g) => g.id === s.groupId))
            .map((s) => ({ type: 'shape' as const, id: s.id, label: s.name || 'Bentuk' })),
        ]
      : []);

  const activeKf = selectedLayer
    ? selectedLayer.keyframes.find((k) => k.id === selectedKeyframeId) ??
      evaluateKeyframesAtTime(selectedLayer.keyframes, effectiveTimeSec)
    : null;

  const evalKf = selectedLayer
    ? evaluateKeyframesAtTime(selectedLayer.keyframes, effectiveTimeSec)
    : null;

  const evalShapeKf = selectedShape
    ? evaluateKeyframesAtTime(selectedShape.keyframes || [], effectiveTimeSec)
    : null;
  const activeShapeKf = selectedShape
    ? (selectedShape.keyframes || []).find((k) => k.id === selectedKeyframeId) ?? evalShapeKf
    : null;

  const ttsProviderInfo =
    providers?.tts.find((t) => t.id === project.ttsProvider) ?? providers?.tts[0];

  const transition = resolveSceneTransition(scene.transition);

  // Align & distribute posisi semua layer pada keyframe waktu sekarang.
  const applyLayerAlignment = (
    mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'dist-x' | 'dist-y'
  ) => {
    const layers = scene.layers;
    if (layers.length === 0) return;
    layers.forEach((layer, i) => {
      const ratio = layers.length > 1 ? i / (layers.length - 1) : 0.5;
      let patch: Partial<LayerKeyframe> | null = null;
      switch (mode) {
        case 'left':
          patch = { x: 20 };
          break;
        case 'center':
          patch = { x: 50 };
          break;
        case 'right':
          patch = { x: 80 };
          break;
        case 'top':
          patch = { y: 20 };
          break;
        case 'middle':
          patch = { y: 50 };
          break;
        case 'bottom':
          patch = { y: 80 };
          break;
        case 'dist-x':
          patch = { x: Math.round((20 + ratio * 60) * 10) / 10 };
          break;
        case 'dist-y':
          patch = { y: Math.round((20 + ratio * 60) * 10) / 10 };
          break;
      }
      if (patch) onUpsertKeyframeAtTime(layer.id, patch);
    });
  };

  const tabs: Array<{
    id: 'properties' | 'animation' | 'style';
    label: string;
    icon: typeof Layers;
  }> = [
    { id: 'properties', label: 'Properti', icon: SlidersHorizontal },
    { id: 'animation', label: 'Animasi', icon: Play },
    { id: 'style', label: 'Style', icon: Palette },
  ];

  return (
    <>
    <aside className="relative flex h-full min-h-0 flex-col rounded-lg bg-[#1E293B] text-slate-200 lg:border lg:border-slate-800">
      {/* Tab Bar */}
      <div className="flex shrink-0 items-stretch border-b border-slate-800 bg-slate-950/60">
        <div className="studio-scroll flex min-w-0 flex-1 overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = panelTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPanelTab(tab.id)}
                className={`flex min-h-[44px] min-w-[58px] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#4F46E5] bg-[#1E293B] text-indigo-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
        {onCollapseSidebar && (
          <button
            type="button"
            onClick={onCollapseSidebar}
            aria-label="Sembunyikan panel inspector"
            title="Sembunyikan panel inspector"
            className="hidden w-9 shrink-0 items-center justify-center border-l border-slate-800 text-slate-400 transition-colors hover:bg-slate-800/60 hover:text-indigo-300 lg:inline-flex"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Objek aktif + tab yang sedang dibuka */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5 text-[10px]">
        <span className="truncate font-medium text-slate-300">{selectionLabel}</span>
        <span className="shrink-0 text-indigo-300/80">
          {panelTab === 'properties'
            ? 'Properti'
            : panelTab === 'animation'
              ? 'Animasi'
              : 'Style'}
        </span>
      </div>

      {/* Feedback banners */}
      {busyMessage && (
        <div className="border-b border-indigo-700/40 bg-indigo-950/50 px-4 py-2 text-xs text-indigo-200">
          {busyMessage}
        </div>
      )}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-red-700/50 bg-red-950/60 px-4 py-2 text-xs text-red-200"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => onClearError?.()}
            aria-label="Tutup pesan error"
            className="shrink-0 rounded px-1.5 py-0.5 text-red-200 hover:bg-red-900/60"
          >
            ×
          </button>
        </div>
      )}

      {/* Tab Body */}
      <div className="studio-scroll min-h-0 space-y-5 overflow-y-auto p-4 text-xs lg:flex-1">
        {/* TAB: ADEGAN (scene settings) */}
        {isSceneContext && selectionKind !== 'audio' && (
          <div className="space-y-4">
            {panelTab === 'properties' && (
              <>
            <div>
              <label className="mb-1 block text-slate-400">Judul Adegan</label>
              <input
                type="text"
                value={scene.title}
                onChange={(e) => onUpdateScene({ title: e.target.value })}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-slate-400">Durasi Dasar (detik)</label>
                <input
                  type="number"
                  min={1.5}
                  max={60}
                  step={0.5}
                  value={scene.durationSec}
                  onChange={(e) =>
                    onUpdateScene({
                      durationSec: Math.max(1.5, parseFloat(e.target.value) || 5),
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProject({
                      scenes: project.scenes.map((s) => ({
                        ...s,
                        durationSec: scene.durationSec,
                      })),
                    })
                  }
                  className="mt-1.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
                >
                  Terapkan Durasi ke Semua Adegan
                </button>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => onApplySceneVisualToAll?.()}
                    className="flex-1 rounded border border-indigo-700/60 bg-indigo-900/20 px-2 py-1 text-[11px] font-medium text-indigo-300 hover:bg-indigo-900/40"
                  >
                    Terapkan Visual ke Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplySceneVisualToFollowing?.()}
                    className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
                  >
                    ke Adegan Berikut
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Atmosfer Partikel</label>
                <select
                  value={scene.atmosphere}
                  onChange={(e) =>
                    onUpdateScene({ atmosphere: e.target.value as AtmosphereType })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  <option value="none">Tanpa Partikel</option>
                  <option value="dust">Debu Cahaya</option>
                  <option value="pollen">Serbuk Emas</option>
                  <option value="snow">Salju Turun</option>
                  <option value="embers">Bara Api</option>
                  <option value="sunbeams">Sinar Matahari</option>
                  <option value="rain">Hujan</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-3 py-2">
              <div className="min-w-0">
                <p className="font-semibold text-slate-200">Efek Gambar Sinematik</p>
                <p className="text-[10px] text-slate-400">
                  Color grading & vignette untuk adegan ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPanelTab('style')}
                className="shrink-0 rounded border border-indigo-700/60 bg-indigo-900/20 px-2 py-1 text-[10px] font-medium text-indigo-300 hover:bg-indigo-900/40"
              >
                Buka Style
              </button>
            </div>

            {/* Manual comic background upload, multi-object upload & AI comic art */}
            <div className="space-y-3 border-b border-slate-800 pb-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-slate-200 whitespace-nowrap">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>Unggah Latar (Gambar/Video)</span>
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/webm,video/quicktime,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        onUploadBackgroundImage(f);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>

              </div>

              {/* Optional AI Comic Generator matching narration */}
              <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Generator Gambar Komik AI
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {project.aspectRatio}
                  </span>
                </div>

                <select
                  value={project.aiImageProvider}
                  onChange={(e) =>
                    onUpdateProject({
                      aiImageProvider: e.target.value as AiImageProviderId,
                    })
                  }
                  aria-label="Provider Gambar AI"
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
                >
                  {(providers?.aiImage ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                      {!p.configured ? ' (Perlu Key di Secrets)' : ''}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={customAiPrompt}
                  onChange={(e) => setCustomAiPrompt(e.target.value)}
                  placeholder="Opsional: detail visual (kosongkan = ikuti narasi)"
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />

                <button
                  type="button"
                  disabled={Boolean(busyMessage)}
                  onClick={() => onGenerateAiImage(customAiPrompt)}
                  className="flex w-full min-h-[36px] items-center justify-center gap-1.5 rounded bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Buat Gambar Komik Sesuai Narasi</span>
                </button>
              </div>
            </div>


              </>
            )}
            {panelTab === 'style' && (
              <>
            {/* Color grading */}
            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-200">Color Grading</p>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateScene({
                      colorGrading: { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 },
                    })
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                  title="Reset color grading"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] text-slate-400">Preset Sinematik & Dramatik</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    {
                      label: 'Cinematic Teal',
                      cg: { brightness: 0.98, contrast: 1.2, saturation: 1.1, temperature: -0.22, tint: -0.08 },
                    },
                    {
                      label: 'Dramatic Noir',
                      cg: { brightness: 0.92, contrast: 1.4, saturation: 0.25, temperature: -0.05, tint: 0.02 },
                    },
                    {
                      label: 'Golden Hour',
                      cg: { brightness: 1.06, contrast: 1.08, saturation: 1.25, temperature: 0.35, tint: 0.06 },
                    },
                    {
                      label: 'Moody Thriller',
                      cg: { brightness: 0.9, contrast: 1.28, saturation: 0.75, temperature: -0.28, tint: 0.1 },
                    },
                    {
                      label: 'Epic Blockbuster',
                      cg: { brightness: 1.02, contrast: 1.32, saturation: 1.35, temperature: 0.12, tint: -0.04 },
                    },
                    {
                      label: 'Warm Drama',
                      cg: { brightness: 0.96, contrast: 1.22, saturation: 1.05, temperature: 0.28, tint: 0.12 },
                    },
                    {
                      label: 'Dokumenter Sejarah',
                      cg: { brightness: 0.9, contrast: 1.38, saturation: 0.62, temperature: 0.18, tint: 0.03 },
                      vignette: 0.55,
                    },
                  ].map((preset) => {
                    const cgNow = scene.colorGrading ?? {
                      brightness: 1,
                      contrast: 1,
                      saturation: 1,
                      temperature: 0,
                      tint: 0,
                    };
                    const cgActive = Object.keys(preset.cg).every(
                      (k) =>
                        Math.abs(
                          (cgNow as unknown as Record<string, number>)[k] -
                            (preset.cg as unknown as Record<string, number>)[k]
                        ) < 1e-9
                    );
                    const vig = (preset as any).vignette;
                    const active =
                      cgActive &&
                      (typeof vig !== 'number' || Math.abs((scene.vignetteIntensity ?? 0) - vig) < 1e-9);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onUpdateScene({
                            colorGrading: preset.cg,
                            ...(typeof (preset as any).vignette === 'number'
                              ? { vignetteIntensity: (preset as any).vignette }
                              : {}),
                          })
                        }
                        className={`rounded border px-2 py-1.5 text-[10px] font-medium transition-colors ${
                          active
                            ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                            : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                        }`}
                        title={`Terapkan preset ${preset.label}`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* My Presets */}
                <div className="mt-2 space-y-1.5">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Nama preset saya"
                      className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const name = newPresetName.trim();
                        if (!name) return;
                        const cg = scene.colorGrading ?? {
                          brightness: 1,
                          contrast: 1,
                          saturation: 1,
                          temperature: 0,
                          tint: 0,
                        };
                        const next = [
                          ...myGradingPresets.filter((p) => p.name !== name),
                          { name, cg: { ...cg }, vignette: scene.vignetteIntensity },
                        ];
                        setMyGradingPresets(next);
                        localStorage.setItem('kronik.colorGradingPresets', JSON.stringify(next));
                        setNewPresetName('');
                      }}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                    >
                      Simpan
                    </button>
                  </div>
                  {myGradingPresets.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {myGradingPresets.map((p) => (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() =>
                            onUpdateScene({
                              colorGrading: { ...p.cg },
                              vignetteIntensity: p.vignette ?? scene.vignetteIntensity,
                            })
                          }
                          onContextMenu={(e) => {
                            e.preventDefault();
                            const next = myGradingPresets.filter((x) => x.name !== p.name);
                            setMyGradingPresets(next);
                            localStorage.setItem('kronik.colorGradingPresets', JSON.stringify(next));
                          }}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                          title="Klik terapkan, klik kanan hapus"
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {[
                { key: 'brightness', label: 'Kecerahan', min: 0.5, max: 1.5, step: 0.05 },
                { key: 'contrast', label: 'Kontras', min: 0.5, max: 1.5, step: 0.05 },
                { key: 'saturation', label: 'Saturasi', min: 0, max: 2, step: 0.05 },
                { key: 'temperature', label: 'Temperatur', min: -1, max: 1, step: 0.05 },
                { key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.05 },
              ].map((cfg) => {
                const cg = scene.colorGrading ?? {
                  brightness: 1,
                  contrast: 1,
                  saturation: 1,
                  temperature: 0,
                  tint: 0,
                };
                const value = cg[cfg.key as keyof typeof cg] as number;
                return (
                  <div key={cfg.key}>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">{cfg.label}</span>
                      <span className="font-mono tabular-nums">{value.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      value={value}
                      onChange={(e) =>
                        onUpdateScene({
                          colorGrading: {
                            ...cg,
                            [cfg.key]: parseFloat(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-[#4F46E5]"
                    />
                  </div>
                );
              })}

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Vignette</span>
                  <span className="font-mono tabular-nums">
                    {(scene.vignetteIntensity ?? 0).toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={scene.vignetteIntensity ?? 0}
                  onChange={(e) =>
                    onUpdateScene({ vignetteIntensity: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#4F46E5]"
                />
              </div>
            </div>

              </>
            )}
            {panelTab === 'animation' && (
              <>
            {/* Camera rig */}
            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-200">Kamera Virtual</p>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateScene({
                      camera: { panX: 0, panY: 0, zoom: 1, tilt: 0 },
                      cameraSweepX: 0,
                      cameraSweepY: 0,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                  title="Reset posisi kamera"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset Posisi</span>
                </button>
              </div>
              {(() => {
                const cam = scene.camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 };
                const fields: Array<{
                  key: 'panX' | 'panY' | 'zoom' | 'tilt';
                  label: string;
                  min: number;
                  max: number;
                  step: number;
                }> = [
                  { key: 'panX', label: 'Pan X', min: -100, max: 100, step: 1 },
                  { key: 'panY', label: 'Pan Y', min: -100, max: 100, step: 1 },
                  { key: 'zoom', label: 'Zoom', min: 0.5, max: 2, step: 0.05 },
                  { key: 'tilt', label: 'Tilt (°)', min: -20, max: 20, step: 0.5 },
                ];
                return fields.map((cfg) => (
                  <div key={cfg.key}>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">{cfg.label}</span>
                      <span className="font-mono tabular-nums">
                        {(cam as unknown as Record<string, number>)[cfg.key].toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      value={(cam as unknown as Record<string, number>)[cfg.key]}
                      onChange={(e) =>
                        onUpdateScene({
                          camera: {
                            ...cam,
                            [cfg.key]: parseFloat(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-[#4F46E5]"
                    />
                  </div>
                ));
              })()}
            </div>

            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
              <label className="block text-[11px] font-medium text-slate-300">
                Preset Kamera Ken Burns (Adegan)
              </label>
              <select
                value={scene.cameraMotionPreset ?? 'none'}
                onChange={(e) =>
                  onUpdateScene({
                    cameraMotionPreset: e.target.value as LayerMotionPreset,
                  })
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
              >
                <option value="none">Statis</option>
                <option value="ken-zoom-in">Ken Burns Zoom In</option>
                <option value="ken-zoom-out">Ken Burns Zoom Out</option>
                <option value="pan-left">Geser Kamera Kiri</option>
                <option value="pan-right">Geser Kamera Kanan</option>
                <option value="pan-up">Geser Kamera Atas</option>
                <option value="float">Mengambang Lembut</option>
                <option value="sway">Goyang Halus</option>
              </select>
              {(scene.cameraMotionPreset ?? 'none') !== 'none' && (
                <div>
                  <div className="mb-1 flex justify-between text-[10px] text-slate-400">
                    <span>Intensitas Gerakan</span>
                    <span className="font-mono tabular-nums">
                      {Math.round((scene.cameraMotionIntensity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2}
                    step={0.05}
                    value={scene.cameraMotionIntensity ?? 1}
                    onChange={(e) =>
                      onUpdateScene({
                        cameraMotionIntensity: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-indigo-400"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Sapuan Kamera X</span>
                  <span className="font-mono tabular-nums">{scene.cameraSweepX.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={scene.cameraSweepX}
                  onChange={(e) =>
                    onUpdateScene({ cameraSweepX: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#4F46E5]"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Sapuan Kamera Y</span>
                  <span className="font-mono tabular-nums">{scene.cameraSweepY.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={scene.cameraSweepY}
                  onChange={(e) =>
                    onUpdateScene({ cameraSweepY: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#4F46E5]"
                />
              </div>
            </div>

            {/* Scene transition into this scene */}
            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-slate-200">Transisi Antar Adegan</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Mode Transisi</label>
                  <select
                    value={transition.mode}
                    onChange={(e) =>
                      onUpdateScene({
                        transition: {
                          mode: e.target.value as SceneTransitionMode,
                          durationSec: transition.durationSec || 0.6,
                        },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
                  >
                    {SCENE_TRANSITION_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-slate-400">Durasi</span>
                    <span className="font-mono tabular-nums">
                      {transition.mode === 'none'
                        ? '—'
                        : `${transition.durationSec.toFixed(1)}s`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={MIN_SCENE_TRANSITION_SEC}
                    max={MAX_SCENE_TRANSITION_SEC}
                    step={0.1}
                    disabled={transition.mode === 'none'}
                    value={Math.max(MIN_SCENE_TRANSITION_SEC, transition.durationSec)}
                    onChange={(e) =>
                      onUpdateScene({
                        transition: {
                          mode: transition.mode,
                          durationSec: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-[#4F46E5] disabled:opacity-40"
                  />
                </div>
              </div>
              {onPreviewTransition && (
                <button
                  type="button"
                  disabled={transition.mode === 'none'}
                  onClick={onPreviewTransition}
                  className="flex w-full min-h-[34px] items-center justify-center gap-2 rounded border border-indigo-700/60 bg-indigo-950/30 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-900/40 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Pratinjau Transisi</span>
                </button>
              )}
            </div>
              </>
            )}

          </div>
        )}

        {/* TAB: LAYER & ANIMASI */}
        {selectionKind === 'layer' && (
          <>
            {panelTab === 'properties' && (
              <>
            <div className="space-y-3 border-b border-slate-800 pb-4">
              <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap">
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span>Unggah Objek (Gambar/Video)</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,video/mp4,video/webm,video/quicktime,video/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onUploadLayerImages(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>

            {/* Layer Stack */}
            <div className="space-y-2">
              {scene.layers.length > 0 && (
                <div className="flex flex-wrap gap-1 rounded border border-slate-800 bg-slate-950/60 p-1.5">
                  <span className="mr-1 self-center text-[10px] text-slate-500">Rata:</span>
                  {([
                    ['left', 'Kiri'],
                    ['center', 'Tengah'],
                    ['right', 'Kanan'],
                    ['top', 'Atas'],
                    ['middle', 'Tengah-Y'],
                    ['bottom', 'Bawah'],
                    ['dist-x', 'Sebar X'],
                    ['dist-y', 'Sebar Y'],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => applyLayerAlignment(mode)}
                      className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

              </>
            )}

            {panelTab === 'properties' && selectedLayer && (
              <div className="space-y-4 border-t border-slate-800 pt-4">
                <div>
                  <label className="mb-1 block text-slate-400">Nama &amp; File Layer</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={selectedLayer.name}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, { name: e.target.value })
                      }
                      className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                    />
                    <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0">
                      <Upload className="h-3 w-3" />
                      <span>Ganti Gambar/Video</span>
                      <input
                        type="file"
                        accept="image/*,video/mp4,video/webm,video/quicktime,video/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            onReplaceLayerImage(selectedLayer.id, f);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>



                <GroupAssignment
                  groups={scene.groups || []}
                  value={selectedLayer.groupId}
                  onChange={(groupId) =>
                    onAssignObjectToGroup?.('layer', selectedLayer.id, groupId)
                  }
                />

                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span>Skala / Ukuran Layer</span>
                    <span className="font-mono tabular-nums">
                      {(evalKf?.scale ?? 1).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={4}
                    step={0.02}
                    value={evalKf?.scale ?? 1}
                    onChange={(e) =>
                      onUpsertKeyframeAtTime(selectedLayer.id, {
                        scale: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[#4F46E5]"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Lebar & tinggi gambar ikut berubah proporsional. Bisa juga ditarik pegangan
                    cyan di kanvas.
                  </p>
                </div>

              </div>
            )}

            {panelTab === 'animation' && selectedLayer && evalKf && (
              <div className="space-y-4 border-t border-slate-800 pt-4">
                <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
                  <span className="font-semibold text-indigo-200">Preset Gerak Layer</span>
                  <select
                    value={selectedLayer.motionPreset ?? 'none'}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, {
                        motionPreset: e.target.value as LayerMotionPreset,
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                  >
                    <option value="none">Statis</option>
                    <option value="ken-zoom-in">Ken Burns Zoom In</option>
                    <option value="ken-zoom-out">Ken Burns Zoom Out</option>
                    <option value="pan-left">Geser Kiri</option>
                    <option value="pan-right">Geser Kanan</option>
                    <option value="pan-up">Geser Atas</option>
                    <option value="float">Mengambang Lembut</option>
                    <option value="sway">Goyang Halus</option>
                  </select>
                  {(selectedLayer.motionPreset ?? 'none') !== 'none' && (
                    <div>
                      <div className="mb-1 flex justify-between text-[10px] text-slate-400">
                        <span>Intensitas Gerakan</span>
                        <span className="font-mono tabular-nums">
                          {Math.round((selectedLayer.motionIntensity ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={2}
                        step={0.05}
                        value={selectedLayer.motionIntensity ?? 1}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, {
                            motionIntensity: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-400"
                      />
                    </div>
                  )}
                  {onApplyLayerMotionToAll && (
                    <button
                      type="button"
                      onClick={() => onApplyLayerMotionToAll(selectedLayer.id)}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                    >
                      Terapkan Gerak ke Semua Layer
                    </button>
                  )}
                </div>

                {/* Keyframe Transform Editor at localTimeSec */}
                <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
                  <span className="font-semibold text-indigo-200">
                    Properti Transform (keyframe via Timeline)
                  </span>


                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Posisi X (%)</span>
                        <span className="font-mono tabular-nums">{evalKf.xPct.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={-20}
                        max={120}
                        step={0.5}
                        value={evalKf.xPct}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            x: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-400"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Posisi Y (%)</span>
                        <span className="font-mono tabular-nums">{evalKf.yPct.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={-20}
                        max={120}
                        step={0.5}
                        value={evalKf.yPct}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            y: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-400"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Skala</span>
                        <span className="font-mono tabular-nums">{evalKf.scale.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={2.5}
                        step={0.05}
                        value={evalKf.scale}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            scale: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-400"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Rotasi (°)</span>
                        <span className="font-mono tabular-nums">
                          {evalKf.rotationDeg.toFixed(0)}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        step={1}
                        value={evalKf.rotationDeg}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            rotation: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-400"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Opasitas</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(evalKf.opacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={evalKf.opacity}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            opacity: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-400"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {panelTab === 'style' && selectedLayer && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <span className="font-semibold text-indigo-200">Gaya Objek</span>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Cara Muat Gambar
                  </label>
                  <select
                    value={selectedLayer.fitMode}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, {
                        fitMode: e.target.value as 'cover' | 'contain',
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                  >
                    <option value="contain">Fit (Contain)</option>
                    <option value="cover">Isi Penuh (Cover)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Blend Mode
                  </label>
                  <select
                    value={selectedLayer.blendMode ?? 'normal'}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, {
                        blendMode: e.target.value as SceneLayer['blendMode'],
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                  >
                    <option value="normal">Normal</option>
                    <option value="multiply">Multiply</option>
                    <option value="screen">Screen</option>
                    <option value="overlay">Overlay</option>
                  </select>
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB: SUBTITLE */}
        {selectionKind === 'subtitle' && (
          <div className="space-y-4">
            {panelTab === 'properties' && (
              <>
            {/* Global Subtitle Sync */}
            <div className="space-y-2.5 rounded border border-slate-800 bg-slate-950/70 p-3">
              <label className="flex items-start justify-between gap-3">
                <div>
                  <span className="flex items-center gap-1.5 font-semibold text-indigo-200">
                    <Globe className="h-3.5 w-3.5" />
                    <span>Pengaturan Subtitle Global</span>
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(project.globalSubtitleEnabled)}
                  onChange={(e) =>
                    onUpdateProject({ globalSubtitleEnabled: e.target.checked })
                  }
                  className="mt-1 h-4 w-4 shrink-0 accent-[#4F46E5]"
                />
              </label>

              <button
                type="button"
                onClick={onApplySubtitleGlobal}
                className="flex w-full min-h-[34px] items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Globe className="h-3.5 w-3.5 text-indigo-300" />
                <span>Terapkan Posisi, Ukuran &amp; Gaya ke Semua Adegan</span>
              </button>
            </div>

            <label className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/60 px-3 py-2.5">
              <span className="font-medium text-slate-200">Tampilkan Subtitle di Frame</span>
              <input
                type="checkbox"
                checked={scene.subtitle.enabled}
                onChange={(e) => onUpdateSubtitle({ enabled: e.target.checked })}
                className="h-4 w-4 accent-[#4F46E5]"
              />
            </label>

            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <Smartphone className="h-3.5 w-3.5 text-indigo-300" />
                  <span>Preset Safe Zone 9:16</span>
                </span>
                <span className="text-[10px] text-slate-500">12% atas · 18% bawah</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {SUBTITLE_SAFE_ZONE_PRESETS.map((preset) => {
                  const isActive =
                    Math.abs(scene.subtitle.xPct - preset.xPct) <= 1 &&
                    Math.abs(scene.subtitle.yPct - preset.yPct) <= 1 &&
                    Math.abs((scene.subtitle.widthPct ?? 0) - preset.widthPct) <= 1;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateSubtitle({
                          xPct: preset.xPct,
                          yPct: preset.yPct,
                          widthPct: preset.widthPct,
                        })
                      }
                      title={preset.hint}
                      className={
                        isActive
                          ? 'rounded border border-indigo-500 bg-indigo-500/15 px-2 py-1.5 text-left text-[11px] font-semibold text-indigo-200'
                          : 'rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-left text-[11px] font-medium text-slate-300 hover:bg-slate-800'
                      }
                    >
                      <span className="block">{preset.label}</span>
                      <span className="block text-[10px] font-normal text-slate-500">
                        {preset.scope}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] leading-snug text-slate-500">
                Posisi dihitung dari titik tengah kotak subtitle. Hindari 12% atas dan 18% bawah
                frame agar teks tidak tertutup UI platform; lebar kotak dibatasi agar tidak
                menabrak rail ikon kanan.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-slate-400">Teks Subtitle / Dialog</label>
              <textarea
                rows={3}
                value={scene.subtitle.text}
                onChange={(e) =>
                  onUpdateScene({
                    subtitle: { ...scene.subtitle, text: e.target.value },
                  })
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-slate-100"
              />
              <p className="mt-1 text-[11px] text-indigo-300/90">
                Tip: Klik dan geser kotak subtitle langsung pada layar pratinjau untuk memposisikan
                secara manual.
              </p>
            </div>

                        <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">Posisi &amp; Ukuran</p>
              <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span>Posisi X (%)</span>
                  <span className="font-mono tabular-nums">{(scene.subtitle?.xPct ?? 50).toFixed(0)}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  step={1}
                  value={scene.subtitle.xPct}
                  onChange={(e) => onUpdateSubtitle({ xPct: parseFloat(e.target.value) })}
                  className="w-full accent-[#4F46E5]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span>Posisi Y (%)</span>
                  <span className="font-mono tabular-nums">{(scene.subtitle?.yPct ?? 83).toFixed(0)}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  step={1}
                  value={scene.subtitle.yPct}
                  onChange={(e) => onUpdateSubtitle({ yPct: parseFloat(e.target.value) })}
                  className="w-full accent-[#4F46E5]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span>Lebar Kotak (%)</span>
                  <span className="font-mono tabular-nums">
                    {scene.subtitle.widthPct && scene.subtitle.widthPct > 0
                      ? `${(scene.subtitle?.widthPct ?? 0).toFixed(0)}%`
                      : 'Auto'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={96}
                  step={1}
                  value={scene.subtitle.widthPct ?? 0}
                  onChange={(e) =>
                    onUpdateSubtitle({ widthPct: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#4F46E5]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span>Ketinggian Kotak (%)</span>
                  <span className="font-mono tabular-nums">
                    {scene.subtitle.heightPct && scene.subtitle.heightPct > 0
                      ? `${(scene.subtitle?.heightPct ?? 0).toFixed(0)}%`
                      : 'Auto'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={scene.subtitle.heightPct ?? 0}
                  onChange={(e) =>
                    onUpdateSubtitle({ heightPct: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#4F46E5]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() =>
                  onUpdateSubtitle({ widthPct: 0, heightPct: 0 })
                }
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                title="Kembalikan lebar dan tinggi kotak ke otomatis sesuai teks"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset ukuran kotak</span>
              </button>
            </div>

              </>
            )}
            {panelTab === 'style' && (
              <>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">Tipografi</p>
            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span>Ukuran Font</span>
                <span className="font-mono tabular-nums">{scene.subtitle.fontSize}px</span>
              </div>
              <input
                type="range"
                min={14}
                max={42}
                step={1}
                value={scene.subtitle.fontSize}
                onChange={(e) =>
                  onUpdateSubtitle({ fontSize: parseInt(e.target.value, 10) })
                }
                className="w-full accent-[#4F46E5]"
              />
            </div>

              </>
            )}
            {panelTab === 'animation' && (
              <>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">Timing</p>
            <label className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/60 px-3 py-2.5">
              <span className="font-medium text-slate-200">Timeline Subtitle Manual</span>
              <input
                type="checkbox"
                checked={scene.subtitle.timelineMode === 'manual'}
                onChange={(e) =>
                  onUpdateSubtitle({
                    timelineMode: e.target.checked ? 'manual' : 'auto',
                    cues: e.target.checked ? scene.subtitle.cues ?? [] : scene.subtitle.cues,
                  })
                }
                className="h-4 w-4 accent-[#4F46E5]"
              />
            </label>

            {scene.subtitle.timelineMode === 'manual' && (
              <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">Cue Subtitle (per waktu)</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        cueClipboard = (scene.subtitle.cues ?? []).map(({ start, end, text }) => ({
                          start,
                          end,
                          text,
                        }));
                      }}
                      title="Salin semua cue adegan ini"
                      className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
                    >
                      Salin Cue
                    </button>
                    <button
                      type="button"
                      disabled={cueClipboard.length === 0}
                      onClick={() => {
                        const cues = scene.subtitle.cues ?? [];
                        const pasted = cueClipboard.map((cue, i) => ({
                          id: `cue-${Date.now()}-${i}`,
                          start: Math.min(scene.durationSec, cue.start),
                          end: Math.min(scene.durationSec, cue.end),
                          text: cue.text,
                        }));
                        onUpdateSubtitle({
                          cues: [...cues, ...pasted].sort((a, b) => a.start - b.start),
                        });
                      }}
                      title="Tempel cue hasil salinan ke adegan ini"
                      className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                    >
                      Tempel Cue
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNarrationSelection('');
                        setNarrationSplitOpen(true);
                      }}
                      className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
                    >
                      Pecah Narasi Manual
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cues = scene.subtitle.cues ?? [];
                        const start = Math.round(effectiveTimeSec * 10) / 10;
                        const end = Math.min(scene.durationSec, start + 2);
                        const newCue = { id: `cue-${Date.now()}`, start, end, text: '' };
                        onUpdateSubtitle({ cues: [...cues, newCue].sort((a, b) => a.start - b.start) });
                      }}
                      className="inline-flex items-center gap-1 rounded bg-indigo-500/20 px-2 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/30"
                    >
                      + Cue
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  {(scene.subtitle.cues ?? []).map((cue, idx) => (
                    <div key={cue.id} className="rounded border border-slate-800 bg-slate-900/60 p-2 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={scene.durationSec}
                          step={0.1}
                          value={cue.start}
                          onChange={(e) => {
                            const cues = (scene.subtitle.cues ?? []).map((c) =>
                              c.id === cue.id ? { ...c, start: parseFloat(e.target.value) || 0 } : c
                            );
                            onUpdateSubtitle({ cues });
                          }}
                          className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]"
                        />
                        <span className="text-slate-500">→</span>
                        <input
                          type="number"
                          min={0}
                          max={scene.durationSec}
                          step={0.1}
                          value={cue.end}
                          onChange={(e) => {
                            const cues = (scene.subtitle.cues ?? []).map((c) =>
                              c.id === cue.id ? { ...c, end: parseFloat(e.target.value) || 0 } : c
                            );
                            onUpdateSubtitle({ cues });
                          }}
                          className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            // Ripple delete: cue sesudahnya digeser maju menutup celah.
                            const removed = Math.max(0, cue.end - cue.start);
                            const cues = (scene.subtitle.cues ?? [])
                              .filter((c) => c.id !== cue.id)
                              .map((c) =>
                                c.start >= cue.end
                                  ? { ...c, start: Math.max(0, c.start - removed), end: Math.max(0, c.end - removed) }
                                  : c
                              );
                            onUpdateSubtitle({ cues });
                          }}
                          title="Hapus cue dan rapatkan cue berikutnya (ripple)"
                          className="ml-auto rounded p-1 text-slate-400 hover:text-red-400"
                        >
                          ×
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={cue.text}
                        onChange={(e) => {
                          const cues = (scene.subtitle.cues ?? []).map((c) =>
                            c.id === cue.id ? { ...c, text: e.target.value } : c
                          );
                          onUpdateSubtitle({ cues });
                        }}
                        placeholder="Teks subtitle pada rentang waktu ini"
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                      />
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  Atur start/end dalam detik. Teks cue ditampilkan pada rentang waktunya. Kosongkan untuk menyembunyikan.
                </p>
              </div>
            )}

              </>
            )}
            {panelTab === 'style' && (
              <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-slate-400">Jenis Huruf</label>
                <select
                  value={scene.subtitle.fontFamily}
                  onChange={(e) =>
                    onUpdateSubtitle({
                      fontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  <option value="sans">Modern Sans</option>
                  <option value="serif">Editorial Serif</option>
                  <option value="mono">Archival Mono</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Perataan</label>
                <select
                  value={scene.subtitle.textAlign}
                  onChange={(e) =>
                    onUpdateSubtitle({
                      textAlign: e.target.value as 'left' | 'center' | 'right',
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  <option value="left">Rata Kiri</option>
                  <option value="center">Tengah</option>
                  <option value="right">Rata Kanan</option>
                </select>
              </div>
            </div>

            <div>
              <span className="mb-1 block text-[11px] text-slate-400">Format Teks</span>
              <div className="flex items-center gap-1">
                {([
                  { key: 'bold', label: 'Tebal (Bold)', Icon: Bold },
                  { key: 'italic', label: 'Miring (Italic)', Icon: Italic },
                  { key: 'underline', label: 'Garis bawah (Underline)', Icon: Underline },
                  { key: 'strikethrough', label: 'Coret (Strikethrough)', Icon: Strikethrough },
                ] as const).map(({ key, label, Icon }) => {
                  const active = Boolean(scene.subtitle[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onUpdateSubtitle({ [key]: !active } as any)}
                      aria-pressed={active}
                      title={label}
                      className={
                        active
                          ? 'inline-flex h-8 w-8 items-center justify-center rounded border border-indigo-500 bg-indigo-500/15 text-indigo-200'
                          : 'inline-flex h-8 w-8 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const style = scene.subtitle;
                onUpdateProject({
                  scenes: project.scenes.map((s) => ({
                    ...s,
                    subtitle: {
                      ...s.subtitle,
                      fontFamily: style.fontFamily,
                      textAlign: style.textAlign,
                      textColor: style.textColor,
                      bgColor: style.bgColor,
                      bgOpacity: style.bgOpacity,
                      fontSize: style.fontSize,
                      titleFontSize: style.titleFontSize,
                      borderColor: style.borderColor,
                      borderWidth: style.borderWidth,
                      borderOpacity: style.borderOpacity,
                      borderRadius: style.borderRadius,
                    },
                  })),
                });
              }}
              className="flex w-full min-h-[34px] items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Terapkan Gaya Subtitle ke Semua Adegan</span>
            </button>

            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  label: 'Minimalis',
                  patch: {
                    fontFamily: 'sans' as const,
                    textAlign: 'center' as const,
                    textColor: '#FFFFFF',
                    bgColor: '#000000',
                    bgOpacity: 0.5,
                    fontSize: 18,
                    borderRadius: 8,
                    borderWidth: 0,
                  },
                },
                {
                  label: 'Sinematik',
                  patch: {
                    fontFamily: 'serif' as const,
                    textAlign: 'center' as const,
                    textColor: '#F1F5F9',
                    bgColor: '#1E1B4B',
                    bgOpacity: 0.7,
                    fontSize: 20,
                    borderRadius: 4,
                    borderWidth: 1,
                    borderColor: '#A5B4FC',
                    borderOpacity: 0.6,
                  },
                },
                {
                  label: 'Dokumenter',
                  patch: {
                    fontFamily: 'mono' as const,
                    textAlign: 'left' as const,
                    textColor: '#E8E8E8',
                    bgColor: '#020617',
                    bgOpacity: 0.8,
                    fontSize: 16,
                    borderRadius: 2,
                    borderWidth: 0,
                  },
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onUpdateSubtitle(preset.patch)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Warna Teks</label>
                <input
                  type="color"
                  value={scene.subtitle.textColor}
                  onChange={(e) => onUpdateSubtitle({ textColor: e.target.value })}
                  className="h-8 w-full cursor-pointer rounded border border-slate-700 bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Warna Latar</label>
                <input
                  type="color"
                  value={scene.subtitle.bgColor}
                  onChange={(e) => onUpdateSubtitle({ bgColor: e.target.value })}
                  className="h-8 w-full cursor-pointer rounded border border-slate-700 bg-slate-900"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>Opasitas</span>
                  <span className="font-mono tabular-nums">
                    {Math.round(scene.subtitle.bgOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.95}
                  step={0.05}
                  value={scene.subtitle.bgOpacity}
                  onChange={(e) =>
                    onUpdateSubtitle({ bgOpacity: parseFloat(e.target.value) })
                  }
                  className="mt-1.5 w-full accent-[#4F46E5]"
                />
              </div>
            </div>

            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">Tampilan &amp; Latar</p>
            <div className="space-y-3 rounded border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-slate-200">Border Kotak Subtitle</p>
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={scene.subtitle.borderEnabled ?? ((scene.subtitle.borderWidth ?? 0) > 0)}
                    onChange={(e) =>
                      onUpdateSubtitle({ borderEnabled: e.target.checked })
                    }
                    className="accent-[#4F46E5]"
                  />
                  <span>Gunakan border</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Warna Border</label>
                  <input
                    type="color"
                    value={scene.subtitle.borderColor ?? '#F1F5F9'}
                    onChange={(e) => onUpdateSubtitle({ borderColor: e.target.value })}
                    className="h-8 w-full cursor-pointer rounded border border-slate-700 bg-slate-900"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                    <span>Opasitas Border</span>
                    <span className="font-mono tabular-nums">
                      {Math.round((scene.subtitle.borderOpacity ?? 0.16) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={scene.subtitle.borderOpacity ?? 0.16}
                    onChange={(e) =>
                      onUpdateSubtitle({ borderOpacity: parseFloat(e.target.value) })
                    }
                    className="mt-1.5 w-full accent-[#4F46E5]"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>Ketebalan Border (px @1080)</span>
                  <span className="font-mono tabular-nums">
                    {(scene.subtitle.borderWidth ?? 7.4).toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={0.5}
                  value={scene.subtitle.borderWidth ?? 7.4}
                  onChange={(e) =>
                    onUpdateSubtitle({ borderWidth: parseFloat(e.target.value) })
                  }
                  className="mt-1.5 w-full accent-[#4F46E5]"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>Radius Sudut (px @1080)</span>
                  <span className="font-mono tabular-nums">
                    {(scene.subtitle.borderRadius ?? 7.4).toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={0.5}
                  value={scene.subtitle.borderRadius ?? 7.4}
                  onChange={(e) =>
                    onUpdateSubtitle({ borderRadius: parseFloat(e.target.value) })
                  }
                  className="mt-1.5 w-full accent-[#4F46E5]"
                />
              </div>
            </div>
              </>
            )}
          </div>
        )}

        {/* TAB: GRUP OBJEK */}
        {selectionKind === 'group' && (
          <div className="space-y-4">
            {panelTab === 'properties' && (
              <>
                <button
                  type="button"
                  onClick={() => onAddGroup?.()}
                  className="flex w-full min-h-[34px] items-center justify-center gap-1.5 rounded bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Grup Baru</span>
                </button>

                {selectedGroup ? (
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Nama Grup</label>
                      <input
                        type="text"
                        value={selectedGroup.name}
                        onChange={(e) =>
                          onUpdateGroup?.(selectedGroup.id, { name: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">
                        Anggota ({groupMembers.length})
                      </p>
                      {groupMembers.length === 0 ? (
                        <p className="rounded border border-dashed border-slate-800 p-2 text-center text-[11px] text-slate-500">
                          Belum ada objek di grup ini.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {groupMembers.map((m) => (
                            <div
                              key={`${m.type}-${m.id}`}
                              className="flex items-center gap-2 rounded border border-slate-800 bg-slate-900/60 px-2 py-1"
                            >
                              <span className="shrink-0 text-[9px] uppercase tracking-wide text-slate-500">
                                {m.type === 'layer' ? 'LAYER' : m.type === 'text' ? 'TEKS' : 'BENTUK'}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200">
                                {m.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => onAssignObjectToGroup?.(m.type, m.id, null)}
                                title="Keluarkan dari grup"
                                aria-label="Keluarkan dari grup"
                                className="rounded p-0.5 text-slate-400 hover:text-red-400"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">
                        Tambah Objek ke Grup
                      </label>
                      <select
                        value=""
                        onChange={(e) => {
                          const [type, ...rest] = e.target.value.split(':');
                          const objectId = rest.join(':');
                          if (!objectId) return;
                          onAssignObjectToGroup?.(
                            type as 'layer' | 'text' | 'shape',
                            objectId,
                            selectedGroup.id
                          );
                        }}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                      >
                        <option value="">Pilih objek tanpa grup...</option>
                        {groupCandidates.map((c) => (
                          <option key={`${c.type}:${c.id}`} value={`${c.type}:${c.id}`}>
                            {c.type === 'layer' ? 'Layer' : c.type === 'text' ? 'Teks' : 'Bentuk'} —{' '}
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteGroup?.(selectedGroup.id)}
                      className="flex w-full min-h-[32px] items-center justify-center gap-1.5 rounded border border-red-900/60 bg-red-950/30 px-3 py-1.5 text-[11px] font-semibold text-red-300 hover:bg-red-950/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus Grup</span>
                    </button>
                  </div>
                ) : (
                  <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                    Pilih grup pada treeview untuk mengganti nama dan mengatur anggotanya.
                  </p>
                )}
              </>
            )}
            {panelTab === 'animation' && selectedGroup && (
              <div className="space-y-4 border-t border-slate-800 pt-4">
                <p className="text-[10px] text-slate-400">
                  Transform grup diterapkan ke semua anggota. Nilai adalah offset relatif.
                </p>
                <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]"><span>Posisi X (%)</span><span className="font-mono tabular-nums">{groupPrev.current.x.toFixed(0)}</span></div>
                    <input type="range" min={-100} max={100} step={1} value={groupPrev.current.x} onChange={(e) => {
                      const v = parseFloat(e.target.value); const d = v - groupPrev.current.x; groupPrev.current.x = v; onMoveGroup?.(selectedGroup.id, d, 0);
                    }} className="w-full accent-indigo-400" />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]"><span>Posisi Y (%)</span><span className="font-mono tabular-nums">{groupPrev.current.y.toFixed(0)}</span></div>
                    <input type="range" min={-100} max={100} step={1} value={groupPrev.current.y} onChange={(e) => {
                      const v = parseFloat(e.target.value); const d = v - groupPrev.current.y; groupPrev.current.y = v; onMoveGroup?.(selectedGroup.id, 0, d);
                    }} className="w-full accent-indigo-400" />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]"><span>Skala</span><span className="font-mono tabular-nums">{groupPrev.current.scale.toFixed(2)}x</span></div>
                    <input type="range" min={0.1} max={3} step={0.05} value={groupPrev.current.scale} onChange={(e) => {
                      const v = parseFloat(e.target.value); const f = groupPrev.current.scale ? v / groupPrev.current.scale : 1; groupPrev.current.scale = v; onScaleGroup?.(selectedGroup.id, f, f);
                    }} className="w-full accent-indigo-400" />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]"><span>Rotasi (°)</span><span className="font-mono tabular-nums">{groupPrev.current.rotation.toFixed(0)}</span></div>
                    <input type="range" min={-180} max={180} step={1} value={groupPrev.current.rotation} onChange={(e) => {
                      const v = parseFloat(e.target.value); const d = v - groupPrev.current.rotation; groupPrev.current.rotation = v; onRotateGroup?.(selectedGroup.id, d);
                    }} className="w-full accent-indigo-400" />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]"><span>Opasitas</span><span className="font-mono tabular-nums">{Math.round(groupPrev.current.opacity * 100)}%</span></div>
                    <input type="range" min={0} max={1} step={0.01} value={groupPrev.current.opacity} onChange={(e) => {
                      const v = parseFloat(e.target.value); groupPrev.current.opacity = v; onSetGroupOpacity?.(selectedGroup.id, v);
                    }} className="w-full accent-indigo-400" />
                  </div>
                </div>
              </div>
            )}
            {panelTab === 'style' && (
              <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                Grup tidak memiliki gaya tersendiri. Atur warna dan gaya pada masing-masing objek
                anggotanya.
              </p>
            )}
          </div>
        )}

        {/* TAB: BENTUK */}
        {selectionKind === 'shape' && (
          <div className="space-y-4">
            {panelTab === 'properties' && (
              <>
                <button
                  type="button"
                  onClick={() => onAddShapeOverlay?.()}
                  className="flex w-full min-h-[34px] items-center justify-center gap-1.5 rounded bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Objek Bentuk</span>
                </button>

                {selectedShape ? (
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={selectedShape.name ?? 'Bentuk'}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, { name: e.target.value })
                        }
                        className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => onDeleteShape?.(selectedShape.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400"
                        aria-label="Hapus bentuk"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <GroupAssignment
                      groups={scene.groups || []}
                      value={selectedShape.groupId}
                      onChange={(groupId) =>
                        onAssignObjectToGroup?.('shape', selectedShape.id, groupId)
                      }
                    />

                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Jenis Bentuk</label>
                      <select
                        value={selectedShape.shape}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, {
                            shape: e.target.value as SceneShapeKind,
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                      >
                        <option value="rectangle">Kotak</option>
                        <option value="ellipse">Elips</option>
                        <option value="triangle">Segitiga</option>
                        <option value="line">Garis</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Posisi X (%)</span>
                          <span className="font-mono tabular-nums">
                            {(selectedShape.keyframes && selectedShape.keyframes.length > 0 ? (evalShapeKf?.xPct ?? selectedShape.xPct) : selectedShape.xPct).toFixed(0)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-20}
                          max={120}
                          step={0.5}
                          value={selectedShape.keyframes && selectedShape.keyframes.length > 0 ? (evalShapeKf?.xPct ?? selectedShape.xPct) : selectedShape.xPct}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (selectedShape.keyframes && selectedShape.keyframes.length > 0) {
                              onUpsertKeyframeAtTime?.(selectedShape.id, { x: v });
                            } else {
                              onUpdateShape?.(selectedShape.id, { xPct: v });
                            }
                          }}
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Posisi Y (%)</span>
                          <span className="font-mono tabular-nums">
                            {(selectedShape.keyframes && selectedShape.keyframes.length > 0 ? (evalShapeKf?.yPct ?? selectedShape.yPct) : selectedShape.yPct).toFixed(0)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-20}
                          max={120}
                          step={0.5}
                          value={selectedShape.keyframes && selectedShape.keyframes.length > 0 ? (evalShapeKf?.yPct ?? selectedShape.yPct) : selectedShape.yPct}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (selectedShape.keyframes && selectedShape.keyframes.length > 0) {
                              onUpsertKeyframeAtTime?.(selectedShape.id, { y: v });
                            } else {
                              onUpdateShape?.(selectedShape.id, { yPct: v });
                            }
                          }}
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Lebar (%)</span>
                          <span className="font-mono tabular-nums">
                            {selectedShape.widthPct.toFixed(0)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={100}
                          step={0.5}
                          value={selectedShape.widthPct}
                          onChange={(e) =>
                            onUpdateShape?.(selectedShape.id, {
                              widthPct: parseFloat(e.target.value),
                            })
                          }
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Tinggi (%)</span>
                          <span className="font-mono tabular-nums">
                            {selectedShape.heightPct.toFixed(0)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={100}
                          step={0.5}
                          value={selectedShape.heightPct}
                          onChange={(e) =>
                            onUpdateShape?.(selectedShape.id, {
                              heightPct: parseFloat(e.target.value),
                            })
                          }
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                    </div>

                    <div>
                                              <div className="mb-1 flex justify-between text-[11px]">
                          <span>Rotasi (°)</span>
                          <span className="font-mono tabular-nums">
                            {(selectedShape.keyframes && selectedShape.keyframes.length > 0 ? (evalShapeKf?.rotationDeg ?? selectedShape.rotationDeg) : selectedShape.rotationDeg).toFixed(0)}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={1}
                          value={selectedShape.keyframes && selectedShape.keyframes.length > 0 ? (evalShapeKf?.rotationDeg ?? selectedShape.rotationDeg) : selectedShape.rotationDeg}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (selectedShape.keyframes && selectedShape.keyframes.length > 0) {
                              onUpsertKeyframeAtTime?.(selectedShape.id, { rotation: v });
                            } else {
                              onUpdateShape?.(selectedShape.id, { rotationDeg: v });
                            }
                          }}
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Skala</span>
                        <span className="font-mono tabular-nums">
                          {Math.round((selectedShape.scale ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={3}
                        step={0.05}
                        value={selectedShape.scale ?? 1}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, {
                            scale: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Tampil dari (detik)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={selectedShape.visibleFromSec ?? 0}
                          onChange={(e) =>
                            onUpdateShape?.(selectedShape.id, {
                              visibleFromSec: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Sembunyi setelah (detik)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          placeholder="Akhir adegan"
                          value={selectedShape.visibleToSec ?? ''}
                          onChange={(e) =>
                            onUpdateShape?.(selectedShape.id, {
                              visibleToSec:
                                e.target.value === ''
                                  ? null
                                  : Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                    Pilih objek bentuk pada treeview atau kanvas untuk mengatur propertinya.
                  </p>
                )}
              </>
            )}
            {panelTab === 'animation' && selectedShape && evalShapeKf && (
              <div className="space-y-4 border-t border-slate-800 pt-4">
                <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
                  <span className="font-semibold text-indigo-200">Properti Transform (keyframe via Timeline)</span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]"><span>Posisi X (%)</span><span className="font-mono tabular-nums">{evalShapeKf.xPct.toFixed(1)}</span></div>
                      <input type="range" min={-20} max={120} step={0.5} value={evalShapeKf.xPct} onChange={(e) => onUpsertKeyframeAtTime?.(selectedShape.id, { x: parseFloat(e.target.value) })} className="w-full accent-indigo-400" />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]"><span>Posisi Y (%)</span><span className="font-mono tabular-nums">{evalShapeKf.yPct.toFixed(1)}</span></div>
                      <input type="range" min={-20} max={120} step={0.5} value={evalShapeKf.yPct} onChange={(e) => onUpsertKeyframeAtTime?.(selectedShape.id, { y: parseFloat(e.target.value) })} className="w-full accent-indigo-400" />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]"><span>Skala</span><span className="font-mono tabular-nums">{evalShapeKf.scale.toFixed(2)}x</span></div>
                      <input type="range" min={0.15} max={2.5} step={0.05} value={evalShapeKf.scale} onChange={(e) => onUpsertKeyframeAtTime?.(selectedShape.id, { scale: parseFloat(e.target.value) })} className="w-full accent-indigo-400" />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]"><span>Rotasi (°)</span><span className="font-mono tabular-nums">{evalShapeKf.rotationDeg.toFixed(0)}</span></div>
                      <input type="range" min={-180} max={180} step={1} value={evalShapeKf.rotationDeg} onChange={(e) => onUpsertKeyframeAtTime?.(selectedShape.id, { rotation: parseFloat(e.target.value) })} className="w-full accent-indigo-400" />
                    </div>
                  </div>
                </div>
              </div>
            )}
            {panelTab === 'style' &&
              (selectedShape ? (
                <div className="space-y-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">
                    Isi Bentuk
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Warna Isi</label>
                      <input
                        type="color"
                        value={selectedShape.fillColor}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, { fillColor: e.target.value })
                        }
                        className="h-8 w-full cursor-pointer rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Opasitas Isi</span>
                        <span className="font-mono tabular-nums">
                          {Math.round((selectedShape.fillOpacity ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={selectedShape.fillOpacity ?? 1}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, {
                            fillOpacity: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  </div>

                  <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">
                    Garis Luar
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Warna Garis</label>
                      <input
                        type="color"
                        value={selectedShape.strokeColor}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, { strokeColor: e.target.value })
                        }
                        className="h-8 w-full cursor-pointer rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">
                        Ketebalan Garis (px)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={64}
                        step={1}
                        value={selectedShape.strokeWidth}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, {
                            strokeWidth: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span>Opasitas Garis</span>
                      <span className="font-mono tabular-nums">
                        {Math.round((selectedShape.strokeOpacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={selectedShape.strokeOpacity ?? 1}
                      onChange={(e) =>
                        onUpdateShape?.(selectedShape.id, {
                          strokeOpacity: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-[#4F46E5]"
                    />
                  </div>

                  {selectedShape.shape === 'rectangle' && (
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Sudut Membulat (px)</span>
                        <span className="font-mono tabular-nums">
                          {selectedShape.borderRadius.toFixed(0)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={120}
                        step={1}
                        value={selectedShape.borderRadius}
                        onChange={(e) =>
                          onUpdateShape?.(selectedShape.id, {
                            borderRadius: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                  Pilih objek bentuk untuk mengatur warna isi, garis, dan sudut.
                </p>
              ))}
          </div>
        )}

        {/* TAB: TEKS */}
        {selectionKind === 'text' && (
          <div className="space-y-4">
            {panelTab === 'properties' && (
              <>
                <button
                  type="button"
                  onClick={onAddTextOverlay}
                  className="flex w-full min-h-[34px] items-center justify-center gap-1.5 rounded bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Objek Teks</span>
                </button>


                {selectedText && (
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <GroupAssignment
                      groups={scene.groups || []}
                      value={selectedText.groupId}
                      onChange={(groupId) =>
                        onAssignObjectToGroup?.('text', selectedText.id, groupId)
                      }
                    />
                    <div>
                      <label className="mb-1 block text-slate-400">Nama Objek</label>
                      <input
                        type="text"
                        value={selectedText.name ?? ''}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, { name: e.target.value })
                        }
                        placeholder="Teks"
                        className="mb-2 w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">Teks</label>
                      <textarea
                        rows={2}
                        value={selectedText.text}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, { text: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-slate-100"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Posisi X (%)</span>
                          <span className="font-mono tabular-nums">
                            {Math.round(selectedText.keyframes && selectedText.keyframes.length > 0 ? evaluateKeyframesAtTime(selectedText.keyframes, effectiveTimeSec).xPct : selectedText.xPct)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-20}
                          max={120}
                          step={0.5}
                          value={selectedText.keyframes && selectedText.keyframes.length > 0 ? evaluateKeyframesAtTime(selectedText.keyframes, effectiveTimeSec).xPct : selectedText.xPct}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (selectedText.keyframes && selectedText.keyframes.length > 0) {
                              onUpsertKeyframeAtTime?.(selectedText.id, { x: v });
                            } else {
                              onUpdateTextOverlay(selectedText.id, { xPct: v });
                            }
                          }}
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Posisi Y (%)</span>
                          <span className="font-mono tabular-nums">
                            {Math.round(selectedText.keyframes && selectedText.keyframes.length > 0 ? evaluateKeyframesAtTime(selectedText.keyframes, effectiveTimeSec).yPct : selectedText.yPct)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-20}
                          max={120}
                          step={0.5}
                          value={selectedText.keyframes && selectedText.keyframes.length > 0 ? evaluateKeyframesAtTime(selectedText.keyframes, effectiveTimeSec).yPct : selectedText.yPct}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (selectedText.keyframes && selectedText.keyframes.length > 0) {
                              onUpsertKeyframeAtTime?.(selectedText.id, { y: v });
                            } else {
                              onUpdateTextOverlay(selectedText.id, { yPct: v });
                            }
                          }}
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Lebar (%)</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(selectedText.widthPct)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={96}
                        step={1}
                        value={selectedText.widthPct}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            widthPct: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Skala Teks (lebar & tinggi)</span>
                        <span className="font-mono tabular-nums">
                          {evaluateKeyframesAtTime(
                            selectedText.keyframes || [],
                            effectiveTimeSec
                          ).scale.toFixed(2)}
                          x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={3}
                        step={0.02}
                        value={
                          evaluateKeyframesAtTime(selectedText.keyframes || [], effectiveTimeSec)
                            .scale
                        }
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedText.id, {
                            scale: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                      <p className="mt-1 text-[10px] text-slate-500">
                        Ubah lebar kotak lewat slider Lebar atau pegangan di kanvas; skala
                        memperbesar tinggi dan lebar teks sekaligus.
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}

            {panelTab === 'animation' && (
              selectedText ? (
                (() => {
                  const kf = evaluateKeyframesAtTime(
                    selectedText.keyframes || [],
                    localTimeSec
                  );
                  const patchKf = (patch: Partial<LayerKeyframe>) =>
                    onUpsertKeyframeAtTime(selectedText.id, patch);
                  return (
                    <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
                      <span className="font-semibold text-indigo-200">
                        Animasi Transform (keyframe via Timeline)
                      </span>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span>Posisi X (%)</span>
                            <span className="font-mono tabular-nums">{kf.xPct.toFixed(1)}</span>
                          </div>
                          <input
                            type="range"
                            min={-20}
                            max={120}
                            step={0.5}
                            value={kf.xPct}
                            onChange={(e) => patchKf({ x: parseFloat(e.target.value) })}
                            className="w-full accent-indigo-400"
                          />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span>Posisi Y (%)</span>
                            <span className="font-mono tabular-nums">{kf.yPct.toFixed(1)}</span>
                          </div>
                          <input
                            type="range"
                            min={-20}
                            max={120}
                            step={0.5}
                            value={kf.yPct}
                            onChange={(e) => patchKf({ y: parseFloat(e.target.value) })}
                            className="w-full accent-indigo-400"
                          />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span>Skala</span>
                            <span className="font-mono tabular-nums">{kf.scale.toFixed(2)}x</span>
                          </div>
                          <input
                            type="range"
                            min={0.15}
                            max={2.5}
                            step={0.05}
                            value={kf.scale}
                            onChange={(e) => patchKf({ scale: parseFloat(e.target.value) })}
                            className="w-full accent-indigo-400"
                          />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span>Rotasi (°)</span>
                            <span className="font-mono tabular-nums">
                              {kf.rotationDeg.toFixed(0)}°
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-90}
                            max={90}
                            step={1}
                            value={kf.rotationDeg}
                            onChange={(e) => patchKf({ rotation: parseFloat(e.target.value) })}
                            className="w-full accent-indigo-400"
                          />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span>Opasitas</span>
                            <span className="font-mono tabular-nums">
                              {Math.round(kf.opacity * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={kf.opacity}
                            onChange={(e) => patchKf({ opacity: parseFloat(e.target.value) })}
                            className="w-full accent-indigo-400"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] leading-snug text-slate-500">
                        Mengubah slider akan membuat/memperbarui keyframe pada waktu pemutar saat ini.
                        Kelola keyframe lainnya lewat tombol Kunci di timeline.
                      </p>
                    </div>
                  );
                })()
              ) : (
                <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                  Pilih objek teks pada canvas, treeview, atau daftar Properti untuk mengatur animasinya.
                </p>
              )
            )}

            {panelTab === 'style' && (
              selectedText ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-slate-400">Jenis Huruf</label>
                      <select
                        value={selectedText.fontFamily}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            fontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="serif">Serif klasik</option>
                        <option value="sans">Sans modern</option>
                        <option value="mono">Mono arsip</option>
                      </select>
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Ukuran Font</span>
                        <span className="font-mono tabular-nums">{selectedText.fontSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={72}
                        step={1}
                        value={selectedText.fontSize}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            fontSize: parseInt(e.target.value, 10),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1 block text-[11px] text-slate-400">Format Teks</span>
                    <div className="flex items-center gap-1">
                      {([
                        { key: 'bold', label: 'Tebal (Bold)', Icon: Bold },
                        { key: 'italic', label: 'Miring (Italic)', Icon: Italic },
                        { key: 'underline', label: 'Garis bawah (Underline)', Icon: Underline },
                        { key: 'strikethrough', label: 'Coret (Strikethrough)', Icon: Strikethrough },
                      ] as const).map(({ key, label, Icon }) => {
                        const active = Boolean(selectedText[key]);
                        return (
                          <button
                            key={key}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              onUpdateTextOverlay(selectedText.id, {
                                [key]: !active,
                              } as any)
                            }
                            aria-pressed={active}
                            title={label}
                            className={
                              active
                                ? 'inline-flex h-8 w-8 items-center justify-center rounded border border-indigo-500 bg-indigo-500/15 text-indigo-200'
                                : 'inline-flex h-8 w-8 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                            }
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-slate-400">Foreground (Warna Teks)</label>
                      <input
                        type="color"
                        value={selectedText.textColor}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, { textColor: e.target.value })
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">Warna Aksen</label>
                      <input
                        type="color"
                        value={selectedText.accentColor}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, { accentColor: e.target.value })
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Perataan</label>
                    <select
                      value={selectedText.textAlign}
                      onChange={(e) =>
                        onUpdateTextOverlay(selectedText.id, {
                          textAlign: e.target.value as 'left' | 'center' | 'right',
                        })
                      }
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="left">Kiri</option>
                      <option value="center">Tengah</option>
                      <option value="right">Kanan</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-slate-400">Warna Latar</label>
                      <input
                        type="color"
                        value={selectedText.bgColor ?? '#0F172A'}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, { bgColor: e.target.value })
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Opasitas Latar</span>
                        <span className="font-mono tabular-nums">
                          {Math.round((selectedText.bgOpacity ?? 0) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round((selectedText.bgOpacity ?? 0) * 100)}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            bgOpacity: parseFloat(e.target.value) / 100,
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  </div>

                  {/* Border objek teks */}
                  <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-medium text-slate-300">Border</span>
                      <input
                        type="checkbox"
                        checked={
                          selectedText.borderEnabled ??
                          ((selectedText.borderWidth ?? 0) > 0)
                        }
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            borderEnabled: e.target.checked,
                          })
                        }
                        className="h-4 w-4 accent-[#4F46E5]"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-slate-400">Warna Border</label>
                        <input
                          type="color"
                          value={selectedText.borderColor ?? '#818CF8'}
                          onChange={(e) =>
                            onUpdateTextOverlay(selectedText.id, {
                              borderColor: e.target.value,
                            })
                          }
                          className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-slate-400">Radius Sudut</label>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          step={1}
                          value={selectedText.borderRadius ?? 12}
                          onChange={(e) =>
                            onUpdateTextOverlay(selectedText.id, {
                              borderRadius: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                        />
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Ketebalan Border (px @1080)</span>
                        <span className="font-mono tabular-nums">
                          {(selectedText.borderWidth ?? 7.4).toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        step={0.5}
                        value={selectedText.borderWidth ?? 7.4}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            borderWidth: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Opasitas Border</span>
                        <span className="font-mono tabular-nums">
                          {Math.round((selectedText.borderOpacity ?? 0.35) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round((selectedText.borderOpacity ?? 0.35) * 100)}
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedText.id, {
                            borderOpacity: parseFloat(e.target.value) / 100,
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                  Pilih objek teks untuk mengatur gaya huruf, warna, dan latar.
                </p>
              )
            )}
          </div>
        )}

        {/* TAB: AUDIO */}
        {selectionKind === 'audio' && (
          <div className="space-y-5">
            {panelTab === 'properties' ? (
              <>
            <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-slate-200">Objek Audio Adegan</p>
              <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                <Upload className="h-3.5 w-3.5" />
                <span>Unggah Audio (.mp3/.wav/.m4a)</span>
                <input type="file" accept="audio/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { await onAddAudioObject?.(f, 'sfx'); e.target.value=''; } }} />
              </label>
              <div className="space-y-2">
                {!selectedAudioObject ? (
                  <p className="text-[11px] text-slate-500">Pilih objek suara pada treeview adegan untuk mengatur propertinya.</p>
                ) : (() => {
                  const a = selectedAudioObject;
                  return (
                  <div key={a.id} className="space-y-2 rounded border border-slate-700 bg-slate-900/60 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <input type="text" value={a.name} onChange={(e)=>onUpdateAudioObject?.(a.id,{name:e.target.value})} className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100" />
                      <button type="button" onClick={()=>onDeleteAudioObject?.(a.id)} className="rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400" aria-label="Hapus audio"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                    <audio controls src={a.src} className="h-8 w-full" />
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[10px] text-slate-400">Jenis<select value={a.kind} onChange={(e)=>onUpdateAudioObject?.(a.id,{kind:e.target.value as any})} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"><option value="narration">Narasi/VO</option><option value="sfx">SFX</option><option value="music">Musik</option><option value="ambience">Ambience</option></select></label>
                      <label className="text-[10px] text-slate-400">Volume ({Math.round((a.volume??1)*100)}%)<input type="range" min={0} max={1} step={0.05} value={a.volume??1} onChange={(e)=>onUpdateAudioObject?.(a.id,{volume:parseFloat(e.target.value)})} className="mt-1 w-full accent-indigo-400" /></label>
                      <label className="text-[10px] text-slate-400">Mulai (detik)<input type="number" min={0} step={0.1} value={a.startSec??0} onChange={(e)=>onUpdateAudioObject?.(a.id,{startSec:Math.max(0,parseFloat(e.target.value)||0)})} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100" /></label>
                      <label className="text-[10px] text-slate-400">Fade In (detik)<input type="number" min={0} step={0.1} value={a.fadeInSec??0} onChange={(e)=>onUpdateAudioObject?.(a.id,{fadeInSec:Math.max(0,parseFloat(e.target.value)||0)})} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100" /></label>
                      <label className="text-[10px] text-slate-400">Fade Out (detik)<input type="number" min={0} step={0.1} value={a.fadeOutSec??0} onChange={(e)=>onUpdateAudioObject?.(a.id,{fadeOutSec:Math.max(0,parseFloat(e.target.value)||0)})} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100" /></label>
                      <div className="flex items-end gap-3 pb-1">
                        <label className="flex items-center gap-1.5 text-[10px] text-slate-300"><input type="checkbox" checked={Boolean(a.loop)} onChange={(e)=>onUpdateAudioObject?.(a.id,{loop:e.target.checked})} className="accent-indigo-400" />Loop</label>
                        <label className="flex items-center gap-1.5 text-[10px] text-slate-300"><input type="checkbox" checked={Boolean(a.muted)} onChange={(e)=>onUpdateAudioObject?.(a.id,{muted:e.target.checked})} className="accent-indigo-400" />Mute</label>
                      </div>
                    </div>
                  </div>
                  );
                })()}
              </div>
            </div>

            <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-slate-200">Audio General (BGM Proyek)</p>
              {project.audioSettings.bgmSrc && (<audio controls src={project.audioSettings.bgmSrc} className="h-8 w-full" />)}
              <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"><Upload className="h-3.5 w-3.5" /><span>Unggah BGM</span><input type="file" accept="audio/*" className="hidden" onChange={async (e)=>{ const f=e.target.files?.[0]; if(f&&onUploadBgm){ const uploadBgm=onUploadBgm; try{ const url=await uploadBgm(f); onUpdateProject({audioSettings:{...project.audioSettings,bgmSrc:url,bgmName:f.name}});}catch{} e.target.value=''; } }} /></label>
              <div>
                <div className="mb-1 flex justify-between text-[11px]"><span className="text-slate-400">Volume BGM</span><span className="font-mono tabular-nums">{Math.round((project.audioSettings.bgmVolume??0.5)*100)}%</span></div>
                <input type="range" min={0} max={1} step={0.05} value={project.audioSettings.bgmVolume??0.5} onChange={(e)=>onUpdateProject({audioSettings:{...project.audioSettings,bgmVolume:parseFloat(e.target.value)}})} className="w-full accent-[#4F46E5]" />
              </div>
              <label className="flex items-start justify-between gap-3"><span className="text-[11px] leading-relaxed text-slate-400">Auto-ducking (kecilkan BGM saat narasi)</span><input type="checkbox" checked={project.audioSettings.bgmDucking} onChange={(e)=>onUpdateProject({audioSettings:{...project.audioSettings,bgmDucking:e.target.checked}})} className="mt-0.5 h-4 w-4 shrink-0 accent-[#4F46E5]" /></label>
            </div>
              </>
            ) : (
              <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                Audio tidak memiliki pengaturan{' '}
                {panelTab === 'animation' ? 'animasi' : 'gaya'}. Atur jenis, volume, mulai, dan
                fade pada tab Properti.
              </p>
            )}
          </div>
        )}
      </div>

    </aside>
    {narrationSplitOpen &&
      createPortal(
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setNarrationSplitOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-3 sm:p-4"
        >
          <div className="studio-scroll my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-700 bg-[#1E293B] p-4 text-slate-100 shadow-2xl sm:max-h-[calc(100dvh-2rem)]">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className="font-serif text-lg font-semibold">Pecah Narasi Manual</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {scene.title} · Blok teks narasi, lalu buat cue dari pilihan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNarrationSplitOpen(false)}
                aria-label="Tutup"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {scene.audio?.src && (
              <div className="mb-3 rounded border border-slate-700 bg-slate-900/60 p-2.5">
                <audio
                  ref={narrationAudioRef}
                  src={scene.audio.src}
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
                      if (narrationPlaying) audio.pause();
                      else void audio.play().catch(() => setNarrationPlaying(false));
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
                      Durasi {(scene.audio?.durationSec ?? 0).toFixed(1)}s
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded border border-slate-700 bg-slate-900/60">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                  Narasi lengkap adegan
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {scene.narrationText.length} karakter
                </span>
              </div>
              <div
                onMouseUp={() => {
                  const picked = window.getSelection()?.toString().trim() ?? '';
                  setNarrationSelection(picked);
                }}
                className="studio-scroll max-h-44 cursor-text select-text overflow-y-auto whitespace-pre-wrap px-2.5 py-2 text-xs leading-relaxed text-slate-300"
              >
                {scene.narrationText || 'Adegan ini belum memiliki narasi.'}
              </div>
              <div className="border-t border-slate-800 px-2.5 py-1.5">
                {narrationSelection ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-auto truncate text-[10px] text-indigo-200/90">
                      {narrationSelection.length} karakter terpilih
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const cues = scene.subtitle.cues ?? [];
                        const start =
                          cues.length > 0
                            ? Math.round((cues[cues.length - 1].end + 0.05) * 10) / 10
                            : 0;
                        const end = Math.min(scene.durationSec, start + 2);
                        const newCue = { id: `cue-${Date.now()}`, start, end, text: narrationSelection };
                        onUpdateSubtitle({
                          cues: [...cues, newCue].sort((a, b) => a.start - b.start),
                          timelineMode: 'manual',
                        });
                        setNarrationSelection('');
                      }}
                      className="rounded border border-indigo-500/60 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/25"
                    >
                      Buat Cue dari Pilihan
                    </button>
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-500">
                    Blok sebagian teks dengan kursor, lalu pilih “Buat Cue dari Pilihan”.
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
