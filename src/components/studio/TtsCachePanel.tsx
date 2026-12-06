import { useCallback, useEffect, useState } from 'react';
import { HardDrive, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import {
  clearTtsCacheOnServer,
  deleteTtsCacheEntryOnServer,
  fetchTtsCache,
  type TtsCacheEntryInfo,
  type TtsCacheResponse,
} from '../../utils/studioApi';

const PROVIDER_LABEL: Record<string, string> = {
  'edge-tts': 'Edge',
  'gemini-tts': 'Gemini',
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
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function TtsCachePanel() {
  const [data, setData] = useState<TtsCacheResponse>({
    entries: [],
    summary: { count: 0, bytes: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <div className="space-y-2.5 rounded border border-slate-800 bg-slate-950/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-slate-200">
          <HardDrive className="h-3.5 w-3.5 text-indigo-300" />
          Cache Suara TTS
        </span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] tabular-nums text-slate-400">
            {data.summary.count} entri · {formatBytes(data.summary.bytes)}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Muat ulang daftar cache TTS"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-100 disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <p className="text-[10px] leading-relaxed text-slate-500">
        Teks, provider, dan suara yang sama otomatis memakai audio dari cache tanpa
        sintesis ulang. Menghapus cache tidak menghapus audio yang sudah terpasang di
        adegan.
      </p>

      {error && <p className="text-[10px] text-red-400">{error}</p>}

      {loading ? (
        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <Loader2 className="h-3 w-3 animate-spin" /> Memuat cache…
        </p>
      ) : data.entries.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          Belum ada cache. Cache terbentuk otomatis setiap kali TTS berhasil dibuat.
        </p>
      ) : (
        <div className="studio-scroll max-h-60 divide-y divide-slate-800 overflow-y-auto rounded border border-slate-800">
          {data.entries.map((entry) => (
            <div
              key={entry.key}
              data-tts-cache-key={entry.key}
              className="flex items-start justify-between gap-2 px-2 py-1.5"
            >
              <div className="min-w-0">
                <p
                  className="text-[11px] leading-snug text-slate-200"
                  style={{
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {entry.text}
                </p>
                <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                  {PROVIDER_LABEL[entry.provider] ?? entry.provider} · {entry.voice} ·{' '}
                  {entry.durationSec.toFixed(2)}s · {formatBytes(entry.bytes)}
                </p>
                <p className="text-[10px] text-slate-600">
                  Dibuat {formatDate(entry.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void removeEntry(entry)}
                disabled={busyKey !== null}
                aria-label="Hapus entri cache TTS ini"
                title="Hapus entri cache"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700 text-slate-400 hover:border-red-500 hover:text-red-400 disabled:opacity-40"
              >
                {busyKey === entry.key ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>
      )}

      {data.entries.length > 0 && (
        <button
          type="button"
          onClick={() => void clearAll()}
          disabled={busyKey !== null}
          className="flex w-full min-h-[30px] items-center justify-center gap-1.5 rounded border border-red-900/70 bg-red-950/30 px-3 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-950/60 disabled:opacity-40"
        >
          {busyKey === '__all__' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Trash2 className="h-3 w-3" />
          )}
          Hapus Semua Cache
        </button>
      )}
    </div>
  );
}
