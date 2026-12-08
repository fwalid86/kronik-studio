import type { SubtitleConfig } from '../shared/comicTypes';

export type SubtitleCueItem = NonNullable<SubtitleConfig['cues']>[number];

/** Preset posisi subtitle yang aman dari UI platform vertikal (Reels/Shorts/TikTok). */
export const SUBTITLE_SAFE_ZONE_PRESETS: Array<{
  id: string;
  label: string;
  scope: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  hint: string;
}> = [
  {
    id: 'bawah',
    label: 'Bawah',
    scope: 'Reels · Shorts',
    xPct: 50,
    yPct: 76,
    widthPct: 76,
    hint: 'Tepat di atas caption dan tombol aksi. Aman untuk Instagram Reels dan YouTube Shorts.',
  },
  {
    id: 'bawah-aman',
    label: 'Bawah Ekstra Aman',
    scope: 'TikTok · Reels',
    xPct: 50,
    yPct: 67,
    widthPct: 70,
    hint: 'Naik di atas area caption TikTok yang tinggi; tetap terlihat meski UI platform menutup 18% bawah.',
  },
  {
    id: 'tengah',
    label: 'Tengah',
    scope: 'Semua platform',
    xPct: 50,
    yPct: 50,
    widthPct: 76,
    hint: 'Di tengah frame, bebas dari UI atas maupun bawah.',
  },
  {
    id: 'atas',
    label: 'Atas',
    scope: 'Reels · Shorts',
    xPct: 50,
    yPct: 26,
    widthPct: 76,
    hint: 'Di bawah bilah atas dan area profil, di atas wajah/subjek utama.',
  },
];

export type SubtitleCueDraft = { start: number; end: number; text: string };

let sharedCueClipboard: SubtitleCueDraft[] = [];

export function getSubtitleCueClipboard(): SubtitleCueDraft[] {
  return sharedCueClipboard;
}

export function setSubtitleCueClipboard(cues: SubtitleCueDraft[]): void {
  sharedCueClipboard = cues.map(({ start, end, text }) => ({ start, end, text }));
}

/**
 * Pecah teks dialog/narasi menjadi beberapa cue manual dengan durasi proporsional
 * terhadap panjang karakter tiap kalimat.
 */
export function buildSentenceCuesFromText(
  rawText: string,
  totalDurationSec: number
): SubtitleCueItem[] {
  const clean = (rawText || '').trim();
  if (!clean) return [];

  const parts = clean
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks =
    parts.length > 1
      ? parts
      : (() => {
          const words = clean.split(/\s+/).filter(Boolean);
          if (words.length <= 8) return [clean];
          const mid = Math.ceil(words.length / 2);
          return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
        })();

  const safeDur = Math.max(0.5, totalDurationSec);
  const totalWeight = chunks.reduce((sum, ch) => sum + Math.max(4, ch.length), 0);
  let cursor = 0;

  return chunks.map((text, idx) => {
    const isLast = idx === chunks.length - 1;
    const slice = isLast
      ? Math.max(0.2, safeDur - cursor)
      : Math.max(0.4, (Math.max(4, text.length) / totalWeight) * safeDur);
    const start = Math.round(cursor * 100) / 100;
    const end = isLast
      ? Math.round(safeDur * 100) / 100
      : Math.min(safeDur, Math.round((cursor + slice) * 100) / 100);
    cursor = end;
    return {
      id: `cue-${Date.now()}-${idx}`,
      start,
      end: Math.max(start + 0.1, end),
      text,
    };
  });
}
