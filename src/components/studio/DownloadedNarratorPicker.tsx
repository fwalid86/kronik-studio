import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, HardDrive, Loader2, Play, Scissors, Square } from 'lucide-react';
import type { TtsProviderId } from '../../shared/comicTypes';
import {
  fetchTtsCache,
  subscribeTtsCacheUpdates,
  type TtsCacheEntryInfo,
} from '../../utils/studioApi';
import {
  filterSavedNarrations,
  groupDownloadedNarrators,
  playSingleAudioUrl,
  useSingleAudioPreviewId,
  type DownloadedVoiceGroup,
} from '../../utils/singleAudioPreview';

export { groupDownloadedNarrators, type DownloadedVoiceGroup };

const PROVIDER_SHORT: Record<string, string> = {
  'gemini-tts-expressive': 'Google Ekspresif',
  'gemini-tts': 'Google Ringan',
  'edge-tts': 'Edge Neural',
  'openai-tts': 'OpenAI',
  'elevenlabs-tts': 'ElevenLabs',
};

interface DownloadedNarratorPickerProps {
  currentProvider: TtsProviderId;
  currentVoice: string;
  compact?: boolean;
  onSelectVoice: (provider: TtsProviderId, voice: string) => void;
  onApplySavedNarration?: (entry: TtsCacheEntryInfo) => Promise<void> | void;
  onOpenManualSplit?: (entry: TtsCacheEntryInfo) => void;
}

export function DownloadedNarratorPicker({
  currentProvider,
  currentVoice,
  compact = false,
  onSelectVoice,
  onApplySavedNarration,
  onOpenManualSplit,
}: DownloadedNarratorPickerProps) {
  const [entries, setEntries] = useState<TtsCacheEntryInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEntryKey, setSelectedEntryKey] = useState<string>('');
  const [applying, setApplying] = useState(false);

  const activePreviewId = useSingleAudioPreviewId();

  const reload = useCallback(async () => {
    try {
      const res = await fetchTtsCache();
      setEntries(res.entries || []);
    } catch {
      // Abaikan jika daftar cache sementara tidak tersedia
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    return subscribeTtsCacheUpdates(() => {
      void reload();
    });
  }, [reload]);

  const savedNarrations = useMemo(
    () => filterSavedNarrations(entries),
    [entries]
  );

  const voiceGroups = useMemo(
    () => groupDownloadedNarrators(savedNarrations),
    [savedNarrations]
  );

  const selectedEntry = useMemo(() => {
    if (selectedEntryKey) {
      const match = savedNarrations.find((e) => e.key === selectedEntryKey);
      if (match) return match;
    }
    const matchingCurrent = savedNarrations.find(
      (e) => e.provider === currentProvider && e.voice === currentVoice
    );
    return matchingCurrent ?? savedNarrations[0] ?? null;
  }, [savedNarrations, selectedEntryKey, currentProvider, currentVoice]);

  const previewId = selectedEntry ? `downloaded-picker:${selectedEntry.key}` : '';
  const isPlayingSelected = Boolean(previewId && activePreviewId === previewId);

  if (loading) {
    return (
      <div className="flex items-center gap-1.5 py-1 text-[11px] text-slate-400">
        <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
        <span>Memuat narasi tersimpan…</span>
      </div>
    );
  }

  if (savedNarrations.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-[#242938] bg-[#0B0D12] px-2.5 py-2 text-[11px] leading-relaxed text-slate-500">
        Belum ada suara narasi tersimpan. Klik &ldquo;1-Batch Full&rdquo; untuk mengunduh dan menyimpan satu rekaman narasi lengkap di server.
      </p>
    );
  }

  const isCurrentNarrator =
    selectedEntry &&
    selectedEntry.provider === currentProvider &&
    selectedEntry.voice === currentVoice;

  return (
    <div
      className={`space-y-2 rounded-md border border-[#242938] bg-[#0B0D12] ${
        compact ? 'p-2.5' : 'p-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
          <HardDrive className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span>Suara Tersimpan</span>
        </span>
        <span className="font-mono text-[10px] tabular-nums text-slate-500">
          {savedNarrations.length} narasi · {voiceGroups.length} suara
        </span>
      </div>

      {/* Selector per narasi + tombol Putar tunggal */}
      <div className="flex items-center gap-1.5">
        <select
          value={selectedEntry?.key || ''}
          onChange={(e) => setSelectedEntryKey(e.target.value)}
          aria-label="Pilih narasi tersimpan di server"
          className="h-8 min-w-0 flex-1 rounded border border-[#242938] bg-[#090B10] px-2 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
        >
          {savedNarrations.map((entry, idx) => {
            const snippet = (entry.text || '').replace(/\s+/g, ' ').slice(0, 36);
            const prov = PROVIDER_SHORT[entry.provider] ?? entry.provider;
            const partCount = entry.sceneCount ?? entry.batchSegments?.length ?? 1;
            return (
              <option key={entry.key} value={entry.key}>
                Narasi {idx + 1} · {entry.voice} ({prov}) · {partCount} bagian · {entry.durationSec.toFixed(1)}s — {snippet}
              </option>
            );
          })}
        </select>

        {selectedEntry?.audioUrl && (
          <button
            type="button"
            onClick={() => playSingleAudioUrl(previewId, selectedEntry.audioUrl!)}
            title={isPlayingSelected ? 'Hentikan pratinjau narasi' : 'Putar pratinjau narasi tersimpan'}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              isPlayingSelected
                ? 'border-amber-500/60 bg-amber-950/40 text-amber-200'
                : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60 hover:text-white'
            }`}
          >
            {isPlayingSelected ? (
              <>
                <Square className="h-3 w-3 fill-amber-300" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 text-indigo-300" />
                <span>Putar</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Tombol aksi tingkat narasi */}
      {selectedEntry && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectVoice(selectedEntry.provider, selectedEntry.voice)}
            className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              isCurrentNarrator
                ? 'border-emerald-600/50 bg-emerald-950/35 text-emerald-200'
                : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60 hover:text-white'
            }`}
          >
            <Check className="h-3 w-3 shrink-0" />
            <span>{isCurrentNarrator ? 'Narator Aktif' : 'Pilih Narator'}</span>
          </button>

          {onApplySavedNarration && (
            <button
              type="button"
              disabled={applying}
              onClick={async () => {
                setApplying(true);
                try {
                  await onApplySavedNarration(selectedEntry);
                } finally {
                  setApplying(false);
                }
              }}
              title="Pasang dan pecah rekaman narasi tersimpan ini ke seluruh adegan proyek tanpa unduh ulang"
              className="inline-flex h-7 items-center gap-1 rounded bg-[#6366F1] px-2.5 text-[11px] font-medium text-white hover:bg-[#4F46E5] disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              {applying ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              <span>Pakai Narasi Ini</span>
            </button>
          )}

          {onOpenManualSplit && selectedEntry.audioUrl && (
            <button
              type="button"
              onClick={() => onOpenManualSplit(selectedEntry)}
              title="Atur ulang batas pemotongan narasi ini ke adegan & subtitle"
              className="inline-flex h-7 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 text-[11px] font-medium text-amber-200 hover:border-amber-500/50 hover:bg-amber-950/30 whitespace-nowrap transition-colors"
            >
              <Scissors className="h-3 w-3 shrink-0" />
              <span>Split Manual</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
