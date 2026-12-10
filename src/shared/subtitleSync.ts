import type { ComicScene, SubtitleConfig } from './comicTypes.ts';

/**
 * Semua properti gaya, tata letak, dan perilaku visual subtitle yang wajib
 * seragam di seluruh adegan dalam satu proyek (di luar isi teks, cue, & titleTag).
 */
export const SUBTITLE_STYLE_KEYS = [
  'enabled',
  'showTitleTag',
  'xPct',
  'yPct',
  'widthPct',
  'heightPct',
  'fontSize',
  'titleFontSize',
  'titleFontFamily',
  'wordByWord',
  'maxWordsPerLine',
  'activeWordColor',
  'fontFamily',
  'textAlign',
  'textColor',
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'bgColor',
  'bgOpacity',
  'bgStyle',
  'borderEnabled',
  'borderColor',
  'borderWidth',
  'borderStyle',
  'borderOpacity',
  'borderRadius',
  'padding',
] as const;

export type SubtitleStyleKey = (typeof SUBTITLE_STYLE_KEYS)[number];
export type SharedSubtitleStyle = Pick<SubtitleConfig, SubtitleStyleKey>;

export function extractSubtitleStyleProps(
  source: Partial<SubtitleConfig> | undefined | null
): Partial<SubtitleConfig> {
  if (!source || typeof source !== 'object') return {};
  const result: Record<string, unknown> = {};
  for (const key of SUBTITLE_STYLE_KEYS) {
    if (key in source && source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result as Partial<SubtitleConfig>;
}

/**
 * Menerapkan seluruh properti gaya subtitle (dari adegan sumber atau patch editan)
 * ke semua adegan proyek tanpa mengubah konten narasi/cue per adegan.
 */
export function syncSubtitleStyleAcrossScenes(
  scenes: ComicScene[],
  sourceOrPatch: Partial<SubtitleConfig> | undefined | null
): ComicScene[] {
  const sharedStyle = extractSubtitleStyleProps(sourceOrPatch);
  if (Object.keys(sharedStyle).length === 0) return scenes;
  return scenes.map((sc) => ({
    ...sc,
    subtitle: {
      ...(sc.subtitle || ({} as SubtitleConfig)),
      ...sharedStyle,
    },
  }));
}
