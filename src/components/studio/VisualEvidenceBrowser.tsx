import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  ExternalLink,
  FileSearch,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  IMAGE_CLASSIFICATION_LABELS,
  VERIFICATION_STATUS_LABELS,
  type ImageClassification,
  type ResearchCandidateBundle,
  type ResearchProviderReport,
  type SceneResearchResult,
  type VerificationStatus,
} from '../../shared/visualResearchTypes';
import {
  approveVisualCandidateOnServer,
  fetchProjectVisualResearch,
  fetchResearchProviders,
  runSceneVisualResearchOnServer,
  verifyCandidateVisionOnServer,
} from '../../utils/visualResearchApi';

interface VisualEvidenceBrowserProps {
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  narrationText: string;
  shotId?: string;
  initialQuery?: string;
  targetLabel?: string;
  onApplyImage: (imageUrl: string, meta?: { title?: string; sourceLabel?: string }) => void;
  onApplyImageAsNewLayer?: (imageUrl: string, meta?: { title?: string; sourceLabel?: string }) => void;
  onResearchUpdated?: (result: SceneResearchResult) => void;
  onClose?: () => void;
}

function StatusIndicator({ status }: { status: VerificationStatus }) {
  if (status === 'VERIFIED_PRIMARY') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        <span>{VERIFICATION_STATUS_LABELS[status]}</span>
      </span>
    );
  }
  if (status === 'VERIFIED_SUPPORTING') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>{VERIFICATION_STATUS_LABELS[status]}</span>
      </span>
    );
  }
  if (status === 'UNVERIFIED_NEEDS_REVIEW') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{VERIFICATION_STATUS_LABELS[status]}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400">
      <XCircle className="h-3.5 w-3.5 shrink-0" />
      <span>{VERIFICATION_STATUS_LABELS[status]}</span>
    </span>
  );
}

function CandidateThumb({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (!src || broken) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#090B10] text-slate-500 ${className}`}
      >
        <ImageIcon className="h-5 w-5" />
        <span className="mt-1 text-[10px]">Pratinjau tdk termuat</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={className}
    />
  );
}

function MetadataRow({
  label,
  value,
  href,
}: {
  label: string;
  value: string | null | undefined;
  href?: string | null;
}) {
  const display = value && value.trim() ? value.trim() : null;
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#242938]/70 py-1.5 text-xs">
      <dt className="shrink-0 text-slate-400">{label}</dt>
      <dd className="min-w-0 text-right text-slate-200 break-words">
        {href && /^https?:\/\//i.test(href) ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200 hover:underline"
          >
            <span className="truncate max-w-[220px]">{display || href}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ) : display ? (
          display
        ) : (
          <span className="italic text-slate-500">Tidak tersedia dari sumber</span>
        )}
      </dd>
    </div>
  );
}

export const VisualEvidenceBrowser: React.FC<VisualEvidenceBrowserProps> = ({
  projectId,
  sceneId,
  sceneTitle,
  narrationText,
  shotId,
  initialQuery = '',
  targetLabel,
  onApplyImage,
  onApplyImageAsNewLayer,
  onResearchUpdated,
  onClose,
}) => {
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sceneResult, setSceneResult] = useState<SceneResearchResult | null>(null);
  const [providerCatalog, setProviderCatalog] = useState<ResearchProviderReport[]>([]);
  const [customQueryInput, setCustomQueryInput] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<'all' | VerificationStatus>('all');
  const [classFilter, setClassFilter] = useState<'all' | ImageClassification>('all');
  const [showRejected, setShowRejected] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [visionLoadingId, setVisionLoadingId] = useState<string | null>(null);
  const [applyingAction, setApplyingAction] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    setCustomQueryInput(initialQuery || '');
    setSelectedAssetId(null);
    setShowRejectBox(false);
    setActionNotice(null);
  }, [sceneId, initialQuery]);

  const loadExisting = useCallback(async () => {
    setLoadingSaved(true);
    setError(null);
    try {
      const [store, catalog] = await Promise.all([
        fetchProjectVisualResearch(projectId),
        fetchResearchProviders().catch(() => [] as ResearchProviderReport[]),
      ]);
      setProviderCatalog(catalog);
      const ev = store.eventsByScene[sceneId];
      if (ev) {
        const res: SceneResearchResult = {
          projectId,
          sceneId,
          event: ev,
          candidates: store.candidatesByScene[sceneId] || [],
          providerReports: store.providerReportsByScene[sceneId] || catalog,
          gap: store.gapsByScene[sceneId] ?? null,
          approvals: (store.approvals || []).filter((a) => a.sceneId === sceneId),
          updatedAt: ev.updatedAt,
        };
        setSceneResult(res);
        setSelectedAssetId((prev) => prev || res.candidates[0]?.asset.id || null);
        if (ev.searchQueries[0]?.query) {
          const fallbackQuery = ev.searchQueries[0].query;
          setCustomQueryInput((prev) => (prev.trim() ? prev : fallbackQuery));
        }
      } else {
        setSceneResult(null);
        setSelectedAssetId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat riset bukti.');
    } finally {
      setLoadingSaved(false);
    }
  }, [projectId, sceneId]);

  useEffect(() => {
    void loadExisting();
  }, [loadExisting]);

  const handleRunResearch = async (overrideQueries?: string[]) => {
    setRunning(true);
    setError(null);
    setActionNotice(null);
    try {
      const queries =
        overrideQueries && overrideQueries.length > 0
          ? overrideQueries
          : customQueryInput.trim() && customQueryInput.trim() !== initialQuery.trim()
            ? [customQueryInput.trim()]
            : undefined;
      const result = await runSceneVisualResearchOnServer({
        projectId,
        sceneId,
        customQueries: queries,
        autoVisionTopK: 3,
      });
      setSceneResult(result);
      onResearchUpdated?.(result);
      const firstNonRejected =
        result.candidates.find((c) => c.verification.verificationStatus !== 'REJECTED') ||
        result.candidates[0];
      setSelectedAssetId(firstNonRejected?.asset.id || null);
      if (result.candidates.length > 0 && result.candidates.every((c) => c.verification.verificationStatus === 'REJECTED')) {
        setShowRejected(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan riset bukti.');
    } finally {
      setRunning(false);
    }
  };

  const handleManualVisionCheck = async (assetId: string) => {
    setVisionLoadingId(assetId);
    setError(null);
    try {
      const updated = await verifyCandidateVisionOnServer({
        projectId,
        sceneId,
        assetId,
      });
      setSceneResult((prev) => {
        if (!prev) return prev;
        const nextCands = prev.candidates.map((c) =>
          c.asset.id === assetId ? updated : c
        );
        return { ...prev, candidates: nextCands };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan Vision check.');
    } finally {
      setVisionLoadingId(null);
    }
  };

  const handleDecision = async (
    bundle: ResearchCandidateBundle,
    action: 'approved_timeline' | 'approved_layer' | 'rejected'
  ) => {
    setApplyingAction(`${bundle.asset.id}:${action}`);
    setError(null);
    setActionNotice(null);
    try {
      const outcome = await approveVisualCandidateOnServer({
        projectId,
        sceneId,
        shotId: shotId || null,
        assetId: bundle.asset.id,
        action,
        reason: action === 'rejected' ? rejectReason.trim() || 'Ditolak oleh editor' : null,
      });

      setSceneResult((prev) =>
        prev
          ? {
              ...prev,
              approvals: [outcome.approval, ...prev.approvals],
            }
          : prev
      );

      if (action === 'rejected') {
        setShowRejectBox(false);
        setRejectReason('');
        setActionNotice('Kandidat ditandai ditolak dan dicatat ke riwayat persetujuan.');
      } else if (outcome.appliedLocalUrl) {
        const meta = {
          title: bundle.asset.title || sceneTitle,
          sourceLabel: bundle.asset.sourceName,
        };
        if (action === 'approved_layer' && onApplyImageAsNewLayer) {
          onApplyImageAsNewLayer(outcome.appliedLocalUrl, meta);
          setActionNotice('Gambar bukti disetujui dan ditambahkan sebagai layer baru.');
        } else {
          onApplyImage(outcome.appliedLocalUrl, meta);
          setActionNotice('Gambar bukti disetujui dan dipasang ke timeline adegan.');
        }
        onClose?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses keputusan bukti visual.');
    } finally {
      setApplyingAction(null);
    }
  };

  const candidates = sceneResult?.candidates ?? [];
  const countsByStatus = useMemo(() => {
    const counts = {
      all: candidates.length,
      VERIFIED_PRIMARY: 0,
      VERIFIED_SUPPORTING: 0,
      UNVERIFIED_NEEDS_REVIEW: 0,
      REJECTED: 0,
    };
    for (const c of candidates) {
      counts[c.verification.verificationStatus] += 1;
    }
    return counts;
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (
        !showRejected &&
        statusFilter !== 'REJECTED' &&
        c.verification.verificationStatus === 'REJECTED'
      ) {
        return false;
      }
      if (statusFilter !== 'all' && c.verification.verificationStatus !== statusFilter) {
        return false;
      }
      if (classFilter !== 'all' && c.verification.imageClassification !== classFilter) {
        return false;
      }
      return true;
    });
  }, [candidates, showRejected, statusFilter, classFilter]);

  const selectedBundle = useMemo(() => {
    return (
      filteredCandidates.find((c) => c.asset.id === selectedAssetId) ||
      candidates.find((c) => c.asset.id === selectedAssetId) ||
      filteredCandidates[0] ||
      null
    );
  }, [filteredCandidates, candidates, selectedAssetId]);

  const activeReports = sceneResult?.providerReports ?? providerCatalog;

  return (
    <div className="space-y-4">
      {/* Query & Trigger Bar */}
      <div className="rounded-lg border border-[#242938] bg-[#0D1017] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">
              Visual Research &amp; Evidence Engine
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Menganalisis klaim fakta narasi, mencari arsip &amp; foto berita nyata, memverifikasi waktu/lokasi/visual, lalu meminta persetujuan Anda.
              {targetLabel ? ` · Target: ${targetLabel}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunResearch()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#6366F1] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Meriset &amp; Memverifikasi…</span>
              </>
            ) : (
              <>
                <FileSearch className="h-3.5 w-3.5" />
                <span>{sceneResult ? 'Riset Ulang Adegan' : 'Jalankan Riset Bukti'}</span>
              </>
            )}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunResearch(
              customQueryInput.trim() ? [customQueryInput.trim()] : undefined
            );
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={customQueryInput}
              onChange={(e) => setCustomQueryInput(e.target.value)}
              placeholder="Opsional: kueri fokus arsip (mis. New York Agreement 1962)..."
              className="h-8 w-full rounded-md border border-[#242938] bg-[#090B10] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#6366F1] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={running || !customQueryInput.trim()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Cari Kueri Ini</span>
          </button>
        </form>

        {/* Honest Provider Status Line */}
        {activeReports.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#242938]/70 pt-2 text-[11px] text-slate-400">
            <span className="font-medium text-slate-300">Sumber Riset:</span>
            {activeReports.map((rep) => (
              <span key={rep.providerId} className="inline-flex items-center gap-1 tabular-nums">
                <span
                  className={
                    rep.status === 'ok'
                      ? 'text-emerald-400'
                      : rep.status === 'not_configured'
                        ? 'text-slate-500'
                        : rep.status === 'error'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                  }
                >
                  {rep.label.split(' (')[0]}
                </span>
                <span className="text-slate-500">
                  {rep.status === 'not_configured'
                    ? '(not configured)'
                    : rep.status === 'ok'
                      ? `(${rep.resultCount})`
                      : rep.status === 'error'
                        ? '(error)'
                        : '(0)'}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {actionNotice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-200">
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {loadingSaved && !sceneResult && (
        <div className="flex items-center justify-center rounded-lg border border-[#242938] bg-[#0D1017] py-12 text-xs text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
          Memuat data bukti tersimpan…
        </div>
      )}

      {!loadingSaved && !sceneResult && !running && (
        <div className="rounded-lg border border-dashed border-[#242938] bg-[#0D1017] p-6 text-center">
          <p className="text-xs font-medium text-slate-200">
            Belum ada riset bukti tersimpan untuk adegan ini
          </p>
          <p className="mx-auto mt-1 max-w-xl text-[11px] text-slate-400">
            Narasi adegan: &ldquo;{narrationText.slice(0, 180)}
            {narrationText.length > 180 ? '…' : ''}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => void handleRunResearch()}
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md bg-[#6366F1] px-4 text-xs font-semibold text-white hover:bg-[#4F46E5]"
          >
            <FileSearch className="h-3.5 w-3.5" />
            <span>Mulai Analisis &amp; Riset Bukti</span>
          </button>
        </div>
      )}

      {sceneResult && (
        <>
          {/* Extracted Event Summary (Zero-Pill Clean Typography) */}
          <div className="rounded-lg border border-[#242938] bg-[#0D1017] p-3.5 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="font-serif text-base font-semibold text-slate-100">
                {sceneResult.event.eventName}
              </h4>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {sceneResult.event.segmentCategory} · Prioritas {sceneResult.event.searchPriority}
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {sceneResult.event.eventDescription}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
              <span>
                Periode:{' '}
                <strong className="font-medium text-slate-200">
                  {sceneResult.event.exactDate ||
                    sceneResult.event.historicalPeriod ||
                    sceneResult.event.approximateDate ||
                    'Tidak spesifik'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Lokasi:{' '}
                <strong className="font-medium text-slate-200">
                  {sceneResult.event.geographicLocation || 'Tidak spesifik'}
                </strong>
              </span>
              {sceneResult.event.peopleInvolved.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Tokoh:{' '}
                    <strong className="font-medium text-slate-200">
                      {sceneResult.event.peopleInvolved.join(', ')}
                    </strong>
                  </span>
                </>
              )}
            </div>
            {sceneResult.event.searchQueries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-slate-400">
                <span>Kueri digunakan:</span>
                {sceneResult.event.searchQueries.slice(0, 5).map((sq) => (
                  <button
                    key={sq.query}
                    type="button"
                    onClick={() => {
                      setCustomQueryInput(sq.query);
                      void handleRunResearch([sq.query]);
                    }}
                    className="rounded border border-[#242938] bg-[#181C27] px-2 py-0.5 text-[11px] text-slate-300 hover:border-[#6366F1]/60 hover:text-white"
                  >
                    {sq.query}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Visual Gap Alert */}
          {sceneResult.gap && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3.5 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-amber-200">
                      Visual Gap Terdeteksi ({sceneResult.gap.gapType})
                    </span>
                    <span className="font-mono text-[11px] text-amber-300/90 tabular-nums">
                      {sceneResult.gap.supportingCandidatesCount} pendukung terverifikasi
                    </span>
                  </div>
                  <p className="text-amber-100/90">{sceneResult.gap.reason}</p>
                  {sceneResult.gap.recommendedQueries.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] text-amber-300/80">Saran kueri:</span>
                      {sceneResult.gap.recommendedQueries.map((rq) => (
                        <button
                          key={rq}
                          type="button"
                          onClick={() => {
                            setCustomQueryInput(rq);
                            void handleRunResearch([rq]);
                          }}
                          className="rounded border border-amber-500/35 bg-amber-950/50 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-900/50"
                        >
                          {rq}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242938] pb-2.5">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: `Semua (${countsByStatus.all})` },
                  { id: 'VERIFIED_PRIMARY', label: `Primer (${countsByStatus.VERIFIED_PRIMARY})` },
                  {
                    id: 'VERIFIED_SUPPORTING',
                    label: `Pendukung (${countsByStatus.VERIFIED_SUPPORTING})`,
                  },
                  {
                    id: 'UNVERIFIED_NEEDS_REVIEW',
                    label: `Tinjau (${countsByStatus.UNVERIFIED_NEEDS_REVIEW})`,
                  },
                  { id: 'REJECTED', label: `Ditolak (${countsByStatus.REJECTED})` },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.id);
                      if (tab.id === 'REJECTED') setShowRejected(true);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-[#6366F1] text-white'
                        : 'border border-[#242938] bg-[#181C27] text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={classFilter}
                onChange={(e) =>
                  setClassFilter(e.target.value as 'all' | ImageClassification)
                }
                className="h-7 rounded-md border border-[#242938] bg-[#090B10] px-2 text-[11px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
              >
                <option value="all">Semua Klasifikasi</option>
                {Object.entries(IMAGE_CLASSIFICATION_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={showRejected}
                  onChange={(e) => setShowRejected(e.target.checked)}
                  className="rounded border-[#242938] bg-[#090B10] text-indigo-500"
                />
                <span>Tampilkan yang ditolak</span>
              </label>
            </div>
          </div>

          {/* Master-Detail Candidates & Evidence Inspector */}
          {filteredCandidates.length === 0 ? (
            <div className="rounded-lg border border-[#242938] bg-[#0D1017] p-6 text-center text-xs text-slate-400">
              Tidak ada kandidat untuk filter ini.
              {countsByStatus.REJECTED > 0 && !showRejected && (
                <button
                  type="button"
                  onClick={() => setShowRejected(true)}
                  className="ml-2 text-indigo-300 underline hover:text-indigo-200"
                >
                  Lihat {countsByStatus.REJECTED} kandidat ditolak beserta alasannya
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Candidate List */}
              <div className="space-y-2 lg:col-span-6 max-h-[54vh] overflow-y-auto pr-1">
                {filteredCandidates.map((bundle) => {
                  const { asset, verification } = bundle;
                  const active = selectedBundle?.asset.id === asset.id;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => {
                        setSelectedAssetId(asset.id);
                        setShowRejectBox(false);
                      }}
                      className={`flex w-full gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-[#6366F1] bg-[#181C27]'
                          : 'border-[#242938] bg-[#0D1017] hover:border-slate-600'
                      }`}
                    >
                      <CandidateThumb
                        src={asset.thumbnailUrl || asset.imageUrl}
                        alt={asset.title || sceneTitle}
                        className="h-20 w-28 shrink-0 rounded border border-[#242938] object-cover"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <StatusIndicator status={verification.verificationStatus} />
                          <span className="font-mono text-[11px] font-semibold text-slate-200 tabular-nums">
                            {verification.overallConfidenceScore}%
                          </span>
                        </div>
                        <p className="truncate text-xs font-medium text-slate-100">
                          {asset.title || 'Tanpa judul dari sumber'}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-400">
                          <span>{IMAGE_CLASSIFICATION_LABELS[verification.imageClassification]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{asset.sourceName}</span>
                          {asset.dateTaken && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{asset.dateTaken}</span>
                            </>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 pt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                          <span>Ev {verification.eventMatchScore}</span>
                          <span>Tmp {verification.temporalAccuracyScore}</span>
                          <span>Geo {verification.geographicAccuracyScore}</span>
                          <span>Src {verification.sourceCredibilityScore}</span>
                          <span>
                            Vis {verification.visualMatchScore ?? '—'}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Evidence Inspection Panel */}
              {selectedBundle && (
                <div className="flex flex-col gap-3 rounded-lg border border-[#242938] bg-[#0D1017] p-3.5 lg:col-span-6 max-h-[54vh] overflow-y-auto">
                  <div className="overflow-hidden rounded-md border border-[#242938] bg-[#090B10]">
                    <CandidateThumb
                      src={selectedBundle.asset.imageUrl}
                      alt={selectedBundle.asset.title || sceneTitle}
                      className="max-h-56 w-full object-contain"
                    />
                  </div>

                  {/* Human Approval Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(applyingAction)}
                      onClick={() => void handleDecision(selectedBundle, 'approved_timeline')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {applyingAction === `${selectedBundle.asset.id}:approved_timeline` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>Setujui &amp; Pasang ke Timeline</span>
                    </button>

                    {onApplyImageAsNewLayer && (
                      <button
                        type="button"
                        disabled={Boolean(applyingAction)}
                        onClick={() => void handleDecision(selectedBundle, 'approved_layer')}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#242938] bg-[#181C27] px-3 text-xs font-medium text-slate-200 hover:border-[#6366F1]/60 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>Pasang sebagai Layer Baru</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(applyingAction)}
                      onClick={() => setShowRejectBox((v) => !v)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/30 px-3 text-xs font-medium text-rose-200 hover:bg-rose-900/40 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Tolak</span>
                    </button>
                  </div>

                  {showRejectBox && (
                    <div className="flex items-center gap-2 rounded-md border border-rose-500/30 bg-rose-950/20 p-2">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Alasan penolakan (opsional)..."
                        className="h-7 flex-1 rounded border border-[#242938] bg-[#090B10] px-2 text-xs text-slate-100 focus:border-rose-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={Boolean(applyingAction)}
                        onClick={() => void handleDecision(selectedBundle, 'rejected')}
                        className="h-7 rounded bg-rose-600 px-2.5 text-xs font-medium text-white hover:bg-rose-500"
                      >
                        Simpan Penolakan
                      </button>
                    </div>
                  )}

                  {/* Hard Rejection Box */}
                  {selectedBundle.verification.hardRejectionReasons.length > 0 && (
                    <div className="rounded-md border border-rose-500/40 bg-rose-950/25 p-2.5 text-xs text-rose-200">
                      <div className="font-semibold text-rose-300">Alasan Penolakan Keras:</div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                        {selectedBundle.verification.hardRejectionReasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Evidence & Conflicts */}
                  <div className="space-y-1.5 border-t border-[#242938] pt-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Ringkasan Bukti Verifikasi</span>
                      <StatusIndicator status={selectedBundle.verification.verificationStatus} />
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Klasifikasi:{' '}
                      <strong className="text-slate-200">
                        {
                          IMAGE_CLASSIFICATION_LABELS[
                            selectedBundle.verification.imageClassification
                          ]
                        }
                      </strong>{' '}
                      — {selectedBundle.verification.stageResults.classificationReason}
                    </p>
                    {selectedBundle.verification.evidenceSummary.length > 0 && (
                      <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-emerald-200/90">
                        {selectedBundle.verification.evidenceSummary.map((ev) => (
                          <li key={ev}>{ev}</li>
                        ))}
                      </ul>
                    )}
                    {selectedBundle.verification.conflictsOrWarnings.length > 0 && (
                      <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-200/90">
                        {selectedBundle.verification.conflictsOrWarnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Stage 5 Vision AI Panel */}
                  <div className="space-y-1.5 border-t border-[#242938] pt-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">
                        Inspeksi Visual (Stage 5 Vision AI)
                      </span>
                      <button
                        type="button"
                        disabled={visionLoadingId === selectedBundle.asset.id}
                        onClick={() => void handleManualVisionCheck(selectedBundle.asset.id)}
                        className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[11px] font-medium text-indigo-200 hover:border-[#6366F1]/60 disabled:opacity-50"
                      >
                        {visionLoadingId === selectedBundle.asset.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Eye className="h-3 w-3" />
                        )}
                        <span>
                          {selectedBundle.verification.visionAnalysis.checked
                            ? 'Periksa Ulang Vision'
                            : 'Periksa dengan Vision AI'}
                        </span>
                      </button>
                    </div>
                    {selectedBundle.verification.visionAnalysis.checked ? (
                      <div className="space-y-1 text-[11px] text-slate-300">
                        <p>{selectedBundle.verification.visionAnalysis.visualDescription}</p>
                        <p className="text-slate-400">
                          Konsistensi Era:{' '}
                          <strong className="text-slate-200">
                            {selectedBundle.verification.visionAnalysis.eraConsistency}
                          </strong>
                          {selectedBundle.verification.visionAnalysis.eraReasoning
                            ? ` — ${selectedBundle.verification.visionAnalysis.eraReasoning}`
                            : ''}
                        </p>
                        {selectedBundle.verification.visionAnalysis.detectedObjects.length > 0 && (
                          <p className="text-slate-400">
                            Objek Terdeteksi:{' '}
                            {selectedBundle.verification.visionAnalysis.detectedObjects.join(', ')}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        {selectedBundle.verification.visionAnalysis.error ||
                          'Belum diperiksa oleh Vision AI (otomatis dijalankan pada kandidat teratas; klik tombol di atas untuk memeriksa kandidat ini).'}
                      </p>
                    )}
                  </div>

                  {/* Honest Source Metadata Table */}
                  <div className="border-t border-[#242938] pt-2.5">
                    <h5 className="mb-1 text-xs font-semibold text-slate-200">
                      Metadata &amp; Provenance Sumber Asli
                    </h5>
                    <dl>
                      <MetadataRow label="Sumber" value={selectedBundle.asset.sourceName} />
                      <MetadataRow label="Judul Sumber" value={selectedBundle.asset.title} />
                      <MetadataRow
                        label="Fotografer / Kreator"
                        value={selectedBundle.asset.authorOrPhotographer}
                      />
                      <MetadataRow
                        label="Tanggal Pemotretan"
                        value={selectedBundle.asset.dateTaken}
                      />
                      <MetadataRow
                        label="Tanggal Publikasi"
                        value={selectedBundle.asset.datePublished}
                      />
                      <MetadataRow
                        label="Lisensi"
                        value={selectedBundle.asset.licenseType}
                      />
                      <MetadataRow
                        label="Status Hak Cipta"
                        value={selectedBundle.asset.copyrightStatus}
                      />
                      <MetadataRow
                        label="Batasan Penggunaan"
                        value={selectedBundle.asset.usageRestrictions}
                      />
                      <MetadataRow
                        label="Dimensi"
                        value={
                          selectedBundle.asset.width && selectedBundle.asset.height
                            ? `${selectedBundle.asset.width} × ${selectedBundle.asset.height} px`
                            : null
                        }
                      />
                      <MetadataRow
                        label="Halaman Sumber"
                        value={selectedBundle.asset.sourcePageUrl}
                        href={selectedBundle.asset.sourcePageUrl}
                      />
                    </dl>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
