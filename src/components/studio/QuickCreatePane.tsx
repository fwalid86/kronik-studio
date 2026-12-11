import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Captions,
  Check,
  Clapperboard,
  Download,
  FileText,
  Film,
  Layers,
  Loader2,
  Mic,
  Music,
  Newspaper,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  AiImageProviderId,
  AspectRatioMode,
  FreeImageProviderId,
  NarrationStyleId,
  NewsKronikMode,
  NewsStoryboardSource,
  ProviderStatus,
  TtsProviderId,
  VisualSourceMode,
} from '../../shared/comicTypes';
import { NARRATION_STYLES } from '../../shared/narrationStyles';
import { interpretQuickPromptDirectives } from '../../shared/quickPromptDirectives';

export type QuickPipelineStageId =
  | 'narration'
  | 'voiceover'
  | 'subtitle'
  | 'shots'
  | 'animation'
  | 'audio';

export type QuickStageStatus = 'pending' | 'running' | 'done' | 'error' | 'cancelled';

export interface QuickPipelineStageState {
  id: QuickPipelineStageId;
  order: string;
  title: string;
  subtitle: string;
  status: QuickStageStatus;
  percent: number;
  detail: string;
  activity?: string;
  progressLabel?: string;
  elapsedSec?: number;
}

export interface QuickCreateConfig {
  topic: string;
  style: string;
  aspectRatio: AspectRatioMode;
  sceneCount: number;
  narrationStyle?: NarrationStyleId;
  ttsProvider?: TtsProviderId;
  ttsVoice?: string;
  visualMode?: VisualSourceMode;
  aiImageProvider?: AiImageProviderId;
  freeImageProvider?: FreeImageProviderId;
  includeNewsPhotos?: boolean;
  newsAutoResearch?: boolean;
  newsDateFrom?: string;
  newsDateTo?: string;
  newsMode?: NewsKronikMode;
  newsIncludeTrendCard?: boolean;
  newsArticles?: NewsStoryboardSource[];
}

export interface QuickPreviewStats {
  sceneCount: number;
  shotCount: number;
  visualReadyCount: number;
  visualTotalCount: number;
  ttsReadyCount: number;
  ttsTotalCount: number;
  hasBgm: boolean;
}

interface QuickCreatePaneProps {
  providers: ProviderStatus | null;
  running: boolean;
  stages: QuickPipelineStageState[];
  overallPercent: number;
  elapsedSec: number;
  errorMessage: string | null;
  createdProjectTitle: string | null;
  previewReady: boolean;
  previewStats: QuickPreviewStats | null;
  previewStageNode: ReactNode;
  previewAspectRatio: AspectRatioMode;
  isPlaying: boolean;
  globalTimeSec: number;
  totalDurationSec: number;
  sceneLabels: Array<{ index: number; title: string; startSec: number }>;
  activeSceneIndex: number;
  repairingMissing: boolean;
  renderRunning: boolean;
  renderProgress: number;
  renderMessage: string | null;
  renderEtaSec: number | null;
  resultVideoUrl: string | null;
  resultFormat: 'mp4' | 'webm';
  attachedNewsSources?: NewsStoryboardSource[];
  attachedNewsTopic?: string | null;
  attachedNewsPresetId?: number;
  attachedNewsMode?: NewsKronikMode;
  onRemoveAttachedNewsSource?: (url: string) => void;
  onClearAttachedNewsSources?: () => void;
  onOpenNewsPicker?: () => void;
  onStartPipeline: (config: QuickCreateConfig) => void;
  onCancelPipeline: () => void;
  onTogglePlay: () => void;
  onSeekGlobal: (sec: number) => void;
  onSelectScene: (index: number) => void;
  onRepairMissing: () => void;
  onStartManualRender: (format: 'mp4' | 'webm', quality: 'standard' | 'hd') => void;
  onCancelManualRender: () => void;
  onOpenInStudio: () => void;
  onDownloadSrt: () => void;
}

const STYLE_OPTIONS = [
  { value: '', label: 'Otomatis (Sesuai Topik)' },
  { value: 'investigatif', label: 'Investigatif & Kronologi Data' },
  { value: 'sejarah', label: 'Dokumenter Sejarah' },
  { value: 'komik', label: 'Komik Sinematik' },
  { value: 'edukasi', label: 'Edukasi & Penjelasan Data' },
];

const TOPIC_EXAMPLES = [
  {
    label: 'Investigatif',
    topic:
      'Kronologi lengkap kasus pencurian lukisan Mona Lisa tahun 1911 beserta fakta dan rute penyelundupannya',
    style: 'investigatif',
  },
  {
    label: 'Sejarah',
    topic:
      'Bagaimana pala dari Kepulauan Banda memicu perebutan kekuasaan dunia pada abad ke-17',
    style: 'sejarah',
  },
  {
    label: 'Edukasi Data',
    topic:
      'Mengapa palung Mariana lebih dalam dari tinggi Gunung Everest dan fakta ekstrem di dasarnya',
    style: 'edukasi',
  },
  {
    label: 'Berita Terkini',
    topic:
      'Sorotan berita terkini Indonesia hari ini dan dampaknya bagi masyarakat',
    style: 'investigatif',
  },
];

function formatDurationClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatPreciseClock(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function StageIcon({ id }: { id: QuickPipelineStageId }) {
  switch (id) {
    case 'narration':
      return <PenLine className="h-4 w-4" />;
    case 'voiceover':
      return <Mic className="h-4 w-4" />;
    case 'subtitle':
      return <Captions className="h-4 w-4" />;
    case 'shots':
      return <Layers className="h-4 w-4" />;
    case 'animation':
      return <Clapperboard className="h-4 w-4" />;
    case 'audio':
      return <Music className="h-4 w-4" />;
  }
}

function statusTextLabel(status: QuickStageStatus): string {
  switch (status) {
    case 'running':
      return 'Berjalan';
    case 'done':
      return 'Selesai';
    case 'error':
      return 'Gagal';
    case 'cancelled':
      return 'Dibatalkan';
    default:
      return 'Menunggu';
  }
}

export function QuickCreatePane({
  providers,
  running,
  stages,
  overallPercent,
  elapsedSec,
  errorMessage,
  createdProjectTitle,
  previewReady,
  previewStats,
  previewStageNode,
  previewAspectRatio,
  isPlaying,
  globalTimeSec,
  totalDurationSec,
  sceneLabels,
  activeSceneIndex,
  repairingMissing,
  renderRunning,
  renderProgress,
  renderMessage,
  renderEtaSec,
  resultVideoUrl,
  resultFormat,
  attachedNewsSources = [],
  attachedNewsTopic,
  attachedNewsPresetId = 0,
  attachedNewsMode,
  onRemoveAttachedNewsSource,
  onClearAttachedNewsSources,
  onOpenNewsPicker,
  onStartPipeline,
  onCancelPipeline,
  onTogglePlay,
  onSeekGlobal,
  onSelectScene,
  onRepairMissing,
  onStartManualRender,
  onCancelManualRender,
  onOpenInStudio,
  onDownloadSrt,
}: QuickCreatePaneProps) {
  const [topic, setTopic] = useState('');
  const [style, setStyle] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('9:16');
  const [sceneCount, setSceneCount] = useState(4);
  const [narrationStyle, setNarrationStyle] = useState<NarrationStyleId | 'auto'>('auto');
  const [voiceSelection, setVoiceSelection] = useState<string>('auto');
  const [visualMode, setVisualMode] = useState<VisualSourceMode>('auto');
  const [aiImageProvider, setAiImageProvider] = useState<AiImageProviderId>('pollinations-flux');
  const [freeImageProvider, setFreeImageProvider] = useState<FreeImageProviderId>('auto');
  const [includeNewsPhotos, setIncludeNewsPhotos] = useState(true);
  const [newsAutoResearch, setNewsAutoResearch] = useState(false);
  const [newsDateFrom, setNewsDateFrom] = useState('');
  const [newsDateTo, setNewsDateTo] = useState('');
  const [newsMode, setNewsMode] = useState<NewsKronikMode>('auto');
  const [newsIncludeTrendCard, setNewsIncludeTrendCard] = useState(true);
  const [showOptions, setShowOptions] = useState(false);

  const [renderFormat, setRenderFormat] = useState<'mp4' | 'webm'>('mp4');
  const [renderQuality, setRenderQuality] = useState<'standard' | 'hd'>('standard');
  const [previewTab, setPreviewTab] = useState<'live' | 'rendered'>('live');

  useEffect(() => {
    if (!attachedNewsPresetId) return;
    if (attachedNewsTopic) {
      setTopic(attachedNewsTopic);
    }
    if (attachedNewsMode) {
      setNewsMode(attachedNewsMode);
    }
    setStyle('investigatif');
    setIncludeNewsPhotos(true);
    setNewsAutoResearch(true);
    setFreeImageProvider('news-auto');
  }, [attachedNewsPresetId, attachedNewsTopic, attachedNewsMode]);

  const hasStarted =
    running || stages.some((st) => st.status !== 'pending') || previewReady || Boolean(resultVideoUrl);

  const canSubmit =
    (topic.trim().length >= 3 || attachedNewsSources.length > 0) &&
    !running &&
    !renderRunning &&
    !repairingMissing;

  const detectedPromptDirectives = interpretQuickPromptDirectives(topic);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setPreviewTab('live');
    const resolvedTopic =
      topic.trim() ||
      attachedNewsSources
        .map((s) => s.title)
        .slice(0, 2)
        .join(' — ');
    const promptDir = interpretQuickPromptDirectives(resolvedTopic);
    const resolvedVisualMode: VisualSourceMode =
      visualMode !== 'auto' ? visualMode : promptDir.visualMode ?? 'auto';
    const usingNewsResearch =
      resolvedVisualMode === 'ai-only'
        ? false
        : newsAutoResearch || attachedNewsSources.length > 0;
    const [pickedTtsProv, pickedTtsVoice] =
      voiceSelection !== 'auto' && voiceSelection.includes('::')
        ? (voiceSelection.split('::') as [TtsProviderId, string])
        : [undefined, undefined];

    onStartPipeline({
      topic: resolvedTopic,
      style: style || promptDir.style || '',
      aspectRatio: promptDir.aspectRatio ?? aspectRatio,
      sceneCount: promptDir.sceneCount ?? sceneCount,
      narrationStyle:
        narrationStyle === 'auto' ? promptDir.narrationStyle : narrationStyle,
      ttsProvider: pickedTtsProv ?? promptDir.ttsProvider,
      ttsVoice: pickedTtsVoice ?? promptDir.ttsVoice,
      visualMode: resolvedVisualMode,
      aiImageProvider: promptDir.aiImageProvider ?? aiImageProvider,
      freeImageProvider:
        resolvedVisualMode === 'ai-only'
          ? 'auto'
          : promptDir.freeImageProvider ?? freeImageProvider,
      includeNewsPhotos:
        resolvedVisualMode === 'ai-only' ? false : includeNewsPhotos,
      newsAutoResearch: usingNewsResearch,
      newsDateFrom: newsDateFrom.trim() || undefined,
      newsDateTo: newsDateTo.trim() || undefined,
      newsMode: usingNewsResearch ? newsMode : undefined,
      newsIncludeTrendCard: usingNewsResearch ? newsIncludeTrendCard : undefined,
      newsArticles:
        resolvedVisualMode === 'ai-only'
          ? undefined
          : attachedNewsSources.length > 0
            ? attachedNewsSources
            : undefined,
    });
  };

  const activeStage = stages.find((st) => st.status === 'running');
  const aiConfigured = providers?.aiWriterConfigured ?? true;

  const missingVisuals = previewStats
    ? Math.max(0, previewStats.visualTotalCount - previewStats.visualReadyCount)
    : 0;
  const missingTts = previewStats
    ? Math.max(0, previewStats.ttsTotalCount - previewStats.ttsReadyCount)
    : 0;
  const hasPartialMissing = missingVisuals > 0 || missingTts > 0;

  const showRenderedPlayer = Boolean(resultVideoUrl) && previewTab === 'rendered';

  return (
    <div className="studio-scroll flex-1 overflow-y-auto bg-[#090B10] px-4 py-6 sm:px-8 lg:py-8">
      <div className="mx-auto max-w-[1320px]">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Simple Topic Form */}
          <section
            aria-label="Buat preview video otomatis dari topik"
            className="rounded-xl border border-[#242938] bg-[#11141C] p-6 sm:p-7 lg:col-span-5"
          >
            <div className="space-y-2">
              <p className="text-xs font-medium text-indigo-300">
                Mode Simpel · Otomatis hingga Preview
              </p>
              <h1
                style={{ textWrap: 'balance' }}
                className="font-serif text-3xl font-semibold tracking-tight text-slate-50 sm:text-[34px] sm:leading-[1.12]"
              >
                Satu Topik, Siap Dipreview.
              </h1>
              <p className="text-sm leading-relaxed text-slate-400">
                Masukkan topik cerita atau investigasi. Sistem akan menulis narasi, membuat voiceover lebih dulu, memecah narasi menjadi subtitle akurat, merancang pergantian shot dan objek sisipan kontekstual dengan AI mengikuti pecahan subtitle, mengisi visual serta animasi, lalu memasang musik latar agar Anda bisa memutar preview dulu sebelum memutuskan render.
              </p>
            </div>

            {!aiConfigured && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Layanan AI penulisan naskah belum aktif di server. Pastikan kunci API AI sudah terpasang agar pembuatan otomatis berjalan penuh.
                </span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="quick-topic-input"
                  className="mb-2 block text-xs font-semibold text-slate-200"
                >
                  Topik Video
                </label>
                <textarea
                  id="quick-topic-input"
                  rows={4}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  disabled={running}
                  placeholder="Contoh: Misteri D.B. Cooper, buat gaya komik jangan pakai foto asli, pakai suara pria, 5 adegan..."
                  className="w-full resize-none rounded-lg border border-[#242938] bg-[#090B10] px-3.5 py-3 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 focus-visible:border-[#6366F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/40 disabled:opacity-60"
                />
                {detectedPromptDirectives.summaryNotes.length > 0 && (
                  <div className="mt-2 rounded-md border border-[#6366F1]/35 bg-[#131826] px-3 py-2 text-[11px] leading-relaxed text-indigo-200">
                    <span className="font-semibold text-indigo-300">Instruksi terdeteksi: </span>
                    <span>{detectedPromptDirectives.summaryNotes.join(' · ')}</span>
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-400">
                  <span className="text-slate-500">Contoh cepat:</span>
                  {TOPIC_EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      disabled={running}
                      onClick={() => {
                        setTopic(ex.topic);
                        setStyle(ex.style);
                      }}
                      className="text-left text-indigo-300 underline-offset-4 transition-colors hover:text-indigo-200 hover:underline disabled:opacity-50"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Compact Ratio & Options Toggle */}
              <div className="space-y-3 border-t border-[#242938] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 rounded-lg border border-[#242938] bg-[#090B10] p-1">
                    {(
                      [
                        { id: '9:16', label: '9:16 Vertikal' },
                        { id: '16:9', label: '16:9 Lanskap' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={running}
                        onClick={() => setAspectRatio(opt.id)}
                        className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          aspectRatio === opt.id
                            ? 'bg-[#1B2030] text-slate-100'
                            : 'text-slate-400 hover:text-slate-200'
                        } disabled:opacity-50`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowOptions((v) => !v)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-300 transition-colors hover:bg-[#181C27] hover:text-slate-100 whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                    <span>{showOptions ? 'Sembunyikan Opsi' : 'Opsi Gaya & Adegan'}</span>
                  </button>
                </div>

                {/* Sumber Foto & Berita Terkini + Riset Kronik */}
                <div className="space-y-3 rounded-lg border border-[#242938] bg-[#090B10] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="quick-free-img-provider"
                      className="text-xs font-medium text-slate-300"
                    >
                      Sumber Foto &amp; Berita (berbasis narasi)
                    </label>
                    {onOpenNewsPicker && (
                      <button
                        type="button"
                        disabled={running}
                        onClick={onOpenNewsPicker}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#6366F1]/50 bg-[#6366F1]/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 transition-colors hover:bg-[#6366F1]/25 disabled:opacity-50"
                      >
                        <Newspaper className="h-3.5 w-3.5" />
                        <span>
                          {attachedNewsSources.length > 0
                            ? `Ubah Berita (${attachedNewsSources.length})`
                            : 'Pilih Berita'}
                        </span>
                      </button>
                    )}
                  </div>

                  {attachedNewsSources.length > 0 && (
                    <div className="space-y-1.5 rounded-md border border-[#6366F1]/40 bg-[#131826] p-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-indigo-200">
                          {attachedNewsSources.length} artikel berita terverifikasi siap diriset
                        </span>
                        {onClearAttachedNewsSources && (
                          <button
                            type="button"
                            disabled={running}
                            onClick={onClearAttachedNewsSources}
                            className="text-slate-400 hover:text-slate-200"
                          >
                            Hapus semua
                          </button>
                        )}
                      </div>
                      <ul className="space-y-1">
                        {attachedNewsSources.map((src) => (
                          <li
                            key={src.url}
                            className="flex items-start justify-between gap-2 rounded border border-[#242938] bg-[#0D1017] px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-slate-100">{src.title}</p>
                              <p className="truncate text-[10px] text-slate-400">
                                {src.sourceLabel}
                                {src.publishedAt ? ` · ${src.publishedAt.slice(0, 10)}` : ''}
                                {src.images && src.images.length > 0
                                  ? ` · ${src.images.length} foto artikel`
                                  : ''}
                              </p>
                            </div>
                            {onRemoveAttachedNewsSource && (
                              <button
                                type="button"
                                disabled={running}
                                onClick={() => onRemoveAttachedNewsSource(src.url)}
                                aria-label={`Hapus ${src.title}`}
                                className="mt-0.5 text-slate-500 hover:text-rose-300"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <select
                      id="quick-free-img-provider"
                      value={freeImageProvider}
                      onChange={(e) => setFreeImageProvider(e.target.value as FreeImageProviderId)}
                      disabled={running}
                      className="h-9 w-full rounded-md border border-[#242938] bg-[#11141C] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                    >
                      {(providers?.freeImage ?? [
                        { id: 'auto', label: 'Auto · Semua Sumber Gratis (Multi-Provider)', envVar: undefined, configured: true },
                        { id: 'news-auto', label: 'Berita Terkini ID & Dunia (Foto Artikel Berita)', envVar: undefined, configured: true },
                        { id: 'news-id', label: 'Berita Indonesia (Kompas, Detik, Tirto, Tempo...)', envVar: undefined, configured: true },
                        { id: 'news-global', label: 'Berita Dunia (BBC, AP News, CNA, NYTimes...)', envVar: undefined, configured: true },
                      ]).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                          {!p.configured && p.envVar ? ` (Perlu ${p.envVar})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!freeImageProvider.startsWith('news-') && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300 select-none">
                      <input
                        type="checkbox"
                        checked={includeNewsPhotos}
                        disabled={running}
                        onChange={(e) => setIncludeNewsPhotos(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-[#242938] bg-[#11141C] accent-[#6366F1]"
                      />
                      <span>Sertakan foto dari berita terkini (ID &amp; Dunia) bila cocok dengan narasi</span>
                    </label>
                  )}

                  {attachedNewsSources.length === 0 && (
                    <div className="space-y-2 border-t border-[#242938] pt-2">
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300 select-none">
                        <input
                          type="checkbox"
                          checked={newsAutoResearch}
                          disabled={running}
                          onChange={(e) => setNewsAutoResearch(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-[#242938] bg-[#11141C] accent-[#6366F1]"
                        />
                        <span>Riset berita lengkap otomatis (baca artikel &amp; fakta sebelum menulis naskah)</span>
                      </label>

                      {newsAutoResearch && (
                        <div className="flex flex-wrap items-center gap-2 pl-5 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3 text-indigo-400" />
                            <span>Periode berita:</span>
                          </span>
                          <input
                            type="date"
                            aria-label="Tanggal mulai riset berita"
                            value={newsDateFrom}
                            disabled={running}
                            onChange={(e) => setNewsDateFrom(e.target.value)}
                            className="rounded border border-[#242938] bg-[#11141C] px-2 py-1 text-[11px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
                          />
                          <span>s/d</span>
                          <input
                            type="date"
                            aria-label="Tanggal akhir riset berita"
                            value={newsDateTo}
                            disabled={running}
                            onChange={(e) => setNewsDateTo(e.target.value)}
                            className="rounded border border-[#242938] bg-[#11141C] px-2 py-1 text-[11px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {(newsAutoResearch || attachedNewsSources.length > 0) && (
                    <div className="space-y-1 border-t border-[#242938] pt-2">
                      <label
                        htmlFor="quick-news-mode"
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Mode Pengolahan Berita
                      </label>
                      <select
                        id="quick-news-mode"
                        value={newsMode}
                        disabled={running}
                        onChange={(e) => setNewsMode(e.target.value as NewsKronikMode)}
                        className="h-8 w-full rounded-md border border-[#242938] bg-[#11141C] px-2.5 text-[11px] text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        <option value="auto">Otomatis · Gabungkan Fakta &amp; Foto Artikel</option>
                        <option value="chronology">Timeline Kronologi Ketat (Awal → Terbaru)</option>
                        <option value="multi-perspective">Multi-Sudut Pandang (Bandingkan Beberapa Media)</option>
                        <option value="daily-digest">Rangkuman Berita Harian (Format News Briefing)</option>
                      </select>
                    </div>
                  )}
                </div>

                {showOptions && (
                  <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="quick-style-select"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Gaya Video
                      </label>
                      <select
                        id="quick-style-select"
                        value={style}
                        onChange={(e) => setStyle(e.target.value)}
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        {STYLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="quick-scene-count"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Jumlah Adegan
                      </label>
                      <select
                        id="quick-scene-count"
                        value={sceneCount}
                        onChange={(e) => setSceneCount(Number(e.target.value))}
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        <option value={3}>3 Adegan (± 25 detik)</option>
                        <option value={4}>4 Adegan (± 35 detik)</option>
                        <option value={6}>6 Adegan (± 55 detik)</option>
                        <option value={8}>8 Adegan (± 75 detik)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="quick-narration-style"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Gaya Narasi / Intonasi
                      </label>
                      <select
                        id="quick-narration-style"
                        value={narrationStyle}
                        onChange={(e) =>
                          setNarrationStyle(e.target.value as NarrationStyleId | 'auto')
                        }
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        <option value="auto">Otomatis (Ikuti Prompt &amp; Topik)</option>
                        {NARRATION_STYLES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label} ({st.badge})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="quick-tts-voice"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Suara Narator AI (Voiceover)
                      </label>
                      <select
                        id="quick-tts-voice"
                        value={voiceSelection}
                        onChange={(e) => setVoiceSelection(e.target.value)}
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        <option value="auto">Otomatis (Ikuti Prompt · Pria/Wanita)</option>
                        {(providers?.tts ?? [
                          {
                            id: 'edge-tts' as const,
                            label: 'Edge Neural TTS',
                            free: true,
                            configured: true,
                            voices: [
                              { id: 'id-ID-ArdiNeural', label: 'Indonesia · Ardi (Pria Natural)' },
                              { id: 'id-ID-GadisNeural', label: 'Indonesia · Gadis (Wanita Natural)' },
                            ],
                          },
                        ])
                          .filter((prov) => prov.configured)
                          .flatMap((prov) => {
                            const tag =
                              prov.id === 'gemini-tts-expressive'
                                ? 'Google Ekspresif · Gratis'
                                : prov.id === 'gemini-tts'
                                  ? 'Google Natural · Gratis'
                                  : prov.id === 'edge-tts'
                                    ? 'Edge Neural · Gratis'
                                    : prov.id;
                            return prov.voices.map((v) => (
                              <option key={`${prov.id}::${v.id}`} value={`${prov.id}::${v.id}`}>
                                {v.label} ({tag})
                              </option>
                            ));
                          })}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="quick-visual-mode"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Jenis Sumber Visual
                      </label>
                      <select
                        id="quick-visual-mode"
                        value={visualMode}
                        onChange={(e) => setVisualMode(e.target.value as VisualSourceMode)}
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        <option value="auto">Otomatis (Ikuti Prompt &amp; Topik)</option>
                        <option value="ai-only">Ilustrasi AI / Komik Penuh (Tanpa Foto Asli)</option>
                        <option value="real-photo-only">Foto Nyata / Arsip / Berita Saja</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="quick-ai-img-provider"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Generator Gambar AI (Ilustrasi / Komik)
                      </label>
                      <select
                        id="quick-ai-img-provider"
                        value={aiImageProvider}
                        onChange={(e) => setAiImageProvider(e.target.value as AiImageProviderId)}
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        {(providers?.aiImage ?? [{ id: 'pollinations-flux', label: 'Pollinations · Flux (Gratis · Tanpa Key)', envVar: undefined, configured: true }]).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                            {!p.configured && p.envVar ? ` (Perlu ${p.envVar})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Single Dominant Action */}
              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#6366F1] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#4F46E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] focus-visible:ring-offset-2 focus-visible:ring-offset-[#11141C] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  {running ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Menyiapkan Preview...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      <span>Buat Preview Video</span>
                    </>
                  )}
                </button>

                {running && (
                  <button
                    type="button"
                    onClick={onCancelPipeline}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#242938] bg-[#181C27] px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/40 hover:text-rose-200 whitespace-nowrap shrink-0"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Batalkan Proses</span>
                  </button>
                )}
              </div>

              {!showOptions && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{sceneCount} adegan</span>
                  <span aria-hidden="true">·</span>
                  <span>Voiceover & musik latar otomatis</span>
                  <span aria-hidden="true">·</span>
                  <span>Render manual setelah preview</span>
                </div>
              )}
            </form>
          </section>

          {/* Right Column: Live 5-Stage Progress + Interactive Preview + On-Demand Render */}
          <section
            aria-label="Progres dan preview video"
            className="rounded-xl border border-[#242938] bg-[#11141C] lg:col-span-7"
          >
            {/* Overall Progress Header */}
            <div className="border-b border-[#242938] p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-400">
                    {createdProjectTitle ? `Proyek: ${createdProjectTitle}` : 'Alur Produksi Otomatis'}
                  </p>
                  <h2 className="mt-1 truncate text-lg font-semibold text-slate-100">
                    {resultVideoUrl
                      ? 'Video Selesai Dirender'
                      : previewReady
                        ? 'Preview Siap Diputar'
                        : activeStage
                          ? `${activeStage.order}. ${activeStage.title}`
                          : hasStarted
                            ? 'Proses Dihentikan'
                            : `Siap Memproses ${stages.length} Tahap`}
                  </h2>
                </div>

                <div className="flex items-baseline gap-4 shrink-0">
                  {hasStarted && (
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Waktu</p>
                      <p className="font-mono text-sm font-medium text-slate-300 tabular-nums">
                        {formatDurationClock(elapsedSec)}
                      </p>
                    </div>
                  )}
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">Progres</p>
                    <p className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                      {Math.round(overallPercent)}%
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#090B10]">
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform ${
                    errorMessage
                      ? 'bg-rose-500'
                      : previewReady || resultVideoUrl
                        ? 'bg-emerald-500'
                        : 'bg-[#6366F1]'
                  }`}
                  style={{ transform: `scaleX(${Math.max(hasStarted ? 0.03 : 0, Math.min(1, overallPercent / 100))})` }}
                />
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span className="leading-relaxed">{errorMessage}</span>
                </div>
              )}
            </div>

            {/* 6-Stage Stepper */}
            <div className="divide-y divide-[#242938]">
              {stages.map((stage) => {
                const isRunning = stage.status === 'running';
                const isDone = stage.status === 'done';
                const isError = stage.status === 'error';
                const isCancelled = stage.status === 'cancelled';
                const safePercent = isDone ? 100 : Math.max(0, Math.min(100, Math.round(stage.percent)));
                const barWidth = isDone
                  ? 100
                  : isRunning
                    ? Math.max(8, safePercent)
                    : isError || isCancelled
                      ? Math.max(4, safePercent)
                      : 0;
                const activityMessage = isRunning
                  ? stage.activity || stage.detail || stage.subtitle
                  : stage.detail || (hasStarted && stage.status === 'pending' ? `Menunggu: ${stage.subtitle}` : stage.subtitle);

                return (
                  <div
                    key={stage.id}
                    className={`px-6 py-4 transition-colors ${
                      isRunning
                        ? 'bg-[#161B28]'
                        : isError
                          ? 'bg-rose-950/10'
                          : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex min-w-0 flex-1 items-start gap-3.5">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                            isDone
                              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-400'
                              : isRunning
                                ? 'border-[#6366F1]/60 bg-[#6366F1]/15 text-indigo-300'
                                : isError
                                  ? 'border-rose-500/40 bg-rose-950/40 text-rose-400'
                                  : isCancelled
                                    ? 'border-amber-500/40 bg-amber-950/30 text-amber-400'
                                    : 'border-[#242938] bg-[#090B10] text-slate-500'
                          }`}
                        >
                          {isDone ? (
                            <Check className="h-4 w-4" />
                          ) : isRunning ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : isError ? (
                            <AlertCircle className="h-4 w-4" />
                          ) : (
                            <StageIcon id={stage.id} />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {stage.order}
                            </span>
                            <h3 className="text-sm font-semibold text-slate-100">
                              {stage.title}
                            </h3>
                            {stage.progressLabel && (
                              <span className="rounded border border-[#242938] bg-[#090B10] px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-300 tabular-nums">
                                {stage.progressLabel}
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex items-start gap-2 text-xs">
                            {isRunning && (
                              <span
                                aria-hidden="true"
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400 animate-pulse"
                              />
                            )}
                            <p
                              className={`leading-relaxed ${
                                isRunning
                                  ? 'text-indigo-200'
                                  : isDone
                                    ? 'text-emerald-300/90'
                                    : isError
                                      ? 'text-rose-300'
                                      : isCancelled
                                        ? 'text-amber-300'
                                        : 'text-slate-400'
                              }`}
                            >
                              {activityMessage}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5 pt-0.5 text-xs">
                        {(stage.elapsedSec ?? 0) > 0 && (
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatDurationClock(stage.elapsedSec ?? 0)}
                          </span>
                        )}
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                            isDone
                              ? 'border-emerald-500/30 bg-emerald-950/35 text-emerald-300'
                              : isRunning
                                ? 'border-[#6366F1]/40 bg-[#6366F1]/15 text-indigo-200'
                                : isError
                                  ? 'border-rose-500/35 bg-rose-950/35 text-rose-300'
                                  : isCancelled
                                    ? 'border-amber-500/35 bg-amber-950/30 text-amber-300'
                                    : 'border-[#242938] bg-[#090B10] text-slate-500'
                          }`}
                        >
                          {statusTextLabel(stage.status)}
                        </span>
                        <span className="w-9 text-right font-mono font-semibold text-slate-200 tabular-nums">
                          {safePercent}%
                        </span>
                      </div>
                    </div>

                    {/* Per-Stage Progress Bar (selalu tampil untuk semua tahap) */}
                    <div
                      role="progressbar"
                      aria-label={`Progres ${stage.title}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={safePercent}
                      className="mt-2.5 ml-[46px] h-1.5 overflow-hidden rounded-full border border-[#1E2331] bg-[#090B10]"
                    >
                      <div
                        className={`h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform ${
                          isDone
                            ? 'bg-emerald-500'
                            : isRunning
                              ? 'bg-[#6366F1]'
                              : isError
                                ? 'bg-rose-500'
                                : isCancelled
                                  ? 'bg-amber-500'
                                  : 'bg-slate-700/40'
                        }`}
                        style={{ transform: `scaleX(${Math.max(0, Math.min(1, barWidth / 100))})` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Interactive Preview + Manual Render Section */}
            {(previewReady || resultVideoUrl) && (
              <div className="border-t border-[#242938] bg-[#0D1018] p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-emerald-400">
                      {resultVideoUrl
                        ? `Preview Siap · Hasil ${resultFormat.toUpperCase()} Tersedia`
                        : 'Preview Interaktif Siap'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Periksa visual, pelafalan suara, dan subtitle sebelum melakukan render akhir.
                    </p>
                  </div>

                  {resultVideoUrl && (
                    <div className="flex items-center gap-1 rounded-lg border border-[#242938] bg-[#090B10] p-1">
                      <button
                        type="button"
                        onClick={() => setPreviewTab('live')}
                        className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          previewTab === 'live'
                            ? 'bg-[#1B2030] text-slate-100'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Preview Live
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('rendered')}
                        className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          previewTab === 'rendered'
                            ? 'bg-[#1B2030] text-slate-100'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Video {resultFormat.toUpperCase()}
                      </button>
                    </div>
                  )}
                </div>

                {/* Live Stage or Rendered Video Frame */}
                <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
                  <div className="flex flex-col items-center gap-3 shrink-0">
                    {showRenderedPlayer && resultVideoUrl ? (
                      <div
                        className={`overflow-hidden rounded-lg border border-[#242938] bg-black ${
                          previewAspectRatio === '9:16'
                            ? 'w-[220px] aspect-[9/16]'
                            : 'w-full sm:w-[360px] aspect-video'
                        }`}
                      >
                        <video
                          src={resultVideoUrl}
                          controls
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div
                        className={`relative flex overflow-hidden rounded-lg border border-[#242938] bg-[#0F172A] ${
                          previewAspectRatio === '9:16'
                            ? 'w-[220px] aspect-[9/16]'
                            : 'w-full sm:w-[360px] aspect-video'
                        }`}
                      >
                        {previewStageNode}
                      </div>
                    )}
                  </div>

                  {/* Transport Controls, Completeness & Manual Render Controls */}
                  <div className="min-w-0 flex-1 space-y-4">
                    {/* Transport Controls (for Live Preview) */}
                    {!showRenderedPlayer && (
                      <div className="space-y-3 border-b border-[#242938] pb-4">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={onTogglePlay}
                            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#1B2030] px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-[#242A3E] whitespace-nowrap shrink-0"
                          >
                            {isPlaying ? (
                              <>
                                <Pause className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Jeda</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5 text-indigo-300" />
                                <span>Putar Preview</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onSeekGlobal(0)}
                            title="Putar ulang dari awal"
                            aria-label="Putar ulang dari awal"
                            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#242938] bg-[#11141C] text-slate-300 transition-colors hover:bg-[#181C27] hover:text-slate-100 shrink-0"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>

                          <span className="ml-auto font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                            {formatPreciseClock(globalTimeSec)} / {formatPreciseClock(totalDurationSec)}
                          </span>
                        </div>

                        <input
                          type="range"
                          min={0}
                          max={Math.max(0.1, totalDurationSec)}
                          step={0.05}
                          value={Math.min(globalTimeSec, Math.max(0.1, totalDurationSec))}
                          onChange={(e) => onSeekGlobal(Number(e.target.value))}
                          aria-label="Posisi waktu preview"
                          className="h-1.5 w-full cursor-pointer accent-[#6366F1]"
                        />

                        {sceneLabels.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {sceneLabels.map((sc) => (
                              <button
                                key={sc.index}
                                type="button"
                                onClick={() => onSelectScene(sc.index)}
                                title={sc.title}
                                className={`min-h-[28px] rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  activeSceneIndex === sc.index
                                    ? 'bg-[#6366F1]/20 text-indigo-200 border border-[#6366F1]/50'
                                    : 'border border-[#242938] bg-[#11141C] text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                Adegan {sc.index + 1}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Partial Completeness Warning & Quick Repair */}
                    {previewStats && hasPartialMissing && (
                      <div
                        role="status"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-semibold text-amber-100">
                            Ada bagian yang belum lengkap
                          </p>
                          <p className="text-[11px] text-amber-200/80 tabular-nums">
                            {previewStats.visualReadyCount}/{previewStats.visualTotalCount} visual ·{' '}
                            {previewStats.ttsReadyCount}/{previewStats.ttsTotalCount} voiceover
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={repairingMissing || running || renderRunning}
                          onClick={onRepairMissing}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {repairingMissing ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Melengkapi...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>Lengkapi yang Kosong</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Manual On-Demand Render Controls */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          aria-label="Format dan kualitas render"
                          value={`${renderFormat}:${renderQuality}`}
                          disabled={renderRunning || running}
                          onChange={(e) => {
                            const [f, q] = e.target.value.split(':') as [
                              'mp4' | 'webm',
                              'standard' | 'hd',
                            ];
                            setRenderFormat(f);
                            setRenderQuality(q);
                          }}
                          className="h-10 rounded-lg border border-[#242938] bg-[#11141C] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                        >
                          <option value="mp4:standard">MP4 · Standar (720p)</option>
                          <option value="mp4:hd">MP4 · HD (1080p)</option>
                          <option value="webm:standard">WebM · Standar (720p)</option>
                          <option value="webm:hd">WebM · HD (1080p)</option>
                        </select>

                        {!renderRunning ? (
                          <button
                            type="button"
                            disabled={running || repairingMissing}
                            onClick={() => {
                              setPreviewTab('rendered');
                              onStartManualRender(renderFormat, renderQuality);
                            }}
                            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Film className="h-3.5 w-3.5" />
                            <span>{resultVideoUrl ? 'Render Ulang Video' : 'Render & Unduh Video'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onCancelManualRender}
                            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-2 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-900/50 whitespace-nowrap shrink-0"
                          >
                            <Square className="h-3.5 w-3.5" />
                            <span>Batalkan Render</span>
                          </button>
                        )}
                      </div>

                      {renderRunning && (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-indigo-200">
                              {renderMessage || 'Merender video di server...'}
                              {typeof renderEtaSec === 'number' && renderEtaSec > 1
                                ? ` · ± ${Math.round(renderEtaSec)} dtk`
                                : ''}
                            </span>
                            <span className="font-mono font-semibold text-indigo-300 tabular-nums shrink-0">
                              {Math.round(renderProgress)}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#090B10]">
                            <div
                              className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-200 will-change-transform"
                              style={{ transform: `scaleX(${Math.max(0.05, Math.min(1, renderProgress / 100))})` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Secondary Actions & Download Link */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {resultVideoUrl && (
                          <a
                            href={resultVideoUrl}
                            download={`${(createdProjectTitle || 'kronik-video')
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-')}.${resultFormat}`}
                            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 whitespace-nowrap shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download {resultFormat.toUpperCase()}</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={onDownloadSrt}
                          className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#242938] bg-[#181C27] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/50 hover:text-slate-100 whitespace-nowrap shrink-0"
                        >
                          <FileText className="h-3.5 w-3.5 text-slate-400" />
                          <span>Unduh SRT</span>
                        </button>

                        <button
                          type="button"
                          onClick={onOpenInStudio}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#242938] bg-[#11141C] px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-[#181C27] hover:text-slate-100 whitespace-nowrap shrink-0"
                        >
                          <span>Edit di Mode Studio</span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
