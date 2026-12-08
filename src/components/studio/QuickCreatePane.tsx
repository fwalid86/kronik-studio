import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Captions,
  Check,
  Clapperboard,
  Download,
  FileText,
  Film,
  Loader2,
  Mic,
  Music,
  PenLine,
  Play,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import type { AspectRatioMode, ProviderStatus } from '../../shared/comicTypes';

export type QuickPipelineStageId =
  | 'narration'
  | 'animation'
  | 'voiceover'
  | 'subtitle'
  | 'audio'
  | 'render';

export type QuickStageStatus = 'pending' | 'running' | 'done' | 'error' | 'cancelled';

export interface QuickPipelineStageState {
  id: QuickPipelineStageId;
  order: string;
  title: string;
  subtitle: string;
  status: QuickStageStatus;
  percent: number;
  detail: string;
}

export interface QuickCreateConfig {
  topic: string;
  style: string;
  aspectRatio: AspectRatioMode;
  sceneCount: number;
  format: 'mp4' | 'webm';
  quality: 'standard' | 'hd';
}

interface QuickCreatePaneProps {
  providers: ProviderStatus | null;
  running: boolean;
  stages: QuickPipelineStageState[];
  overallPercent: number;
  elapsedSec: number;
  errorMessage: string | null;
  createdProjectTitle: string | null;
  resultVideoUrl: string | null;
  resultAspectRatio: AspectRatioMode;
  resultFormat: 'mp4' | 'webm';
  onStartPipeline: (config: QuickCreateConfig) => void;
  onCancelPipeline: () => void;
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
    topic: 'Kronologi lengkap kasus pencurian lukisan Mona Lisa tahun 1911 beserta fakta dan rute penyelundupannya',
    style: 'investigatif',
  },
  {
    label: 'Sejarah',
    topic: 'Bagaimana pala dari Kepulauan Banda memicu perebutan kekuasaan dunia pada abad ke-17',
    style: 'sejarah',
  },
  {
    label: 'Edukasi Data',
    topic: 'Mengapa palung Mariana lebih dalam dari tinggi Gunung Everest dan fakta ekstrem di dasarnya',
    style: 'edukasi',
  },
];

function formatDurationClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function StageIcon({ id }: { id: QuickPipelineStageId }) {
  switch (id) {
    case 'narration':
      return <PenLine className="h-4 w-4" />;
    case 'animation':
      return <Clapperboard className="h-4 w-4" />;
    case 'voiceover':
      return <Mic className="h-4 w-4" />;
    case 'subtitle':
      return <Captions className="h-4 w-4" />;
    case 'audio':
      return <Music className="h-4 w-4" />;
    case 'render':
      return <Film className="h-4 w-4" />;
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
  resultVideoUrl,
  resultAspectRatio,
  resultFormat,
  onStartPipeline,
  onCancelPipeline,
  onOpenInStudio,
  onDownloadSrt,
}: QuickCreatePaneProps) {
  const [topic, setTopic] = useState('');
  const [style, setStyle] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('9:16');
  const [sceneCount, setSceneCount] = useState(4);
  const [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [quality, setQuality] = useState<'standard' | 'hd'>('standard');
  const [showOptions, setShowOptions] = useState(false);

  const hasStarted =
    running || stages.some((st) => st.status !== 'pending') || Boolean(resultVideoUrl);

  const canSubmit = topic.trim().length >= 3 && !running;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onStartPipeline({
      topic: topic.trim(),
      style,
      aspectRatio,
      sceneCount,
      format,
      quality,
    });
  };

  const activeStage = stages.find((st) => st.status === 'running');
  const aiConfigured = providers?.aiWriterConfigured ?? true;

  return (
    <div className="studio-scroll flex-1 overflow-y-auto bg-[#090B10] px-4 py-6 sm:px-8 lg:py-8">
      <div className="mx-auto max-w-[1280px]">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Simple 1-Click Topic Form */}
          <section
            aria-label="Buat video otomatis dari topik"
            className="rounded-xl border border-[#242938] bg-[#11141C] p-6 sm:p-7 lg:col-span-5"
          >
            <div className="space-y-2">
              <p className="text-xs font-medium text-indigo-300">Mode Simpel · Otomatisasi Penuh</p>
              <h1
                style={{ textWrap: 'balance' }}
                className="font-serif text-3xl font-semibold tracking-tight text-slate-50 sm:text-[34px] sm:leading-[1.12]"
              >
                Satu Topik, Jadi Video Utuh.
              </h1>
              <p className="text-sm leading-relaxed text-slate-400">
                Masukkan topik cerita atau investigasi yang ingin dibuat. Sistem akan menulis narasi, menyusun animasi dan visual, mengisi voiceover, menyinkronkan subtitle, memasang musik latar, lalu merender video siap unduh.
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
                  placeholder="Contoh: Kronologi hilangnya kapal selam KRI Nanggala atau sejarah jalur rempah Nusantara..."
                  className="w-full resize-none rounded-lg border border-[#242938] bg-[#090B10] px-3.5 py-3 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 focus-visible:border-[#6366F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/40 disabled:opacity-60"
                />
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
                    <span>{showOptions ? 'Sembunyikan Opsi' : 'Opsi Gaya & Render'}</span>
                  </button>
                </div>

                {showOptions && (
                  <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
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
                        htmlFor="quick-render-format"
                        className="mb-1.5 block text-xs font-medium text-slate-400"
                      >
                        Format & Kualitas
                      </label>
                      <select
                        id="quick-render-format"
                        value={`${format}:${quality}`}
                        onChange={(e) => {
                          const [f, q] = e.target.value.split(':') as [
                            'mp4' | 'webm',
                            'standard' | 'hd',
                          ];
                          setFormat(f);
                          setQuality(q);
                        }}
                        disabled={running}
                        className="h-10 w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 text-xs text-slate-100 focus-visible:border-[#6366F1] focus-visible:outline-none disabled:opacity-60"
                      >
                        <option value="mp4:standard">MP4 · Standar (720p)</option>
                        <option value="mp4:hd">MP4 · HD (1080p)</option>
                        <option value="webm:standard">WebM · Standar (720p)</option>
                        <option value="webm:hd">WebM · HD (1080p)</option>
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
                      <span>Sedang Memproses Video...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      <span>Buat & Render Video</span>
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
                  <span>{format.toUpperCase()} {quality === 'hd' ? '1080p' : '720p'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Musik latar & subtitle otomatis</span>
                </div>
              )}
            </form>
          </section>

          {/* Right Column: Live 6-Stage Progress + Preview/Download */}
          <section
            aria-label="Progres pembuatan video otomatis"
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
                      : activeStage
                        ? `${activeStage.order}. ${activeStage.title}`
                        : hasStarted
                          ? 'Proses Dihentikan'
                          : 'Siap Memproses 6 Tahap'}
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
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    errorMessage
                      ? 'bg-rose-500'
                      : resultVideoUrl
                        ? 'bg-emerald-500'
                        : 'bg-[#6366F1]'
                  }`}
                  style={{ width: `${Math.max(hasStarted ? 3 : 0, Math.min(100, overallPercent))}%` }}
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

                return (
                  <div
                    key={stage.id}
                    className={`px-6 py-4 transition-colors ${
                      isRunning ? 'bg-[#161B28]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex min-w-0 items-start gap-3.5">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                            isDone
                              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-400'
                              : isRunning
                                ? 'border-[#6366F1]/60 bg-[#6366F1]/15 text-indigo-300'
                                : isError
                                  ? 'border-rose-500/40 bg-rose-950/40 text-rose-400'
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

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {stage.order}
                            </span>
                            <h3 className="text-sm font-semibold text-slate-100">
                              {stage.title}
                            </h3>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {stage.detail || stage.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3 pt-0.5 text-xs">
                        <span
                          className={`font-medium whitespace-nowrap ${
                            isDone
                              ? 'text-emerald-400'
                              : isRunning
                                ? 'text-indigo-300'
                                : isError
                                  ? 'text-rose-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {statusTextLabel(stage.status)}
                        </span>
                        <span className="w-9 text-right font-mono text-slate-400 tabular-nums">
                          {Math.round(stage.percent)}%
                        </span>
                      </div>
                    </div>

                    {isRunning && (
                      <div className="mt-3 ml-[46px] h-1 overflow-hidden rounded-full bg-[#090B10]">
                        <div
                          className="h-full rounded-full bg-[#6366F1] transition-[width] duration-200"
                          style={{ width: `${Math.max(8, Math.min(100, stage.percent))}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Video Preview & Download Result */}
            {resultVideoUrl && (
              <div className="border-t border-[#242938] bg-[#0D1018] p-6">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div
                    className={`overflow-hidden rounded-lg border border-[#242938] bg-black shrink-0 ${
                      resultAspectRatio === '9:16'
                        ? 'mx-auto w-[180px] aspect-[9/16] sm:mx-0'
                        : 'w-full sm:w-[280px] aspect-video'
                    }`}
                  >
                    <video
                      src={resultVideoUrl}
                      controls
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-4">
                    <div>
                      <p className="text-xs font-medium text-emerald-400">
                        Siap Unduh · {resultFormat.toUpperCase()}
                      </p>
                      <h3 className="mt-1 text-base font-semibold text-slate-100">
                        {createdProjectTitle || 'Video Kronik'}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        Anda dapat langsung mengunduh video hasil render, mengunduh file subtitle, atau membuka proyek ini di Mode Studio jika ingin menyempurnakan detail adegan.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <a
                        href={resultVideoUrl}
                        download={`${(createdProjectTitle || 'kronik-video')
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')}.${resultFormat}`}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download Video</span>
                      </a>

                      <button
                        type="button"
                        onClick={onDownloadSrt}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#242938] bg-[#181C27] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/50 hover:text-slate-100 whitespace-nowrap shrink-0"
                      >
                        <FileText className="h-3.5 w-3.5 text-slate-400" />
                        <span>Unduh SRT</span>
                      </button>

                      <button
                        type="button"
                        onClick={onOpenInStudio}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#242938] bg-[#11141C] px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-[#181C27] hover:text-slate-100 whitespace-nowrap shrink-0"
                      >
                        <span>Edit di Mode Studio</span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </button>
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
