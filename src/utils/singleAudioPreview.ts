import { useEffect, useState } from 'react';
import type { TtsProviderId } from '../shared/comicTypes';
import type { TtsCacheEntryInfo } from './studioApi';

export interface SingleAudioEntry {
  id: string;
  stop: () => void;
  audio?: HTMLAudioElement | null;
}

export interface SingleAudioCoordinator {
  getActiveId: () => string | null;
  activate: (entry: SingleAudioEntry) => void;
  stop: (id?: string) => void;
  subscribe: (listener: (activeId: string | null) => void) => () => void;
}

/**
 * Koordinator audio tunggal murni (dapat diuji di Node maupun browser):
 * Memastikan hanya 1 preview suara yang aktif kapan saja; memutar suara baru otomatis
 * menghentikan suara sebelumnya dan memberitahu seluruh listener UI.
 */
export function createSingleAudioCoordinator(): SingleAudioCoordinator {
  let current: SingleAudioEntry | null = null;
  const listeners = new Set<(activeId: string | null) => void>();

  const notify = () => {
    const activeId = current?.id ?? null;
    for (const fn of listeners) {
      fn(activeId);
    }
  };

  const stop = (targetId?: string) => {
    if (!current) return;
    if (targetId && current.id !== targetId) return;
    const prev = current;
    current = null;
    try {
      if (prev.audio && !prev.audio.paused) {
        prev.audio.pause();
      }
    } catch {
      // Abaikan error pause pada elemen audio yang sudah dilepas
    }
    try {
      prev.stop();
    } catch {
      // Abaikan error callback cleanup
    }
    notify();
  };

  const activate = (entry: SingleAudioEntry) => {
    if (current && (current.id !== entry.id || current.audio !== entry.audio)) {
      const prev = current;
      current = null;
      try {
        if (prev.audio && prev.audio !== entry.audio && !prev.audio.paused) {
          prev.audio.pause();
        }
      } catch {
        // ignore
      }
      try {
        prev.stop();
      } catch {
        // ignore
      }
    }
    current = entry;
    notify();
  };

  const subscribe = (listener: (activeId: string | null) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    getActiveId: () => current?.id ?? null,
    activate,
    stop,
    subscribe,
  };
}

const globalCoordinator = createSingleAudioCoordinator();
let sharedPreviewAudio: HTMLAudioElement | null = null;
let domListenerInstalled = false;

function ensureDomSinglePlayListener() {
  if (domListenerInstalled || typeof document === 'undefined') return;
  domListenerInstalled = true;

  // Tangkap event 'play' pada level capture agar seluruh <audio controls> maupun <audio> tersembunyi
  // otomatis menghentikan audio preview lain yang sedang berbunyi.
  document.addEventListener(
    'play',
    (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLAudioElement)) return;
      if (target.dataset?.allowConcurrent === 'true') return;

      const existingId = target.dataset?.previewId || '__dom_audio__';
      const activeAudio = globalCoordinator.getActiveId();
      if (sharedPreviewAudio && sharedPreviewAudio !== target && !sharedPreviewAudio.paused) {
        sharedPreviewAudio.pause();
      }

      // Hentikan elemen <audio> DOM lain yang sedang menyala
      document.querySelectorAll('audio').forEach((el) => {
        if (el !== target && el.dataset?.allowConcurrent !== 'true' && !el.paused) {
          try {
            el.pause();
          } catch {
            // ignore
          }
        }
      });

      const resolvedId =
        existingId === '__dom_audio__'
          ? target.getAttribute('src') || `dom-audio-${Math.random().toString(36).slice(2, 7)}`
          : existingId;
      if (activeAudio !== resolvedId) {
        globalCoordinator.activate({
          id: resolvedId,
          audio: target,
          stop: () => {
            if (!target.paused) {
              try {
                target.pause();
              } catch {
                // ignore
              }
            }
          },
        });
      }
    },
    true
  );

  const onStopEvent = (ev: Event) => {
    const target = ev.target;
    if (!(target instanceof HTMLAudioElement)) return;
    const id = target.dataset?.previewId;
    if (id && globalCoordinator.getActiveId() === id) {
      globalCoordinator.stop(id);
    }
  };
  document.addEventListener('pause', onStopEvent, true);
  document.addEventListener('ended', onStopEvent, true);
}

export function registerSingleAudioElement(
  id: string,
  audio: HTMLAudioElement | null,
  onStop?: () => void
) {
  ensureDomSinglePlayListener();
  if (!audio) return;
  if (sharedPreviewAudio && sharedPreviewAudio !== audio && !sharedPreviewAudio.paused) {
    try {
      sharedPreviewAudio.pause();
    } catch {
      // ignore
    }
  }
  if (typeof document !== 'undefined') {
    document.querySelectorAll('audio').forEach((el) => {
      if (el !== audio && el.dataset?.allowConcurrent !== 'true' && !el.paused) {
        try {
          el.pause();
        } catch {
          // ignore
        }
      }
    });
  }
  audio.dataset.previewId = id;
  globalCoordinator.activate({
    id,
    audio,
    stop: () => {
      if (!audio.paused) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
      }
      onStop?.();
    },
  });
}

export function playSingleAudioUrl(
  id: string,
  src: string,
  opts?: {
    onStop?: () => void;
    onEnded?: () => void;
    onError?: () => void;
    startSec?: number;
  }
): HTMLAudioElement | null {
  if (typeof window === 'undefined' || !src) return null;
  ensureDomSinglePlayListener();

  // Jika ID yang sama sedang aktif diputar, klik ulang akan menghentikan preview (toggle)
  if (
    globalCoordinator.getActiveId() === id &&
    sharedPreviewAudio &&
    !sharedPreviewAudio.paused
  ) {
    globalCoordinator.stop(id);
    return sharedPreviewAudio;
  }

  // Hentikan seluruh <audio> lain terlebih dahulu
  stopAllSingleAudioPreviews();

  if (!sharedPreviewAudio) {
    sharedPreviewAudio = new Audio();
  }
  const el = sharedPreviewAudio;
  el.dataset.previewId = id;

  el.onended = () => {
    globalCoordinator.stop(id);
    opts?.onEnded?.();
  };
  el.onerror = () => {
    globalCoordinator.stop(id);
    opts?.onError?.();
  };

  try {
    const abs = new URL(src, window.location.href).href;
    if (el.src !== abs) {
      el.src = src;
    }
  } catch {
    el.src = src;
  }

  try {
    el.currentTime = Math.max(0, opts?.startSec ?? 0);
  } catch {
    // Abaikan seek sebelum metadata siap
  }

  globalCoordinator.activate({
    id,
    audio: el,
    stop: () => {
      if (!el.paused) {
        try {
          el.pause();
        } catch {
          // ignore
        }
      }
      opts?.onStop?.();
    },
  });

  void el.play().catch(() => {
    globalCoordinator.stop(id);
    opts?.onError?.();
  });

  return el;
}

export function stopAllSingleAudioPreviews(id?: string) {
  if (typeof document !== 'undefined') {
    document.querySelectorAll('audio').forEach((el) => {
      if (el.dataset?.allowConcurrent === 'true') return;
      if (!id || el.dataset?.previewId === id) {
        if (!el.paused) {
          try {
            el.pause();
          } catch {
            // ignore
          }
        }
      }
    });
  }
  globalCoordinator.stop(id);
}

export function useSingleAudioPreviewId(): string | null {
  const [activeId, setActiveId] = useState<string | null>(() =>
    globalCoordinator.getActiveId()
  );

  useEffect(() => {
    ensureDomSinglePlayListener();
    setActiveId(globalCoordinator.getActiveId());
    return globalCoordinator.subscribe(setActiveId);
  }, []);

  return activeId;
}

const PROVIDER_SHORT_LABELS: Record<string, string> = {
  'gemini-tts-expressive': 'Google Ekspresif',
  'gemini-tts': 'Google Ringan',
  'edge-tts': 'Edge Neural',
  'openai-tts': 'OpenAI',
  'elevenlabs-tts': 'ElevenLabs',
};

export interface DownloadedVoiceGroup {
  id: string;
  provider: TtsProviderId;
  voice: string;
  label: string;
  entries: TtsCacheEntryInfo[];
  sampleUrl: string;
  latestBatch?: TtsCacheEntryInfo;
  latestSingle?: TtsCacheEntryInfo;
}

export function groupDownloadedNarrators(
  entries: TtsCacheEntryInfo[]
): DownloadedVoiceGroup[] {
  const map = new Map<string, DownloadedVoiceGroup>();
  for (const entry of entries) {
    if (!entry.audioUrl) continue;
    const id = `${entry.provider}::${entry.voice}`;
    const existing = map.get(id);
    if (!existing) {
      map.set(id, {
        id,
        provider: entry.provider,
        voice: entry.voice,
        label: `${PROVIDER_SHORT_LABELS[entry.provider] ?? entry.provider} · ${entry.voice}`,
        entries: [entry],
        sampleUrl: entry.audioUrl,
        latestBatch: entry.isBatch ? entry : undefined,
        latestSingle: !entry.isBatch ? entry : undefined,
      });
    } else {
      existing.entries.push(entry);
      if (entry.isBatch && !existing.latestBatch) existing.latestBatch = entry;
      if (!entry.isBatch && !existing.latestSingle) existing.latestSingle = entry;
    }
  }
  return Array.from(map.values());
}

const SAMPLE_SNIPPET_RE = /^halo,\s*ini adalah contoh suara narasi/i;

/**
 * Filter suara tersimpan agar pilihannya selalu per narasi lengkap (batch),
 * bukan potongan per adegan maupun rekaman contoh suara.
 */
export function filterSavedNarrations(entries: TtsCacheEntryInfo[]): TtsCacheEntryInfo[] {
  return (entries || []).filter(
    (entry) =>
      Boolean(entry.audioUrl) &&
      Boolean(entry.isBatch) &&
      !SAMPLE_SNIPPET_RE.test(String(entry.text || '').trim())
  );
}


