import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  FileText,
  Film,
  Hash,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { AspectRatioMode, ComicProject, ComicScene } from '../../shared/comicTypes';
import { buildLocalSocialCaption, type SocialPlatform } from '../../shared/socialCaption';
import { analyzeProjectReadiness, hasBlockingReadinessIssues, type ProjectReviewIssue } from '../../utils/projectReview';
import { renderSceneFramePng } from '../../utils/clientSnapshot';
import { copyTextToClipboard } from '../../utils/copyToClipboard';
import { generateSocialCaptionOnServer } from '../../utils/studioApi';

interface ReviewExportPaneProps {
  project: ComicProject;
  activeScene: ComicScene;
  activeSceneIndex: number;
  totalDurationSec: number;
  onChangeAspectRatio: (ratio: AspectRatioMode) => void;
  onAutoFixProject: () => void;
  onJumpToIssue: (sceneIndex: number | null, targetTab: ProjectReviewIssue['targetTab']) => void;
  onPlayFromStart: () => void;
  onOpenFullscreenPreview: () => void;
  onOpenRenderModal: () => void;
  onExportSrt: () => void;
  onExportVtt: () => void;
  onExportProjectJson: () => void;
  onSwitchToInspector: () => void;
  onReportError?: (msg: string) => void;
}

function formatDurationClock(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function ReviewExportPane({
  project,
  activeScene,
  activeSceneIndex,
  totalDurationSec,
  onChangeAspectRatio,
  onAutoFixProject,
  onJumpToIssue,
  onPlayFromStart,
  onOpenFullscreenPreview,
  onOpenRenderModal,
  onExportSrt,
  onExportVtt,
  onExportProjectJson,
  onSwitchToInspector,
  onReportError,
}: ReviewExportPaneProps) {
  const [pngBusy, setPngBusy] = useState(false);
  const [socialPlatform, setSocialPlatform] = useState<SocialPlatform>('all');
  const [socialText, setSocialText] = useState<string>(() =>
    buildLocalSocialCaption(project, 'all', 0).fullText
  );
  const [socialBusy, setSocialBusy] = useState(false);
  const [socialSeed, setSocialSeed] = useState(0);
  const [socialCopyState, setSocialCopyState] = useState<'idle' | 'copied' | 'error'>('idle');

  useEffect(() => {
    setSocialText(buildLocalSocialCaption(project, socialPlatform, socialSeed).fullText);
  }, [project.id, project.title, project.scenes.length, socialPlatform, socialSeed]);

  const handleGenerateAiCaption = async () => {
    const nextSeed = socialSeed + 1;
    setSocialSeed(nextSeed);
    setSocialBusy(true);
    try {
      const res = await generateSocialCaptionOnServer({
        project,
        platform: socialPlatform,
        variantSeed: nextSeed,
      });
      setSocialText(res.fullText);
    } catch (err) {
      setSocialText(buildLocalSocialCaption(project, socialPlatform, nextSeed).fullText);
      onReportError?.(
        err instanceof Error ? err.message : 'Gagal membuat caption otomatis.'
      );
    } finally {
      setSocialBusy(false);
    }
  };

  const handleCopySocialCaption = async () => {
    const ok = await copyTextToClipboard(socialText.trim());
    setSocialCopyState(ok ? 'copied' : 'error');
    window.setTimeout(() => setSocialCopyState('idle'), 2200);
  };

  const issues = analyzeProjectReadiness(project);
  const hasBlocking = hasBlockingReadinessIssues(issues);
  const blockingCount = issues.filter((i) => i.severity === 'blocking').length;
  const warningCount = issues.length - blockingCount;

  const scenesWithAudio = project.scenes.filter((sc) => Boolean(sc.audio?.src)).length;
  const scenesWithSubtitles = project.scenes.filter(
    (sc) => sc.subtitle?.enabled && Boolean(sc.subtitle.text?.trim())
  ).length;

  const handleExportActivePng = async () => {
    setPngBusy(true);
    try {
      await renderSceneFramePng(activeScene, project.aspectRatio, true);
    } catch (err) {
      onReportError?.(
        err instanceof Error ? err.message : 'Gagal mengekspor frame PNG.'
      );
    } finally {
      setPngBusy(false);
    }
  };

  return (
    <aside className="flex h-full min-h-0 flex-col bg-[#11141C] text-slate-200">
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#242938] bg-[#0B0D12] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span className="truncate text-xs font-semibold text-slate-100">
            Review & Ekspor
          </span>
        </div>
        <button
          type="button"
          onClick={onSwitchToInspector}
          title="Buka Inspector Properti"
          className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-slate-300 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>Inspector</span>
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="studio-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {/* Sequence Summary */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-100">Ringkasan Sequence</h3>
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              {project.scenes.length} adegan · {formatDurationClock(totalDurationSec)}
            </span>
          </div>

          <div className="rounded border border-[#242938] bg-[#181C27]/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">Rasio Kanvas</span>
              <div className="flex items-center gap-1">
                {(['9:16', '16:9'] as AspectRatioMode[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => onChangeAspectRatio(ratio)}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      project.aspectRatio === ratio
                        ? 'border-[#6366F1] bg-[#6366F1] text-white'
                        : 'border-[#242938] bg-[#11141C] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[#242938] pt-2 text-[11px]">
              <span className="text-slate-400">Suara Narasi</span>
              <span className="font-mono tabular-nums text-slate-200">
                {project.audioSettings.narrationMode === 'master-vo'
                  ? project.audioSettings.masterVoSrc
                    ? 'Master VO Aktif'
                    : 'Master VO Kosong'
                  : `${scenesWithAudio}/${project.scenes.length} adegan`}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-[#242938] pt-2 text-[11px]">
              <span className="text-slate-400">Musik Latar (BGM)</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-200">
                <Volume2 className="h-3 w-3 text-slate-400" />
                {project.audioSettings.bgmSrc
                  ? `${Math.round((project.audioSettings.bgmVolume ?? 1) * 100)}%`
                  : 'Tidak ada'}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-[#242938] pt-2 text-[11px]">
              <span className="text-slate-400">Subtitle Aktif</span>
              <span className="font-mono tabular-nums text-slate-200">
                {scenesWithSubtitles}/{project.scenes.length} adegan
              </span>
            </div>
          </div>
        </section>

        {/* Pratinjau Penuh */}
        <section className="space-y-2 border-t border-[#242938] pt-3.5">
          <h3 className="text-xs font-semibold text-slate-100">Pratinjau Penuh</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onPlayFromStart}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Putar Awal</span>
            </button>
            <button
              type="button"
              onClick={onOpenFullscreenPreview}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:text-indigo-300 whitespace-nowrap shrink-0"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Layar Penuh</span>
            </button>
          </div>
        </section>

        {/* Checklist Kesiapan Render */}
        <section className="space-y-2.5 border-t border-[#242938] pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">Kesiapan Render</h3>
            {issues.length > 0 && (
              <button
                type="button"
                onClick={onAutoFixProject}
                className="inline-flex h-6 items-center gap-1 rounded border border-[#6366F1]/50 bg-[#6366F1]/15 px-2 text-[10px] font-semibold text-indigo-300 transition-colors hover:bg-[#6366F1]/25 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3 w-3" />
                <span>Perbaiki Otomatis</span>
              </button>
            )}
          </div>

          {issues.length === 0 ? (
            <div className="flex items-start gap-2 rounded border border-emerald-700/50 bg-emerald-950/30 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <p className="font-semibold">Semua adegan siap dirender</p>
                <p className="mt-0.5 text-[11px] text-emerald-300/80">
                  Audio, narasi, visual, dan durasi terpenuhi.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div
                className={`flex items-center justify-between rounded border px-3 py-2 text-[11px] ${
                  hasBlocking
                    ? 'border-amber-600/50 bg-amber-950/30 text-amber-200'
                    : 'border-indigo-700/50 bg-indigo-950/30 text-indigo-200'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {blockingCount > 0
                    ? `${blockingCount} kendala wajib, ${warningCount} catatan`
                    : `${warningCount} catatan pratinjau`}
                </span>
                <span className="text-[10px] opacity-80">Klik untuk menuju adegan</span>
              </div>

              <ul className="max-h-56 space-y-1 overflow-y-auto studio-scroll pr-0.5">
                {issues.map((issue) => (
                  <li key={issue.id}>
                    <button
                      type="button"
                      onClick={() => onJumpToIssue(issue.sceneIndex, issue.targetTab)}
                      className="flex w-full items-start gap-2 rounded border border-[#242938] bg-[#181C27]/80 px-2.5 py-1.5 text-left text-[11px] text-slate-200 transition-colors hover:border-[#6366F1]/60 hover:bg-[#181C27]"
                    >
                      <span
                        className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                          issue.severity === 'blocking' ? 'bg-amber-400' : 'bg-indigo-400'
                        }`}
                      />
                      <span className="min-w-0 flex-1 leading-snug">{issue.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Ekspor Cepat & Render */}
        <section className="space-y-2.5 border-t border-[#242938] pt-3.5">
          <h3 className="text-xs font-semibold text-slate-100">Ekspor & Render</h3>

          <button
            type="button"
            onClick={onOpenRenderModal}
            className="flex h-10 w-full items-center justify-center gap-2 rounded bg-[#6366F1] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] whitespace-nowrap shrink-0"
          >
            <Film className="h-4 w-4" />
            <span>Buka Panel Render Video (MP4 / WebM)</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onExportSrt}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-indigo-300 whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Ekspor SRT</span>
            </button>
            <button
              type="button"
              onClick={onExportVtt}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-indigo-300 whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Ekspor VTT</span>
            </button>
            <button
              type="button"
              disabled={pngBusy}
              onClick={() => void handleExportActivePng()}
              title={`Ekspor frame adegan #${activeSceneIndex + 1} ke PNG`}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-indigo-300 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {pngBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <span>{pngBusy ? 'Menyimpan…' : 'Frame PNG'}</span>
            </button>
            <button
              type="button"
              onClick={onExportProjectJson}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-indigo-300 whitespace-nowrap shrink-0"
            >
              <FileJson className="h-3.5 w-3.5" />
              <span>Proyek JSON</span>
            </button>
          </div>
          <p className="flex items-center gap-1.5 text-[10px] text-slate-500">
            <Download className="h-3 w-3 shrink-0" />
            <span>
              Frame PNG mengekspor adegan #{String(activeSceneIndex + 1).padStart(2, '0')} pada waktu playhead.
            </span>
          </p>
        </section>

        {/* Caption & Hashtag Sosmed */}
        <section className="space-y-2.5 border-t border-[#242938] pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Hash className="h-3.5 w-3.5 text-indigo-400" />
              <span>Caption & Hashtag Sosmed</span>
            </h3>
            <button
              type="button"
              disabled={socialBusy}
              onClick={() => void handleGenerateAiCaption()}
              title="Buat variasi baru otomatis dari isi narasi"
              className="inline-flex h-6 items-center gap-1 rounded border border-[#6366F1]/50 bg-[#6366F1]/15 px-2 text-[10px] font-semibold text-indigo-300 transition-colors hover:bg-[#6366F1]/25 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {socialBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{socialBusy ? 'Menyusun…' : 'Buat Ulang'}</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: 'all', label: 'Umum' },
                { id: 'tiktok', label: 'TikTok' },
                { id: 'reels', label: 'Reels' },
                { id: 'shorts', label: 'Shorts' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSocialPlatform(opt.id)}
                className={`rounded border px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  socialPlatform === opt.id
                    ? 'border-[#6366F1] bg-[#6366F1] text-white'
                    : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <textarea
            value={socialText}
            onChange={(e) => setSocialText(e.target.value)}
            rows={5}
            aria-label="Caption dan hashtag media sosial"
            className="studio-scroll w-full resize-y rounded border border-[#242938] bg-[#0B0D12] p-2.5 text-[11px] leading-relaxed text-slate-200 focus:border-[#6366F1] focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-slate-500">
              {socialCopyState === 'copied'
                ? 'Tersalin ke clipboard!'
                : socialCopyState === 'error'
                  ? 'Gagal salin, tekan Ctrl+C'
                  : `${socialText.length} karakter`}
            </span>
            <button
              type="button"
              disabled={!socialText.trim()}
              onClick={() => void handleCopySocialCaption()}
              className="inline-flex h-8 items-center gap-1.5 rounded border border-emerald-600/60 bg-emerald-600/20 px-3 text-[11px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-600/30 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {socialCopyState === 'copied' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Caption</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </aside>
  );
}
