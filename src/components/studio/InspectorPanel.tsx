import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Copy,
  PanelRightClose,
  Eye,
  EyeOff,
  Globe,
  Smartphone,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  Plus,
  RotateCcw,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Type as TypeIcon,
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
  ProviderStatus,
  SceneLayer,
  SceneTransitionMode,
  SubtitleConfig,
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

interface InspectorPanelProps {
  project: ComicProject;
  scene: ComicScene;
  providers: ProviderStatus | null;
  activeTab: 'layers' | 'scene' | 'narration' | 'subtitle' | 'audio';
  selectedLayerId: string | null;
  selectedKeyframeId: string | null;
  localTimeSec: number;
  busyMessage: string | null;
  errorMessage: string | null;
  onClearError?: () => void;
  onChangeTab: (tab: 'layers' | 'scene' | 'narration' | 'subtitle' | 'audio') => void;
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
  onRemoveSceneAudio: () => void;
  onUploadBgm: (file: File) => void;
  onUploadMasterVo: (file: File) => void;
  onCollapseSidebar?: () => void;
}

export function InspectorPanel({
  project,
  scene,
  providers,
  activeTab,
  selectedLayerId,
  selectedKeyframeId,
  localTimeSec,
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
  onRemoveSceneAudio,
  onUploadBgm,
  onUploadMasterVo,
  onCollapseSidebar,
}: InspectorPanelProps) {
  const [customAiPrompt, setCustomAiPrompt] = useState('');
  const [narrationSplitOpen, setNarrationSplitOpen] = useState(false);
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

  const selectedLayer =
    scene.layers.find((l) => l.id === selectedLayerId) ?? scene.layers[0] ?? null;

  const activeKf = selectedLayer
    ? selectedLayer.keyframes.find((k) => k.id === selectedKeyframeId) ??
      evaluateKeyframesAtTime(selectedLayer.keyframes, localTimeSec)
    : null;

  const evalKf = selectedLayer
    ? evaluateKeyframesAtTime(selectedLayer.keyframes, localTimeSec)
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

  const tabs: Array<{ id: typeof activeTab; label: string; icon: typeof Layers }> = [
    { id: 'scene', label: 'Adegan', icon: Clapperboard },
    { id: 'layers', label: 'Layer', icon: Layers },
    { id: 'narration', label: 'Narasi', icon: Mic },
    { id: 'subtitle', label: 'Subtitle', icon: TypeIcon },
    { id: 'audio', label: 'Audio', icon: Music },
  ];

  return (
    <>
    <aside className="relative flex h-full min-h-0 flex-col rounded-lg bg-[#1E293B] text-slate-200 lg:border lg:border-slate-800">
      {/* Tab Bar */}
      <div className="flex shrink-0 items-stretch border-b border-slate-800 bg-slate-950/60">
        <div className="studio-scroll flex min-w-0 flex-1 overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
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
        {activeTab === 'scene' && (
          <div className="space-y-4">
            <p className="text-[11px] text-slate-400">Atur identitas, durasi, tampilan visual, kamera, dan transisi adegan ini.</p>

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
            </div>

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
              <p className="text-[11px] leading-relaxed text-slate-500">
                {SCENE_TRANSITION_OPTIONS.find((o) => o.id === transition.mode)
                  ?.description ?? ''}{' '}
                Berlaku saat adegan ini mulai, di pratinjau maupun video hasil render.
              </p>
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

          </div>
        )}

        {/* TAB: LAYER & ANIMASI */}
        {activeTab === 'layers' && (
          <>
            <p className="text-[11px] text-slate-400">Kelola gambar/video layer dan animasi keyframe untuk adegan ini.</p>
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

            {/* Layer Stack */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold uppercase tracking-[0.08em] text-slate-400">
                  Urutan Layer ({scene.layers.length})
                </span>
                <span className="text-[11px] text-slate-500">Bawah ke Atas</span>
              </div>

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

              {scene.layers.length === 0 ? (
                <p className="rounded border border-dashed border-slate-800 p-3 text-center text-slate-500">
                  Belum ada objek gambar pada adegan ini.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {scene.layers.map((layer, idx) => {
                    const isSel = selectedLayer?.id === layer.id;
                    return (
                      <div
                        key={layer.id}
                        onClick={() => onSelectLayer(layer.id)}
                        draggable={Boolean(onReorderLayer)}
                        onDragStart={(e) => {
                          if (!onReorderLayer) return;
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/layer-index', String(idx));
                        }}
                        onDragOver={(e) => {
                          if (!onReorderLayer) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                        }}
                        onDrop={(e) => {
                          if (!onReorderLayer) return;
                          e.preventDefault();
                          const from = Number(e.dataTransfer.getData('text/layer-index'));
                          if (Number.isFinite(from) && from !== idx) onReorderLayer(from, idx);
                        }}
                        title="Seret untuk mengubah urutan layer"
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-2.5 py-2 ${
                          isSel
                            ? 'border-[#4F46E5] bg-slate-800'
                            : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {resolveLayerMediaType(layer) === 'video' ? (
                            <video
                              src={layer.imageSrc}
                              muted
                              className="h-7 w-7 shrink-0 rounded-xs object-cover bg-slate-950"
                            />
                          ) : (
                            <img
                              src={layer.imageSrc}
                              alt={layer.name}
                              referrerPolicy="no-referrer"
                              className="h-7 w-7 shrink-0 rounded-xs object-cover bg-slate-950"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-100">
                              {layer.name}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {(layer.layerRole === 'object' ||
                              (layer.layerRole === undefined && layer.fitMode === 'contain'))
                                ? 'Objek'
                                : 'Background Komik'}{' '}
                              · {layer.keyframes.length} KF
                            </p>
                          </div>
                        </div>

                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex shrink-0 items-center gap-0.5"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateLayer(layer.id, { visible: !layer.visible })
                            }
                            aria-label="Tampilkan atau sembunyikan layer"
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                          >
                            {layer.visible ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveLayer(layer.id, -1)}
                            aria-label="Turunkan urutan layer"
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === scene.layers.length - 1}
                            onClick={() => onMoveLayer(layer.id, 1)}
                            aria-label="Naikkan urutan layer"
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateLayer?.(layer.id)}
                            aria-label="Duplikat layer"
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteLayer(layer.id)}
                            aria-label="Hapus layer"
                            className="rounded p-1 text-slate-400 hover:bg-red-950 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Layer Preset & Keyframe Controls */}
            {selectedLayer && evalKf && (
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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-slate-400">Peran Layer</label>
                    <select
                      value={
                        selectedLayer.layerRole ??
                        (selectedLayer.fitMode === 'cover' ? 'background' : 'object')
                      }
                      onChange={(e) => {
                        const role = e.target.value as 'background' | 'object';
                        onUpdateLayer(selectedLayer.id, {
                          layerRole: role,
                          fitMode: role === 'background' ? 'cover' : 'contain',
                        });
                      }}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                    >
                      <option value="background">Latar Komik</option>
                      <option value="object">Objek Upload</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">Blend Mode</label>
                    <select
                      value={selectedLayer.blendMode}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, {
                          blendMode: e.target.value as SceneLayer['blendMode'],
                        })
                      }
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                    >
                      <option value="normal">Normal</option>
                      <option value="multiply">Multiply</option>
                      <option value="screen">Screen</option>
                      <option value="overlay">Overlay</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-slate-400">Efek Partikel pada Gambar</label>
                  <select
                    value={selectedLayer.particleEffect ?? 'none'}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, {
                        particleEffect: e.target.value as AtmosphereType,
                      })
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
                  <p className="mt-1 text-[10px] text-slate-500">
                    Partikel digambar di atas gambar/layer ini.
                  </p>
                </div>

                <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-2.5">
                  <label className="block text-[11px] font-medium text-slate-300">
                    Preset Kamera Ken Burns
                  </label>
                  <select
                    value={selectedLayer.motionPreset}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, {
                        motionPreset: e.target.value as SceneLayer['motionPreset'],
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
                  {selectedLayer.motionPreset !== 'none' && (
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
                </div>

                {/* Keyframe Transform Editor at localTimeSec */}
                <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-200">
                      Keyframe pada t = {localTimeSec.toFixed(1)}s
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpsertKeyframeAtTime(selectedLayer.id, {})}
                        className="inline-flex items-center gap-1 rounded bg-indigo-500/20 px-2 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/30"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Kunci</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          keyframeClipboard = selectedLayer.keyframes.map((k) => ({ ...k }));
                        }}
                        title="Salin keyframe layer ini"
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Salin KF</span>
                      </button>
                      <button
                        type="button"
                        disabled={keyframeClipboard.length === 0}
                        onClick={() => {
                          const stamp = Date.now();
                          const pasted = keyframeClipboard.map((k, i) => ({
                            ...k,
                            id: `kf-${stamp}-${i}`,
                            time: Math.min(scene.durationSec, Math.max(0, k.time)),
                          }));
                          onUpdateLayer(selectedLayer.id, { keyframes: pasted });
                        }}
                        title="Tempel keyframe ke layer ini (mengganti keyframe yang ada)"
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Tempel KF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyLayerMotionToAll?.(selectedLayer.id)}
                        title="Terapkan motion/keyframe layer ini ke layer dengan role sama di semua adegan"
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Ke Semua</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onResetKeyframes(selectedLayer.id)}
                        title="Reset keyframe layer ini kembali ke posisi awal"
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Geser objek langsung di kanvas atau ubah nilai di bawah untuk membuat animasi
                    berdasarkan waktu.
                  </p>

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
                    <div>
                      <label className="mb-1 block text-[11px]">Waktu Keyframe (detik)</label>
                      <input
                        type="number"
                        min={0}
                        max={scene.durationSec}
                        step={0.05}
                        disabled={!selectedKeyframeId}
                        value={activeKf && 'time' in activeKf ? Number(activeKf.time.toFixed(2)) : Number(localTimeSec.toFixed(2))}
                        onChange={(e) => {
                          const kf = selectedLayer.keyframes.find(
                            (k) => k.id === selectedKeyframeId
                          );
                          if (!kf || !onUpdateKeyframeTime) return;
                          const next = parseFloat(e.target.value);
                          if (!Number.isFinite(next)) return;
                          onUpdateKeyframeTime(selectedLayer.id, kf.id, next);
                        }}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs tabular-nums text-slate-100 disabled:opacity-40"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px]">Kurva Easing</label>
                      <select
                        value={(activeKf && 'easing' in activeKf ? activeKf.easing : 'easeInOut') as KeyframeEasing}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            easing: e.target.value as KeyframeEasing,
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                      >
                        <option value="easeInOut">Ease In-Out</option>
                        <option value="easeOut">Ease Out</option>
                        <option value="easeIn">Ease In</option>
                        <option value="linear">Linear</option>
                        <option value="bezier">Bezier (Custom)</option>
                      </select>
                    </div>

                    {(() => {
                      const kf = activeKf as LayerKeyframe | null;
                      if (!kf || kf.easing !== 'bezier') return null;
                      const cp = kf.bezierCp ?? [0.42, 0, 0.58, 1];
                      const setCp = (next: [number, number, number, number]) =>
                        onUpsertKeyframeAtTime(selectedLayer.id, { bezierCp: next });
                      return (
                        <div className="col-span-2 space-y-2 rounded border border-slate-800 bg-slate-950/70 p-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-300">
                              Editor Kurva Bezier
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-slate-500">
                              cubic-bezier({cp.map((v) => v.toFixed(2)).join(', ')})
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0 rounded bg-slate-900 ring-1 ring-slate-800">
                              <line x1="0" y1="100" x2="100" y2="0" stroke="#475569" strokeDasharray="3 3" strokeWidth="1" />
                              <path
                                d={`M 0 100 C ${cp[0] * 100} ${100 - cp[1] * 100}, ${cp[2] * 100} ${100 - cp[3] * 100}, 100 0`}
                                fill="none"
                                stroke="#A5B4FC"
                                strokeWidth="2.5"
                              />
                              <circle cx={cp[0] * 100} cy={100 - cp[1] * 100} r="3" fill="#6366F1" />
                              <circle cx={cp[2] * 100} cy={100 - cp[3] * 100} r="3" fill="#6366F1" />
                            </svg>
                            <div className="grid flex-1 grid-cols-2 gap-2">
                              {([0, 1, 2, 3] as const).map((i) => (
                                <label key={i} className="text-[10px] text-slate-400">
                                  {i < 2 ? `X${i + 1}` : `Y${i - 1}`}
                                  <input
                                    type="number"
                                    min={0}
                                    max={1}
                                    step={0.01}
                                    value={cp[i]}
                                    onChange={(e) => {
                                      const next = [...cp] as [number, number, number, number];
                                      next[i] = Math.max(0, Math.min(1, parseFloat(e.target.value) || 0));
                                      setCp(next);
                                    }}
                                    className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px] text-slate-100"
                                  />
                                </label>
                              ))}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {([
                              ['Linear', [0, 0, 1, 1]],
                              ['Ease', [0.25, 0.1, 0.25, 1]],
                              ['Ease In-Out', [0.42, 0, 0.58, 1]],
                              ['Snap', [0.87, 0, 0.13, 1]],
                            ] as const).map(([label, value]) => (
                              <button
                                key={label}
                                type="button"
                                onClick={() => setCp(value as [number, number, number, number])}
                                className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800"
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    <div>
                      <label className="mb-1 block text-[11px]">Animasi Keyframe</label>
                      <select
                        value={(activeKf && 'animation' in activeKf ? (activeKf as any).animation ?? 'none' : 'none')}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            animation: e.target.value as any,
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                      >
                        <option value="none">Tidak ada</option>
                        <option value="fade-in">Fade In</option>
                        <option value="fade-out">Fade Out</option>
                        <option value="zoom-in">Zoom In</option>
                        <option value="zoom-out">Zoom Out</option>
                        <option value="slide-left">Geser Kiri</option>
                        <option value="slide-right">Geser Kanan</option>
                        <option value="bounce">Bounce</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px]">SFX Keyframe (URL, opsional)</label>
                      <input
                        type="text"
                        value={(activeKf as any)?.sfxSrc ?? ''}
                        onChange={(e) =>
                          onUpsertKeyframeAtTime(selectedLayer.id, {
                            sfxSrc: e.target.value || null,
                          })
                        }
                        placeholder="https://.../sfx.mp3"
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB: NARASI & TTS */}
        {activeTab === 'narration' && (
          <div className="space-y-4">
            <p className="text-[11px] text-slate-400">Tulis naskah narasi dan hasilkan suara untuk adegan ini.</p>


            <div>
              <label className="mb-1 block text-slate-400">
                Naskah Narasi (Untuk Suara TTS &amp; Cerita)
              </label>
              <textarea
                rows={4}
                value={scene.narrationText}
                onChange={(e) => onUpdateScene({ narrationText: e.target.value })}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 leading-relaxed text-slate-100"
              />
            </div>

            {/* TTS Provider & Voice */}
            <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-slate-200">
                Generator Suara Narasi (TTS Natural)
              </p>

              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Provider TTS
                </label>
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
                  {(providers?.tts ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                      {!p.configured ? ' (Perlu Key di Secrets)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Pilih Karakter Suara
                </label>
                <select
                  value={project.ttsVoice}
                  onChange={(e) => onUpdateProject({ ttsVoice: e.target.value })}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                >
                  {(ttsProviderInfo?.voices ?? []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={Boolean(busyMessage)}
                onClick={onGenerateSceneTts}
                className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded bg-[#4F46E5] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>Generate Suara TTS Adegan Ini</span>
              </button>
              {onApplyAudioVolumeToAll && (
                <button
                  type="button"
                  onClick={onApplyAudioVolumeToAll}
                  className="flex w-full min-h-[30px] items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1 text-[10px] font-medium text-slate-300 hover:bg-slate-800"
                >
                  Terapkan Volume Audio Adegan Ini ke Semua
                </button>
              )}
            </div>

            <TtsCachePanel />

            {/* Alternative VO Upload per scene */}
            <div className="space-y-2.5 rounded border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  Suara Adegan Aktif / VO Alternatif
                </span>
                {scene.audio?.src && (
                  <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                    {scene.audio.durationSec.toFixed(2)}s
                  </span>
                )}
              </div>

              {scene.audio?.src ? (
                <div className="space-y-2">
                  <audio controls src={scene.audio.src} className="h-8 w-full" />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateScene({
                          durationSec: Math.max(
                            2,
                            Math.ceil((scene.audio.durationSec + 0.45) * 10) / 10
                          ),
                        })
                      }
                      className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                    >
                      Samakan Durasi Adegan
                    </button>
                    <button
                      type="button"
                      onClick={onRemoveSceneAudio}
                      className="text-[11px] text-red-400 hover:underline"
                    >
                      Hapus Suara
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Belum ada audio pada adegan ini.
                </p>
              )}

              <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                <Upload className="h-3.5 w-3.5" />
                <span>Unggah Voice Over Alternatif (.mp3/.wav)</span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onUploadSceneVo(f);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {/* TAB: SUBTITLE */}
        {activeTab === 'subtitle' && (
          <div className="space-y-4">
            <p className="text-[11px] text-slate-400">Atur tampilan, posisi, dan timing subtitle untuk adegan ini.</p>
            {/* Global Subtitle Sync */}
            <div className="space-y-2.5 rounded border border-slate-800 bg-slate-950/70 p-3">
              <label className="flex items-start justify-between gap-3">
                <div>
                  <span className="flex items-center gap-1.5 font-semibold text-indigo-200">
                    <Globe className="h-3.5 w-3.5" />
                    <span>Pengaturan Subtitle Global</span>
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Saat aktif, perubahan posisi, lebar, tinggi, dan gaya otomatis berlaku di semua
                    adegan.
                  </p>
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

            {/* Judul adegan — kotak terpisah dari subtitle, posisi bisa diatur sendiri */}
            <div className="space-y-3 rounded border border-indigo-900/40 bg-indigo-950/10 p-3">
              <label className="flex items-start justify-between gap-3">
                <div>
                  <span className="flex items-center gap-1.5 font-semibold text-indigo-200">
                    <TypeIcon className="h-3.5 w-3.5" />
                    <span>Judul Adegan (terpisah)</span>
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Judul punya posisi sendiri di kanvas. Menggeser atau memutar objek tidak
                    mengubah posisi judul maupun subtitle.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(scene.titleCard?.enabled)}
                  onChange={(e) => {
                    const base =
                      scene.titleCard ??
                      createDefaultTitleCard(scene.title, scene.subtitle.titleTag ?? '');
                    onUpdateScene(
                      e.target.checked
                        ? {
                            titleCard: { ...base, enabled: true },
                            subtitle: { ...scene.subtitle, showTitleTag: false },
                          }
                        : { titleCard: { ...base, enabled: false } }
                    );
                  }}
                  className="mt-1 h-4 w-4 shrink-0 accent-[#4F46E5]"
                />
              </label>
              {onApplyTitleToAll && (
                <button
                  type="button"
                  onClick={onApplyTitleToAll}
                  className="mb-2 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-300 hover:bg-slate-800"
                >
                  Terapkan Style Judul ke Semua
                </button>
              )}

              {scene.titleCard?.enabled && (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Label Kecil di Atas Judul</label>
                    <input
                      type="text"
                      value={scene.titleCard.kicker}
                      onChange={(e) =>
                        onUpdateScene({
                          titleCard: { ...scene.titleCard!, kicker: e.target.value },
                        })
                      }
                      placeholder="KRONOLOGI · 1911"
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Jenis Huruf Tag</label>
                      <select
                        value={scene.titleCard.kickerFontFamily ?? 'mono'}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              kickerFontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                            },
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
                        <span>Ukuran Font Tag</span>
                        <span className="font-mono tabular-nums">
                          {scene.titleCard.kickerFontSize ?? Math.round(scene.titleCard.fontSize * 0.3)}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={24}
                        step={1}
                        value={scene.titleCard.kickerFontSize ?? Math.round(scene.titleCard.fontSize * 0.3)}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              kickerFontSize: parseInt(e.target.value, 10),
                            },
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Teks Judul</label>
                    <textarea
                      rows={2}
                      value={scene.titleCard.text}
                      onChange={(e) =>
                        onUpdateScene({
                          titleCard: { ...scene.titleCard!, text: e.target.value },
                        })
                      }
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-slate-100"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Posisi X (%)</span>
                        <span className="font-mono tabular-nums">
                          {(scene.titleCard?.xPct ?? 50).toFixed(0)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        step={1}
                        value={scene.titleCard.xPct}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              xPct: parseFloat(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Posisi Y (%)</span>
                        <span className="font-mono tabular-nums">
                          {(scene.titleCard?.yPct ?? 19).toFixed(0)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        step={1}
                        value={scene.titleCard.yPct}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              yPct: parseFloat(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Lebar Judul (%)</span>
                        <span className="font-mono tabular-nums">
                          {(scene.titleCard?.widthPct ?? 86).toFixed(0)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={96}
                        step={1}
                        value={scene.titleCard.widthPct}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              widthPct: parseFloat(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Ukuran Judul</span>
                        <span className="font-mono tabular-nums">
                          {scene.titleCard.fontSize}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={18}
                        max={64}
                        step={1}
                        value={scene.titleCard.fontSize}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              fontSize: parseInt(e.target.value, 10),
                            },
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Jenis Huruf</label>
                      <select
                        value={scene.titleCard.fontFamily}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              fontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                            },
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                      >
                        <option value="serif">Serif klasik</option>
                        <option value="sans">Sans modern</option>
                        <option value="mono">Mono arsip</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Perataan</label>
                      <select
                        value={scene.titleCard.textAlign}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              textAlign: e.target.value as 'left' | 'center' | 'right',
                            },
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                      >
                        <option value="left">Kiri</option>
                        <option value="center">Tengah</option>
                        <option value="right">Kanan</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Warna Teks</label>
                      <input
                        type="color"
                        value={scene.titleCard.textColor}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: { ...scene.titleCard!, textColor: e.target.value },
                          })
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Warna Aksen</label>
                      <input
                        type="color"
                        value={scene.titleCard.accentColor}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: { ...scene.titleCard!, accentColor: e.target.value },
                          })
                        }
                        className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 rounded border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">Latar &amp; Border Judul</span>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={scene.titleCard.borderEnabled ?? ((scene.titleCard.borderWidth ?? 0) > 0)}
                          onChange={(e) =>
                            onUpdateScene({
                              titleCard: { ...scene.titleCard!, borderEnabled: e.target.checked },
                            })
                          }
                          className="accent-[#4F46E5]"
                        />
                        <span>Gunakan border</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              bgOpacity: 0,
                              borderWidth: 0,
                            },
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800"
                      >
                        Reset
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">Warna Latar</label>
                        <input
                          type="color"
                          value={scene.titleCard.bgColor ?? '#0F172A'}
                          onChange={(e) =>
                            onUpdateScene({
                              titleCard: { ...scene.titleCard!, bgColor: e.target.value },
                            })
                          }
                          className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">Warna Border</label>
                        <input
                          type="color"
                          value={scene.titleCard.borderColor ?? '#818CF8'}
                          onChange={(e) =>
                            onUpdateScene({
                              titleCard: { ...scene.titleCard!, borderColor: e.target.value },
                            })
                          }
                          className="h-8 w-full rounded border border-slate-700 bg-slate-900"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span>Opasitas Latar</span>
                        <span className="font-mono tabular-nums">
                          {Math.round((scene.titleCard.bgOpacity ?? 0) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round((scene.titleCard.bgOpacity ?? 0) * 100)}
                        onChange={(e) =>
                          onUpdateScene({
                            titleCard: {
                              ...scene.titleCard!,
                              bgOpacity: parseFloat(e.target.value) / 100,
                            },
                          })
                        }
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Opasitas Border</span>
                          <span className="font-mono tabular-nums">
                            {Math.round((scene.titleCard.borderOpacity ?? 0.35) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={Math.round((scene.titleCard.borderOpacity ?? 0.35) * 100)}
                          onChange={(e) =>
                            onUpdateScene({
                              titleCard: {
                                ...scene.titleCard!,
                                borderOpacity: parseFloat(e.target.value) / 100,
                              },
                            })
                          }
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Ketebalan Border</span>
                          <span className="font-mono tabular-nums">
                            {(scene.titleCard.borderWidth ?? 0).toFixed(0)}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={16}
                          step={1}
                          value={scene.titleCard.borderWidth ?? 0}
                          onChange={(e) =>
                            onUpdateScene({
                              titleCard: {
                                ...scene.titleCard!,
                                borderWidth: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span>Sudut Melengkung</span>
                          <span className="font-mono tabular-nums">
                            {(scene.titleCard.borderRadius ?? 12).toFixed(0)}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={48}
                          step={1}
                          value={scene.titleCard.borderRadius ?? 12}
                          onChange={(e) =>
                            onUpdateScene({
                              titleCard: {
                                ...scene.titleCard!,
                                borderRadius: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="w-full accent-[#4F46E5]"
                        />
                      </div>
                    </div>

                    <p className="text-[10px] leading-snug text-slate-500">
                      Opasitas latar 0% = judul tanpa kotak. Ketebalan 0px menyembunyikan border.
                      Nilai border mengikuti skala kanvas 1080px dan ikut terbawa ke preview, PNG,
                      serta video render.
                    </p>
                  </div>

                  <p className="text-[11px] text-indigo-300/90">
                    Tip: geser judul langsung di kanvas untuk memindahkannya. Subtitle tetap di
                    posisinya sendiri.
                  </p>
                </>
              )}
            </div>

            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-300/80">Teks &amp; Tag</p>
            {/* Tag judul subtitle tetap digambar di kanvas walau kartu judul adegan
                aktif, jadi kontrolnya harus selalu bisa diakses. */}
            {(
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-slate-400">Tag Judul Atas</span>
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={scene.subtitle.showTitleTag}
                    onChange={(e) => onUpdateSubtitle({ showTitleTag: e.target.checked })}
                    className="accent-[#4F46E5]"
                  />
                  <span>Tampilkan</span>
                </label>
              </div>
              <input
                type="text"
                value={scene.subtitle.titleTag}
                onChange={(e) =>
                  onUpdateScene({
                    subtitle: { ...scene.subtitle, titleTag: e.target.value },
                  })
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
              />
            </div>
            )}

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

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span>Ukuran Font Tag Judul</span>
                <span className="font-mono tabular-nums">
                  {(scene.subtitle.titleFontSize ?? Math.round(scene.subtitle.fontSize * 0.8))}px
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={36}
                step={1}
                value={scene.subtitle.titleFontSize ?? Math.round(scene.subtitle.fontSize * 0.8)}
                onChange={(e) =>
                  onUpdateSubtitle({ titleFontSize: parseInt(e.target.value, 10) })
                }
                className="w-full accent-[#4F46E5]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Jenis Huruf Tag Judul</label>
              <select
                value={scene.subtitle.titleFontFamily ?? 'mono'}
                onChange={(e) =>
                  onUpdateSubtitle({
                    titleFontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                  })
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
              >
                <option value="serif">Serif klasik</option>
                <option value="sans">Sans modern</option>
                <option value="mono">Mono arsip</option>
              </select>
            </div>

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
                        const start = Math.round(localTimeSec * 10) / 10;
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
          </div>
        )}

        {/* TAB: MUSIK & SFX */}
        {activeTab === 'audio' && (
          <div className="space-y-5">
            <p className="text-[11px] text-slate-400">Atur musik latar, voice over master, mode narasi, dan efek suara adegan.</p>
            {/* SFX Adegan (dipindah ke tab Audio) */}
            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">Efek Suara Adegan (SFX)</span>
                {scene.sfxSrc && (
                  <span className="font-mono text-[10px] text-emerald-400">Aktif</span>
                )}
              </div>
              {scene.sfxSrc && (
                <div className="space-y-2">
                  <audio controls src={scene.sfxSrc} className="h-8 w-full" />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1">
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-slate-400">Volume</span>
                        <span className="font-mono tabular-nums">{Math.round((scene.sfxVolume ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={scene.sfxVolume ?? 1}
                        onChange={(e) => onUpdateScene({ sfxVolume: parseFloat(e.target.value) })}
                        className="w-full accent-[#4F46E5]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateScene({ sfxSrc: null, sfxName: null })}
                      className="text-[11px] text-red-400 hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              )}
              <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                <Upload className="h-3.5 w-3.5" />
                <span>Unggah SFX (.mp3/.wav)</span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f && onUploadSceneSfx) {
                      try {
                        const url = await onUploadSceneSfx(f);
                        onUpdateScene({ sfxSrc: url, sfxName: f.name, sfxVolume: scene.sfxVolume ?? 1 });
                      } catch {}
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>


            <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-slate-200">
                Mode Narasi Tanpa Putus (Gapless Audio)
              </p>

              <select
                value={project.audioSettings.narrationMode}
                onChange={(e) =>
                  onUpdateProject({
                    audioSettings: {
                      ...project.audioSettings,
                      narrationMode: e.target.value as 'per-scene-gapless' | 'master-vo',
                    },
                  })
                }
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-slate-100"
              >
                <option value="per-scene-gapless">
                  Narasi Per Adegan Tersambung Kontinu
                </option>
                <option value="master-vo">
                  Trek Voice Over Master Tunggal (Satu File Penuh)
                </option>
              </select>

              <label className="flex items-start justify-between gap-3 pt-1">
                <span className="text-[11px] leading-relaxed text-slate-400">
                  Otomatis perpanjang durasi adegan agar suara narasi tidak pernah terpotong
                </span>
                <input
                  type="checkbox"
                  checked={project.audioSettings.autoFitSceneDuration}
                  onChange={(e) =>
                    onUpdateProject({
                      audioSettings: {
                        ...project.audioSettings,
                        autoFitSceneDuration: e.target.checked,
                      },
                    })
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#4F46E5]"
                />
              </label>

              {project.audioSettings.narrationMode === 'master-vo' && (
                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <p className="text-[11px] text-slate-400">
                    Unggah satu file Voice Over penuh yang mengalir melintasi semua adegan:
                  </p>
                  {project.audioSettings.masterVoSrc && (
                    <div className="space-y-1.5">
                      <p className="truncate font-mono text-[11px] text-emerald-300">
                        {project.audioSettings.masterVoName} (
                        {(project.audioSettings?.masterVoDurationSec ?? 0).toFixed(1)}s)
                      </p>
                      <audio
                        controls
                        src={project.audioSettings.masterVoSrc}
                        className="h-8 w-full"
                      />
                    </div>
                  )}
                  <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Unggah Master Voice Over</span>
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          onUploadMasterVo(f);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Background Music Upload */}
            <div className="space-y-3 rounded border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  Musik Latar (Background Music)
                </span>
                {project.audioSettings.bgmSrc && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProject({
                        audioSettings: {
                          ...project.audioSettings,
                          bgmSrc: null,
                          bgmName: null,
                        },
                      })
                    }
                    className="text-[11px] text-red-400 hover:underline"
                  >
                    Hapus BGM
                  </button>
                )}
              </div>

              {project.audioSettings.bgmSrc ? (
                <div className="space-y-2">
                  <p className="truncate font-mono text-[11px] text-indigo-300">
                    {project.audioSettings.bgmName || 'Musik latar terpasang'}
                  </p>
                  <audio
                    controls
                    src={project.audioSettings.bgmSrc}
                    className="h-8 w-full"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Belum ada musik latar. Unggah berkas MP3/WAV/OGG/M4A.
                </p>
              )}

              <label className="flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-slate-200">
                <Upload className="h-3.5 w-3.5" />
                <span>Unggah Musik Background</span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onUploadBgm(f);
                      e.target.value = '';
                    }
                  }}
                />
              </label>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Volume Musik Latar</span>
                  <span className="font-mono tabular-nums">
                    {Math.round(project.audioSettings.bgmVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={project.audioSettings.bgmVolume}
                  onChange={(e) =>
                    onUpdateProject({
                      audioSettings: {
                        ...project.audioSettings,
                        bgmVolume: parseFloat(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-[#4F46E5]"
                />
              </div>

              <div className="space-y-2 rounded border border-slate-800 bg-slate-900/50 p-2.5">
                <label className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block font-medium text-slate-200">
                      Ducking BGM Otomatis
                    </span>
                    <span className="block text-[10px] text-slate-500">
                      Musik latar turun saat narasi berbunyi, lalu naik lagi.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(project.audioSettings.bgmDucking)}
                    onChange={(e) =>
                      onUpdateProject({
                        audioSettings: {
                          ...project.audioSettings,
                          bgmDucking: e.target.checked,
                        },
                      })
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#4F46E5]"
                  />
                </label>
                {project.audioSettings.bgmDucking && (
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">Kekuatan Ducking</span>
                      <span className="font-mono tabular-nums">
                        {(project.audioSettings?.duckingRatio ?? 8).toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={20}
                      step={0.5}
                      value={project.audioSettings.duckingRatio ?? 8}
                      onChange={(e) =>
                        onUpdateProject({
                          audioSettings: {
                            ...project.audioSettings,
                            duckingRatio: parseFloat(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-[#4F46E5]"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Fade In (dtk)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={8}
                    step={0.5}
                    value={project.audioSettings.bgmFadeInSec}
                    onChange={(e) =>
                      onUpdateProject({
                        audioSettings: {
                          ...project.audioSettings,
                          bgmFadeInSec: Math.max(0, parseFloat(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono tabular-nums text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Fade Out (dtk)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={8}
                    step={0.5}
                    value={project.audioSettings.bgmFadeOutSec}
                    onChange={(e) =>
                      onUpdateProject({
                        audioSettings: {
                          ...project.audioSettings,
                          bgmFadeOutSec: Math.max(0, parseFloat(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono tabular-nums text-slate-100"
                  />
                </div>
              </div>
            </div>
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
