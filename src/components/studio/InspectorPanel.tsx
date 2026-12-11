import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  Bold,
  Camera,
  ClipboardPaste,
  Copy,
  Crosshair,
  Globe,
  Image as ImageIcon,
  Italic,
  Layers,
  Loader2,
  Mic,
  Music,
  Newspaper,
  Palette,
  PanelRightClose,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AiImageProviderId,
  AtmosphereType,
  CameraKeyframe,
  CameraRig,
  ColorGrading,
  ComicProject,
  ComicScene,
  FreeImageProviderId,
  KeyframeEasing,
  LayerKeyframe,
  LayerMotionPreset,
  NarrationStyleId,
  ObjectBorderStyle,
  ObjectShadowConfig,
  ObjectTransitionConfig,
  ObjectTransitionMode,
  ProviderStatus,
  SceneGroup,
  SceneLayer,
  SceneShapeKind,
  SceneShapeOverlay,
  SceneTransitionMode,
  SubtitleConfig,
  TitleConfig,
} from '../../shared/comicTypes';
import {
  DEFAULT_FLOATING_IMAGE_SHADOW,
  DEFAULT_OBJECT_SHADOW,
  resolveObjectShadow,
} from '../../shared/objectShadow';
import {
  OBJECT_BORDER_STYLE_OPTIONS,
  resolveObjectBorder,
} from '../../shared/objectBorder';
import {
  extractSubtitleStyleProps,
  syncSubtitleStyleAcrossScenes,
} from '../../shared/subtitleSync';
import { getNarrationStyle, NARRATION_STYLES } from '../../shared/narrationStyles';
import { resolveLayerMediaType } from '../../shared/layerMedia';
import { evaluateCameraAtTime, evaluateKeyframesAtTime } from '../../shared/motionEngine';
import {
  BOOK_PAGE_TURN_PRESET,
  MAX_OBJECT_TRANSITION_SEC,
  MAX_SCENE_TRANSITION_SEC,
  MIN_OBJECT_TRANSITION_SEC,
  MIN_SCENE_TRANSITION_SEC,
  OBJECT_TRANSITION_OPTIONS,
  SCENE_TRANSITION_OPTIONS,
  resolveObjectTransition,
  resolveSceneTransition,
} from '../../shared/sceneTransitions';
import {
  getSubtitleCueClipboard,
  setSubtitleCueClipboard,
  SUBTITLE_SAFE_ZONE_PRESETS,
} from '../../utils/subtitleWorkspaceHelpers';
import { InspectorSection, PropertySliderField } from './InspectorControls';
import { BezierCurveEditor } from './BezierCurveEditor';
import { isShotPlaceholderSrc } from '../../shared/storyBlueprint';
import type { AlignMode, AlignScope } from '../../shared/canvasSnapAndAlign';
import { FrameEffectControls } from './FrameEffectControls';
import { AtmosphereControls } from './AtmosphereControls';
import {
  ShapeCustomPropertiesEditor,
  ShapePresetCatalog,
} from './PresentationShapeControls';
import {
  createShapeOverlayFromPreset,
  getShapeCustomPropertySchema,
  isAnimatedPresentationShape,
  isPresentationShapeKind,
  PRESENTATION_SHAPE_PRESETS,
  SHAPE_PRESET_CATEGORIES,
} from '../../shared/presentationShapes';
import { DownloadedNarratorPicker } from './DownloadedNarratorPicker';
import type { TtsCacheEntryInfo } from '../../utils/studioApi';
import {
  playSingleAudioUrl,
  registerSingleAudioElement,
  useSingleAudioPreviewId,
} from '../../utils/singleAudioPreview';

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
        className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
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

/** Kontrol perataan posisi objek terhadap kanvas (atau antar anggota grup). */
function ObjectAlignGrid({
  onAlign,
  isGroup = false,
  memberCount = 1,
}: {
  onAlign?: (mode: AlignMode, scope?: AlignScope) => void;
  isGroup?: boolean;
  memberCount?: number;
}) {
  const [scope, setScope] = useState<AlignScope>(isGroup ? 'selection' : 'canvas');
  if (!onAlign) return null;
  const effectiveScope: AlignScope = isGroup && memberCount >= 2 ? scope : 'canvas';
  return (
    <div className="space-y-1.5 border-t border-[#242938] pt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-slate-400">
          {isGroup ? 'Perataan Anggota Grup' : 'Perataan terhadap Kanvas'}
        </span>
        {isGroup && memberCount >= 2 && (
          <div className="inline-flex overflow-hidden rounded border border-[#242938] bg-[#090B10]">
            <button
              type="button"
              onClick={() => setScope('selection')}
              className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                scope === 'selection' ? 'bg-[#6366F1] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Grup
            </button>
            <button
              type="button"
              onClick={() => setScope('canvas')}
              className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                scope === 'canvas' ? 'bg-[#6366F1] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Kanvas
            </button>
          </div>
        )}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {(
          [
            ['left', 'Rata Kiri', AlignStartVertical],
            ['center-x', 'Tengah H', AlignCenterVertical],
            ['right', 'Rata Kanan', AlignEndVertical],
            ['top', 'Rata Atas', AlignStartHorizontal],
            ['center-y', 'Tengah V', AlignCenterHorizontal],
            ['bottom', 'Rata Bawah', AlignEndHorizontal],
            ['center-both', 'Pusat', Crosshair],
          ] as const
        ).map(([mode, label, Icon]) => (
          <button
            key={mode}
            type="button"
            onClick={() => onAlign(mode, effectiveScope)}
            aria-label={label}
            title={label}
            className="inline-flex h-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>
      {isGroup && memberCount >= 2 && (
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            disabled={effectiveScope === 'selection' && memberCount < 3}
            onClick={() => onAlign('dist-x', effectiveScope)}
            className="inline-flex h-6 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <AlignHorizontalSpaceBetween className="h-3 w-3" />
            <span>Sebar Horizontal</span>
          </button>
          <button
            type="button"
            disabled={effectiveScope === 'selection' && memberCount < 3}
            onClick={() => onAlign('dist-y', effectiveScope)}
            className="inline-flex h-6 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <AlignVerticalSpaceBetween className="h-3 w-3" />
            <span>Sebar Vertikal</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Kontrol transisi masuk & keluar objek di awal/akhir waktu tampil (shot). */
function ObjectTransitionFields({
  transitionIn,
  transitionOut,
  onChangeIn,
  onChangeOut,
  onApplyToScene,
  onApplyToProject,
}: {
  transitionIn?: ObjectTransitionConfig;
  transitionOut?: ObjectTransitionConfig;
  onChangeIn: (next: ObjectTransitionConfig) => void;
  onChangeOut: (next: ObjectTransitionConfig) => void;
  onApplyToScene?: () => void;
  onApplyToProject?: () => void;
}) {
  const inCfg = resolveObjectTransition(transitionIn);
  const outCfg = resolveObjectTransition(transitionOut);
  return (
    <div className="space-y-2.5 border-t border-[#242938]/80 pt-2.5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] text-slate-300">Transisi Masuk (Awal Shot)</label>
          {inCfg.mode !== 'none' && (
            <span className="font-mono text-[10px] tabular-nums text-amber-300">
              {inCfg.durationSec.toFixed(1)}s
            </span>
          )}
        </div>
        <select
          value={inCfg.mode}
          onChange={(e) =>
            onChangeIn({
              mode: e.target.value as ObjectTransitionMode,
              durationSec: inCfg.durationSec,
            })
          }
          className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
        >
          {OBJECT_TRANSITION_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        {inCfg.mode !== 'none' && (
          <PropertySliderField
            label="Durasi Masuk"
            value={inCfg.durationSec}
            min={MIN_OBJECT_TRANSITION_SEC}
            max={MAX_OBJECT_TRANSITION_SEC}
            step={0.1}
            decimals={1}
            unit="s"
            defaultValue={0.4}
            onChange={(v) => onChangeIn({ mode: inCfg.mode, durationSec: v })}
          />
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] text-slate-300">Transisi Keluar (Akhir Shot)</label>
          {outCfg.mode !== 'none' && (
            <span className="font-mono text-[10px] tabular-nums text-emerald-300">
              {outCfg.durationSec.toFixed(1)}s
            </span>
          )}
        </div>
        <select
          value={outCfg.mode}
          onChange={(e) =>
            onChangeOut({
              mode: e.target.value as ObjectTransitionMode,
              durationSec: outCfg.durationSec,
            })
          }
          className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
        >
          {OBJECT_TRANSITION_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        {outCfg.mode !== 'none' && (
          <PropertySliderField
            label="Durasi Keluar"
            value={outCfg.durationSec}
            min={MIN_OBJECT_TRANSITION_SEC}
            max={MAX_OBJECT_TRANSITION_SEC}
            step={0.1}
            decimals={1}
            unit="s"
            defaultValue={0.4}
            onChange={(v) => onChangeOut({ mode: outCfg.mode, durationSec: v })}
          />
        )}
      </div>

      {(onApplyToScene || onApplyToProject) && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {onApplyToScene && (
            <button
              type="button"
              onClick={onApplyToScene}
              className="flex-1 rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
            >
              Terapkan ke Semua Shot (Adegan)
            </button>
          )}
          {onApplyToProject && (
            <button
              type="button"
              onClick={onApplyToProject}
              className="flex-1 rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] font-medium text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap"
            >
              Semua Shot (Proyek)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Kontrol bayangan (drop shadow) yang konsisten untuk Layer, Teks, dan Bentuk. */
function ObjectShadowFields({
  shadow,
  isFloatingLayer = false,
  onChange,
}: {
  shadow?: ObjectShadowConfig;
  isFloatingLayer?: boolean;
  onChange: (next: ObjectShadowConfig) => void;
}) {
  const defaultCfg = isFloatingLayer ? DEFAULT_FLOATING_IMAGE_SHADOW : DEFAULT_OBJECT_SHADOW;
  const cfg = resolveObjectShadow(shadow, { isFloatingLayer });
  const update = (patch: Partial<ObjectShadowConfig>) => {
    onChange({ ...cfg, ...patch });
  };
  return (
    <InspectorSection
      title="Bayangan (Shadow)"
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange({ ...defaultCfg })}
            title="Reset pengaturan bayangan"
            className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 transition-colors hover:border-slate-600"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
            <input
              type="checkbox"
              aria-label="Aktifkan bayangan"
              checked={cfg.enabled}
              onChange={(e) => update({ enabled: e.target.checked })}
              className="accent-[#6366F1]"
            />
            <span>Aktif</span>
          </label>
        </div>
      }
    >
      {cfg.enabled ? (
        <>
          <div className="grid grid-cols-[1fr_auto] items-center gap-2.5">
            <label className="text-[11px] text-slate-400">Warna Bayangan</label>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                {cfg.color}
              </span>
              <input
                type="color"
                aria-label="Warna bayangan"
                value={cfg.color}
                onChange={(e) => update({ color: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-[#242938] bg-[#090B10]"
              />
            </div>
          </div>
          <PropertySliderField
            label="Opasitas Bayangan"
            value={Math.round(cfg.opacity * 100)}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={Math.round(defaultCfg.opacity * 100)}
            onChange={(v) => update({ opacity: v / 100 })}
          />
          <PropertySliderField
            label="Blur Bayangan"
            value={cfg.blur}
            min={0}
            max={80}
            step={1}
            unit="px"
            defaultValue={defaultCfg.blur}
            onChange={(v) => update({ blur: v })}
          />
          <PropertySliderField
            label="Geser X Bayangan"
            value={cfg.offsetX}
            min={-60}
            max={60}
            step={1}
            unit="px"
            defaultValue={defaultCfg.offsetX}
            onChange={(v) => update({ offsetX: v })}
          />
          <PropertySliderField
            label="Geser Y Bayangan"
            value={cfg.offsetY}
            min={-60}
            max={60}
            step={1}
            unit="px"
            defaultValue={defaultCfg.offsetY}
            onChange={(v) => update({ offsetY: v })}
          />
        </>
      ) : (
        <p className="text-[10px] leading-snug text-slate-500">
          Bayangan nonaktif. Centang &ldquo;Aktif&rdquo; untuk menambahkan drop shadow pada objek ini.
        </p>
      )}
    </InspectorSection>
  );
}

/** Kontrol border, gaya garis, warna, sudut, dan padding untuk Layer Media/Objek. */
function ObjectBorderFields({
  layer,
  onChange,
}: {
  layer: SceneLayer;
  onChange: (patch: Partial<SceneLayer>) => void;
}) {
  const cfg = resolveObjectBorder(layer);
  return (
    <InspectorSection
      title="Border & Padding"
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onChange({
                borderEnabled: false,
                borderWidth: 0,
                borderStyle: 'solid',
                borderColor: '#F8FAFC',
                borderOpacity: 1,
                borderRadius: 0,
                padding: 0,
                paddingBgOpacity: 0,
              })
            }
            title="Reset border dan padding"
            className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 transition-colors hover:border-slate-600"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
            <input
              type="checkbox"
              aria-label="Aktifkan border layer"
              checked={cfg.enabled}
              onChange={(e) =>
                onChange({
                  borderEnabled: e.target.checked,
                  borderWidth: e.target.checked ? Math.max(2, cfg.widthRefPx || 4) : 0,
                })
              }
              className="accent-[#6366F1]"
            />
            <span>Border</span>
          </label>
        </div>
      }
    >
      {cfg.enabled && (
        <>
          <div className="grid grid-cols-[1fr_auto] items-center gap-2.5">
            <label className="text-[11px] text-slate-400">Warna Border</label>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">{cfg.color}</span>
              <input
                type="color"
                aria-label="Warna border layer"
                value={cfg.color}
                onChange={(e) => onChange({ borderColor: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-[#242938] bg-[#090B10]"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Gaya Border</label>
            <select
              value={cfg.style}
              onChange={(e) => onChange({ borderStyle: e.target.value as ObjectBorderStyle })}
              className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
            >
              {OBJECT_BORDER_STYLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <PropertySliderField
            label="Ketebalan Border"
            value={cfg.widthRefPx}
            min={0}
            max={32}
            step={1}
            unit="px"
            defaultValue={4}
            onChange={(v) => onChange({ borderWidth: v, borderEnabled: v > 0 })}
          />
          <PropertySliderField
            label="Opasitas Border"
            value={Math.round(cfg.opacity * 100)}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={100}
            onChange={(v) => onChange({ borderOpacity: v / 100 })}
          />
        </>
      )}
      <PropertySliderField
        label="Radius Sudut"
        value={cfg.radiusRefPx}
        min={0}
        max={120}
        step={1}
        unit="px"
        defaultValue={0}
        onChange={(v) => onChange({ borderRadius: v })}
      />
      <PropertySliderField
        label="Padding Dalam"
        value={cfg.paddingRefPx}
        min={0}
        max={120}
        step={2}
        unit="px"
        defaultValue={0}
        onChange={(v) => onChange({ padding: v })}
      />
      {(cfg.paddingRefPx > 0 || cfg.paddingBgOpacity > 0.01) && (
        <>
          <div className="grid grid-cols-[1fr_auto] items-center gap-2.5">
            <label className="text-[11px] text-slate-400">Warna Latar Padding</label>
            <input
              type="color"
              aria-label="Warna latar padding"
              value={cfg.paddingBgColor}
              onChange={(e) =>
                onChange({
                  paddingBgColor: e.target.value,
                  paddingBgOpacity: Math.max(0.25, cfg.paddingBgOpacity),
                })
              }
              className="h-7 w-10 cursor-pointer rounded border border-[#242938] bg-[#090B10]"
            />
          </div>
          <PropertySliderField
            label="Opasitas Latar Padding"
            value={Math.round(cfg.paddingBgOpacity * 100)}
            min={0}
            max={100}
            step={5}
            unit="%"
            defaultValue={0}
            onChange={(v) => onChange({ paddingBgOpacity: v / 100 })}
          />
        </>
      )}
    </InspectorSection>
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
  busyPercent?: number | null;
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
  onSelectKeyframe?: (kfId: string) => void;
  onDeleteKeyframe?: (kfId: string) => void;
  onUpdateObjectKeyframes?: (objectId: string, keyframes: LayerKeyframe[]) => void;
  cameraEditMode?: boolean;
  onToggleCameraEditMode?: () => void;
  selectedCameraKfId?: string | null;
  autoKeyframe?: boolean;
  onScrubLocal?: (timeSec: number) => void;
  onSelectCameraKeyframe?: (kfId: string | null) => void;
  onUpsertCameraKeyframe?: (
    patch?: Partial<CameraRig> & { easing?: KeyframeEasing; bezierCp?: [number, number, number, number] },
    timeOverride?: number,
    forceCreate?: boolean
  ) => void;
  onDeleteCameraKeyframe?: (kfId: string) => void;
  onClearCameraKeyframes?: () => void;
  onUpdateSubtitle: (patch: Partial<SubtitleConfig>) => void;
  onApplySubtitleGlobal: () => void;
  onSelectText: (textId: string) => void;
  onUpdateTextOverlay: (textId: string, patch: Partial<TitleConfig>) => void;
  onAddTextOverlay: () => void;
  onDeleteTextOverlay: (textId: string) => void;
  onAddShapeOverlay?: () => void;
  onAddShapePreset?: (kind: SceneShapeKind, sceneIdx?: number) => void;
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
  onApplyObjectTransitionsToAll?: (
    scope: 'scene' | 'project',
    transitionIn?: ObjectTransitionConfig,
    transitionOut?: ObjectTransitionConfig
  ) => void;
  onGenerateVisualForLayer?: (layerId: string, mode?: 'ai' | 'free-stock') => void;
  onOpenVisualSearchGen?: (opts?: {
    sceneId?: string;
    layerId?: string;
    shotId?: string;
    defaultTab?: 'search' | 'news' | 'generate' | 'evidence';
    initialQuery?: string;
    initialPrompt?: string;
    targetLabel?: string;
  }) => void;
  onSyncSceneWithTts?: (sceneId?: string) => void;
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
  onAlignObjects?: (mode: AlignMode, scope?: AlignScope) => void;
  onCollapseSidebar?: () => void;
  focusAnimationNonce?: number;
  focusPropertiesNonce?: number;
  onOpenManualAudioSplit?: (opts?: { audioUrl?: string; cacheKey?: string }) => void;
  onBatchGenerateTts?: (onlyMissing?: boolean) => void;
  onApplyCachedAudioToScene?: (sceneId: string, entry: TtsCacheEntryInfo) => Promise<void> | void;
  onApplySavedNarration?: (entry: TtsCacheEntryInfo) => Promise<void> | void;
}

type SelectionKind = 'scene' | 'layer' | 'text' | 'subtitle' | 'audio' | 'shape' | 'group';

type SubTabDef = {
  id: string;
  label: string;
  icon: typeof Layers;
};

const TABS_BY_KIND: Record<SelectionKind, SubTabDef[]> = {
  scene: [
    { id: 'scene', label: 'Adegan', icon: SlidersHorizontal },
    { id: 'camera', label: 'Kamera', icon: Camera },
    { id: 'look', label: 'Warna & Efek', icon: Palette },
  ],
  layer: [
    { id: 'basic', label: 'Dasar', icon: SlidersHorizontal },
    { id: 'animation', label: 'Animasi', icon: Play },
  ],
  text: [
    { id: 'basic', label: 'Teks & Dasar', icon: Type },
    { id: 'style', label: 'Kotak & Border', icon: Palette },
    { id: 'animation', label: 'Animasi', icon: Play },
  ],
  shape: [
    { id: 'basic', label: 'Dasar', icon: SlidersHorizontal },
    { id: 'style', label: 'Isi & Garis', icon: Palette },
    { id: 'animation', label: 'Animasi', icon: Play },
  ],
  group: [
    { id: 'members', label: 'Anggota', icon: Layers },
    { id: 'transform', label: 'Transform', icon: SlidersHorizontal },
  ],
  audio: [
    { id: 'clip', label: 'Klip Audio', icon: Volume2 },
    { id: 'bgm', label: 'BGM Proyek', icon: Music },
  ],
  subtitle: [
    { id: 'content', label: 'Teks & Cue', icon: Type },
    { id: 'position', label: 'Posisi', icon: SlidersHorizontal },
    { id: 'style', label: 'Gaya', icon: Palette },
  ],
};

export function InspectorPanel({
  project,
  scene,
  busyMessage,
  busyPercent,
  errorMessage,
  onClearError,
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
  onChangeTab,
  onUpdateScene,
  onUpdateProject,
  onUploadBackgroundImage,
  onUploadLayerImages,
  onReplaceLayerImage,
  onGenerateAiImage,
  onUpdateLayer,
  onDeleteLayer,
  onUpsertKeyframeAtTime,
  onResetKeyframes,
  onSelectKeyframe,
  onDeleteKeyframe,
  onUpdateObjectKeyframes,
  cameraEditMode = false,
  onToggleCameraEditMode,
  selectedCameraKfId = null,
  autoKeyframe = true,
  onScrubLocal,
  onSelectCameraKeyframe,
  onUpsertCameraKeyframe,
  onDeleteCameraKeyframe,
  onClearCameraKeyframes,
  onUpdateSubtitle,
  onApplySubtitleGlobal,
  onUpdateTextOverlay,
  onAddTextOverlay,
  onDeleteTextOverlay,
  onAddShapeOverlay,
  onAddShapePreset,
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
  onPreviewTransition,
  onDuplicateLayer,
  onApplyLayerMotionToAll,
  onApplyObjectTransitionsToAll,
  onGenerateVisualForLayer,
  onOpenVisualSearchGen,
  onSyncSceneWithTts,
  onGenerateSceneTts,
  onAddAudioObject,
  onUpdateAudioObject,
  onDeleteAudioObject,
  onUploadBgm,
  onAlignObjects,
  onCollapseSidebar,
  focusAnimationNonce,
  focusPropertiesNonce,
  onOpenManualAudioSplit,
  onBatchGenerateTts,
  onApplyCachedAudioToScene: _onApplyCachedAudioToScene,
  onApplySavedNarration,
}: InspectorPanelProps) {
  const [customAiPrompt, setCustomAiPrompt] = useState('');
  const [narrationSplitOpen, setNarrationSplitOpen] = useState(false);
  const narrationRef = useRef<HTMLTextAreaElement | null>(null);
  const activeAudioPreviewId = useSingleAudioPreviewId();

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

  const [myGradingPresets, setMyGradingPresets] = useState<
    Array<{ name: string; cg: ColorGrading; vignette?: number }>
  >(() => {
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
  const [copiedCameraKf, setCopiedCameraKf] = useState<Omit<CameraKeyframe, 'id' | 'time'> | null>(
    null
  );
  const [copiedObjectKf, setCopiedObjectKf] = useState<Omit<LayerKeyframe, 'id' | 'time'> | null>(
    null
  );
  const [shapeCatalogOpen, setShapeCatalogOpen] = useState(false);

  const nudgeMotionPreviewTime = () => {
    if (!onScrubLocal || isPlaying) return;
    const dur = Math.max(1, scene.durationSec || 6);
    if (effectiveTimeSec < 0.08) {
      onScrubLocal(Math.min(Math.max(0.5, dur * 0.35), 1.4));
    }
  };

  const selectedLayer =
    scene.layers.find((l) => l.id === selectedLayerId) ?? scene.layers[0] ?? null;
  const selectedText =
    (scene.textOverlays || []).find((t) => t.id === selectedTextId) ?? null;
  const selectedAudioObject =
    (scene.audioObjects || []).find((a) => a.id === selectedAudioId) ?? null;
  const selectedShape =
    (scene.shapes || []).find((s) => s.id === selectedShapeId) ?? null;
  const selectedGroup =
    (scene.groups || []).find((g) => g.id === selectedGroupId) ?? null;

  const selectionKind: SelectionKind =
    activeTab === 'group'
      ? 'group'
      : activeTab === 'shape'
        ? 'shape'
        : activeTab === 'audio'
          ? 'audio'
          : activeTab === 'subtitle'
            ? 'subtitle'
            : activeTab === 'scene' || activeTab === 'narration'
              ? 'scene'
              : activeTab === 'text' && selectedTextId
                ? 'text'
                : selectedLayerId
                  ? 'layer'
                  : selectedTextId
                    ? 'text'
                    : 'scene';

  const contextTabs = TABS_BY_KIND[selectionKind];
  const [subTab, setSubTab] = useState<string>(contextTabs[0].id);

  // Pastikan subTab selalu valid untuk objek yang sedang dipilih
  useEffect(() => {
    if (!contextTabs.some((t) => t.id === subTab)) {
      setSubTab(contextTabs[0].id);
    }
  }, [selectionKind, contextTabs, subTab]);

  // Fokus otomatis ke tab Animasi/Kamera saat user klik keyframe atau workspace Animasi
  useEffect(() => {
    if (!focusAnimationNonce || focusAnimationNonce <= 0) return;
    if (selectionKind === 'layer' || selectionKind === 'text' || selectionKind === 'shape') {
      setSubTab('animation');
    } else if (selectionKind === 'scene') {
      setSubTab('camera');
    } else if (selectionKind === 'group') {
      setSubTab('transform');
    }
  }, [focusAnimationNonce, selectionKind]);

  // Fokus ke tab utama saat berpindah ke workspace Studio/Naskah/Audio
  useEffect(() => {
    if (!focusPropertiesNonce || focusPropertiesNonce <= 0) return;
    setSubTab(contextTabs[0].id);
  }, [focusPropertiesNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Jika diminta langsung ke narasi dari Review & Ekspor, pastikan berada di tab Adegan & fokuskan textarea
  useEffect(() => {
    if (activeTab === 'narration') {
      setSubTab('scene');
      window.setTimeout(() => {
        narrationRef.current?.focus();
      }, 60);
    }
  }, [activeTab]);

  const groupPrev = useRef({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
  useEffect(() => {
    groupPrev.current = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  }, [selectedGroupId]);

  const selectionLabel =
    selectionKind === 'layer'
      ? `Layer · ${selectedLayer?.name ?? '—'}`
      : selectionKind === 'text'
        ? `Teks · ${selectedText?.name?.trim() || selectedText?.text?.trim() || 'Tanpa teks'}`
        : selectionKind === 'subtitle'
          ? `Subtitle · ${scene.title}`
          : selectionKind === 'shape'
            ? `Bentuk · ${selectedShape?.name ?? 'Bentuk'}`
            : selectionKind === 'group'
              ? `Grup · ${selectedGroup?.name ?? 'Grup'}`
              : selectionKind === 'audio'
                ? `Audio · ${selectedAudioObject?.name || scene.title}`
                : `Adegan · ${scene.title}`;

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

  const groupCandidates = selectedGroup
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
    : [];

  const evalKf = selectedLayer
    ? evaluateKeyframesAtTime(selectedLayer.keyframes, effectiveTimeSec)
    : null;

  const evalShapeKf = selectedShape
    ? evaluateKeyframesAtTime(selectedShape.keyframes || [], effectiveTimeSec)
    : null;

  const evalTextKf = selectedText
    ? evaluateKeyframesAtTime(selectedText.keyframes || [], effectiveTimeSec)
    : null;

  const renderObjectKeyframeList = (
    objectId: string,
    keyframes: LayerKeyframe[],
    evaluated: {
      xPct: number;
      yPct: number;
      scale: number;
      scaleX?: number;
      scaleY?: number;
      rotationDeg: number;
      opacity: number;
    } | null
  ) => {
    const sorted = [...keyframes].sort((a, b) => a.time - b.time);
    const activeKf =
      sorted.find((k) => k.id === selectedKeyframeId) ??
      sorted.find((k) => Math.abs(k.time - effectiveTimeSec) < 0.08) ??
      sorted[sorted.length - 1] ??
      null;

    const copyCurrentKf = () => {
      if (activeKf && Math.abs(activeKf.time - effectiveTimeSec) < 0.15) {
        setCopiedObjectKf({
          x: activeKf.x,
          y: activeKf.y,
          scale: activeKf.scale,
          scaleX: activeKf.scaleX,
          scaleY: activeKf.scaleY,
          rotation: activeKf.rotation,
          opacity: activeKf.opacity,
          easing: activeKf.easing,
          bezierCp: activeKf.bezierCp,
        });
      } else if (evaluated) {
        setCopiedObjectKf({
          x: Math.round(evaluated.xPct * 10) / 10,
          y: Math.round(evaluated.yPct * 10) / 10,
          scale: Math.round(evaluated.scale * 100) / 100,
          scaleX: Math.round((evaluated.scaleX ?? 1) * 100) / 100,
          scaleY: Math.round((evaluated.scaleY ?? 1) * 100) / 100,
          rotation: Math.round(evaluated.rotationDeg),
          opacity: Math.round(evaluated.opacity * 100) / 100,
          easing: activeKf?.easing ?? 'easeInOut',
          bezierCp: activeKf?.bezierCp,
        });
      }
    };

    const pasteKfAtPlayhead = () => {
      if (!copiedObjectKf) return;
      onUpsertKeyframeAtTime(objectId, copiedObjectKf);
    };

    const updateKfProps = (kfId: string, patch: Partial<LayerKeyframe>) => {
      if (!onUpdateObjectKeyframes) return;
      onUpdateObjectKeyframes(
        objectId,
        keyframes.map((item) => (item.id === kfId ? { ...item, ...patch } : item))
      );
    };

    return (
      <div className="space-y-2 border-t border-[#242938] pt-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10px] font-medium text-slate-400">
            Titik Keyframe ({sorted.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={copyCurrentKf}
              title="Salin nilai keyframe pada playhead/pilihan"
              className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-indigo-500/60 hover:text-indigo-200"
            >
              <Copy className="h-3 w-3" />
              <span>Salin KF</span>
            </button>
            <button
              type="button"
              disabled={!copiedObjectKf}
              onClick={pasteKfAtPlayhead}
              title="Tempel keyframe tersalin ke waktu playhead saat ini"
              className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ClipboardPaste className="h-3 w-3" />
              <span>Tempel KF</span>
            </button>
          </div>
        </div>

        {sorted.length > 0 && (
          <div className="space-y-1">
            {sorted.map((kf) => {
              const isActive = kf.id === activeKf?.id;
              return (
                <div
                  key={kf.id}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[10px] ${
                    isActive
                      ? 'border-indigo-400/60 bg-indigo-500/15 text-indigo-100'
                      : 'border-[#242938] bg-[#090B10] text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectKeyframe?.(kf.id);
                      onScrubLocal?.(kf.time);
                    }}
                    className="shrink-0 rounded bg-[#181C27] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-300 hover:bg-indigo-500/20"
                    title="Lompat ke waktu keyframe ini"
                  >
                    {kf.time.toFixed(2)}s
                  </button>
                  <span className="min-w-0 flex-1 truncate font-mono text-[9px] text-slate-400">
                    ({kf.x.toFixed(0)}%,{kf.y.toFixed(0)}%) · {kf.scale.toFixed(2)}x
                  </span>
                  <select
                    value={kf.easing}
                    aria-label="Easing keyframe"
                    onChange={(e) => {
                      const easing = e.target.value as KeyframeEasing;
                      onSelectKeyframe?.(kf.id);
                      updateKfProps(kf.id, {
                        easing,
                        ...(easing === 'bezier' && !kf.bezierCp
                          ? { bezierCp: [0.42, 0, 0.58, 1] }
                          : {}),
                      });
                    }}
                    className="rounded border border-[#242938] bg-[#181C27] px-1 py-0.5 text-[9px] text-slate-200 focus:border-indigo-400 focus:outline-none"
                  >
                    <option value="linear">Linear</option>
                    <option value="easeInOut">Ease InOut</option>
                    <option value="easeOut">Ease Out</option>
                    <option value="easeIn">Ease In</option>
                    <option value="bezier">Bezier</option>
                  </select>
                  {onDeleteKeyframe && sorted.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteKeyframe(kf.id)}
                      title="Hapus keyframe ini"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-rose-950/60 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {activeKf && activeKf.easing === 'bezier' && (
          <BezierCurveEditor
            value={activeKf.bezierCp}
            onChange={(cp) => updateKfProps(activeKf.id, { easing: 'bezier', bezierCp: cp })}
          />
        )}
      </div>
    );
  };

  const transition = resolveSceneTransition(scene.transition);

  const activeSubTab = contextTabs.some((t) => t.id === subTab) ? subTab : contextTabs[0].id;
  const activeSubTabLabel = contextTabs.find((t) => t.id === activeSubTab)?.label ?? '';

  return (
    <>
      <aside className="relative flex h-full min-h-0 flex-col bg-[#11141C] text-slate-200">
        {/* Context-Aware Professional Inspector Tabs */}
        <div className="flex shrink-0 items-stretch border-b border-[#242938] bg-[#0B0D12]">
          <div className="studio-scroll flex min-w-0 flex-1 overflow-x-auto">
            {contextTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`flex min-h-[40px] min-w-[68px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-2 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#6366F1] bg-[#11141C] text-indigo-200'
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
              title="Sembunyikan panel inspector (Ctrl+Shift+B)"
              className="hidden w-9 shrink-0 items-center justify-center border-l border-[#242938] text-slate-400 transition-colors hover:bg-[#181C27] hover:text-indigo-300 lg:inline-flex"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Active Selection Context Strip */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242938] bg-[#141824] px-3 py-1.5 text-[10px]">
          <div className="flex min-w-0 items-center gap-1.5">
            {selectionKind !== 'scene' && (
              <button
                type="button"
                onClick={() => onChangeTab('scene')}
                title="Kembali ke pengaturan adegan (durasi, narasi, kamera, warna, transisi)"
                className="shrink-0 rounded border border-[#242938] bg-[#181C27] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300"
              >
                ← Adegan
              </button>
            )}
            <span className="truncate font-medium text-slate-200">{selectionLabel}</span>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-indigo-300/80">
            {activeSubTabLabel}
          </span>
        </div>

        {/* Feedback Banners */}
        {busyMessage && (
          <div className="border-b border-indigo-700/40 bg-indigo-950/50 px-3 py-2 text-xs text-indigo-200">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-300" />
                <span className="truncate">{busyMessage}</span>
              </span>
              {typeof busyPercent === 'number' && (
                <span className="shrink-0 font-mono text-[10px] text-indigo-300 tabular-nums">
                  {Math.round(busyPercent)}%
                </span>
              )}
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-indigo-950">
              {typeof busyPercent === 'number' ? (
                <div
                  className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-150 will-change-transform"
                  style={{
                    transform: `scaleX(${Math.max(0.04, Math.min(1, busyPercent / 100))})`,
                  }}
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
            className="flex items-center justify-between gap-2 border-b border-red-700/50 bg-red-950/60 px-3 py-1.5 text-xs text-red-200"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => onClearError?.()}
              aria-label="Tutup pesan error"
              className="shrink-0 rounded px-1.5 py-0.5 hover:bg-red-900/60"
            >
              ×
            </button>
          </div>
        )}

        {/* Scrollable Inspector Body */}
        <div className="studio-scroll min-h-0 space-y-3 overflow-y-auto p-3 text-xs lg:flex-1">
          {/* ======================== ADEGAN (SCENE) ======================== */}
          {selectionKind === 'scene' && activeSubTab === 'scene' && (
            <>
              <InspectorSection title="Identitas & Durasi">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Judul Adegan</label>
                  <input
                    type="text"
                    value={scene.title}
                    onChange={(e) => onUpdateScene({ title: e.target.value })}
                    className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      Durasi Dasar (detik)
                    </label>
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
                      className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>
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
                    className="h-8 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap"
                  >
                    Terapkan ke Semua
                  </button>
                </div>
              </InspectorSection>

              <InspectorSection
                title="Transisi Masuk Adegan"
                action={
                  onPreviewTransition && (
                    <button
                      type="button"
                      disabled={transition.mode === 'none' || project.scenes[0]?.id === scene.id}
                      onClick={onPreviewTransition}
                      title={
                        project.scenes[0]?.id === scene.id
                          ? 'Transisi masuk adegan berlaku dari adegan sebelumnya'
                          : 'Pratinjau transisi masuk adegan'
                      }
                      className="inline-flex h-6 items-center gap-1 rounded border border-indigo-700/60 bg-indigo-950/40 px-2 text-[10px] font-semibold text-indigo-200 transition-colors hover:bg-indigo-900/50 disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" />
                      <span>Pratinjau</span>
                    </button>
                  )
                }
              >
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Efek Transisi</label>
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
                    className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    {SCENE_TRANSITION_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateScene({ transition: { ...BOOK_PAGE_TURN_PRESET } })}
                    className={`rounded border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      transition.mode === 'page-turn'
                        ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                        : 'border-[#242938] bg-[#090B10] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    Preset: Buka Halaman Buku
                  </button>
                </div>
                <PropertySliderField
                  label="Durasi Transisi"
                  value={Math.max(MIN_SCENE_TRANSITION_SEC, transition.durationSec)}
                  min={MIN_SCENE_TRANSITION_SEC}
                  max={MAX_SCENE_TRANSITION_SEC}
                  step={0.1}
                  decimals={1}
                  unit="s"
                  defaultValue={0.6}
                  disabled={transition.mode === 'none'}
                  onChange={(v) =>
                    onUpdateScene({
                      transition: { mode: transition.mode, durationSec: v },
                    })
                  }
                />
              </InspectorSection>

              <InspectorSection
                title="Naskah Narasi & VO"
                action={
                  <div className="flex items-center gap-1">
                    {onSyncSceneWithTts && (
                      <button
                        type="button"
                        disabled={
                          Boolean(busyMessage) ||
                          (!scene.narrationText?.trim() && !scene.audio?.src)
                        }
                        onClick={() => onSyncSceneWithTts(scene.id)}
                        title="Sinkronkan cue subtitle, patokan sub, dan shot dengan audio VO"
                        className="inline-flex h-6 items-center gap-1 rounded border border-emerald-700/60 bg-emerald-950/40 px-2 text-[10px] font-medium text-emerald-200 transition-colors hover:bg-emerald-900/50 disabled:opacity-40 whitespace-nowrap"
                      >
                        <span>Sinkron Sub & Shot</span>
                      </button>
                    )}
                    {onOpenManualAudioSplit && (
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => onOpenManualAudioSplit()}
                        title="Pecah audio master/cache menjadi potongan VO per adegan secara manual"
                        className="inline-flex h-6 items-center gap-1 rounded border border-amber-500/40 bg-amber-950/30 px-2 text-[10px] font-medium text-amber-200 transition-colors hover:bg-amber-950/50 disabled:opacity-40 whitespace-nowrap"
                      >
                        <Scissors className="h-3 w-3" />
                        <span>Split Suara</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(busyMessage) || !scene.narrationText?.trim()}
                      onClick={onGenerateSceneTts}
                      className="inline-flex h-6 items-center gap-1 rounded bg-[#6366F1] px-2 text-[10px] font-semibold text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-40 whitespace-nowrap"
                    >
                      <Mic className="h-3 w-3" />
                      <span>Buat VO TTS</span>
                    </button>
                  </div>
                }
              >
                <div className="mb-2 flex items-center gap-2">
                  <label className="text-[11px] text-slate-400 whitespace-nowrap">
                    Gaya VO:
                  </label>
                  <select
                    value={project.ttsStyle || 'serius'}
                    onChange={(e) =>
                      onUpdateProject({ ttsStyle: e.target.value as NarrationStyleId })
                    }
                    title={getNarrationStyle(project.ttsStyle).shortDesc}
                    aria-label="Gaya Narasi Voiceover"
                    className="min-w-0 flex-1 rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    {NARRATION_STYLES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label} ({st.badge})
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  ref={narrationRef}
                  rows={3}
                  value={scene.narrationText}
                  onChange={(e) => onUpdateScene({ narrationText: e.target.value })}
                  placeholder="Tulis narasi voiceover untuk adegan ini..."
                  className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                />
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {scene.audio?.src && (
                      <button
                        type="button"
                        onClick={() =>
                          playSingleAudioUrl(`inspector-scene-vo:${scene.id}`, scene.audio.src!)
                        }
                        title={
                          activeAudioPreviewId === `inspector-scene-vo:${scene.id}`
                            ? 'Hentikan preview suara adegan'
                            : 'Putar preview suara adegan ini'
                        }
                        className={`inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium whitespace-nowrap ${
                          activeAudioPreviewId === `inspector-scene-vo:${scene.id}`
                            ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                            : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-indigo-500/60'
                        }`}
                      >
                        {activeAudioPreviewId === `inspector-scene-vo:${scene.id}` ? (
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
                    <span className="truncate font-mono tabular-nums">
                      {scene.audio?.src
                        ? `Audio VO aktif · ${scene.audio.durationSec.toFixed(1)}s`
                        : 'Belum ada audio VO'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums shrink-0">
                    {scene.narrationText.length} karakter
                  </span>
                </div>

                {onBatchGenerateTts && (
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => onBatchGenerateTts(false)}
                      title="Buat narasi seluruh adegan bernarasi dalam 1-batch request TTS"
                      className="inline-flex h-7 items-center justify-center gap-1 rounded border border-indigo-500/40 bg-indigo-950/35 px-2 text-[10px] font-medium text-indigo-100 hover:bg-indigo-900/50 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Mic className="h-3 w-3 text-indigo-300" />
                      <span>1-Batch Full</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => onBatchGenerateTts(true)}
                      title="Hanya unduh suara TTS untuk adegan yang masih kosong dalam 1 batch"
                      className="inline-flex h-7 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-indigo-500/60 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Mic className="h-3 w-3 text-slate-400" />
                      <span>Unduh Kosong Saja</span>
                    </button>
                  </div>
                )}

                <div className="mt-2">
                  <DownloadedNarratorPicker
                    compact
                    currentProvider={project.ttsProvider}
                    currentVoice={project.ttsVoice}
                    onSelectVoice={(provider, voice) =>
                      onUpdateProject({ ttsProvider: provider, ttsVoice: voice })
                    }
                    onApplySavedNarration={onApplySavedNarration}
                    onOpenManualSplit={
                      onOpenManualAudioSplit
                        ? (entry) =>
                            onOpenManualAudioSplit({
                              audioUrl: entry.audioUrl,
                              cacheKey: entry.key,
                            })
                        : undefined
                    }
                  />
                </div>
              </InspectorSection>

              <InspectorSection title="Latar & Generator AI">
                <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-slate-200 whitespace-nowrap">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>Unggah Latar (Gambar / Video)</span>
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

                <div className="space-y-2 border-t border-[#242938] pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-300">
                      Generator Gambar AI &amp; Cari Foto
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {project.aspectRatio}
                    </span>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">
                      Provider AI Pembuat Gambar
                    </label>
                    <select
                      value={project.aiImageProvider}
                      onChange={(e) =>
                        onUpdateProject({
                          aiImageProvider: e.target.value as AiImageProviderId,
                        })
                      }
                      aria-label="Provider Gambar AI"
                      className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                    >
                      {(providers?.aiImage ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                          {!p.configured && p.envVar ? ` (Perlu ${p.envVar})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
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
                      aria-label="Provider Foto Gratis"
                      className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                    >
                      {(providers?.freeImage ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                          {!p.configured && p.envVar ? ` (Perlu ${p.envVar})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={customAiPrompt}
                    onChange={(e) => setCustomAiPrompt(e.target.value)}
                    placeholder="Opsional: detail visual (kosong = ikuti narasi)"
                    className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => onGenerateAiImage(customAiPrompt)}
                      className="flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded bg-[#4F46E5] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>Generate AI</span>
                    </button>
                    {onOpenVisualSearchGen && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenVisualSearchGen({
                              sceneId: scene.id,
                              defaultTab: 'search',
                              initialQuery: customAiPrompt.trim() || scene.title,
                              initialPrompt: customAiPrompt.trim() || scene.narrationText,
                              targetLabel: 'Latar / Layer Baru Adegan',
                            })
                          }
                          className="flex min-h-[34px] items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
                        >
                          <Search className="h-3.5 w-3.5 text-indigo-300" />
                          <span>Cari Gambar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenVisualSearchGen({
                              sceneId: scene.id,
                              defaultTab: 'news',
                              initialQuery: customAiPrompt.trim() || scene.title,
                              initialPrompt: customAiPrompt.trim() || scene.narrationText,
                              targetLabel: 'Latar / Layer Baru Adegan',
                            })
                          }
                          className="flex min-h-[34px] items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-white whitespace-nowrap"
                        >
                          <Newspaper className="h-3.5 w-3.5 text-indigo-300" />
                          <span>Berita</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenVisualSearchGen({
                              sceneId: scene.id,
                              defaultTab: 'evidence',
                              initialQuery: customAiPrompt.trim() || scene.title,
                              initialPrompt: customAiPrompt.trim() || scene.narrationText,
                              targetLabel: 'Riset Bukti Adegan',
                            })
                          }
                          className="flex min-h-[34px] items-center justify-center gap-1.5 rounded border border-indigo-500/40 bg-indigo-950/35 px-2.5 py-1.5 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-900/45 whitespace-nowrap"
                        >
                          <span>Riset Bukti</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex gap-2 border-t border-[#242938] pt-2.5">
                  <button
                    type="button"
                    onClick={() => onApplySceneVisualToAll?.()}
                    className="flex-1 rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[11px] font-medium text-indigo-300 transition-colors hover:border-[#6366F1]/60"
                  >
                    Salin Visual ke Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplySceneVisualToFollowing?.()}
                    className="flex-1 rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-600"
                  >
                    ke Adegan Berikut
                  </button>
                </div>
              </InspectorSection>
            </>
          )}

          {selectionKind === 'scene' && activeSubTab === 'camera' && (
            <>
              <InspectorSection
                title="Framing Kamera Virtual"
                description={
                  (scene.cameraKeyframes?.length ?? 0) > 0
                    ? `Mode keyframe aktif · posisi pada ${effectiveTimeSec.toFixed(1)}s`
                    : 'Atur framing statis atau tambahkan keyframe di bawah untuk menganimasikan kamera.'
                }
                action={
                  <div className="flex items-center gap-1">
                    {onToggleCameraEditMode && (
                      <button
                        type="button"
                        onClick={onToggleCameraEditMode}
                        aria-pressed={cameraEditMode}
                        title="Aktifkan kontrol Kamera langsung di kanvas Monitor (Seret = Pan, Scroll = Zoom)"
                        className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-semibold transition-colors ${
                          cameraEditMode
                            ? 'border-sky-400/70 bg-sky-500/20 text-sky-100'
                            : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-sky-500/50 hover:text-sky-200'
                        }`}
                      >
                        <Camera className="h-3 w-3" />
                        <span>{cameraEditMode ? 'Kanvas ON' : 'Atur di Kanvas'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateScene({
                          camera: { panX: 0, panY: 0, zoom: 1, tilt: 0 },
                          cameraKeyframes: [],
                          cameraSweepX: 0,
                          cameraSweepY: 0,
                        })
                      }
                      className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                }
              >
                {(() => {
                  const hasKfs = (scene.cameraKeyframes?.length ?? 0) > 0;
                  const baseCamera: CameraRig = {
                    panX: scene.camera?.panX ?? 0,
                    panY: scene.camera?.panY ?? 0,
                    zoom: scene.camera?.zoom ?? 1,
                    tilt: scene.camera?.tilt ?? 0,
                  };
                  const cam: CameraRig = hasKfs
                    ? evaluateCameraAtTime(scene, effectiveTimeSec, scene.durationSec)
                    : baseCamera;
                  const updateCam = (patch: Partial<CameraRig>) => {
                    if (hasKfs && onUpsertCameraKeyframe) {
                      onUpsertCameraKeyframe(patch, effectiveTimeSec, false);
                    } else {
                      onUpdateScene({ camera: { ...baseCamera, ...patch } });
                    }
                  };
                  return (
                    <>
                      <PropertySliderField
                        label="Pan X"
                        value={cam.panX}
                        min={-100}
                        max={100}
                        step={1}
                        unit="%"
                        defaultValue={0}
                        onChange={(v) => updateCam({ panX: v })}
                      />
                      <PropertySliderField
                        label="Pan Y"
                        value={cam.panY}
                        min={-100}
                        max={100}
                        step={1}
                        unit="%"
                        defaultValue={0}
                        onChange={(v) => updateCam({ panY: v })}
                      />
                      <PropertySliderField
                        label="Zoom"
                        value={cam.zoom}
                        min={0.5}
                        max={2}
                        step={0.05}
                        decimals={2}
                        unit="x"
                        defaultValue={1}
                        onChange={(v) => updateCam({ zoom: v })}
                      />
                      <PropertySliderField
                        label="Tilt"
                        value={cam.tilt}
                        min={-20}
                        max={20}
                        step={0.5}
                        decimals={1}
                        unit="°"
                        defaultValue={0}
                        onChange={(v) => updateCam({ tilt: v })}
                      />
                    </>
                  );
                })()}
              </InspectorSection>

              <InspectorSection
                title="Animasi Keyframe Kamera"
                description={
                  (scene.cameraKeyframes?.length ?? 0) > 0
                    ? `${scene.cameraKeyframes!.length} titik keyframe · Auto-KF ${autoKeyframe ? 'ON' : 'OFF'}`
                    : 'Buat animasi Pan, Zoom, dan Tilt sepanjang durasi adegan.'
                }
                action={
                  onUpsertCameraKeyframe && (
                    <button
                      type="button"
                      onClick={() => onUpsertCameraKeyframe({}, effectiveTimeSec, true)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-sky-500/50 bg-sky-500/15 px-2 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Plus className="h-3 w-3" />
                      <span>KF {effectiveTimeSec.toFixed(1)}s</span>
                    </button>
                  )
                }
              >
                {(() => {
                  const camKfs = [...(scene.cameraKeyframes ?? [])].sort((a, b) => a.time - b.time);
                  const endT = Math.max(1, Math.round((scene.durationSec || 6) * 100) / 100);
                  const applyCamPreset = (
                    start: Omit<CameraKeyframe, 'id' | 'time'>,
                    end: Omit<CameraKeyframe, 'id' | 'time'>
                  ) => {
                    const kf1: CameraKeyframe = {
                      id: `cam-kf-${Date.now()}-a`,
                      time: 0,
                      ...start,
                    };
                    const kf2: CameraKeyframe = {
                      id: `cam-kf-${Date.now()}-b`,
                      time: endT,
                      ...end,
                    };
                    onUpdateScene({ cameraKeyframes: [kf1, kf2] });
                    onSelectCameraKeyframe?.(kf2.id);
                  };

                  return (
                    <div className="space-y-2.5">
                      <div>
                        <p className="mb-1.5 text-[10px] font-medium text-slate-400">
                          Preset Cepat Keyframe Kamera
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              applyCamPreset(
                                { panX: 0, panY: 0, zoom: 1, tilt: 0, easing: 'easeInOut' },
                                { panX: 0, panY: 0, zoom: 1.25, tilt: 0, easing: 'easeInOut' }
                              )
                            }
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[10px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
                          >
                            Zoom In Halus
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyCamPreset(
                                { panX: 0, panY: 0, zoom: 1.25, tilt: 0, easing: 'easeInOut' },
                                { panX: 0, panY: 0, zoom: 1, tilt: 0, easing: 'easeInOut' }
                              )
                            }
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[10px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
                          >
                            Zoom Out
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyCamPreset(
                                { panX: -12, panY: 0, zoom: 1.15, tilt: 0, easing: 'easeInOut' },
                                { panX: 12, panY: 0, zoom: 1.15, tilt: 0, easing: 'easeInOut' }
                              )
                            }
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[10px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
                          >
                            Pan Kiri → Kanan
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyCamPreset(
                                { panX: 0, panY: 4, zoom: 1.08, tilt: -2.5, easing: 'easeInOut' },
                                { panX: 0, panY: -4, zoom: 1.22, tilt: 2.5, easing: 'easeInOut' }
                              )
                            }
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[10px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
                          >
                            Tilt Dramatis
                          </button>
                        </div>
                      </div>

                      {camKfs.length > 0 && (
                        <div className="space-y-1.5 border-t border-[#242938] pt-2">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-slate-400">
                              Titik Keyframe ({camKfs.length})
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const activeCamKf =
                                    camKfs.find((k) => k.id === selectedCameraKfId) ??
                                    camKfs.find((k) => Math.abs(k.time - effectiveTimeSec) < 0.08);
                                  const camNow = evaluateCameraAtTime(scene, effectiveTimeSec);
                                  setCopiedCameraKf({
                                    panX: activeCamKf?.panX ?? Math.round(camNow.panX * 10) / 10,
                                    panY: activeCamKf?.panY ?? Math.round(camNow.panY * 10) / 10,
                                    zoom: activeCamKf?.zoom ?? Math.round(camNow.zoom * 100) / 100,
                                    tilt: activeCamKf?.tilt ?? Math.round(camNow.tilt * 10) / 10,
                                    easing: activeCamKf?.easing ?? 'easeInOut',
                                    bezierCp: activeCamKf?.bezierCp,
                                  });
                                }}
                                title="Salin nilai kamera dari keyframe terpilih / playhead"
                                className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-200"
                              >
                                <Copy className="h-3 w-3" />
                                <span>Salin KF</span>
                              </button>
                              <button
                                type="button"
                                disabled={!copiedCameraKf || !onUpsertCameraKeyframe}
                                onClick={() => {
                                  if (!copiedCameraKf || !onUpsertCameraKeyframe) return;
                                  const atPlayhead = camKfs.some(
                                    (k) => Math.abs(k.time - effectiveTimeSec) < 0.08
                                  );
                                  onUpsertCameraKeyframe(
                                    copiedCameraKf,
                                    effectiveTimeSec,
                                    !atPlayhead
                                  );
                                }}
                                title="Tempel nilai kamera tersalin ke waktu playhead saat ini"
                                className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <ClipboardPaste className="h-3 w-3" />
                                <span>Tempel KF</span>
                              </button>
                            </div>
                          </div>

                          {camKfs.map((kf) => {
                            const active = kf.id === selectedCameraKfId;
                            return (
                              <div
                                key={kf.id}
                                className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[10px] ${
                                  active
                                    ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                                    : 'border-[#242938] bg-[#090B10] text-slate-300'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectCameraKeyframe?.(kf.id);
                                    onScrubLocal?.(kf.time);
                                  }}
                                  className="shrink-0 rounded bg-[#181C27] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 hover:bg-sky-500/20"
                                  title="Lompat ke waktu keyframe ini"
                                >
                                  {kf.time.toFixed(2)}s
                                </button>
                                <span className="min-w-0 flex-1 truncate font-mono text-[9px] text-slate-400">
                                  Z {kf.zoom.toFixed(2)}x · P {kf.panX.toFixed(0)}%,{kf.panY.toFixed(0)}% · {kf.tilt.toFixed(1)}°
                                </span>
                                <select
                                  value={kf.easing}
                                  aria-label="Easing keyframe kamera"
                                  onChange={(e) => {
                                    const easing = e.target.value as KeyframeEasing;
                                    onSelectCameraKeyframe?.(kf.id);
                                    onUpdateScene({
                                      cameraKeyframes: camKfs.map((item) =>
                                        item.id === kf.id
                                          ? {
                                              ...item,
                                              easing,
                                              ...(easing === 'bezier' && !item.bezierCp
                                                ? { bezierCp: [0.42, 0, 0.58, 1] }
                                                : {}),
                                            }
                                          : item
                                      ),
                                    });
                                  }}
                                  className="rounded border border-[#242938] bg-[#181C27] px-1 py-0.5 text-[9px] text-slate-200 focus:border-sky-400 focus:outline-none"
                                >
                                  <option value="linear">Linear</option>
                                  <option value="easeInOut">Ease InOut</option>
                                  <option value="easeOut">Ease Out</option>
                                  <option value="easeIn">Ease In</option>
                                  <option value="bezier">Bezier</option>
                                </select>
                                {onDeleteCameraKeyframe && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteCameraKeyframe(kf.id)}
                                    title="Hapus keyframe kamera ini"
                                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-rose-950/60 hover:text-rose-300"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })}

                          {(() => {
                            const activeCamKf =
                              camKfs.find((k) => k.id === selectedCameraKfId) ??
                              camKfs.find((k) => k.easing === 'bezier') ??
                              null;
                            if (!activeCamKf || activeCamKf.easing !== 'bezier') return null;
                            return (
                              <BezierCurveEditor
                                value={activeCamKf.bezierCp}
                                onChange={(cp) =>
                                  onUpdateScene({
                                    cameraKeyframes: camKfs.map((item) =>
                                      item.id === activeCamKf.id
                                        ? { ...item, easing: 'bezier', bezierCp: cp }
                                        : item
                                    ),
                                  })
                                }
                              />
                            );
                          })()}

                          {onClearCameraKeyframes && (
                            <button
                              type="button"
                              onClick={onClearCameraKeyframes}
                              className="w-full rounded border border-red-900/60 bg-red-950/30 px-2 py-1 text-[10px] font-medium text-red-300 hover:border-red-500/60 hover:text-red-200"
                            >
                              Hapus Semua Keyframe Kamera
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </InspectorSection>

              <InspectorSection title="Gerak Kamera Otomatis (Ken Burns)">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Preset Gerakan</label>
                  <select
                    value={scene.cameraMotionPreset ?? 'none'}
                    onChange={(e) => {
                      const nextPreset = e.target.value as LayerMotionPreset;
                      onUpdateScene({
                        cameraMotionPreset: nextPreset,
                      });
                      if (nextPreset !== 'none') nudgeMotionPreviewTime();
                    }}
                    className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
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
                </div>

                {(scene.cameraMotionPreset ?? 'none') !== 'none' && (
                  <PropertySliderField
                    label="Intensitas Gerakan"
                    value={Math.round((scene.cameraMotionIntensity ?? 1) * 100)}
                    min={20}
                    max={200}
                    step={5}
                    unit="%"
                    defaultValue={100}
                    onChange={(v) => {
                      onUpdateScene({ cameraMotionIntensity: v / 100 });
                      nudgeMotionPreviewTime();
                    }}
                  />
                )}

                <PropertySliderField
                  label="Sapuan Kamera X"
                  value={scene.cameraSweepX}
                  min={-1}
                  max={1}
                  step={0.05}
                  decimals={2}
                  defaultValue={0}
                  onChange={(v) => onUpdateScene({ cameraSweepX: v })}
                />
                <PropertySliderField
                  label="Sapuan Kamera Y"
                  value={scene.cameraSweepY}
                  min={-1}
                  max={1}
                  step={0.05}
                  decimals={2}
                  defaultValue={0}
                  onChange={(v) => onUpdateScene({ cameraSweepY: v })}
                />
              </InspectorSection>
            </>
          )}

          {selectionKind === 'scene' && activeSubTab === 'look' && (
            <>
              <InspectorSection
                title="Color Grading & Vignette"
                action={
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateScene({
                        colorGrading: {
                          brightness: 1,
                          contrast: 1,
                          saturation: 1,
                          temperature: 0,
                          tint: 0,
                        },
                        vignetteIntensity: 0,
                      })
                    }
                    className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                }
              >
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
                        (typeof vig !== 'number' ||
                          Math.abs((scene.vignetteIntensity ?? 0) - vig) < 1e-9);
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
                              ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                              : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-slate-600'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Preset Saya */}
                <div className="space-y-1.5 border-t border-[#242938] pt-2">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Simpan sebagai preset..."
                      className="flex-1 rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[10px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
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
                      className="rounded border border-[#242938] bg-[#181C27] px-2.5 py-1 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                    >
                      Simpan
                    </button>
                  </div>
                  {myGradingPresets.length > 0 && (
                    <div className="flex flex-wrap gap-1">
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
                          className="rounded border border-[#242938] bg-[#181C27] px-2 py-0.5 text-[10px] text-slate-200 hover:border-slate-600"
                          title="Klik untuk terapkan, klik kanan untuk hapus"
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {(() => {
                  const cg = scene.colorGrading ?? {
                    brightness: 1,
                    contrast: 1,
                    saturation: 1,
                    temperature: 0,
                    tint: 0,
                  };
                  return (
                    <div className="space-y-3 border-t border-[#242938] pt-2.5">
                      <PropertySliderField
                        label="Kecerahan"
                        value={cg.brightness}
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        decimals={2}
                        defaultValue={1}
                        onChange={(v) => onUpdateScene({ colorGrading: { ...cg, brightness: v } })}
                      />
                      <PropertySliderField
                        label="Kontras"
                        value={cg.contrast}
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        decimals={2}
                        defaultValue={1}
                        onChange={(v) => onUpdateScene({ colorGrading: { ...cg, contrast: v } })}
                      />
                      <PropertySliderField
                        label="Saturasi"
                        value={cg.saturation}
                        min={0}
                        max={2}
                        step={0.05}
                        decimals={2}
                        defaultValue={1}
                        onChange={(v) => onUpdateScene({ colorGrading: { ...cg, saturation: v } })}
                      />
                      <PropertySliderField
                        label="Temperatur"
                        value={cg.temperature}
                        min={-1}
                        max={1}
                        step={0.05}
                        decimals={2}
                        defaultValue={0}
                        onChange={(v) => onUpdateScene({ colorGrading: { ...cg, temperature: v } })}
                      />
                      <PropertySliderField
                        label="Tint"
                        value={cg.tint}
                        min={-1}
                        max={1}
                        step={0.05}
                        decimals={2}
                        defaultValue={0}
                        onChange={(v) => onUpdateScene({ colorGrading: { ...cg, tint: v } })}
                      />
                      <PropertySliderField
                        label="Vignette"
                        value={Math.round((scene.vignetteIntensity ?? 0) * 100)}
                        min={0}
                        max={100}
                        step={5}
                        unit="%"
                        defaultValue={0}
                        onChange={(v) => onUpdateScene({ vignetteIntensity: v / 100 })}
                      />
                    </div>
                  );
                })()}
              </InspectorSection>

              <InspectorSection
                title="Atmosfer Partikel"
                description="Pilih gaya partikel berlapis & atur intensitas kepadatan serta cahayanya."
              >
                <AtmosphereControls
                  atmosphere={scene.atmosphere}
                  atmosphereIntensity={scene.atmosphereIntensity}
                  onChangeAtmosphere={(next) => onUpdateScene({ atmosphere: next })}
                  onChangeIntensity={(next) => onUpdateScene({ atmosphereIntensity: next })}
                />
              </InspectorSection>
            </>
          )}

          {/* ======================== LAYER (GAMBAR / VIDEO) ======================== */}
          {selectionKind === 'layer' && (
            <>
              {!selectedLayer ? (
                <InspectorSection title="Belum Ada Layer">
                  <p className="text-[11px] text-slate-400">
                    Unggah gambar atau video untuk mulai menyusun komposisi layer adegan ini.
                  </p>
                  <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Unggah Gambar / Video</span>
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
                </InspectorSection>
              ) : (
                <>
                  {activeSubTab === 'basic' && (
                    <>
                      <InspectorSection
                        title="Identitas & Media"
                        action={
                          <div className="flex items-center gap-1">
                            {onDuplicateLayer && (
                              <button
                                type="button"
                                onClick={() => onDuplicateLayer(selectedLayer.id)}
                                title="Duplikat layer ini"
                                className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                              >
                                <Copy className="h-3 w-3" />
                                <span>Duplikat</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteLayer(selectedLayer.id)}
                              title="Hapus layer ini"
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-rose-600/60 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        }
                      >
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Nama Layer
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={selectedLayer.name}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, { name: e.target.value })
                              }
                              className="min-w-0 flex-1 rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                            <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 whitespace-nowrap shrink-0">
                              <Upload className="h-3 w-3" />
                              <span>Ganti Media</span>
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
                          {onOpenVisualSearchGen && (
                            <div className="mt-1.5 flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenVisualSearchGen({
                                    sceneId: scene.id,
                                    layerId: selectedLayer.id,
                                    defaultTab: 'search',
                                    initialQuery:
                                      selectedLayer.searchKeywords ||
                                      selectedLayer.visualDescription ||
                                      selectedLayer.name,
                                    initialPrompt:
                                      selectedLayer.visualDescription || scene.narrationText,
                                    targetLabel: `Layer: ${selectedLayer.name}`,
                                  })
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] font-medium text-slate-200 hover:border-[#6366F1]/60"
                              >
                                <Search className="h-3 w-3 text-indigo-300" />
                                <span>Cari Gambar Gratis</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenVisualSearchGen({
                                    sceneId: scene.id,
                                    layerId: selectedLayer.id,
                                    defaultTab: 'generate',
                                    initialPrompt:
                                      selectedLayer.visualDescription || scene.narrationText,
                                    targetLabel: `Layer: ${selectedLayer.name}`,
                                  })
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-[#6366F1]/40 bg-[#6366F1]/15 px-2 py-1 text-[10px] font-medium text-indigo-200 hover:bg-[#6366F1]/25"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>Generate AI Layer</span>
                              </button>
                            </div>
                          )}
                        </div>
                        <GroupAssignment
                          groups={scene.groups || []}
                          value={selectedLayer.groupId}
                          onChange={(groupId) =>
                            onAssignObjectToGroup?.('layer', selectedLayer.id, groupId)
                          }
                        />
                        {(() => {
                          const matchedShot = (scene.shots || []).find(
                            (sh) =>
                              sh.placeholderLayerId === selectedLayer.id ||
                              selectedLayer.name.startsWith(`Shot ${sh.label}`)
                          );
                          const isPh = isShotPlaceholderSrc(selectedLayer.imageSrc);
                          return (
                            <>
                              {matchedShot && (matchedShot.visualDescription?.trim() || matchedShot.narration?.trim()) && (
                                <div className="space-y-1.5 rounded border border-[#242938] bg-[#090B10] p-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-300">
                                      Arahan Ilustrasi Shot {matchedShot.label}
                                    </span>
                                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                      {matchedShot.startSec.toFixed(1)}–{matchedShot.endSec.toFixed(1)}d
                                    </span>
                                  </div>
                                  {matchedShot.visualDescription?.trim() && (
                                    <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-200">
                                      {matchedShot.visualDescription.trim()}
                                    </p>
                                  )}
                                  {matchedShot.narration?.trim() && (
                                    <p className="text-[10px] italic text-slate-400">
                                      Narasi: &ldquo;{matchedShot.narration.trim()}&rdquo;
                                    </p>
                                  )}
                                </div>
                              )}
                              {onGenerateVisualForLayer && isPh && (
                                <div className="space-y-2 rounded border border-amber-500/30 bg-amber-950/20 p-2.5">
                                  <p className="text-[10px] leading-relaxed text-amber-200">
                                    Layer ini masih berupa placeholder shot otomatis. Isi visualnya langsung dengan 1 klik atau gunakan Ganti Media:
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    <button
                                      type="button"
                                      disabled={Boolean(busyMessage)}
                                      onClick={() => onGenerateVisualForLayer(selectedLayer.id, 'ai')}
                                      className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-[#4F46E5] px-2 py-1.5 text-[10px] font-semibold text-white hover:bg-[#4338CA] disabled:opacity-40 whitespace-nowrap"
                                    >
                                      <Sparkles className="h-3 w-3" />
                                      <span>Buat Gambar AI Shot Ini</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={Boolean(busyMessage)}
                                      onClick={() => onGenerateVisualForLayer(selectedLayer.id, 'free-stock')}
                                      className="inline-flex flex-1 items-center justify-center rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[10px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40 whitespace-nowrap"
                                    >
                                      Cari Foto Gratis
                                    </button>
                                  </div>
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </InspectorSection>

                      {evalKf && (
                        <InspectorSection
                          title="Transform"
                          description="Semua perubahan langsung tersinkron ke keyframe playhead jika Auto-KF aktif."
                          action={
                            <button
                              type="button"
                              onClick={() =>
                                onUpsertKeyframeAtTime(selectedLayer.id, {
                                  x: 50,
                                  y: 50,
                                  scale: 1,
                                  scaleX: 1,
                                  scaleY: 1,
                                  rotation: 0,
                                  opacity: 1,
                                })
                              }
                              className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Reset</span>
                            </button>
                          }
                        >
                          <PropertySliderField
                            label="Posisi X"
                            value={evalKf.xPct}
                            min={-20}
                            max={120}
                            step={0.5}
                            decimals={1}
                            unit="%"
                            defaultValue={50}
                            onChange={(v) => onUpsertKeyframeAtTime(selectedLayer.id, { x: v })}
                          />
                          <PropertySliderField
                            label="Posisi Y"
                            value={evalKf.yPct}
                            min={-20}
                            max={120}
                            step={0.5}
                            decimals={1}
                            unit="%"
                            defaultValue={50}
                            onChange={(v) => onUpsertKeyframeAtTime(selectedLayer.id, { y: v })}
                          />
                          <PropertySliderField
                            label="Skala"
                            value={evalKf.scale}
                            min={0}
                            max={10}
                            step={0.02}
                            decimals={2}
                            unit="x"
                            defaultValue={1}
                            onChange={(v) =>
                              onUpsertKeyframeAtTime(selectedLayer.id, { scale: v })
                            }
                          />
                          <PropertySliderField
                            label="Rotasi"
                            value={evalKf.rotationDeg}
                            min={-180}
                            max={180}
                            step={1}
                            unit="°"
                            defaultValue={0}
                            onChange={(v) =>
                              onUpsertKeyframeAtTime(selectedLayer.id, { rotation: v })
                            }
                          />
                          <PropertySliderField
                            label="Opasitas"
                            value={Math.round(evalKf.opacity * 100)}
                            min={0}
                            max={100}
                            step={1}
                            unit="%"
                            defaultValue={100}
                            onChange={(v) =>
                              onUpsertKeyframeAtTime(selectedLayer.id, { opacity: v / 100 })
                            }
                          />

                          <ObjectAlignGrid onAlign={onAlignObjects} />
                        </InspectorSection>
                      )}

                      <InspectorSection title="Komposisi & Waktu Tampil">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Cara Muat
                            </label>
                            <select
                              value={selectedLayer.fitMode}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  fitMode: e.target.value as 'cover' | 'contain',
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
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
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            >
                              <option value="normal">Normal</option>
                              <option value="multiply">Multiply</option>
                              <option value="screen">Screen</option>
                              <option value="overlay">Overlay</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Tampil dari (s)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              value={selectedLayer.visibleFromSec ?? 0}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  visibleFromSec: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Sembunyi setelah (s)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              placeholder="Akhir adegan"
                              value={selectedLayer.visibleToSec ?? ''}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  visibleToSec:
                                    e.target.value === ''
                                      ? null
                                      : Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                        </div>

                        <ObjectTransitionFields
                          transitionIn={selectedLayer.transitionIn}
                          transitionOut={selectedLayer.transitionOut}
                          onChangeIn={(next) =>
                            onUpdateLayer(selectedLayer.id, { transitionIn: next })
                          }
                          onChangeOut={(next) =>
                            onUpdateLayer(selectedLayer.id, { transitionOut: next })
                          }
                          onApplyToScene={
                            onApplyObjectTransitionsToAll
                              ? () =>
                                  onApplyObjectTransitionsToAll(
                                    'scene',
                                    selectedLayer.transitionIn,
                                    selectedLayer.transitionOut
                                  )
                              : undefined
                          }
                          onApplyToProject={
                            onApplyObjectTransitionsToAll
                              ? () =>
                                  onApplyObjectTransitionsToAll(
                                    'project',
                                    selectedLayer.transitionIn,
                                    selectedLayer.transitionOut
                                  )
                              : undefined
                          }
                        />
                      </InspectorSection>

                      <ObjectBorderFields
                        layer={selectedLayer}
                        onChange={(patch) => onUpdateLayer(selectedLayer.id, patch)}
                      />

                      <FrameEffectControls
                        value={selectedLayer.frameEffect}
                        onChange={(frameEffect) =>
                          onUpdateLayer(selectedLayer.id, { frameEffect })
                        }
                      />

                      <ObjectShadowFields
                        shadow={selectedLayer.shadow}
                        isFloatingLayer={
                          selectedLayer.layerRole === 'object' ||
                          (selectedLayer.layerRole === undefined &&
                            selectedLayer.fitMode === 'contain')
                        }
                        onChange={(nextShadow) =>
                          onUpdateLayer(selectedLayer.id, { shadow: nextShadow })
                        }
                      />
                    </>
                  )}

                  {activeSubTab === 'animation' && evalKf && (
                    <>
                      <InspectorSection title="Preset Gerak Otomatis">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Jenis Gerakan
                          </label>
                          <select
                            value={selectedLayer.motionPreset ?? 'none'}
                            onChange={(e) => {
                              const nextPreset = e.target.value as LayerMotionPreset;
                              onUpdateLayer(selectedLayer.id, {
                                motionPreset: nextPreset,
                              });
                              if (nextPreset !== 'none') nudgeMotionPreviewTime();
                            }}
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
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
                        </div>

                        {(selectedLayer.motionPreset ?? 'none') !== 'none' && (
                          <PropertySliderField
                            label="Intensitas Gerakan"
                            value={Math.round((selectedLayer.motionIntensity ?? 1) * 100)}
                            min={20}
                            max={200}
                            step={5}
                            unit="%"
                            defaultValue={100}
                            onChange={(v) => {
                              onUpdateLayer(selectedLayer.id, { motionIntensity: v / 100 });
                              nudgeMotionPreviewTime();
                            }}
                          />
                        )}

                        {onApplyLayerMotionToAll && (
                          <button
                            type="button"
                            onClick={() => onApplyLayerMotionToAll(selectedLayer.id)}
                            className="w-full rounded border border-[#242938] bg-[#181C27] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600"
                          >
                            Terapkan Gerak ke Semua Layer
                          </button>
                        )}
                      </InspectorSection>

                      <InspectorSection title="Transisi Awal & Akhir Shot">
                        <ObjectTransitionFields
                          transitionIn={selectedLayer.transitionIn}
                          transitionOut={selectedLayer.transitionOut}
                          onChangeIn={(next) =>
                            onUpdateLayer(selectedLayer.id, { transitionIn: next })
                          }
                          onChangeOut={(next) =>
                            onUpdateLayer(selectedLayer.id, { transitionOut: next })
                          }
                          onApplyToScene={
                            onApplyObjectTransitionsToAll
                              ? () =>
                                  onApplyObjectTransitionsToAll(
                                    'scene',
                                    selectedLayer.transitionIn,
                                    selectedLayer.transitionOut
                                  )
                              : undefined
                          }
                          onApplyToProject={
                            onApplyObjectTransitionsToAll
                              ? () =>
                                  onApplyObjectTransitionsToAll(
                                    'project',
                                    selectedLayer.transitionIn,
                                    selectedLayer.transitionOut
                                  )
                              : undefined
                          }
                        />
                      </InspectorSection>

                      <InspectorSection
                        title="Keyframe Transform di Playhead"
                        description={`${selectedLayer.keyframes.length} keyframe tersimpan · Waktu ${effectiveTimeSec.toFixed(1)}s`}
                        action={
                          <button
                            type="button"
                            onClick={() => onResetKeyframes(selectedLayer.id)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset KF</span>
                          </button>
                        }
                      >
                        <PropertySliderField
                          label="Posisi X"
                          value={evalKf.xPct}
                          min={-20}
                          max={120}
                          step={0.5}
                          decimals={1}
                          unit="%"
                          defaultValue={50}
                          onChange={(v) => onUpsertKeyframeAtTime(selectedLayer.id, { x: v })}
                        />
                        <PropertySliderField
                          label="Posisi Y"
                          value={evalKf.yPct}
                          min={-20}
                          max={120}
                          step={0.5}
                          decimals={1}
                          unit="%"
                          defaultValue={50}
                          onChange={(v) => onUpsertKeyframeAtTime(selectedLayer.id, { y: v })}
                        />
                        <PropertySliderField
                          label="Skala"
                          value={evalKf.scale}
                          min={0}
                          max={10}
                          step={0.02}
                          decimals={2}
                          unit="x"
                          defaultValue={1}
                          onChange={(v) => onUpsertKeyframeAtTime(selectedLayer.id, { scale: v })}
                        />
                        <PropertySliderField
                          label="Rotasi"
                          value={evalKf.rotationDeg}
                          min={-180}
                          max={180}
                          step={1}
                          unit="°"
                          defaultValue={0}
                          onChange={(v) =>
                            onUpsertKeyframeAtTime(selectedLayer.id, { rotation: v })
                          }
                        />
                        <PropertySliderField
                          label="Opasitas"
                          value={Math.round(evalKf.opacity * 100)}
                          min={0}
                          max={100}
                          step={5}
                          unit="%"
                          defaultValue={100}
                          onChange={(v) =>
                            onUpsertKeyframeAtTime(selectedLayer.id, { opacity: v / 100 })
                          }
                        />
                        <p className="text-[10px] leading-snug text-slate-500">
                          {resolveLayerMediaType(selectedLayer) === 'video'
                            ? 'Layer video memutar klip secara otomatis sesuai durasi adegan.'
                            : 'Kelola titik waktu dan easing keyframe langsung di sini atau Timeline bawah.'}
                        </p>
                        {renderObjectKeyframeList(selectedLayer.id, selectedLayer.keyframes || [], evalKf)}
                      </InspectorSection>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {/* ======================== TEKS OVERLAY ======================== */}
          {selectionKind === 'text' && (
            <>
              {!selectedText ? (
                <InspectorSection title="Belum Ada Objek Teks">
                  <p className="text-[11px] text-slate-400">
                    Pilih objek teks pada kanvas atau list adegan, atau buat objek teks baru.
                  </p>
                  <button
                    type="button"
                    onClick={onAddTextOverlay}
                    className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Objek Teks</span>
                  </button>
                </InspectorSection>
              ) : (
                <>
                  {activeSubTab === 'basic' && (
                    <>
                      <InspectorSection
                        title="Konten & Identitas"
                        action={
                          <button
                            type="button"
                            onClick={() => onDeleteTextOverlay(selectedText.id)}
                            title="Hapus objek teks ini"
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-rose-600/60 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        }
                      >
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Nama Objek
                          </label>
                          <input
                            type="text"
                            value={selectedText.name ?? ''}
                            onChange={(e) =>
                              onUpdateTextOverlay(selectedText.id, { name: e.target.value })
                            }
                            placeholder="Teks"
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Tag / Label Atas (Kicker)
                          </label>
                          <input
                            type="text"
                            value={selectedText.kicker ?? ''}
                            onChange={(e) =>
                              onUpdateTextOverlay(selectedText.id, { kicker: e.target.value })
                            }
                            placeholder="Opsional, mis. BAB 1 · FAKTA UTAMA"
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                          />
                        </div>
                        {(selectedText.kicker ?? '').trim().length > 0 && (
                          <div className="space-y-2 rounded border border-[#242938] bg-[#090B10]/70 p-2">
                            <div>
                              <label className="mb-1 block text-[10px] text-slate-400">
                                Jenis Huruf Tag
                              </label>
                              <select
                                value={selectedText.kickerFontFamily ?? 'mono'}
                                onChange={(e) =>
                                  onUpdateTextOverlay(selectedText.id, {
                                    kickerFontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                                  })
                                }
                                className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                              >
                                <option value="mono">Mono arsip</option>
                                <option value="sans">Sans modern</option>
                                <option value="serif">Serif klasik</option>
                              </select>
                            </div>
                            <PropertySliderField
                              label="Ukuran Font Tag"
                              value={selectedText.kickerFontSize ?? 14}
                              min={8}
                              max={42}
                              step={1}
                              unit="px"
                              defaultValue={14}
                              onChange={(v) =>
                                onUpdateTextOverlay(selectedText.id, {
                                  kickerFontSize: Math.round(v),
                                })
                              }
                            />
                          </div>
                        )}
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">Isi Teks</label>
                          <textarea
                            rows={3}
                            value={selectedText.text}
                            onChange={(e) =>
                              onUpdateTextOverlay(selectedText.id, { text: e.target.value })
                            }
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                          />
                        </div>
                        <GroupAssignment
                          groups={scene.groups || []}
                          value={selectedText.groupId}
                          onChange={(groupId) =>
                            onAssignObjectToGroup?.('text', selectedText.id, groupId)
                          }
                        />
                      </InspectorSection>

                      <InspectorSection title="Tipografi">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Jenis Huruf
                            </label>
                            <select
                              value={selectedText.fontFamily}
                              onChange={(e) =>
                                onUpdateTextOverlay(selectedText.id, {
                                  fontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            >
                              <option value="serif">Serif klasik</option>
                              <option value="sans">Sans modern</option>
                              <option value="mono">Mono arsip</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Perataan
                            </label>
                            <select
                              value={selectedText.textAlign}
                              onChange={(e) =>
                                onUpdateTextOverlay(selectedText.id, {
                                  textAlign: e.target.value as 'left' | 'center' | 'right',
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            >
                              <option value="left">Kiri</option>
                              <option value="center">Tengah</option>
                              <option value="right">Kanan</option>
                            </select>
                          </div>
                        </div>

                        <PropertySliderField
                          label="Ukuran Font"
                          value={selectedText.fontSize}
                          min={12}
                          max={72}
                          step={1}
                          unit="px"
                          defaultValue={24}
                          onChange={(v) =>
                            onUpdateTextOverlay(selectedText.id, { fontSize: Math.round(v) })
                          }
                        />

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400">Format</span>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { key: 'bold', label: 'Tebal (Bold)', Icon: Bold },
                                { key: 'italic', label: 'Miring (Italic)', Icon: Italic },
                                { key: 'underline', label: 'Garis bawah', Icon: Underline },
                                { key: 'strikethrough', label: 'Coret', Icon: Strikethrough },
                              ] as const
                            ).map(({ key, label, Icon }) => {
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
                                      ? 'inline-flex h-7 w-7 items-center justify-center rounded border border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                                      : 'inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600'
                                  }
                                >
                                  <Icon className="h-3.5 w-3.5" />
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Warna Teks
                            </label>
                            <input
                              type="color"
                              value={selectedText.textColor}
                              onChange={(e) =>
                                onUpdateTextOverlay(selectedText.id, { textColor: e.target.value })
                              }
                              className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Warna Tag &amp; Garis Aksen
                            </label>
                            <input
                              type="color"
                              value={selectedText.accentColor}
                              onChange={(e) =>
                                onUpdateTextOverlay(selectedText.id, {
                                  accentColor: e.target.value,
                                })
                              }
                              className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                            />
                          </div>
                        </div>
                      </InspectorSection>

                      <InspectorSection title="Transform">
                        {(() => {
                          const hasKfs =
                            selectedText.keyframes && selectedText.keyframes.length > 0;
                          const curX = hasKfs
                            ? (evalTextKf?.xPct ?? selectedText.xPct)
                            : selectedText.xPct;
                          const curY = hasKfs
                            ? (evalTextKf?.yPct ?? selectedText.yPct)
                            : selectedText.yPct;
                          const curScale = evalTextKf?.scale ?? 1;
                          const curRot = evalTextKf?.rotationDeg ?? 0;
                          const curOpacity = evalTextKf?.opacity ?? 1;
                          return (
                            <>
                              <PropertySliderField
                                label="Posisi X"
                                value={curX}
                                min={-20}
                                max={120}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={50}
                                onChange={(v) => {
                                  if (hasKfs) onUpsertKeyframeAtTime(selectedText.id, { x: v });
                                  else onUpdateTextOverlay(selectedText.id, { xPct: v });
                                }}
                              />
                              <PropertySliderField
                                label="Posisi Y"
                                value={curY}
                                min={-20}
                                max={120}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={50}
                                onChange={(v) => {
                                  if (hasKfs) onUpsertKeyframeAtTime(selectedText.id, { y: v });
                                  else onUpdateTextOverlay(selectedText.id, { yPct: v });
                                }}
                              />
                              <PropertySliderField
                                label="Lebar Kotak"
                                value={selectedText.widthPct}
                                min={20}
                                max={96}
                                step={1}
                                unit="%"
                                defaultValue={80}
                                onChange={(v) =>
                                  onUpdateTextOverlay(selectedText.id, { widthPct: v })
                                }
                              />
                              <PropertySliderField
                                label="Skala"
                                value={curScale}
                                min={0}
                                max={10}
                                step={0.02}
                                decimals={2}
                                unit="x"
                                defaultValue={1}
                                onChange={(v) =>
                                  onUpsertKeyframeAtTime(selectedText.id, { scale: v })
                                }
                              />
                              <PropertySliderField
                                label="Rotasi"
                                value={curRot}
                                min={-180}
                                max={180}
                                step={1}
                                unit="°"
                                defaultValue={0}
                                onChange={(v) =>
                                  onUpsertKeyframeAtTime(selectedText.id, { rotation: v })
                                }
                              />
                              <PropertySliderField
                                label="Opasitas"
                                value={Math.round(curOpacity * 100)}
                                min={0}
                                max={100}
                                step={1}
                                unit="%"
                                defaultValue={100}
                                onChange={(v) =>
                                  onUpsertKeyframeAtTime(selectedText.id, { opacity: v / 100 })
                                }
                              />
                              <ObjectAlignGrid onAlign={onAlignObjects} />
                            </>
                          );
                        })()}
                      </InspectorSection>
                    </>
                  )}

                  {activeSubTab === 'style' && (
                    <>
                      <InspectorSection title="Latar Belakang Kotak">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Warna Latar
                          </label>
                          <input
                            type="color"
                            value={selectedText.bgColor ?? '#0F172A'}
                            onChange={(e) =>
                              onUpdateTextOverlay(selectedText.id, { bgColor: e.target.value })
                            }
                            className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                          />
                        </div>
                        <PropertySliderField
                          label="Opasitas Latar"
                          value={Math.round((selectedText.bgOpacity ?? 0) * 100)}
                          min={0}
                          max={100}
                          step={1}
                          unit="%"
                          defaultValue={0}
                          onChange={(v) =>
                            onUpdateTextOverlay(selectedText.id, { bgOpacity: v / 100 })
                          }
                        />
                      </InspectorSection>

                      <InspectorSection
                        title="Border & Sudut"
                        action={
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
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
                              className="accent-[#6366F1]"
                            />
                            <span>Aktif</span>
                          </label>
                        }
                      >
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Gaya Border
                          </label>
                          <select
                            value={selectedText.borderStyle ?? 'solid'}
                            onChange={(e) =>
                              onUpdateTextOverlay(selectedText.id, {
                                borderStyle: e.target.value as ObjectBorderStyle,
                              })
                            }
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                          >
                            {OBJECT_BORDER_STYLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Warna Border
                          </label>
                          <input
                            type="color"
                            value={selectedText.borderColor ?? '#818CF8'}
                            onChange={(e) =>
                              onUpdateTextOverlay(selectedText.id, { borderColor: e.target.value })
                            }
                            className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                          />
                        </div>
                        <PropertySliderField
                          label="Ketebalan Border (px @1080)"
                          value={selectedText.borderWidth ?? 7.4}
                          min={0}
                          max={24}
                          step={0.5}
                          decimals={1}
                          unit="px"
                          defaultValue={0}
                          onChange={(v) =>
                            onUpdateTextOverlay(selectedText.id, { borderWidth: v })
                          }
                        />
                        <PropertySliderField
                          label="Opasitas Border"
                          value={Math.round((selectedText.borderOpacity ?? 0.35) * 100)}
                          min={0}
                          max={100}
                          step={1}
                          unit="%"
                          defaultValue={35}
                          onChange={(v) =>
                            onUpdateTextOverlay(selectedText.id, { borderOpacity: v / 100 })
                          }
                        />
                        <PropertySliderField
                          label="Radius Sudut"
                          value={selectedText.borderRadius ?? 12}
                          min={0}
                          max={60}
                          step={1}
                          unit="px"
                          defaultValue={12}
                          onChange={(v) =>
                            onUpdateTextOverlay(selectedText.id, { borderRadius: v })
                          }
                        />
                        <PropertySliderField
                          label="Padding Dalam"
                          value={selectedText.padding ?? 16}
                          min={0}
                          max={80}
                          step={2}
                          unit="px"
                          defaultValue={16}
                          onChange={(v) =>
                            onUpdateTextOverlay(selectedText.id, { padding: v })
                          }
                        />
                      </InspectorSection>

                      <FrameEffectControls
                        value={selectedText.frameEffect}
                        onChange={(frameEffect) =>
                          onUpdateTextOverlay(selectedText.id, { frameEffect })
                        }
                      />

                      <ObjectShadowFields
                        shadow={selectedText.shadow}
                        onChange={(nextShadow) =>
                          onUpdateTextOverlay(selectedText.id, { shadow: nextShadow })
                        }
                      />
                    </>
                  )}

                  {activeSubTab === 'animation' && (
                    <>
                      <InspectorSection title="Waktu Tampil">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Tampil dari (s)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              value={selectedText.visibleFromSec ?? 0}
                              onChange={(e) =>
                                onUpdateTextOverlay(selectedText.id, {
                                  visibleFromSec: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Sembunyi setelah (s)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              placeholder="Akhir adegan"
                              value={selectedText.visibleToSec ?? ''}
                              onChange={(e) =>
                                onUpdateTextOverlay(selectedText.id, {
                                  visibleToSec:
                                    e.target.value === ''
                                      ? null
                                      : Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                        </div>
                        <ObjectTransitionFields
                          transitionIn={selectedText.transitionIn}
                          transitionOut={selectedText.transitionOut}
                          onChangeIn={(next) =>
                            onUpdateTextOverlay(selectedText.id, { transitionIn: next })
                          }
                          onChangeOut={(next) =>
                            onUpdateTextOverlay(selectedText.id, { transitionOut: next })
                          }
                        />
                      </InspectorSection>

                      <InspectorSection
                        title="Keyframe Transform di Playhead"
                        description={`${(selectedText.keyframes || []).length} keyframe tersimpan · Waktu ${effectiveTimeSec.toFixed(1)}s`}
                        action={
                          <button
                            type="button"
                            onClick={() => onResetKeyframes(selectedText.id)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset KF</span>
                          </button>
                        }
                      >
                        {(() => {
                          const kf = evaluateKeyframesAtTime(
                            selectedText.keyframes || [],
                            effectiveTimeSec
                          );
                          const patchKf = (patch: Partial<LayerKeyframe>) =>
                            onUpsertKeyframeAtTime(selectedText.id, patch);
                          return (
                            <>
                              <PropertySliderField
                                label="Posisi X"
                                value={kf.xPct}
                                min={-20}
                                max={120}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={50}
                                onChange={(v) => patchKf({ x: v })}
                              />
                              <PropertySliderField
                                label="Posisi Y"
                                value={kf.yPct}
                                min={-20}
                                max={120}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={50}
                                onChange={(v) => patchKf({ y: v })}
                              />
                              <PropertySliderField
                                label="Skala"
                                value={kf.scale}
                                min={0}
                                max={10}
                                step={0.02}
                                decimals={2}
                                unit="x"
                                defaultValue={1}
                                onChange={(v) => patchKf({ scale: v })}
                              />
                              <PropertySliderField
                                label="Rotasi"
                                value={kf.rotationDeg}
                                min={-180}
                                max={180}
                                step={1}
                                unit="°"
                                defaultValue={0}
                                onChange={(v) => patchKf({ rotation: v })}
                              />
                              <PropertySliderField
                                label="Opasitas"
                                value={Math.round(kf.opacity * 100)}
                                min={0}
                                max={100}
                                step={5}
                                unit="%"
                                defaultValue={100}
                                onChange={(v) => patchKf({ opacity: v / 100 })}
                              />
                              {renderObjectKeyframeList(selectedText.id, selectedText.keyframes || [], kf)}
                            </>
                          );
                        })()}
                      </InspectorSection>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {/* ======================== BENTUK VEKTOR (SHAPE) ======================== */}
          {selectionKind === 'shape' && (
            <>
              {!selectedShape ? (
                <>
                  <InspectorSection title="Belum Ada Objek Bentuk / Presentasi">
                    <p className="text-[11px] text-slate-400">
                      Pilih objek di kanvas atau list adegan, atau klik preset di bawah untuk menambahkan ke adegan.
                    </p>
                    <button
                      type="button"
                      onClick={() => onAddShapeOverlay?.()}
                      className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah Bentuk Standar</span>
                    </button>
                  </InspectorSection>
                  <ShapePresetCatalog
                    onSelectPreset={(kind) => {
                      if (onAddShapePreset) onAddShapePreset(kind);
                      else onAddShapeOverlay?.();
                    }}
                  />
                </>
              ) : (
                <>
                  {activeSubTab === 'basic' && (
                    <>
                      <InspectorSection
                        title="Identitas & Preset Aset"
                        action={
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setShapeCatalogOpen((v) => !v)}
                              className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium transition-colors ${
                                shapeCatalogOpen
                                  ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                                  : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-indigo-500/60'
                              }`}
                            >
                              <Plus className="h-3 w-3" />
                              <span>{shapeCatalogOpen ? 'Tutup Katalog' : 'Preset Baru'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteShape?.(selectedShape.id)}
                              title="Hapus bentuk ini"
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-rose-600/60 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        }
                      >
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">Nama</label>
                            <input
                              type="text"
                              value={selectedShape.name ?? 'Bentuk'}
                              onChange={(e) =>
                                onUpdateShape?.(selectedShape.id, { name: e.target.value })
                              }
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Jenis Bentuk / Aset
                            </label>
                            <select
                              value={selectedShape.shape}
                              onChange={(e) => {
                                const nextKind = e.target.value as SceneShapeKind;
                                const template = createShapeOverlayFromPreset(nextKind, {
                                  xPct: selectedShape.xPct,
                                  yPct: selectedShape.yPct,
                                  rotationDeg: selectedShape.rotationDeg,
                                  visibleFromSec: selectedShape.visibleFromSec,
                                  visibleToSec: selectedShape.visibleToSec,
                                  groupId: selectedShape.groupId,
                                  frameEffect: selectedShape.frameEffect,
                                });
                                onUpdateShape?.(selectedShape.id, {
                                  shape: template.shape,
                                  name: template.name,
                                  widthPct: template.widthPct,
                                  heightPct: template.heightPct,
                                  fillColor: template.fillColor,
                                  fillOpacity: template.fillOpacity,
                                  strokeColor: template.strokeColor,
                                  strokeWidth: template.strokeWidth,
                                  borderRadius: template.borderRadius,
                                  customProps: template.customProps,
                                });
                                if (
                                  isAnimatedPresentationShape(template) &&
                                  onScrubLocal &&
                                  !isPlaying
                                ) {
                                  const from = template.visibleFromSec ?? 0;
                                  if (effectiveTimeSec - from < 0.12) {
                                    onScrubLocal(Math.min(scene.durationSec || 6, from + 1.4));
                                  }
                                }
                              }}
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            >
                              {SHAPE_PRESET_CATEGORIES.map((cat) => (
                                <optgroup key={cat.id} label={cat.label}>
                                  {PRESENTATION_SHAPE_PRESETS.filter(
                                    (p) => p.category === cat.id
                                  ).map((p) => (
                                    <option key={p.kind} value={p.kind}>
                                      {p.label}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </div>
                        </div>
                        <GroupAssignment
                          groups={scene.groups || []}
                          value={selectedShape.groupId}
                          onChange={(groupId) =>
                            onAssignObjectToGroup?.('shape', selectedShape.id, groupId)
                          }
                        />
                      </InspectorSection>

                      {shapeCatalogOpen && (
                        <ShapePresetCatalog
                          compact
                          title="Tambah Preset Presentasi ke Adegan"
                          activeKind={selectedShape.shape}
                          onSelectPreset={(kind) => {
                            if (onAddShapePreset) {
                              onAddShapePreset(kind);
                              setShapeCatalogOpen(false);
                            }
                          }}
                        />
                      )}

                      {getShapeCustomPropertySchema(selectedShape.shape).length > 0 && (
                        <ShapeCustomPropertiesEditor
                          shape={selectedShape}
                          onChangeCustomProps={(nextCustomProps) => {
                            onUpdateShape?.(selectedShape.id, { customProps: nextCustomProps });
                            if (
                              isAnimatedPresentationShape(selectedShape) &&
                              onScrubLocal &&
                              !isPlaying
                            ) {
                              const from = selectedShape.visibleFromSec ?? 0;
                              if (effectiveTimeSec - from < 0.08) {
                                onScrubLocal(Math.min(scene.durationSec || 6, from + 1.4));
                              }
                            }
                          }}
                        />
                      )}

                      <InspectorSection title="Transform & Ukuran">
                        {(() => {
                          const hasKfs =
                            selectedShape.keyframes && selectedShape.keyframes.length > 0;
                          const curX = hasKfs
                            ? (evalShapeKf?.xPct ?? selectedShape.xPct)
                            : selectedShape.xPct;
                          const curY = hasKfs
                            ? (evalShapeKf?.yPct ?? selectedShape.yPct)
                            : selectedShape.yPct;
                          const curScale = hasKfs
                            ? (evalShapeKf?.scale ?? 1)
                            : (selectedShape.scale ?? 1);
                          const curRot = hasKfs
                            ? (evalShapeKf?.rotationDeg ?? 0)
                            : (selectedShape.rotationDeg ?? 0);
                          return (
                            <>
                              <PropertySliderField
                                label="Posisi X"
                                value={curX}
                                min={-20}
                                max={120}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={50}
                                onChange={(v) => {
                                  if (hasKfs) onUpsertKeyframeAtTime(selectedShape.id, { x: v });
                                  else onUpdateShape?.(selectedShape.id, { xPct: v });
                                }}
                              />
                              <PropertySliderField
                                label="Posisi Y"
                                value={curY}
                                min={-20}
                                max={120}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={50}
                                onChange={(v) => {
                                  if (hasKfs) onUpsertKeyframeAtTime(selectedShape.id, { y: v });
                                  else onUpdateShape?.(selectedShape.id, { yPct: v });
                                }}
                              />
                              <PropertySliderField
                                label="Lebar"
                                value={selectedShape.widthPct}
                                min={1}
                                max={100}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={32}
                                onChange={(v) =>
                                  onUpdateShape?.(selectedShape.id, { widthPct: v })
                                }
                              />
                              <PropertySliderField
                                label="Tinggi"
                                value={selectedShape.heightPct}
                                min={1}
                                max={100}
                                step={0.5}
                                decimals={1}
                                unit="%"
                                defaultValue={22}
                                onChange={(v) =>
                                  onUpdateShape?.(selectedShape.id, { heightPct: v })
                                }
                              />
                              <PropertySliderField
                                label="Skala"
                                value={curScale}
                                min={0}
                                max={10}
                                step={0.02}
                                decimals={2}
                                unit="x"
                                defaultValue={1}
                                onChange={(v) => {
                                  if (hasKfs)
                                    onUpsertKeyframeAtTime(selectedShape.id, { scale: v });
                                  else onUpdateShape?.(selectedShape.id, { scale: v });
                                }}
                              />
                              <PropertySliderField
                                label="Rotasi"
                                value={curRot}
                                min={-180}
                                max={180}
                                step={1}
                                unit="°"
                                defaultValue={0}
                                onChange={(v) => {
                                  if (hasKfs)
                                    onUpsertKeyframeAtTime(selectedShape.id, { rotation: v });
                                  else onUpdateShape?.(selectedShape.id, { rotationDeg: v });
                                }}
                              />
                              <ObjectAlignGrid onAlign={onAlignObjects} />
                            </>
                          );
                        })()}
                      </InspectorSection>

                      <InspectorSection title="Waktu Tampil">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Tampil dari (s)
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
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-400">
                              Sembunyi setelah (s)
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
                              className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                            />
                          </div>
                        </div>
                        <ObjectTransitionFields
                          transitionIn={selectedShape.transitionIn}
                          transitionOut={selectedShape.transitionOut}
                          onChangeIn={(next) =>
                            onUpdateShape?.(selectedShape.id, { transitionIn: next })
                          }
                          onChangeOut={(next) =>
                            onUpdateShape?.(selectedShape.id, { transitionOut: next })
                          }
                        />
                      </InspectorSection>
                    </>
                  )}

                  {activeSubTab === 'style' && (
                    <>
                      <InspectorSection title="Isi Bentuk (Fill)">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Warna Isi
                          </label>
                          <input
                            type="color"
                            value={selectedShape.fillColor}
                            onChange={(e) =>
                              onUpdateShape?.(selectedShape.id, { fillColor: e.target.value })
                            }
                            className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                          />
                        </div>
                        <PropertySliderField
                          label="Opasitas Isi"
                          value={Math.round((selectedShape.fillOpacity ?? 1) * 100)}
                          min={0}
                          max={100}
                          step={1}
                          unit="%"
                          defaultValue={90}
                          onChange={(v) =>
                            onUpdateShape?.(selectedShape.id, { fillOpacity: v / 100 })
                          }
                        />
                      </InspectorSection>

                      <InspectorSection title="Garis Luar (Border & Padding)">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Gaya Garis
                          </label>
                          <select
                            value={selectedShape.strokeStyle ?? 'solid'}
                            onChange={(e) =>
                              onUpdateShape?.(selectedShape.id, {
                                strokeStyle: e.target.value as ObjectBorderStyle,
                              })
                            }
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                          >
                            {OBJECT_BORDER_STYLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">
                            Warna Garis
                          </label>
                          <input
                            type="color"
                            value={selectedShape.strokeColor}
                            onChange={(e) =>
                              onUpdateShape?.(selectedShape.id, { strokeColor: e.target.value })
                            }
                            className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                          />
                        </div>
                        <PropertySliderField
                          label="Ketebalan Garis"
                          value={selectedShape.strokeWidth}
                          min={0}
                          max={64}
                          step={1}
                          unit="px"
                          defaultValue={0}
                          onChange={(v) =>
                            onUpdateShape?.(selectedShape.id, { strokeWidth: Math.max(0, v) })
                          }
                        />
                        <PropertySliderField
                          label="Opasitas Garis"
                          value={Math.round((selectedShape.strokeOpacity ?? 1) * 100)}
                          min={0}
                          max={100}
                          step={1}
                          unit="%"
                          defaultValue={100}
                          onChange={(v) =>
                            onUpdateShape?.(selectedShape.id, { strokeOpacity: v / 100 })
                          }
                        />
                        {selectedShape.shape !== 'line' && (
                          <PropertySliderField
                            label="Padding Dalam"
                            value={selectedShape.padding ?? 0}
                            min={0}
                            max={80}
                            step={2}
                            unit="px"
                            defaultValue={0}
                            onChange={(v) =>
                              onUpdateShape?.(selectedShape.id, { padding: Math.max(0, v) })
                            }
                          />
                        )}
                      </InspectorSection>

                      {(selectedShape.shape === 'rectangle' ||
                        isPresentationShapeKind(selectedShape.shape)) && (
                        <InspectorSection title="Sudut Kotak">
                          <PropertySliderField
                            label="Radius Sudut"
                            value={selectedShape.borderRadius}
                            min={0}
                            max={120}
                            step={1}
                            unit="px"
                            defaultValue={16}
                            onChange={(v) =>
                              onUpdateShape?.(selectedShape.id, { borderRadius: v })
                            }
                          />
                        </InspectorSection>
                      )}

                      <FrameEffectControls
                        value={selectedShape.frameEffect}
                        onChange={(frameEffect) =>
                          onUpdateShape?.(selectedShape.id, { frameEffect })
                        }
                      />

                      <ObjectShadowFields
                        shadow={selectedShape.shadow}
                        onChange={(nextShadow) =>
                          onUpdateShape?.(selectedShape.id, { shadow: nextShadow })
                        }
                      />
                    </>
                  )}

                  {activeSubTab === 'animation' && evalShapeKf && (
                    <InspectorSection
                      title="Keyframe Transform di Playhead"
                      description={`${(selectedShape.keyframes || []).length} keyframe tersimpan · Waktu ${effectiveTimeSec.toFixed(1)}s`}
                      action={
                        <button
                          type="button"
                          onClick={() => onResetKeyframes(selectedShape.id)}
                          className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Reset KF</span>
                        </button>
                      }
                    >
                      <PropertySliderField
                        label="Posisi X"
                        value={evalShapeKf.xPct}
                        min={-20}
                        max={120}
                        step={0.5}
                        decimals={1}
                        unit="%"
                        defaultValue={50}
                        onChange={(v) => onUpsertKeyframeAtTime(selectedShape.id, { x: v })}
                      />
                      <PropertySliderField
                        label="Posisi Y"
                        value={evalShapeKf.yPct}
                        min={-20}
                        max={120}
                        step={0.5}
                        decimals={1}
                        unit="%"
                        defaultValue={50}
                        onChange={(v) => onUpsertKeyframeAtTime(selectedShape.id, { y: v })}
                      />
                      <PropertySliderField
                        label="Skala"
                        value={evalShapeKf.scale}
                        min={0}
                        max={10}
                        step={0.02}
                        decimals={2}
                        unit="x"
                        defaultValue={1}
                        onChange={(v) => onUpsertKeyframeAtTime(selectedShape.id, { scale: v })}
                      />
                      <PropertySliderField
                        label="Rotasi"
                        value={evalShapeKf.rotationDeg}
                        min={-180}
                        max={180}
                        step={1}
                        unit="°"
                        defaultValue={0}
                        onChange={(v) =>
                          onUpsertKeyframeAtTime(selectedShape.id, { rotation: v })
                        }
                      />
                      <PropertySliderField
                        label="Opasitas"
                        value={Math.round(evalShapeKf.opacity * 100)}
                        min={0}
                        max={100}
                        step={5}
                        unit="%"
                        defaultValue={100}
                        onChange={(v) =>
                          onUpsertKeyframeAtTime(selectedShape.id, { opacity: v / 100 })
                        }
                      />
                      {renderObjectKeyframeList(selectedShape.id, selectedShape.keyframes || [], evalShapeKf)}
                    </InspectorSection>
                  )}
                </>
              )}
            </>
          )}

          {/* ======================== GRUP OBJEK ======================== */}
          {selectionKind === 'group' && (
            <>
              {!selectedGroup ? (
                <InspectorSection title="Grup Objek">
                  <p className="text-[11px] text-slate-400">
                    Pilih grup pada treeview atau buat grup baru untuk mengelompokkan beberapa objek.
                  </p>
                  <button
                    type="button"
                    onClick={() => onAddGroup?.()}
                    className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded bg-[#6366F1] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Grup Baru</span>
                  </button>
                </InspectorSection>
              ) : (
                <>
                  {activeSubTab === 'members' && (
                    <InspectorSection
                      title="Grup & Anggota"
                      action={
                        <button
                          type="button"
                          onClick={() => onDeleteGroup?.(selectedGroup.id)}
                          title="Hapus grup ini"
                          className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-rose-600/60 hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      }
                    >
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">Nama Grup</label>
                        <input
                          type="text"
                          value={selectedGroup.name}
                          onChange={(e) =>
                            onUpdateGroup?.(selectedGroup.id, { name: e.target.value })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-medium text-slate-300">
                          Anggota ({groupMembers.length})
                        </span>
                        {groupMembers.length === 0 ? (
                          <p className="rounded border border-dashed border-[#242938] p-2 text-center text-[11px] text-slate-500">
                            Belum ada objek di grup ini.
                          </p>
                        ) : (
                          <div className="space-y-1">
                            {groupMembers.map((m) => (
                              <div
                                key={`${m.type}-${m.id}`}
                                className="flex items-center gap-2 rounded border border-[#242938] bg-[#090B10] px-2 py-1"
                              >
                                <span className="shrink-0 font-mono text-[9px] text-slate-500">
                                  {m.type === 'layer'
                                    ? 'LAYER'
                                    : m.type === 'text'
                                      ? 'TEKS'
                                      : 'BENTUK'}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200">
                                  {m.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onAssignObjectToGroup?.(m.type, m.id, null)}
                                  title="Keluarkan dari grup"
                                  aria-label="Keluarkan dari grup"
                                  className="rounded p-0.5 text-slate-400 hover:text-rose-400"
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
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        >
                          <option value="">Pilih objek tanpa grup...</option>
                          {groupCandidates.map((c) => (
                            <option key={`${c.type}:${c.id}`} value={`${c.type}:${c.id}`}>
                              {c.type === 'layer' ? 'Layer' : c.type === 'text' ? 'Teks' : 'Bentuk'}{' '}
                              — {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </InspectorSection>
                  )}

                  {activeSubTab === 'transform' && (
                    <InspectorSection
                      title="Transform Relatif Grup"
                      description="Menggeser, menskalakan, atau memutar seluruh anggota grup sekaligus."
                    >
                      <PropertySliderField
                        label="Geser X"
                        value={groupPrev.current.x}
                        min={-100}
                        max={100}
                        step={1}
                        unit="%"
                        onChange={(v) => {
                          const d = v - groupPrev.current.x;
                          groupPrev.current.x = v;
                          onMoveGroup?.(selectedGroup.id, d, 0);
                        }}
                      />
                      <PropertySliderField
                        label="Geser Y"
                        value={groupPrev.current.y}
                        min={-100}
                        max={100}
                        step={1}
                        unit="%"
                        onChange={(v) => {
                          const d = v - groupPrev.current.y;
                          groupPrev.current.y = v;
                          onMoveGroup?.(selectedGroup.id, 0, d);
                        }}
                      />
                      <PropertySliderField
                        label="Skala"
                        value={groupPrev.current.scale}
                        min={0}
                        max={10}
                        step={0.02}
                        decimals={2}
                        unit="x"
                        defaultValue={1}
                        onChange={(v) => {
                          const prev = groupPrev.current.scale;
                          const f = prev > 0 ? v / prev : v;
                          groupPrev.current.scale = v;
                          onScaleGroup?.(selectedGroup.id, f, f);
                        }}
                      />
                      <PropertySliderField
                        label="Rotasi"
                        value={groupPrev.current.rotation}
                        min={-180}
                        max={180}
                        step={1}
                        unit="°"
                        onChange={(v) => {
                          const d = v - groupPrev.current.rotation;
                          groupPrev.current.rotation = v;
                          onRotateGroup?.(selectedGroup.id, d);
                        }}
                      />
                      <PropertySliderField
                        label="Opasitas"
                        value={Math.round(groupPrev.current.opacity * 100)}
                        min={0}
                        max={100}
                        step={1}
                        unit="%"
                        onChange={(v) => {
                          const norm = v / 100;
                          groupPrev.current.opacity = norm;
                          onSetGroupOpacity?.(selectedGroup.id, norm);
                        }}
                      />
                      <ObjectAlignGrid
                        onAlign={onAlignObjects}
                        isGroup
                        memberCount={groupMembers.length}
                      />
                    </InspectorSection>
                  )}
                </>
              )}
            </>
          )}

          {/* ======================== AUDIO ======================== */}
          {selectionKind === 'audio' && (
            <>
              {activeSubTab === 'clip' && (
                <InspectorSection title="Klip Audio Adegan">
                  <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-[#242938] bg-[#181C27] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Unggah Audio (.mp3 / .wav / .m4a)</span>
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          await onAddAudioObject?.(f, 'sfx');
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>

                  {!selectedAudioObject ? (
                    <p className="rounded border border-dashed border-[#242938] p-3 text-center text-[11px] text-slate-500">
                      Pilih klip audio di list adegan atau timeline untuk mengatur volume, mulai,
                      dan fade.
                    </p>
                  ) : (
                    <div className="space-y-3 border-t border-[#242938] pt-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={selectedAudioObject.name}
                          onChange={(e) =>
                            onUpdateAudioObject?.(selectedAudioObject.id, {
                              name: e.target.value,
                            })
                          }
                          className="min-w-0 flex-1 rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => onDeleteAudioObject?.(selectedAudioObject.id)}
                          aria-label="Hapus audio"
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-rose-600/60 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <audio controls src={selectedAudioObject.src} className="h-8 w-full" />
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">Jenis Audio</label>
                        <select
                          value={selectedAudioObject.kind}
                          onChange={(e) =>
                            onUpdateAudioObject?.(selectedAudioObject.id, {
                              kind: e.target.value as any,
                            })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        >
                          <option value="narration">Narasi / VO</option>
                          <option value="sfx">Efek Suara (SFX)</option>
                          <option value="music">Musik</option>
                          <option value="ambience">Ambience</option>
                        </select>
                      </div>
                      <PropertySliderField
                        label="Volume"
                        value={Math.round((selectedAudioObject.volume ?? 1) * 100)}
                        min={0}
                        max={100}
                        step={5}
                        unit="%"
                        defaultValue={100}
                        onChange={(v) =>
                          onUpdateAudioObject?.(selectedAudioObject.id, { volume: v / 100 })
                        }
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="mb-1 block text-[10px] text-slate-400">Mulai (s)</label>
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={selectedAudioObject.startSec ?? 0}
                            onChange={(e) =>
                              onUpdateAudioObject?.(selectedAudioObject.id, {
                                startSec: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1 font-mono text-xs tabular-nums text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10px] text-slate-400">
                            Fade In (s)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={selectedAudioObject.fadeInSec ?? 0}
                            onChange={(e) =>
                              onUpdateAudioObject?.(selectedAudioObject.id, {
                                fadeInSec: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1 font-mono text-xs tabular-nums text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10px] text-slate-400">
                            Fade Out (s)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={selectedAudioObject.fadeOutSec ?? 0}
                            onChange={(e) =>
                              onUpdateAudioObject?.(selectedAudioObject.id, {
                                fadeOutSec: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1 font-mono text-xs tabular-nums text-slate-100"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-4 pt-1">
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedAudioObject.loop)}
                            onChange={(e) =>
                              onUpdateAudioObject?.(selectedAudioObject.id, {
                                loop: e.target.checked,
                              })
                            }
                            className="accent-[#6366F1]"
                          />
                          <span>Putar Ulang (Loop)</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedAudioObject.muted)}
                            onChange={(e) =>
                              onUpdateAudioObject?.(selectedAudioObject.id, {
                                muted: e.target.checked,
                              })
                            }
                            className="accent-[#6366F1]"
                          />
                          <span>Bisukan (Mute)</span>
                        </label>
                      </div>
                    </div>
                  )}
                </InspectorSection>
              )}

              {activeSubTab === 'bgm' && (
                <InspectorSection title="Musik Latar Proyek (BGM)">
                  {project.audioSettings.bgmSrc && (
                    <audio controls src={project.audioSettings.bgmSrc} className="h-8 w-full" />
                  )}
                  <label className="flex min-h-[36px] cursor-pointer items-center justify-center gap-2 rounded border border-[#242938] bg-[#181C27] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{project.audioSettings.bgmSrc ? 'Ganti BGM Proyek' : 'Unggah BGM'}</span>
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f && onUploadBgm) {
                          try {
                            const url = await onUploadBgm(f);
                            onUpdateProject({
                              audioSettings: {
                                ...project.audioSettings,
                                bgmSrc: url,
                                bgmName: f.name,
                              },
                            });
                          } catch {
                            /* error ditangani App */
                          }
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                  <PropertySliderField
                    label="Volume BGM"
                    value={Math.round((project.audioSettings.bgmVolume ?? 0.5) * 100)}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    defaultValue={50}
                    onChange={(v) =>
                      onUpdateProject({
                        audioSettings: { ...project.audioSettings, bgmVolume: v / 100 },
                      })
                    }
                  />
                  <label className="flex items-start justify-between gap-3 pt-1">
                    <span className="text-[11px] leading-relaxed text-slate-400">
                      Auto-ducking (turunkan BGM otomatis saat narasi VO berbicara)
                    </span>
                    <input
                      type="checkbox"
                      checked={project.audioSettings.bgmDucking}
                      onChange={(e) =>
                        onUpdateProject({
                          audioSettings: {
                            ...project.audioSettings,
                            bgmDucking: e.target.checked,
                          },
                        })
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#6366F1]"
                    />
                  </label>
                </InspectorSection>
              )}
            </>
          )}

          {/* ======================== SUBTITLE (QUICK STUDIO VIEW) ======================== */}
          {selectionKind === 'subtitle' && (
            <>
              {activeSubTab === 'content' && (
                <>
                  <InspectorSection title="Visibilitas & Sinkronisasi">
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-200">
                        Tampilkan Subtitle di Frame
                      </span>
                      <input
                        type="checkbox"
                        checked={scene.subtitle.enabled}
                        onChange={(e) => onUpdateSubtitle({ enabled: e.target.checked })}
                        className="h-4 w-4 accent-[#6366F1]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] text-slate-300">
                        <Globe className="h-3.5 w-3.5 text-indigo-300" />
                        <span>Sinkronisasi Global</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(project.globalSubtitleEnabled)}
                        onChange={(e) =>
                          onUpdateProject({ globalSubtitleEnabled: e.target.checked })
                        }
                        className="h-4 w-4 accent-[#6366F1]"
                      />
                    </label>
                  </InspectorSection>

                  <InspectorSection title="Mode & Teks Subtitle">
                    <div className="grid grid-cols-2 gap-1 rounded border border-[#242938] bg-[#090B10] p-1">
                      <button
                        type="button"
                        onClick={() => onUpdateSubtitle({ timelineMode: 'auto' })}
                        className={`rounded py-1 text-[11px] font-semibold transition-colors ${
                          scene.subtitle.timelineMode !== 'manual'
                            ? 'bg-[#6366F1] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Otomatis
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSubtitle({
                            timelineMode: 'manual',
                            cues: scene.subtitle.cues ?? [],
                          })
                        }
                        className={`rounded py-1 text-[11px] font-semibold transition-colors ${
                          scene.subtitle.timelineMode === 'manual'
                            ? 'bg-[#6366F1] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Cue Manual
                      </button>
                    </div>

                    <div className="space-y-2 rounded border border-[#242938] bg-[#090B10] p-2">
                      <label className="flex cursor-pointer items-start justify-between gap-2">
                        <div>
                          <span className="block text-[11px] font-semibold text-slate-200">
                            Ikuti Kata per Kata (Otomatis)
                          </span>
                          <span className="block text-[10px] text-slate-400">
                            {scene.audio?.wordTimings?.length
                              ? 'Sinkron waktu kata TTS'
                              : 'Estimasi durasi narasi / cue'}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={Boolean(scene.subtitle.wordByWord)}
                          onChange={(e) => {
                            const next = e.target.checked;
                            const isManual = scene.subtitle.timelineMode === 'manual';
                            const autoText =
                              !scene.subtitle.text?.trim() && scene.narrationText?.trim()
                                ? scene.narrationText.trim()
                                : undefined;
                            const wordCount = (
                              autoText ??
                              scene.subtitle.text ??
                              scene.narrationText ??
                              ''
                            )
                              .trim()
                              .split(/\s+/)
                              .filter(Boolean).length;
                            const needAutoChunk =
                              next &&
                              !isManual &&
                              (!scene.subtitle.maxWordsPerLine ||
                                scene.subtitle.maxWordsPerLine <= 0) &&
                              wordCount > 8;
                            onUpdateSubtitle({
                              wordByWord: next,
                              ...(next ? { enabled: true } : {}),
                              ...(next && !scene.subtitle.activeWordColor
                                ? { activeWordColor: '#FACC15' }
                                : {}),
                              ...(autoText ? { text: autoText } : {}),
                              ...(needAutoChunk ? { maxWordsPerLine: 6 } : {}),
                            });
                          }}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[#6366F1]"
                        />
                      </label>

                      {scene.subtitle.wordByWord && (
                        <div className="space-y-2 border-t border-[#242938] pt-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-300">Warna Kata Aktif</span>
                            <div className="flex items-center gap-1">
                              {(['#FACC15', '#38BDF8', '#4ADE80', '#FB7185'] as const).map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() => onUpdateSubtitle({ activeWordColor: hex })}
                                  className={`h-4 w-4 rounded border ${
                                    (scene.subtitle.activeWordColor ?? '#FACC15').toLowerCase() ===
                                    hex.toLowerCase()
                                      ? 'border-white'
                                      : 'border-[#242938]'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                              <input
                                type="color"
                                aria-label="Warna kata aktif"
                                value={scene.subtitle.activeWordColor ?? '#FACC15'}
                                onChange={(e) =>
                                  onUpdateSubtitle({ activeWordColor: e.target.value })
                                }
                                className="h-6 w-7 cursor-pointer rounded border border-[#242938] bg-[#11141C]"
                              />
                            </div>
                          </div>

                          {scene.subtitle.timelineMode !== 'manual' && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-300">Kata / Tampilan</span>
                              <select
                                value={scene.subtitle.maxWordsPerLine ?? 0}
                                onChange={(e) =>
                                  onUpdateSubtitle({
                                    maxWordsPerLine: parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="rounded border border-[#242938] bg-[#11141C] px-2 py-1 text-[11px] text-slate-100"
                              >
                                <option value={4}>4 kata</option>
                                <option value={6}>6 kata</option>
                                <option value={8}>8 kata</option>
                                <option value={10}>10 kata</option>
                                <option value={0}>Semua teks</option>
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {scene.subtitle.timelineMode !== 'manual' ? (
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Teks Subtitle / Dialog
                        </label>
                        <textarea
                          rows={3}
                          value={scene.subtitle.text}
                          onChange={(e) =>
                            onUpdateScene({
                              subtitle: { ...scene.subtitle, text: e.target.value },
                            })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSubtitleCueClipboard(scene.subtitle.cues ?? [])}
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] text-slate-200 hover:border-slate-600"
                          >
                            Salin Cue
                          </button>
                          <button
                            type="button"
                            disabled={getSubtitleCueClipboard().length === 0}
                            onClick={() => {
                              const cues = scene.subtitle.cues ?? [];
                              const pasted = getSubtitleCueClipboard().map((cue, i) => ({
                                id: `cue-${Date.now()}-${i}`,
                                start: Math.min(scene.durationSec, cue.start),
                                end: Math.min(scene.durationSec, cue.end),
                                text: cue.text,
                              }));
                              onUpdateSubtitle({
                                cues: [...cues, ...pasted].sort((a, b) => a.start - b.start),
                              });
                            }}
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] text-slate-200 hover:border-slate-600 disabled:opacity-40"
                          >
                            Tempel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNarrationSelection('');
                              setNarrationSplitOpen(true);
                            }}
                            className="rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] text-slate-200 hover:border-slate-600"
                          >
                            Pecah Narasi
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const cues = scene.subtitle.cues ?? [];
                              const start = Math.round(effectiveTimeSec * 10) / 10;
                              const end = Math.min(scene.durationSec, start + 2);
                              const newCue = {
                                id: `cue-${Date.now()}`,
                                start,
                                end,
                                text: '',
                              };
                              onUpdateSubtitle({
                                cues: [...cues, newCue].sort((a, b) => a.start - b.start),
                              });
                            }}
                            className="ml-auto rounded bg-[#6366F1] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#4F46E5]"
                          >
                            + Cue
                          </button>
                        </div>

                        <div className="space-y-2">
                          {(scene.subtitle.cues ?? []).map((cue) => (
                            <div
                              key={cue.id}
                              className="space-y-1.5 rounded border border-[#242938] bg-[#090B10] p-2"
                            >
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={scene.durationSec}
                                  step={0.1}
                                  value={cue.start}
                                  onChange={(e) => {
                                    const cues = (scene.subtitle.cues ?? []).map((c) =>
                                      c.id === cue.id
                                        ? { ...c, start: parseFloat(e.target.value) || 0 }
                                        : c
                                    );
                                    onUpdateSubtitle({ cues });
                                  }}
                                  className="w-16 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 font-mono text-[11px] tabular-nums"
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
                                      c.id === cue.id
                                        ? { ...c, end: parseFloat(e.target.value) || 0 }
                                        : c
                                    );
                                    onUpdateSubtitle({ cues });
                                  }}
                                  className="w-16 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 font-mono text-[11px] tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const removed = Math.max(0, cue.end - cue.start);
                                    const cues = (scene.subtitle.cues ?? [])
                                      .filter((c) => c.id !== cue.id)
                                      .map((c) =>
                                        c.start >= cue.end
                                          ? {
                                              ...c,
                                              start: Math.max(0, c.start - removed),
                                              end: Math.max(0, c.end - removed),
                                            }
                                          : c
                                      );
                                    onUpdateSubtitle({ cues });
                                  }}
                                  title="Hapus cue dan rapatkan cue berikutnya (ripple)"
                                  className="ml-auto rounded p-1 text-slate-400 hover:text-rose-400"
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
                                className="w-full rounded border border-[#242938] bg-[#11141C] px-2 py-1 text-[11px] text-slate-100"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </InspectorSection>
                </>
              )}

              {activeSubTab === 'position' && (
                <>
                  <InspectorSection
                    title="Preset Safe Zone 9:16"
                    description="12% atas · 18% bawah bebas UI Reels/TikTok/Shorts"
                  >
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
                            className={`rounded border px-2 py-1.5 text-left text-[11px] transition-colors ${
                              isActive
                                ? 'border-[#6366F1] bg-[#6366F1]/15 font-semibold text-indigo-200'
                                : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <span className="flex items-center gap-1">
                              <Smartphone className="h-3 w-3 shrink-0 text-indigo-300" />
                              <span className="truncate">{preset.label}</span>
                            </span>
                            <span className="block text-[10px] font-normal text-slate-500">
                              {preset.scope}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </InspectorSection>

                  <InspectorSection
                    title="Posisi & Dimensi Kotak"
                    action={
                      <button
                        type="button"
                        onClick={() => onUpdateSubtitle({ widthPct: 0, heightPct: 0 })}
                        className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-slate-600"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Auto</span>
                      </button>
                    }
                  >
                    <PropertySliderField
                      label="Posisi X"
                      value={scene.subtitle.xPct}
                      min={5}
                      max={95}
                      step={1}
                      unit="%"
                      defaultValue={50}
                      onChange={(v) => onUpdateSubtitle({ xPct: v })}
                    />
                    <PropertySliderField
                      label="Posisi Y"
                      value={scene.subtitle.yPct}
                      min={5}
                      max={95}
                      step={1}
                      unit="%"
                      defaultValue={76}
                      onChange={(v) => onUpdateSubtitle({ yPct: v })}
                    />
                    <PropertySliderField
                      label="Lebar Kotak (0 = Auto)"
                      value={scene.subtitle.widthPct ?? 0}
                      min={0}
                      max={96}
                      step={1}
                      unit="%"
                      defaultValue={0}
                      onChange={(v) => onUpdateSubtitle({ widthPct: v })}
                    />
                    <PropertySliderField
                      label="Tinggi Kotak (0 = Auto)"
                      value={scene.subtitle.heightPct ?? 0}
                      min={0}
                      max={60}
                      step={1}
                      unit="%"
                      defaultValue={0}
                      onChange={(v) => onUpdateSubtitle({ heightPct: v })}
                    />
                    <ObjectAlignGrid onAlign={onAlignObjects} />
                    <button
                      type="button"
                      onClick={onApplySubtitleGlobal}
                      className="flex min-h-[32px] w-full items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#6366F1]/60"
                    >
                      <Globe className="h-3.5 w-3.5 text-indigo-300" />
                      <span>Terapkan Posisi & Gaya ke Semua</span>
                    </button>
                  </InspectorSection>
                </>
              )}

              {activeSubTab === 'style' && (
                <>
                  <InspectorSection title="Preset & Tipografi">
                    <div className="grid grid-cols-3 gap-1.5">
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
                          className="rounded border border-[#242938] bg-[#181C27] px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:border-slate-600"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Jenis Huruf
                        </label>
                        <select
                          value={scene.subtitle.fontFamily}
                          onChange={(e) =>
                            onUpdateSubtitle({
                              fontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                            })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100"
                        >
                          <option value="sans">Modern Sans</option>
                          <option value="serif">Editorial Serif</option>
                          <option value="mono">Archival Mono</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">Perataan</label>
                        <select
                          value={scene.subtitle.textAlign}
                          onChange={(e) =>
                            onUpdateSubtitle({
                              textAlign: e.target.value as 'left' | 'center' | 'right',
                            })
                          }
                          className="w-full rounded border border-[#242938] bg-[#090B10] px-2 py-1.5 text-xs text-slate-100"
                        >
                          <option value="left">Rata Kiri</option>
                          <option value="center">Tengah</option>
                          <option value="right">Rata Kanan</option>
                        </select>
                      </div>
                    </div>

                    <PropertySliderField
                      label="Ukuran Font"
                      value={scene.subtitle.fontSize}
                      min={14}
                      max={42}
                      step={1}
                      unit="px"
                      defaultValue={18}
                      onChange={(v) => onUpdateSubtitle({ fontSize: Math.round(v) })}
                    />

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-400">Format</span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { key: 'bold', label: 'Tebal (Bold)', Icon: Bold },
                            { key: 'italic', label: 'Miring (Italic)', Icon: Italic },
                            { key: 'underline', label: 'Garis bawah', Icon: Underline },
                            { key: 'strikethrough', label: 'Coret', Icon: Strikethrough },
                          ] as const
                        ).map(({ key, label, Icon }) => {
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
                                  ? 'inline-flex h-7 w-7 items-center justify-center rounded border border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                                  : 'inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600'
                              }
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </InspectorSection>

                  <InspectorSection title="Warna, Latar & Border">
                    <div>
                      <span className="mb-1 block text-[11px] text-slate-400">
                        Bentuk Latar Subtitle
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { value: 'box', label: 'Blok Kotak' },
                            { value: 'line', label: 'Blok Kalimat' },
                          ] as const
                        ).map((opt) => {
                          const active = (scene.subtitle.bgStyle ?? 'box') === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => onUpdateSubtitle({ bgStyle: opt.value })}
                              aria-pressed={active}
                              className={`rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                                active
                                  ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                                  : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Warna Teks
                        </label>
                        <input
                          type="color"
                          value={scene.subtitle.textColor}
                          onChange={(e) => onUpdateSubtitle({ textColor: e.target.value })}
                          className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Warna Latar
                        </label>
                        <input
                          type="color"
                          value={scene.subtitle.bgColor}
                          onChange={(e) => onUpdateSubtitle({ bgColor: e.target.value })}
                          className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5">
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-200">
                        <input
                          type="checkbox"
                          checked={Boolean(scene.subtitle.wordByWord)}
                          onChange={(e) =>
                            onUpdateSubtitle({
                              wordByWord: e.target.checked,
                              ...(e.target.checked && !scene.subtitle.activeWordColor
                                ? { activeWordColor: '#FACC15' }
                                : {}),
                            })
                          }
                          className="accent-[#6366F1]"
                        />
                        <span>Warna Kata Aktif</span>
                      </label>
                      <input
                        type="color"
                        aria-label="Warna kata aktif"
                        value={scene.subtitle.activeWordColor ?? '#FACC15'}
                        onChange={(e) =>
                          onUpdateSubtitle({
                            activeWordColor: e.target.value,
                            wordByWord: true,
                          })
                        }
                        className="h-6 w-9 cursor-pointer rounded border border-[#242938] bg-[#11141C]"
                      />
                    </div>

                    <PropertySliderField
                      label="Opasitas Latar"
                      value={Math.round(scene.subtitle.bgOpacity * 100)}
                      min={0}
                      max={95}
                      step={5}
                      unit="%"
                      defaultValue={50}
                      onChange={(v) => onUpdateSubtitle({ bgOpacity: v / 100 })}
                    />

                    <div className="flex items-center justify-between border-t border-[#242938] pt-2">
                      <span className="text-[11px] font-medium text-slate-200">
                        Border Kotak
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={
                            scene.subtitle.borderEnabled ??
                            ((scene.subtitle.borderWidth ?? 0) > 0)
                          }
                          onChange={(e) => {
                            const checked = e.target.checked;
                            onUpdateSubtitle({
                              borderEnabled: checked,
                              ...(checked
                                ? {
                                    borderWidth:
                                      (scene.subtitle.borderWidth ?? 0) > 0.5
                                        ? scene.subtitle.borderWidth
                                        : 4,
                                    borderOpacity:
                                      (scene.subtitle.borderOpacity ?? 0) > 0.25
                                        ? scene.subtitle.borderOpacity
                                        : 0.85,
                                  }
                                : {}),
                            });
                          }}
                          className="accent-[#6366F1]"
                        />
                        <span>Aktif</span>
                      </label>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">
                        Gaya Border
                      </label>
                      <select
                        value={scene.subtitle.borderStyle ?? 'solid'}
                        onChange={(e) =>
                          onUpdateSubtitle({ borderStyle: e.target.value as ObjectBorderStyle })
                        }
                        className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                      >
                        {OBJECT_BORDER_STYLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">
                        Warna Border
                      </label>
                      <input
                        type="color"
                        value={scene.subtitle.borderColor ?? '#F1F5F9'}
                        onChange={(e) => onUpdateSubtitle({ borderColor: e.target.value })}
                        className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                      />
                    </div>
                    <PropertySliderField
                      label="Ketebalan Border (px @1080)"
                      value={scene.subtitle.borderWidth ?? 7.4}
                      min={0}
                      max={20}
                      step={0.5}
                      decimals={1}
                      unit="px"
                      defaultValue={0}
                      onChange={(v) => onUpdateSubtitle({ borderWidth: v })}
                    />
                    <PropertySliderField
                      label="Opasitas Border"
                      value={Math.round((scene.subtitle.borderOpacity ?? 0.16) * 100)}
                      min={0}
                      max={100}
                      step={5}
                      unit="%"
                      defaultValue={16}
                      onChange={(v) => onUpdateSubtitle({ borderOpacity: v / 100 })}
                    />
                    <PropertySliderField
                      label="Radius Sudut (px @1080)"
                      value={scene.subtitle.borderRadius ?? 7.4}
                      min={0}
                      max={30}
                      step={0.5}
                      decimals={1}
                      unit="px"
                      defaultValue={8}
                      onChange={(v) => onUpdateSubtitle({ borderRadius: v })}
                    />
                    <PropertySliderField
                      label="Padding Dalam"
                      value={scene.subtitle.padding ?? 18}
                      min={0}
                      max={64}
                      step={2}
                      unit="px"
                      defaultValue={18}
                      onChange={(v) => onUpdateSubtitle({ padding: v })}
                    />

                    <button
                      type="button"
                      onClick={() => {
                        onUpdateProject({
                          globalSubtitleEnabled: true,
                          scenes: syncSubtitleStyleAcrossScenes(
                            project.scenes,
                            extractSubtitleStyleProps(scene.subtitle)
                          ),
                        });
                      }}
                      className="flex min-h-[32px] w-full items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Terapkan Gaya ke Semua Adegan</span>
                    </button>
                  </InspectorSection>
                </>
              )}
            </>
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
            <div className="studio-scroll my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-lg border border-[#242938] bg-[#11141C] p-4 text-slate-100 shadow-2xl sm:max-h-[calc(100dvh-2rem)]">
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
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#242938] text-slate-400 hover:border-slate-500 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {scene.audio?.src && (
                <div className="mb-3 rounded border border-[#242938] bg-[#181C27] p-2.5">
                  <audio
                    ref={narrationAudioRef}
                    src={scene.audio.src}
                    loop
                    onEnded={() => setNarrationPlaying(false)}
                    onPlay={(e) => {
                      registerSingleAudioElement('inspector-split-audio', e.currentTarget, () =>
                        setNarrationPlaying(false)
                      );
                      setNarrationPlaying(true);
                    }}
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
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#242938] bg-[#090B10] text-slate-200 hover:bg-[#141824]"
                      aria-label={narrationPlaying ? 'Jeda narasi' : 'Putar narasi'}
                    >
                      {narrationPlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                        Dengarkan narasi adegan
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Durasi {(scene.audio?.durationSec ?? 0).toFixed(1)}s
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded border border-[#242938] bg-[#181C27]">
                <div className="flex items-center justify-between gap-2 border-b border-[#242938] px-2.5 py-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                    Narasi lengkap adegan
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums">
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
                <div className="border-t border-[#242938] px-2.5 py-1.5">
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
                          const newCue = {
                            id: `cue-${Date.now()}`,
                            start,
                            end,
                            text: narrationSelection,
                          };
                          onUpdateSubtitle({
                            cues: [...cues, newCue].sort((a, b) => a.start - b.start),
                            timelineMode: 'manual',
                          });
                          setNarrationSelection('');
                        }}
                        className="rounded border border-[#6366F1]/60 bg-[#6366F1]/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-[#6366F1]/30"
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
