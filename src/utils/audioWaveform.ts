import { useEffect, useState } from 'react';

let sharedAudioCtx: AudioContext | null = null;
const waveformCache = new Map<string, Promise<number[] | null>>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function getAudioWaveformPeaks(
  src: string,
  buckets = 120
): Promise<number[] | null> {
  const key = `${src}::${buckets}`;
  const cached = waveformCache.get(key);
  if (cached) return cached;

  const task = (async (): Promise<number[] | null> => {
    try {
      const ctx = getAudioContext();
      if (!ctx) return null;
      const res = await fetch(src);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      const length = decoded.length;
      if (!length) return null;

      const channelCount = Math.max(1, decoded.numberOfChannels);
      const channels: Float32Array[] = [];
      for (let c = 0; c < channelCount; c++) {
        channels.push(decoded.getChannelData(c));
      }

      const safeBuckets = Math.max(12, Math.min(320, Math.round(buckets)));
      const samplesPerBucket = Math.max(1, Math.floor(length / safeBuckets));
      const step = Math.max(1, Math.floor(samplesPerBucket / 32));
      const rawPeaks = new Array<number>(safeBuckets).fill(0);
      let globalMax = 0;

      for (let b = 0; b < safeBuckets; b++) {
        const start = Math.floor((b * length) / safeBuckets);
        const end = Math.min(length, Math.floor(((b + 1) * length) / safeBuckets));
        let peak = 0;
        for (let i = start; i < end; i += step) {
          for (let c = 0; c < channelCount; c++) {
            const v = Math.abs(channels[c][i] ?? 0);
            if (v > peak) peak = v;
          }
        }
        rawPeaks[b] = peak;
        if (peak > globalMax) globalMax = peak;
      }

      const norm = globalMax > 0.001 ? globalMax : 1;
      return rawPeaks.map((p) => {
        const scaled = Math.pow(p / norm, 0.72);
        return Math.max(0.08, Math.min(1, Number(scaled.toFixed(3))));
      });
    } catch {
      return null;
    }
  })();

  waveformCache.set(key, task);
  return task;
}

export function useAudioWaveform(
  src: string | null | undefined,
  buckets = 120
): number[] | null {
  const [peaks, setPeaks] = useState<number[] | null>(null);

  useEffect(() => {
    if (!src) {
      setPeaks(null);
      return;
    }
    let cancelled = false;
    void getAudioWaveformPeaks(src, buckets).then((result) => {
      if (!cancelled) setPeaks(result);
    });
    return () => {
      cancelled = true;
    };
  }, [src, buckets]);

  return peaks;
}
