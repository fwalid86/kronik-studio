import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bold,
  Captions,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Frame,
  Globe,
  Italic,
  MapPin,
  Palette,
  PanelRightClose,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Strikethrough,
  Underline,
  X,
} from 'lucide-react';
import type { ComicProject, ComicScene, ObjectBorderStyle, SubtitleConfig } from '../../shared/comicTypes';
import { OBJECT_BORDER_STYLE_OPTIONS } from '../../shared/objectBorder';
import { extractSubtitleStyleProps, syncSubtitleStyleAcrossScenes } from '../../shared/subtitleSync';
import {
  buildSentenceCuesFromText,
  getSubtitleCueClipboard,
  setSubtitleCueClipboard,
  SUBTITLE_SAFE_ZONE_PRESETS,
} from '../../utils/subtitleWorkspaceHelpers';
import { registerSingleAudioElement } from '../../utils/singleAudioPreview';

interface SubtitleWorkspacePaneProps {
  project: ComicProject;
  scene: ComicScene;
  activeSceneIndex: number;
  localTimeSec: number;
  effectiveSceneDuration: number;
  showSafeZones: boolean;
  onSelectScene: (index: number) => void;
  onScrubLocal: (localSec: number) => void;
  onUpdateScene: (patch: Partial<ComicScene>) => void;
  onUpdateProject: (patch: Partial<ComicProject>) => void;
  onUpdateSubtitle: (patch: Partial<SubtitleConfig>) => void;
  onApplySubtitleGlobal: () => void;
  onSyncSubtitleWithAudio?: () => void;
  onToggleSafeZones: () => void;
  onExportSrt: () => void;
  onExportVtt: () => void;
  onSwitchToInspector: () => void;
  onCollapseSidebar?: () => void;
}

type SubtitleStudioTab = 'content' | 'position' | 'style';

const STYLE_PRESETS: Array<{
  label: string;
  patch: Partial<SubtitleConfig>;
}> = [
  {
    label: 'Minimalis',
    patch: {
      fontFamily: 'sans',
      textAlign: 'center',
      textColor: '#FFFFFF',
      bgColor: '#000000',
      bgOpacity: 0.5,
      fontSize: 18,
      borderRadius: 8,
      borderWidth: 0,
      borderEnabled: false,
    },
  },
  {
    label: 'Sinematik',
    patch: {
      fontFamily: 'serif',
      textAlign: 'center',
      textColor: '#F1F5F9',
      bgColor: '#1E1B4B',
      bgOpacity: 0.7,
      fontSize: 20,
      borderRadius: 4,
      borderWidth: 1,
      borderEnabled: true,
      borderColor: '#A5B4FC',
      borderOpacity: 0.6,
    },
  },
  {
    label: 'Dokumenter',
    patch: {
      fontFamily: 'mono',
      textAlign: 'left',
      textColor: '#E8E8E8',
      bgColor: '#020617',
      bgOpacity: 0.8,
      fontSize: 16,
      borderRadius: 2,
      borderWidth: 0,
      borderEnabled: false,
    },
  },
];

export function SubtitleWorkspacePane({
  project,
  scene,
  activeSceneIndex,
  localTimeSec,
  effectiveSceneDuration,
  showSafeZones,
  onSelectScene,
  onScrubLocal,
  onUpdateScene,
  onUpdateProject,
  onUpdateSubtitle,
  onApplySubtitleGlobal,
  onSyncSubtitleWithAudio,
  onToggleSafeZones,
  onExportSrt,
  onExportVtt,
  onSwitchToInspector,
  onCollapseSidebar,
}: SubtitleWorkspacePaneProps) {
  const [subTab, setSubTab] = useState<SubtitleStudioTab>('content');
  const [narrationSplitOpen, setNarrationSplitOpen] = useState(false);
  const [narrationSelection, setNarrationSelection] = useState('');
  const [narrationPlaying, setNarrationPlaying] = useState(false);
  const [clipboardCount, setClipboardCount] = useState(() => getSubtitleCueClipboard().length);
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setNarrationPlaying(false);
  }, [scene.id]);

  const cues = scene.subtitle.cues ?? [];
  const isManual = scene.subtitle.timelineMode === 'manual';
  const scenesWithSubtitle = project.scenes.filter(
    (s) => s.subtitle?.enabled && (s.subtitle.text?.trim() || (s.subtitle.cues?.length ?? 0) > 0)
  ).length;
  const maxCueDuration = Math.max(0.5, effectiveSceneDuration || scene.durationSec);

  const handleAddCueAtPlayhead = () => {
    const start = Math.round(Math.min(maxCueDuration - 0.2, Math.max(0, localTimeSec)) * 100) / 100;
    const end = Math.round(Math.min(maxCueDuration, start + 2) * 100) / 100;
    const newCue = { id: `cue-${Date.now()}`, start, end: Math.max(start + 0.1, end), text: '' };
    onUpdateSubtitle({
      timelineMode: 'manual',
      enabled: true,
      cues: [...cues, newCue].sort((a, b) => a.start - b.start),
    });
  };

  const handleAutoSplitSentences = () => {
    const source = scene.subtitle.text?.trim() || scene.narrationText?.trim() || '';
    if (!source) return;
    const generated = buildSentenceCuesFromText(
      source,
      maxCueDuration,
      scene.audio?.wordTimings,
      scene.audio?.durationSec
    );
    if (generated.length === 0) return;
    onUpdateSubtitle({
      timelineMode: 'manual',
      enabled: true,
      cues: generated,
    });
  };

  const handleCopyCues = () => {
    setSubtitleCueClipboard(cues);
    setClipboardCount(cues.length);
  };

  const handlePasteCues = () => {
    const clip = getSubtitleCueClipboard();
    if (clip.length === 0) return;
    const pasted = clip.map((cue, i) => {
      const start = Math.min(maxCueDuration - 0.1, Math.max(0, cue.start));
      const end = Math.min(maxCueDuration, Math.max(start + 0.1, cue.end));
      return {
        id: `cue-${Date.now()}-${i}`,
        start,
        end,
        text: cue.text,
      };
    });
    onUpdateSubtitle({
      timelineMode: 'manual',
      enabled: true,
      cues: [...cues, ...pasted].sort((a, b) => a.start - b.start),
    });
  };

  const handleApplyStyleToAll = () => {
    onUpdateProject({
      globalSubtitleEnabled: true,
      scenes: syncSubtitleStyleAcrossScenes(
        project.scenes,
        extractSubtitleStyleProps(scene.subtitle)
      ),
    });
  };

  const tabs: Array<{ id: SubtitleStudioTab; label: string; icon: typeof Captions }> = [
    { id: 'content', label: 'Teks & Cue', icon: Captions },
    { id: 'position', label: 'Posisi', icon: MapPin },
    { id: 'style', label: 'Gaya', icon: Palette },
  ];

  return (
    <>
      <aside className="flex h-full min-h-0 flex-col bg-[#11141C] text-slate-200">
        {/* Focused Header */}
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#242938] bg-[#0B0D12] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Captions className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <span className="truncate text-xs font-semibold text-slate-100">
              Subtitle Studio
            </span>
            <span className="hidden font-mono text-[10px] tabular-nums text-slate-500 sm:inline">
              · {scenesWithSubtitle}/{project.scenes.length}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onExportSrt}
              title="Ekspor subtitle seluruh proyek (.srt)"
              className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 font-mono text-[10px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200 whitespace-nowrap"
            >
              <FileText className="h-3 w-3" />
              <span>SRT</span>
            </button>
            <button
              type="button"
              onClick={onExportVtt}
              title="Ekspor subtitle seluruh proyek (.vtt)"
              className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 font-mono text-[10px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200 whitespace-nowrap"
            >
              <span>VTT</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToInspector}
              title="Buka Inspector lengkap (Workspace Studio)"
              className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Studio</span>
            </button>
            {onCollapseSidebar && (
              <button
                type="button"
                onClick={onCollapseSidebar}
                aria-label="Sembunyikan panel subtitle"
                title="Sembunyikan panel (Ctrl+Shift+B)"
                className="hidden h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 transition-colors hover:text-indigo-300 lg:inline-flex"
              >
                <PanelRightClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Scene Switcher Strip + Active Toggle */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#242938] bg-[#141824] px-3 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              disabled={activeSceneIndex <= 0}
              onClick={() => onSelectScene(Math.max(0, activeSceneIndex - 1))}
              aria-label="Adegan sebelumnya"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-slate-600 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <select
              value={activeSceneIndex}
              onChange={(e) => onSelectScene(Number(e.target.value))}
              aria-label="Pilih adegan untuk diedit subtitlenya"
              className="h-7 min-w-0 flex-1 rounded border border-[#242938] bg-[#0B0D12] px-2 text-[11px] font-medium text-slate-100 focus:border-[#6366F1] focus:outline-none"
            >
              {project.scenes.map((sc, idx) => {
                const scCueCount =
                  sc.subtitle?.timelineMode === 'manual' ? sc.subtitle.cues?.length ?? 0 : 0;
                const statusText = !sc.subtitle?.enabled
                  ? 'Off'
                  : scCueCount > 0
                    ? `${scCueCount} cue`
                    : sc.subtitle?.text?.trim()
                      ? 'Auto'
                      : 'Kosong';
                return (
                  <option key={sc.id} value={idx}>
                    #{String(idx + 1).padStart(2, '0')} {sc.title} ({statusText})
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={activeSceneIndex >= project.scenes.length - 1}
              onClick={() =>
                onSelectScene(Math.min(project.scenes.length - 1, activeSceneIndex + 1))
              }
              aria-label="Adegan berikutnya"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 transition-colors hover:border-slate-600 disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <label
            className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[11px] font-medium text-slate-200 whitespace-nowrap"
            title="Aktifkan / nonaktifkan tampilan subtitle di adegan ini"
          >
            <input
              type="checkbox"
              checked={scene.subtitle.enabled}
              onChange={(e) => onUpdateSubtitle({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 accent-[#6366F1]"
            />
            <span>Tampil</span>
          </label>
        </div>

        {/* Subtitle Sub-Tabs */}
        <div className="grid shrink-0 grid-cols-3 border-b border-[#242938] bg-[#0B0D12]">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex h-9 items-center justify-center gap-1.5 border-b-2 px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#6366F1] bg-[#11141C] text-indigo-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Focused Body */}
        <div className="studio-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
          {/* TAB 1: TEKS & CUE */}
          {subTab === 'content' && (
            <>
              {/* Mode Switch: Auto vs Manual Cue */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Mode Penayangan Subtitle
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-slate-500">
                    {isManual ? `${cues.length} cue` : 'Sinkron adegan'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 rounded border border-[#242938] bg-[#0B0D12] p-1">
                  <button
                    type="button"
                    onClick={() => onUpdateSubtitle({ timelineMode: 'auto' })}
                    className={`rounded px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      !isManual
                        ? 'bg-[#6366F1] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Otomatis (1 Blok)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSubtitle({
                        timelineMode: 'manual',
                        cues: scene.subtitle.cues ?? [],
                      })
                    }
                    className={`rounded px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isManual
                        ? 'bg-[#6366F1] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Cue Manual (Per Waktu)
                  </button>
                </div>
              </div>

              {/* Sorot Kata per Kata (Karaoke Narasi) */}
              <div className="space-y-2 rounded border border-[#242938] bg-[#0B0D12]/90 p-2.5">
                <label className="flex cursor-pointer items-start justify-between gap-2">
                  <div>
                    <span className="block text-[11px] font-semibold text-slate-200">
                      Ikuti Kata per Kata (Otomatis)
                    </span>
                    <span className="mt-0.5 block text-[10px] text-slate-400">
                      {scene.audio?.wordTimings?.length
                        ? 'Sinkron presisi waktu kata dari audio TTS'
                        : 'Mengikuti ritme durasi narasi / cue'}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(scene.subtitle.wordByWord)}
                    onChange={(e) => {
                      const next = e.target.checked;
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
                        (!scene.subtitle.maxWordsPerLine || scene.subtitle.maxWordsPerLine <= 0) &&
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
                      <div className="flex items-center gap-1.5">
                        {(['#FACC15', '#38BDF8', '#4ADE80', '#FB7185'] as const).map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onUpdateSubtitle({ activeWordColor: hex })}
                            title={`Pilih warna ${hex}`}
                            className={`h-5 w-5 rounded border transition-transform ${
                              (scene.subtitle.activeWordColor ?? '#FACC15').toLowerCase() ===
                              hex.toLowerCase()
                                ? 'scale-110 border-white'
                                : 'border-[#242938]'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Warna kata aktif kustom"
                          value={scene.subtitle.activeWordColor ?? '#FACC15'}
                          onChange={(e) => onUpdateSubtitle({ activeWordColor: e.target.value })}
                          className="h-6 w-8 cursor-pointer rounded border border-[#242938] bg-[#181C27]"
                        />
                      </div>
                    </div>

                    {!isManual && (
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="sub-ws-max-words"
                          className="text-[11px] text-slate-300"
                        >
                          Kata per Tampilan
                        </label>
                        <select
                          id="sub-ws-max-words"
                          value={scene.subtitle.maxWordsPerLine ?? 0}
                          onChange={(e) =>
                            onUpdateSubtitle({
                              maxWordsPerLine: parseInt(e.target.value, 10) || 0,
                            })
                          }
                          className="rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                        >
                          <option value={4}>4 kata</option>
                          <option value={6}>6 kata</option>
                          <option value={8}>8 kata</option>
                          <option value={10}>10 kata</option>
                          <option value={0}>Semua teks sekaligus</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Teks Subtitle Utama */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="sub-ws-text" className="text-[11px] font-medium text-slate-300">
                    {isManual ? 'Teks Cadangan / Master Dialog' : 'Teks Subtitle / Dialog'}
                  </label>
                  {scene.narrationText?.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSubtitle({
                          text: scene.narrationText.trim(),
                          enabled: true,
                        })
                      }
                      className="rounded border border-[#242938] bg-[#181C27] px-2 py-0.5 text-[10px] font-medium text-indigo-300 hover:border-[#6366F1]/60 whitespace-nowrap"
                    >
                      Salin dari Narasi
                    </button>
                  )}
                </div>
                <textarea
                  id="sub-ws-text"
                  rows={isManual ? 2 : 4}
                  value={scene.subtitle.text}
                  placeholder="Tulis atau salin teks subtitle adegan ini..."
                  onChange={(e) =>
                    onUpdateScene({
                      subtitle: { ...scene.subtitle, text: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#242938] bg-[#0B0D12] px-2.5 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              {/* Referensi Narasi & Aksi Pemecahan Cepat */}
              {scene.narrationText?.trim() && (
                <div className="space-y-1.5 border-t border-[#242938] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-400">
                      Referensi Narasi Adegan
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNarrationSelection('');
                        setNarrationSplitOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:border-[#6366F1]/60 whitespace-nowrap"
                    >
                      <Scissors className="h-3 w-3" />
                      <span>Pecah Narasi Manual</span>
                    </button>
                  </div>
                  <p className="line-clamp-3 rounded border border-[#242938] bg-[#0B0D12]/80 px-2.5 py-2 text-[11px] leading-relaxed text-slate-400">
                    {scene.narrationText}
                  </p>
                </div>
              )}

              {/* Daftar Cue Manual */}
              <div className="space-y-2.5 border-t border-[#242938] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Daftar Cue Timeline
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={handleAutoSplitSentences}
                      disabled={!scene.subtitle.text?.trim() && !scene.narrationText?.trim()}
                      title="Pecah otomatis kalimat teks/narasi menjadi cue berurutan"
                      className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-200 hover:border-[#6366F1]/50 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Sparkles className="h-3 w-3 text-indigo-300" />
                      <span>Pecah Kalimat</span>
                    </button>
                    {onSyncSubtitleWithAudio && (
                      <button
                        type="button"
                        onClick={onSyncSubtitleWithAudio}
                        disabled={!scene.narrationText?.trim() && !scene.audio?.src}
                        title="Sinkronkan cue subtitle, patokan sub, dan potongan shot dengan waktu audio VO"
                        className="inline-flex h-6 items-center gap-1 rounded border border-emerald-700/60 bg-emerald-950/40 px-2 text-[10px] font-medium text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-40 whitespace-nowrap"
                      >
                        <Captions className="h-3 w-3 text-emerald-300" />
                        <span>Sinkron ke Audio</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyCues}
                      disabled={cues.length === 0}
                      title="Salin semua cue adegan ini"
                      className="inline-flex h-6 items-center rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] text-slate-300 hover:bg-[#1E2433] disabled:opacity-40 whitespace-nowrap"
                    >
                      Salin
                    </button>
                    <button
                      type="button"
                      onClick={handlePasteCues}
                      disabled={clipboardCount === 0}
                      title="Tempel cue ke adegan ini"
                      className="inline-flex h-6 items-center rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] text-slate-300 hover:bg-[#1E2433] disabled:opacity-40 whitespace-nowrap"
                    >
                      Tempel
                    </button>
                    <button
                      type="button"
                      onClick={handleAddCueAtPlayhead}
                      className="inline-flex h-6 items-center gap-1 rounded bg-[#6366F1] px-2 text-[10px] font-semibold text-white hover:bg-[#4F46E5] whitespace-nowrap"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Cue</span>
                    </button>
                  </div>
                </div>

                {!isManual ? (
                  <div className="rounded border border-[#242938] bg-[#0B0D12]/80 p-3 text-[11px] text-slate-400">
                    <p>
                      Mode otomatis menampilkan seluruh teks di atas sepanjang adegan. Aktifkan Cue
                      Manual atau klik <strong className="text-slate-200">Pecah Kalimat</strong>{' '}
                      untuk mengatur waktu tampil per kalimat.
                    </p>
                  </div>
                ) : cues.length === 0 ? (
                  <div className="rounded border border-dashed border-[#242938] bg-[#0B0D12]/60 p-3 text-center text-[11px] text-slate-400">
                    Belum ada cue pada adegan ini. Klik <strong className="text-indigo-300">+ Cue</strong>{' '}
                    di waktu playhead atau gunakan <strong className="text-slate-200">Pecah Kalimat</strong>.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {cues.map((cue, idx) => {
                      const isActiveCue =
                        localTimeSec >= cue.start && localTimeSec < cue.end;
                      return (
                        <div
                          key={cue.id}
                          className={`space-y-1.5 rounded border p-2 transition-colors ${
                            isActiveCue
                              ? 'border-[#6366F1]/80 bg-[#6366F1]/10'
                              : 'border-[#242938] bg-[#0B0D12]/80'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onScrubLocal(cue.start)}
                              title={`Lompat playhead ke ${cue.start.toFixed(2)}s`}
                              className={`inline-flex h-6 items-center gap-1 rounded border px-1.5 font-mono text-[10px] tabular-nums transition-colors ${
                                isActiveCue
                                  ? 'border-[#6366F1] bg-[#6366F1] text-white'
                                  : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-[#6366F1]/60'
                              }`}
                            >
                              <Play className="h-2.5 w-2.5" />
                              <span>#{idx + 1}</span>
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={maxCueDuration}
                              step={0.05}
                              aria-label={`Waktu mulai cue ${idx + 1}`}
                              value={Number(cue.start.toFixed(2))}
                              onChange={(e) => {
                                const val = Math.max(0, Math.min(maxCueDuration, parseFloat(e.target.value) || 0));
                                onUpdateSubtitle({
                                  cues: cues.map((c) =>
                                    c.id === cue.id ? { ...c, start: val } : c
                                  ),
                                });
                              }}
                              className="h-6 w-16 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                            <span className="text-[10px] text-slate-500">→</span>
                            <input
                              type="number"
                              min={0}
                              max={maxCueDuration}
                              step={0.05}
                              aria-label={`Waktu selesai cue ${idx + 1}`}
                              value={Number(cue.end.toFixed(2))}
                              onChange={(e) => {
                                const val = Math.max(0, Math.min(maxCueDuration, parseFloat(e.target.value) || 0));
                                onUpdateSubtitle({
                                  cues: cues.map((c) =>
                                    c.id === cue.id ? { ...c, end: val } : c
                                  ),
                                });
                              }}
                              className="h-6 w-16 rounded border border-[#242938] bg-[#181C27] px-1.5 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                            />
                            <span className="font-mono text-[10px] tabular-nums text-slate-500">
                              {Math.max(0, cue.end - cue.start).toFixed(1)}s
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const removed = Math.max(0, cue.end - cue.start);
                                const nextCues = cues
                                  .filter((c) => c.id !== cue.id)
                                  .map((c) =>
                                    c.start >= cue.end
                                      ? {
                                          ...c,
                                          start: Math.max(0, Math.round((c.start - removed) * 100) / 100),
                                          end: Math.max(0, Math.round((c.end - removed) * 100) / 100),
                                        }
                                      : c
                                  );
                                onUpdateSubtitle({ cues: nextCues });
                              }}
                              title="Hapus cue dan rapatkan cue berikutnya (ripple)"
                              aria-label={`Hapus cue ${idx + 1}`}
                              className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-rose-950/60 hover:text-rose-300"
                            >
                              ×
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={cue.text}
                            onChange={(e) =>
                              onUpdateSubtitle({
                                cues: cues.map((c) =>
                                  c.id === cue.id ? { ...c, text: e.target.value } : c
                                ),
                              })
                            }
                            placeholder="Teks subtitle pada rentang waktu ini"
                            className="w-full rounded border border-[#242938] bg-[#181C27]/70 px-2 py-1 text-[11px] leading-snug text-slate-100 focus:border-[#6366F1] focus:outline-none"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: POSISI & SAFE ZONE */}
          {subTab === 'position' && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                    <Smartphone className="h-3.5 w-3.5 text-indigo-300" />
                    <span>Preset Safe Zone {project.aspectRatio}</span>
                  </span>
                  <button
                    type="button"
                    onClick={onToggleSafeZones}
                    aria-pressed={showSafeZones}
                    className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium transition-colors whitespace-nowrap ${
                      showSafeZones
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                        : 'border-[#242938] bg-[#181C27] text-slate-300 hover:text-white'
                    }`}
                  >
                    <Frame className="h-3 w-3" />
                    <span>{showSafeZones ? 'Sembunyikan Safe' : 'Tampilkan Safe'}</span>
                  </button>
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
                        className={`rounded border px-2.5 py-2 text-left transition-colors ${
                          isActive
                            ? 'border-[#6366F1] bg-[#6366F1]/15 text-indigo-100'
                            : 'border-[#242938] bg-[#0B0D12] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <span className="block text-[11px] font-semibold">{preset.label}</span>
                        <span className="block text-[10px] text-slate-500">{preset.scope}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] leading-snug text-slate-500">
                  Klik dan geser kotak subtitle di monitor atau tarik 8 titik tepinya untuk mengatur
                  lebar/tinggi secara langsung.
                </p>
              </div>

              <div className="space-y-3 border-t border-[#242938] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Koordinat &amp; Ukuran Kotak
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateSubtitle({ widthPct: 0, heightPct: 0 })}
                    className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-[#6366F1]/50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset Otomatis</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">Posisi X</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {(scene.subtitle?.xPct ?? 50).toFixed(0)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      step={1}
                      value={scene.subtitle.xPct}
                      onChange={(e) => onUpdateSubtitle({ xPct: parseFloat(e.target.value) })}
                      className="w-full accent-[#6366F1]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">Posisi Y</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {(scene.subtitle?.yPct ?? 83).toFixed(0)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      step={1}
                      value={scene.subtitle.yPct}
                      onChange={(e) => onUpdateSubtitle({ yPct: parseFloat(e.target.value) })}
                      className="w-full accent-[#6366F1]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">Lebar Kotak</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {scene.subtitle.widthPct && scene.subtitle.widthPct > 0
                          ? `${scene.subtitle.widthPct.toFixed(0)}%`
                          : 'Auto'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={96}
                      step={1}
                      value={scene.subtitle.widthPct ?? 0}
                      onChange={(e) => onUpdateSubtitle({ widthPct: parseFloat(e.target.value) })}
                      className="w-full accent-[#6366F1]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">Tinggi Kotak</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {scene.subtitle.heightPct && scene.subtitle.heightPct > 0
                          ? `${scene.subtitle.heightPct.toFixed(0)}%`
                          : 'Auto'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={1}
                      value={scene.subtitle.heightPct ?? 0}
                      onChange={(e) => onUpdateSubtitle({ heightPct: parseFloat(e.target.value) })}
                      className="w-full accent-[#6366F1]"
                    />
                  </div>
                </div>
              </div>

              {/* Sinkronisasi Global */}
              <div className="space-y-2.5 border-t border-[#242938] pt-3">
                <label className="flex items-center justify-between gap-3 rounded border border-[#242938] bg-[#0B0D12] px-3 py-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
                    <Globe className="h-3.5 w-3.5 text-indigo-300" />
                    <span>Sinkronkan Posisi &amp; Gaya Global</span>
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
                <button
                  type="button"
                  onClick={onApplySubtitleGlobal}
                  className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-3 text-[11px] font-semibold text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200"
                >
                  <Globe className="h-3.5 w-3.5 text-indigo-300" />
                  <span>Terapkan Posisi, Ukuran &amp; Gaya ke Semua Adegan</span>
                </button>
              </div>
            </>
          )}

          {/* TAB 3: GAYA & TAMPILAN */}
          {subTab === 'style' && (
            <>
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-slate-200">Preset Gaya</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {STYLE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => onUpdateSubtitle(preset.patch)}
                      className="rounded border border-[#242938] bg-[#0B0D12] px-2 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 border-t border-[#242938] pt-3">
                <span className="block text-[11px] font-semibold text-slate-200">Tipografi</span>
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-slate-400">Ukuran Font</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {scene.subtitle.fontSize}px
                    </span>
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
                    className="w-full accent-[#6366F1]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Jenis Huruf</label>
                    <select
                      value={scene.subtitle.fontFamily}
                      onChange={(e) =>
                        onUpdateSubtitle({
                          fontFamily: e.target.value as 'serif' | 'sans' | 'mono',
                        })
                      }
                      className="w-full rounded border border-[#242938] bg-[#0B0D12] px-2 py-1.5 text-slate-100 focus:border-[#6366F1] focus:outline-none"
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
                      className="w-full rounded border border-[#242938] bg-[#0B0D12] px-2 py-1.5 text-slate-100 focus:border-[#6366F1] focus:outline-none"
                    >
                      <option value="left">Rata Kiri</option>
                      <option value="center">Tengah</option>
                      <option value="right">Rata Kanan</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">Format Teks</span>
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
                          onClick={() => onUpdateSubtitle({ [key]: !active } as Partial<SubtitleConfig>)}
                          aria-pressed={active}
                          title={label}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded border transition-colors ${
                            active
                              ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                              : 'border-[#242938] bg-[#0B0D12] text-slate-300 hover:bg-[#181C27]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#242938] pt-3">
                <span className="block text-[11px] font-semibold text-slate-200">
                  Warna &amp; Latar
                </span>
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
                          className={`rounded border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                              : 'border-[#242938] bg-[#0B0D12] text-slate-300 hover:bg-[#181C27]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Warna Teks</label>
                    <input
                      type="color"
                      value={scene.subtitle.textColor}
                      onChange={(e) => onUpdateSubtitle({ textColor: e.target.value })}
                      className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#0B0D12]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Warna Latar</label>
                    <input
                      type="color"
                      value={scene.subtitle.bgColor}
                      onChange={(e) => onUpdateSubtitle({ bgColor: e.target.value })}
                      className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#0B0D12]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                      <span>Opasitas</span>
                      <span className="font-mono tabular-nums text-slate-200">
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
                      className="mt-1.5 w-full accent-[#6366F1]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded border border-[#242938] bg-[#0B0D12] px-2.5 py-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-200">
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
                      className="h-3.5 w-3.5 accent-[#6366F1]"
                    />
                    <span>Sorot Kata Aktif (Kata per Kata)</span>
                  </label>
                  <input
                    type="color"
                    aria-label="Warna kata aktif"
                    title="Warna kata aktif saat diucapkan"
                    value={scene.subtitle.activeWordColor ?? '#FACC15'}
                    onChange={(e) =>
                      onUpdateSubtitle({
                        activeWordColor: e.target.value,
                        wordByWord: true,
                      })
                    }
                    className="h-7 w-10 cursor-pointer rounded border border-[#242938] bg-[#181C27]"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-[#242938] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Border &amp; Sudut Kotak
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={scene.subtitle.borderEnabled ?? ((scene.subtitle.borderWidth ?? 0) > 0)}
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
                    <span>Gunakan border</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Gaya Border</label>
                    <select
                      value={scene.subtitle.borderStyle ?? 'solid'}
                      onChange={(e) =>
                        onUpdateSubtitle({ borderStyle: e.target.value as ObjectBorderStyle })
                      }
                      className="h-8 w-full rounded border border-[#242938] bg-[#0B0D12] px-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                    >
                      {OBJECT_BORDER_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                      <span>Padding Dalam</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {Math.round(scene.subtitle.padding ?? 18)}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={64}
                      step={2}
                      value={scene.subtitle.padding ?? 18}
                      onChange={(e) =>
                        onUpdateSubtitle({ padding: parseFloat(e.target.value) })
                      }
                      className="mt-1.5 w-full accent-[#6366F1]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Warna Border</label>
                    <input
                      type="color"
                      value={scene.subtitle.borderColor ?? '#F1F5F9'}
                      onChange={(e) => onUpdateSubtitle({ borderColor: e.target.value })}
                      className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#0B0D12]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                      <span>Opasitas Border</span>
                      <span className="font-mono tabular-nums text-slate-200">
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
                      className="mt-1.5 w-full accent-[#6366F1]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                      <span>Ketebalan Border</span>
                      <span className="font-mono tabular-nums text-slate-200">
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
                      className="mt-1.5 w-full accent-[#6366F1]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                      <span>Radius Sudut</span>
                      <span className="font-mono tabular-nums text-slate-200">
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
                      className="mt-1.5 w-full accent-[#6366F1]"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-[#242938] pt-3">
                <button
                  type="button"
                  onClick={handleApplyStyleToAll}
                  className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-3 text-[11px] font-semibold text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-200"
                >
                  <Copy className="h-3.5 w-3.5 text-indigo-300" />
                  <span>Terapkan Gaya Subtitle ke Semua Adegan</span>
                </button>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Modal: Pecah Narasi Manual */}
      {narrationSplitOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pecah Narasi Manual"
            className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-3 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setNarrationSplitOpen(false);
            }}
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
                <div className="mb-3 rounded border border-[#242938] bg-[#0B0D12] p-2.5">
                  <audio
                    ref={narrationAudioRef}
                    src={scene.audio.src}
                    loop
                    onEnded={() => setNarrationPlaying(false)}
                    onPlay={(e) => {
                      registerSingleAudioElement('subtitle-pane-narration', e.currentTarget, () =>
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
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-200 hover:bg-[#1E2433]"
                      aria-label={narrationPlaying ? 'Jeda narasi' : 'Putar narasi'}
                    >
                      {narrationPlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-slate-300">
                        Dengarkan narasi adegan
                      </p>
                      <p className="font-mono text-[10px] tabular-nums text-slate-500">
                        Durasi {(scene.audio?.durationSec ?? 0).toFixed(1)}s
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded border border-[#242938] bg-[#0B0D12]">
                <div className="flex items-center justify-between gap-2 border-b border-[#242938] px-2.5 py-1.5">
                  <span className="text-[11px] font-medium text-slate-400">
                    Narasi lengkap adegan
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-slate-500">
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
                          const start =
                            cues.length > 0
                              ? Math.round((cues[cues.length - 1].end + 0.05) * 100) / 100
                              : 0;
                          const end = Math.min(maxCueDuration, Math.round((start + 2) * 100) / 100);
                          const newCue = {
                            id: `cue-${Date.now()}`,
                            start,
                            end: Math.max(start + 0.1, end),
                            text: narrationSelection,
                          };
                          onUpdateSubtitle({
                            cues: [...cues, newCue].sort((a, b) => a.start - b.start),
                            timelineMode: 'manual',
                            enabled: true,
                          });
                          setNarrationSelection('');
                        }}
                        className="rounded border border-[#6366F1]/60 bg-[#6366F1]/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-[#6366F1]/25"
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
