import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText, Film, FolderOpen, Image as ImageIcon, X } from 'lucide-react';
import type { ComicProject, ComicScene } from '../../shared/comicTypes';
import { buildLocalSocialCaption } from '../../shared/socialCaption';
import { copyTextToClipboard } from '../../utils/copyToClipboard';
import {
  cancelRenderJob,
  pollRenderJob,
  revealRenderOutput,
  startRenderOnServer,
  type RenderAspectRatio,
  type RenderSpeedMode,
  type RenderStage,
  type ServerRenderJob,
} from '../../utils/studioApi';
import { buildProjectTimeline } from '../../utils/gaplessAudioScheduler';
import { renderSceneFramePng } from '../../utils/clientSnapshot';
import {
  analyzeProjectReadiness,
  hasBlockingReadinessIssues,
} from '../../utils/projectReview';

interface RenderModalProps {
  isOpen: boolean;
  project: ComicProject;
  activeScene: ComicScene;
  onAutoFixProject?: () => void;
  onClose: () => void;
}

export function RenderModal({
  isOpen,
  project,
  activeScene,
  onAutoFixProject,
  onClose,
}: RenderModalProps) {
  const [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [quality, setQuality] = useState<'standard' | 'hd'>('standard');
  const [speedMode, setSpeedMode] = useState<RenderSpeedMode>('balanced');
  const [outputRatio, setOutputRatio] = useState<RenderAspectRatio>(project.aspectRatio);
  const [job, setJob] = useState<ServerRenderJob | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pngBusy, setPngBusy] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [previewAudio, setPreviewAudio] = useState(true);
  const [revealMsg, setRevealMsg] = useState<string | null>(null);
  const [captionCopied, setCaptionCopied] = useState(false);

  useEffect(() => {
    if (isOpen) setOutputRatio(project.aspectRatio);
  }, [isOpen, project.id, project.aspectRatio]);

  useEffect(() => {
    if (!job || job.status === 'done' || job.status === 'error' || job.status === 'cancelled') return;
    const timer = setInterval(async () => {
      try {
        const updated = await pollRenderJob(job.id);
        setJob(updated);
      } catch {
        // retry on next tick
      }
    }, 500);
    return () => clearInterval(timer);
  }, [job]);

  if (!isOpen) return null;

  const { totalDurationSec } = buildProjectTimeline(project);
  const isPortrait = outputRatio === '9:16';
  const isSquare = outputRatio === '1:1';
  const dimLabel =
    quality === 'hd'
      ? isPortrait
        ? '1080 × 1920 px'
        : isSquare
          ? '1080 × 1080 px'
          : '1920 × 1080 px'
      : isPortrait
        ? '720 × 1280 px'
        : isSquare
          ? '720 × 720 px'
          : '1280 × 720 px';

  const handleStartRender = async () => {
    setErrorMsg(null);
    try {
      const started = await startRenderOnServer(project, format, quality, outputRatio, {
        speedMode,
      });
      setRevealMsg(null);
      setJob(started);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulai render.');
    }
  };

  const handleStartPreview = async () => {
    setErrorMsg(null);
    try {
      const sceneIndex = project.scenes.findIndex((s) => s.id === activeScene.id);
      const started = await startRenderOnServer(project, format, 'preview', outputRatio, {
        sceneIndex: sceneIndex >= 0 ? sceneIndex : undefined,
        includeAudio: previewAudio,
      });
      setRevealMsg(null);
      setJob(started);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulai pratinjau.');
    }
  };

  const handleCancelRender = async () => {
    if (!job) return;
    setCancelBusy(true);
    setErrorMsg(null);
    try {
      const updated = await cancelRenderJob(job.id);
      setJob(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan render.');
    } finally {
      setCancelBusy(false);
    }
  };

  const handleDownloadActivePng = async (withSubtitle: boolean) => {
    setPngBusy(true);
    setErrorMsg(null);
    try {
      await renderSceneFramePng(activeScene, project.aspectRatio, withSubtitle);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor gambar PNG.');
    } finally {
      setPngBusy(false);
    }
  };

  const isRendering =
    job !== null &&
    (job.status === 'queued' || job.status === 'rendering' || job.status === 'encoding');

  const handleRevealOutput = async () => {
    if (!job) return;
    try {
      const res = await revealRenderOutput(job.id);
      setRevealMsg(res.folder ? `Folder dibuka: ${res.folder}` : 'Folder hasil dibuka.');
    } catch (err) {
      setRevealMsg(err instanceof Error ? err.message : 'Gagal membuka folder hasil.');
    }
  };

  const stages: Array<{ id: RenderStage; label: string }> = [
    { id: 'prepare', label: 'Menyiapkan' },
    { id: 'frames', label: 'Render frame' },
    { id: 'encoding', label: 'Encoding' },
    { id: 'done', label: 'Selesai' },
  ];
  const stageIndex = job
    ? stages.findIndex((s) => s.id === job.stage)
    : -1;
  const formatEta = (sec?: number) => {
    if (sec === undefined || !Number.isFinite(sec)) return null;
    if (sec <= 1) return 'kurang dari 1 detik';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return m > 0 ? `± ${m} mnt ${s} dtk` : `± ${s} detik`;
  };
  const timingRows = job?.timings
    ? [
        ['Persiapan', job.timings.prepareMs],
        ['Render frame', job.timings.framesMs],
        ['Encoding', job.timings.encodingMs],
      ].filter(([, ms]) => typeof ms === 'number' && ms > 0)
    : [];

  const reviewIssues = analyzeProjectReadiness(project);
  const checklistIssues = reviewIssues.map((issue) => issue.message);
  const hasBlockingIssues = hasBlockingReadinessIssues(reviewIssues);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Render Video Node.js"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="my-4 max-h-[calc(100vh-2rem)] w-full max-w-xl overflow-y-auto rounded-lg border border-[#242938] bg-[#11141C] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between border-b border-[#242938] pb-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-slate-100">
              Render Video Komik (Node.js + FFmpeg)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Merender seluruh adegan, layer parallax, keyframe, subtitle manual, suara narasi
              kontinu, dan BGM ke file video.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela render"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Project summary */}
        <dl className="mb-5 grid grid-cols-3 gap-3 rounded border border-[#242938] bg-[#181C27] p-3 text-xs">
          <div>
            <dt className="text-slate-400">Format Rasio</dt>
            <dd className="mt-0.5 font-mono font-semibold text-slate-100">
              {outputRatio}
              {outputRatio !== project.aspectRatio && (
                <span className="ml-1 text-[10px] font-normal text-indigo-300">
                  (reframe dari {project.aspectRatio})
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Resolusi Output</dt>
            <dd className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
              {dimLabel}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Total Durasi</dt>
            <dd className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
              {totalDurationSec.toFixed(1)} detik
            </dd>
          </div>
        </dl>

        {/* Checklist sebelum render */}
        {checklistIssues.length > 0 && (
          <div className="mb-5 rounded border border-indigo-700/50 bg-indigo-950/40 p-3 text-xs text-indigo-200">
            <p className="mb-1.5 font-semibold">Periksa sebelum render:</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {checklistIssues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
            {onAutoFixProject && (
              <button
                type="button"
                onClick={onAutoFixProject}
                className="mt-2 rounded border border-indigo-600/60 bg-indigo-600/20 px-2.5 py-1 text-[11px] font-semibold text-indigo-100 hover:bg-indigo-600/30"
              >
                Perbaiki Otomatis
              </button>
            )}
            <p className="mt-1.5 text-[10px] leading-relaxed text-indigo-300/80">
              Perbaikan otomatis mengisi subtitle dari narasi, membuat cue manual, dan
              menyamakan durasi adegan dengan audio. Gambar dan audio tetap perlu diisi manual.
            </p>
          </div>
        )}
        {checklistIssues.length === 0 && (
          <div className="mb-5 rounded border border-emerald-700/50 bg-emerald-950/40 p-3 text-xs text-emerald-200">
            Semua adegan siap dirender.
          </div>
        )}

        {/* Format & Quality */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Format File Video
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['mp4', 'webm'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={isRendering}
                  onClick={() => setFormat(fmt)}
                  className={`rounded border px-3 py-2 text-xs font-semibold uppercase ${
                    format === fmt
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Resolusi Render
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setQuality('standard')}
                className={`rounded border px-3 py-2 text-xs font-semibold ${
                  quality === 'standard'
                    ? 'border-slate-100 bg-slate-100 text-slate-950'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                720p Cepat
              </button>
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setQuality('hd')}
                className={`rounded border px-3 py-2 text-xs font-semibold ${
                  quality === 'hd'
                    ? 'border-slate-100 bg-slate-100 text-slate-950'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                1080p HD
              </button>
            </div>
          </div>
        </div>

        {/* Rasio output (multi-rasio dari satu project) */}
        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            Rasio Output (reframe otomatis)
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(['9:16', '1:1', '16:9'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                disabled={isRendering}
                onClick={() => setOutputRatio(ratio)}
                className={`rounded border px-2 py-2 text-xs font-semibold ${
                  outputRatio === ratio
                    ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {ratio === '9:16'
                  ? '9:16 Vertikal'
                  : ratio === '1:1'
                    ? '1:1 Persegi'
                    : '16:9 Horizontal'}
                {ratio === project.aspectRatio ? ' · asli' : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Mode Kecepatan Render */}
        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            Mode Kecepatan Render
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'fast', label: 'Turbo · Sangat Cepat', hint: '18 fps · ultrafast' },
                { id: 'balanced', label: 'Seimbang (Disarankan)', hint: '24 fps · superfast' },
                { id: 'quality', label: 'Detail Maksimal', hint: '24 fps · CRF rendah' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRendering}
                onClick={() => setSpeedMode(opt.id)}
                className={`rounded border px-2.5 py-2 text-left transition-colors ${
                  speedMode === opt.id
                    ? 'border-[#4F46E5] bg-[#4F46E5]/20 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="block text-[11px] font-semibold leading-tight">{opt.label}</span>
                <span className="mt-0.5 block font-mono text-[10px] text-slate-400">{opt.hint}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Render Progress / Result */}
        {job && (
          <div className="mt-5 space-y-2.5 rounded border border-slate-800 bg-slate-950 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">{job.message}</span>
              <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                {job.progress}%
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {stages.map((stage, i) => {
                const reached = stageIndex >= i && stageIndex >= 0;
                const isCurrent = stage.id === job.stage;
                return (
                  <span
                    key={stage.id}
                    className={`rounded border px-2 py-0.5 font-semibold ${
                      isCurrent
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : reached
                          ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                          : 'border-slate-800 bg-slate-900 text-slate-500'
                    }`}
                  >
                    {i + 1}. {stage.label}
                  </span>
                );
              })}
              {isRendering && formatEta(job.etaSec) && (
                <span className="ml-auto font-mono text-slate-400">Sisa {formatEta(job.etaSec)}</span>
              )}
            </div>
            <div className="h-2 w-full overflow-hidden rounded bg-slate-800">
              <div
                className={`h-full w-full origin-left transition-transform duration-200 will-change-transform ${
                  job.status === 'error'
                    ? 'bg-red-600'
                    : job.status === 'done'
                      ? 'bg-emerald-500'
                      : 'bg-[#4F46E5]'
                }`}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, job.progress / 100))})` }}
              />
            </div>

            {job.status === 'done' && job.outputUrl && (
              <div className="space-y-3 pt-2">
                <div className="overflow-hidden rounded border border-slate-800 bg-black">
                  <video
                    src={job.outputUrl}
                    controls
                    playsInline
                    className="block h-auto w-full"
                  />
                </div>
                <a
                  href={job.outputUrl}
                  download={job.filename}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-4 w-4" />
                  <span>Unduh Video {job.format.toUpperCase()} ({job.filename})</span>
                </a>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleRevealOutput}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Buka Folder Hasil
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const caption = buildLocalSocialCaption(project, 'all', 0).fullText;
                      const ok = await copyTextToClipboard(caption);
                      if (ok) {
                        setCaptionCopied(true);
                        window.setTimeout(() => setCaptionCopied(false), 2200);
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-emerald-700/60 bg-emerald-950/30 px-3 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-900/40"
                  >
                    {captionCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Caption Sosmed Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Salin Caption Sosmed
                      </>
                    )}
                  </button>
                  {job.logUrl && (
                    <a
                      href={job.logUrl}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Unduh Log Render
                    </a>
                  )}
                </div>
                {revealMsg && (
                  <p className="text-[10px] text-slate-400">{revealMsg}</p>
                )}
                {timingRows.length > 0 && (
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Benchmark per tahap
                    </p>
                    <ul className="space-y-0.5 font-mono text-[10px] tabular-nums text-slate-300">
                      {timingRows.map(([label, ms]) => (
                        <li key={String(label)} className="flex justify-between gap-2">
                          <span>{label}</span>
                          <span>{(Number(ms) / 1000).toFixed(1)} dtk</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {job.status === 'cancelled' && (
              <p className="pt-2 text-xs text-indigo-300">Render dibatalkan. Anda dapat memulai render ulang.</p>
            )}

            {isRendering && (
              <button
                type="button"
                onClick={handleCancelRender}
                disabled={cancelBusy}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded border border-red-700 bg-red-950/40 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-900/60 disabled:opacity-50"
              >
                {cancelBusy ? 'Membatalkan...' : 'Batal Render'}
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="mt-4 flex items-center justify-between gap-2 text-xs text-red-400">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Tutup pesan error"
              className="shrink-0 rounded px-1.5 py-0.5 hover:bg-red-950/60"
            >
              ×
            </button>
          </div>
        )}

        {/* Pratinjau Cepat */}
        <div className="mt-5 rounded border border-slate-800 bg-slate-950/60 p-3">
          <p className="mb-2 text-xs font-semibold text-slate-200">
            Pratinjau Cepat (360p, 12 fps, adegan aktif)
          </p>
          <p className="mb-2 text-[10px] text-slate-400">
            Render jauh lebih cepat untuk cek visual sebelum render penuh. Format file mengikuti pilihan di atas.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={previewAudio}
                disabled={isRendering}
                onChange={(e) => setPreviewAudio(e.target.checked)}
                className="h-3.5 w-3.5"
              />
              Dengan suara
            </label>
            <button
              type="button"
              disabled={isRendering}
              onClick={handleStartPreview}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-indigo-600/60 bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-600/30 disabled:opacity-50"
            >
              <Film className="h-3.5 w-3.5" />
              <span>Pratinjau Cepat</span>
            </button>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pngBusy}
              onClick={() => handleDownloadActivePng(false)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>Adegan Ini (PNG)</span>
            </button>
            <button
              type="button"
              disabled={pngBusy}
              onClick={() => handleDownloadActivePng(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>Panel + Subtitle (PNG)</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isRendering || (hasBlockingIssues && (!job || job.status !== 'done'))}
            onClick={handleStartRender}
            className="inline-flex min-h-[42px] items-center gap-2 rounded bg-[#4F46E5] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3730A3] disabled:opacity-50"
          >
            <Film className="h-4 w-4" />
            <span>
              {isRendering ? 'Sedang Merender...' : `Render ke ${format.toUpperCase()}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
