import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Scissors,
  Square,
  Trash2,
} from 'lucide-react';
import type { TtsProviderId } from '../../shared/comicTypes';
import {
  clearTtsCacheOnServer,
  deleteTtsCacheEntryOnServer,
  fetchTtsCache,
  subscribeTtsCacheUpdates,
  type TtsCacheEntryInfo,
  type TtsCacheResponse,
} from '../../utils/studioApi';
import {
  playSingleAudioUrl,
  useSingleAudioPreviewId,
} from '../../utils/singleAudioPreview';

const PROVIDER_LABEL: Record<string, string> = {
  'edge-tts': 'Edge',
  'gemini-tts': 'Google Ringan',
  'gemini-tts-expressive': 'Google Ekspresif',
  'openai-tts': 'OpenAI',
  'elevenlabs-tts': 'ElevenLabs',
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function TtsCachePanel({
  currentProvider,
  currentVoice,
  embedded = false,
  onSelectNarratorVoice,
  onApplyEntryToActiveScene,
  onOpenManualSplit,
}: {
  currentProvider?: TtsProviderId;
  currentVoice?: string;
  embedded?: boolean;
  onSelectNarratorVoice?: (provider: TtsProviderId, voice: string) => void;
  onApplyEntryToActiveScene?: (entry: TtsCacheEntryInfo) => Promise<void> | void;
  onOpenManualSplit?: (entry: TtsCacheEntryInfo) => void;
}) {
  const [data, setData] = useState<TtsCacheResponse>({
    entries: [],
    summary: { count: 0, bytes: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activePreviewId = useSingleAudioPreviewId();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchTtsCache());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal membaca cache TTS.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return subscribeTtsCacheUpdates(() => {
      void load();
    });
  }, [load]);

  const removeEntry = async (entry: TtsCacheEntryInfo) => {
    setBusyKey(entry.key);
    setError(null);
    try {
      setData(await deleteTtsCacheEntryOnServer(entry.key));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus cache TTS.');
    } finally {
      setBusyKey(null);
    }
  };

  const clearAll = async () => {
    if (data.summary.count === 0) return;
    const confirmed = window.confirm(
      `Hapus ${data.summary.count} entri cache TTS (${formatBytes(
        data.summary.bytes
      )})? Audio yang sudah terpasang di adegan tetap aman; TTS berikutnya akan dibuat ulang.`
    );
    if (!confirmed) return;
    setBusyKey('__all__');
    setError(null);
    try {
      setData(await clearTtsCacheOnServer());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal membersihkan cache TTS.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-2.5'
          : 'space-y-2.5 rounded-md border border-[#242938] bg-[#0B0D12] p-3'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
          {!embedded && <HardDrive className="h-3.5 w-3.5 text-indigo-300" />}
          <span>{embedded ? 'Daftar File Cache' : 'Cache Suara Server'}</span>
        </span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] tabular-nums text-slate-400">
            {data.summary.count} file · {formatBytes(data.summary.bytes)}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Muat ulang daftar cache TTS"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-slate-500 hover:text-slate-100 disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <p className="text-[11px] text-red-400">{error}</p>}

      {loading ? (
        <p className="flex items-center gap-1.5 py-2 text-[11px] text-slate-500">
          <Loader2 className="h-3 w-3 animate-spin" /> Memuat cache…
        </p>
      ) : data.entries.length === 0 ? (
        <p className="py-2 text-[11px] text-slate-500">
          Belum ada file cache di server.
        </p>
      ) : (
        <div className="studio-scroll max-h-64 divide-y divide-[#242938] overflow-y-auto rounded-md border border-[#242938] bg-[#090B10]">
          {data.entries.map((entry) => {
            const btnPreviewId = `cache-btn:${entry.key}`;
            const isPlayingBtn = activePreviewId === btnPreviewId;
            const isCurrentVoice =
              currentProvider === entry.provider && currentVoice === entry.voice;

            return (
              <div
                key={entry.key}
                data-tts-cache-key={entry.key}
                className="space-y-1.5 px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-[10px] tabular-nums text-slate-400">
                      {entry.isBatch
                        ? `Batch ${entry.sceneCount ?? entry.batchSegments?.length ?? '?'} · `
                        : ''}
                      <span className="text-slate-200">{entry.voice}</span> ·{' '}
                      {PROVIDER_LABEL[entry.provider] ?? entry.provider} ·{' '}
                      {entry.durationSec.toFixed(1)}s · {formatBytes(entry.bytes)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {entry.audioUrl && (
                      <button
                        type="button"
                        onClick={() => playSingleAudioUrl(btnPreviewId, entry.audioUrl!)}
                        title={
                          isPlayingBtn
                            ? 'Hentikan pratinjau audio ini'
                            : 'Putar pratinjau audio (menghentikan audio lain)'
                        }
                        className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium whitespace-nowrap ${
                          isPlayingBtn
                            ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                            : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60'
                        }`}
                      >
                        {isPlayingBtn ? (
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
                    <button
                      type="button"
                      onClick={() => void removeEntry(entry)}
                      disabled={busyKey !== null}
                      aria-label="Hapus entri cache TTS ini"
                      title="Hapus entri cache"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-400 hover:border-red-500/60 hover:text-red-400 disabled:opacity-40"
                    >
                      {busyKey === entry.key ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                <p className="truncate text-[11px] text-slate-300" title={entry.text}>
                  {entry.text}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {onSelectNarratorVoice && (
                      <button
                        type="button"
                        onClick={() => onSelectNarratorVoice(entry.provider, entry.voice)}
                        className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[10px] font-medium whitespace-nowrap ${
                          isCurrentVoice
                            ? 'border-emerald-600/50 bg-emerald-950/35 text-emerald-200'
                            : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-[#6366F1]/60'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" />
                        <span>{isCurrentVoice ? 'Aktif' : 'Pilih Narator'}</span>
                      </button>
                    )}

                    {!entry.isBatch && onApplyEntryToActiveScene && (
                      <button
                        type="button"
                        disabled={applyingKey !== null}
                        onClick={async () => {
                          setApplyingKey(entry.key);
                          try {
                            await onApplyEntryToActiveScene(entry);
                          } finally {
                            setApplyingKey(null);
                          }
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded bg-[#6366F1] px-2 text-[10px] font-medium text-white hover:bg-[#4F46E5] disabled:opacity-50 whitespace-nowrap"
                      >
                        {applyingKey === entry.key ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : null}
                        <span>Pakai di Adegan</span>
                      </button>
                    )}

                    {onOpenManualSplit && entry.audioUrl && (
                      <button
                        type="button"
                        onClick={() => onOpenManualSplit(entry)}
                        title="Pecah manual audio tersimpan ini ke adegan & subtitle"
                        className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-amber-200 hover:border-amber-500/50 whitespace-nowrap"
                      >
                        <Scissors className="h-2.5 w-2.5" />
                        <span>Split</span>
                      </button>
                    )}
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-slate-600">
                    {formatDate(entry.createdAt)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {data.entries.length > 0 && (
        <button
          type="button"
          onClick={() => void clearAll()}
          disabled={busyKey !== null}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-red-900/60 bg-red-950/25 px-3 text-[11px] font-medium text-red-300 hover:bg-red-950/50 disabled:opacity-40"
        >
          {busyKey === '__all__' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Trash2 className="h-3 w-3" />
          )}
          <span>Hapus Semua Cache</span>
        </button>
      )}
    </div>
  );
}
