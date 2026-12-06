import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Clapperboard, Copy, CopyPlus, FolderOpen, Image as ImageIcon, Layers, Mic, PanelLeftClose, Plus, Trash2, Type as TypeIcon, Upload, Volume2 } from 'lucide-react';
import { fetchAssetLibrary, uploadAssetToLibrary, type AssetLibraryItem } from '../../utils/studioApi';
import type { AspectRatioMode, ComicProject, ComicScene, ProviderStatus, TtsProviderId } from '../../shared/comicTypes';
import { getEffectiveSceneDuration } from '../../shared/motionEngine';
import { isVideoSrc } from '../../shared/layerMedia';

interface SceneRailProps {
  scenes: ComicScene[];
  project: ComicProject;
  providers: ProviderStatus | null;
  activeSceneIndex: number;
  selectedLayerId?: string | null;
  activeTab?: string;
  aspectRatio: AspectRatioMode;
  autoFitDuration: boolean;
  busyMessage: string | null;
  onSelectScene: (idx: number) => void;
  onSelectSceneDetail?: (idx: number) => void;
  onSelectLayerInScene?: (sceneIdx: number, layerId: string) => void;
  onSelectSubtitleInScene?: (sceneIdx: number) => void;
  onSelectTitleCardInScene?: (sceneIdx: number) => void;
  onAddScene: () => void;
  onDuplicateScene: (idx: number) => void;
  onDuplicateVariant: (idx: number) => void;
  onMoveScene: (idx: number, dir: -1 | 1) => void;
  onReorderScenes?: (fromIdx: number, toIdx: number) => void;
  onDeleteScene: (idx: number) => void;
  onBatchDeleteEmpty: () => void;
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
  activeTab,
  aspectRatio,
  autoFitDuration,
  busyMessage,
  onSelectScene,
  onSelectSceneDetail,
  onSelectLayerInScene,
  onSelectSubtitleInScene,
  onSelectTitleCardInScene,
  onAddScene,
  onDuplicateScene,
  onDuplicateVariant,
  onMoveScene,
  onReorderScenes,
  onDeleteScene,
  onBatchDeleteEmpty,
  onCollapseSidebar,
  onGenerateTtsForScene,
  onUpdateProject,
  onUseAsset,
}: SceneRailProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [tab, setTab] = useState<'scenes' | 'narration' | 'assets'>('scenes');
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
  const [fullNarrationOpen, setFullNarrationOpen] = useState(false);
  const [assets, setAssets] = useState<AssetLibraryItem[]>([]);
  const [assetBusy, setAssetBusy] = useState(false);
  const [assetError, setAssetError] = useState<string | null>(null);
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
  const sceneAudioRefs = useRef<Record<string, HTMLAudioElement | null>>({});

  const ttsProviderInfo = (providers?.tts ?? []).find((p) => p.id === project.ttsProvider) ?? null;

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
                  draggable={Boolean(onReorderScenes)}
                  onDragStart={(e) => {
                    if (!onReorderScenes) return;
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
                            {scene.layers.length} obj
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
                        {scene.layers.map((layer) => {
                          const selected = isActive && selectedLayerId === layer.id && activeTab === 'layers';
                          return (
                            <button
                              key={layer.id}
                              type="button"
                              onClick={() => onSelectLayerInScene?.(idx, layer.id)}
                              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                selected
                                  ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/40'
                                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                              }`}
                            >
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

          <div className="mt-4 shrink-0 border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={onBatchDeleteEmpty}
              className="mt-2 flex w-full min-h-[34px] items-center justify-center gap-2 rounded border border-red-700/60 bg-red-950/40 px-3 py-1.5 text-xs font-medium text-red-200 transition-colors hover:bg-red-900/60"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Hapus Adegan Tanpa Narasi</span>
            </button>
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
                {(ttsProviderInfo?.voices ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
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
                        await uploadAssetToLibrary(file);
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
              Gambar, video, dan suara. Klik "Gunakan" untuk memasukkan ke adegan aktif.
            </p>
            {assetError && (
              <p className="text-[10px] text-red-300">{assetError}</p>
            )}
          </div>

          <div className="space-y-2">
            {assetBusy && assets.length === 0 ? (
              <p className="text-[10px] text-slate-500">Memuat aset...</p>
            ) : assets.length === 0 ? (
              <p className="text-[10px] text-slate-500">Belum ada aset.</p>
            ) : (
              assets.map((asset) => {
                const lower = asset.filename.toLowerCase();
                const isAudio = /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(lower);
                const isVideo = isVideoSrc(asset.url);
                return (
                  <div key={asset.filename} className="rounded border border-slate-700 bg-slate-900/60 p-2">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] font-medium text-slate-200" title={asset.filename}>
                        {asset.filename}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUseAsset?.(asset)}
                        className="shrink-0 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Gunakan
                      </button>
                    </div>
                    {isAudio ? (
                      <audio controls src={asset.url} className="h-8 w-full" />
                    ) : isVideo ? (
                      <video src={asset.url} className="h-20 w-full rounded object-cover" muted />
                    ) : (
                      <img src={asset.url} alt={asset.filename} className="h-20 w-full rounded object-cover" />
                    )}
                  </div>
                );
              })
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
    </aside>
  );
}
