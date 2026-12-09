import crypto from 'node:crypto';
import type {
  ImageAssetRecord,
  VisualResearchProviderId,
} from '../../src/shared/visualResearchTypes.ts';
import { isSafePublicHttpUrl, isUnsafeOrNsfwImage } from '../urlSafety.ts';

export interface RawExternalImageCandidate {
  providerId: VisualResearchProviderId;
  imageUrl: string;
  thumbnailUrl?: string | null;
  sourcePageUrl?: string | null;
  sourceName: string;
  title?: string | null;
  caption?: string | null;
  description?: string | null;
  dateTaken?: string | null;
  datePublished?: string | null;
  authorOrPhotographer?: string | null;
  creditLine?: string | null;
  licenseType?: string | null;
  licenseUrl?: string | null;
  usageRestrictions?: string | null;
  copyrightStatus?: string | null;
  width?: number | null;
  height?: number | null;
  mimeType?: string | null;
  rawMetadataSummary?: string | null;
}

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

export function stripHtmlToCleanText(raw: unknown, maxLen = 600): string | null {
  if (typeof raw !== 'string') return null;
  let text = raw.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/gi, (m) => {
    return HTML_ENTITY_MAP[m.toLowerCase()] ?? ' ';
  });
  text = text.replace(/\s+/g, ' ').trim();
  if (!text || /^(unknown|none|null|n\/a|-|not provided)$/i.test(text)) {
    return null;
  }
  return text.slice(0, maxLen);
}

export function normalizeNullableText(raw: unknown, maxLen = 400): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned || /^(unknown|none|null|n\/a|-)$/i.test(cleaned)) {
    return null;
  }
  return cleaned.slice(0, maxLen);
}

export function normalizePositiveInt(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export function extractDomainFromUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

export function normalizeExternalCandidateToAsset(params: {
  projectId: string;
  sceneId: string;
  raw: RawExternalImageCandidate;
}): ImageAssetRecord | null {
  const { projectId, sceneId, raw } = params;
  const cleanImageUrl = String(raw.imageUrl || '').trim();
  if (!isSafePublicHttpUrl(cleanImageUrl)) return null;

  const cleanThumb = String(raw.thumbnailUrl || '').trim();
  const thumbnailUrl = isSafePublicHttpUrl(cleanThumb) ? cleanThumb : cleanImageUrl;

  const rawSourcePage = raw.sourcePageUrl ? String(raw.sourcePageUrl).trim() : '';
  const sourcePageUrl =
    rawSourcePage && isSafePublicHttpUrl(rawSourcePage) ? rawSourcePage : null;

  const title = stripHtmlToCleanText(raw.title, 240);
  const caption = stripHtmlToCleanText(raw.caption, 420);
  const description = stripHtmlToCleanText(raw.description, 700);
  const authorOrPhotographer = stripHtmlToCleanText(raw.authorOrPhotographer, 200);
  const creditLine = stripHtmlToCleanText(raw.creditLine, 240);
  const licenseType = stripHtmlToCleanText(raw.licenseType, 140);
  const rawLicenseUrl = raw.licenseUrl ? String(raw.licenseUrl).trim() : '';
  const licenseUrl =
    rawLicenseUrl && isSafePublicHttpUrl(rawLicenseUrl) ? rawLicenseUrl : null;
  const usageRestrictions = stripHtmlToCleanText(raw.usageRestrictions, 240);
  const copyrightStatus = stripHtmlToCleanText(raw.copyrightStatus, 140);
  const dateTaken = normalizeNullableText(raw.dateTaken, 80);
  const datePublished = normalizeNullableText(raw.datePublished, 80);
  const mimeType = normalizeNullableText(raw.mimeType, 60);
  const rawMetadataSummary = stripHtmlToCleanText(raw.rawMetadataSummary, 800);

  if (
    isUnsafeOrNsfwImage(
      cleanImageUrl,
      title || '',
      `${caption || ''} ${description || ''} ${authorOrPhotographer || ''}`
    )
  ) {
    return null;
  }

  const assetId = `ast-${crypto
    .createHash('sha1')
    .update(`${raw.providerId}:${cleanImageUrl}`)
    .digest('hex')
    .slice(0, 14)}`;

  return {
    id: assetId,
    projectId,
    sceneId,
    providerId: raw.providerId,
    imageUrl: cleanImageUrl,
    thumbnailUrl,
    sourcePageUrl,
    sourceName: normalizeNullableText(raw.sourceName, 120) || raw.providerId,
    sourceDomain:
      extractDomainFromUrl(sourcePageUrl) || extractDomainFromUrl(cleanImageUrl),
    title,
    caption,
    description,
    dateTaken,
    datePublished,
    authorOrPhotographer,
    creditLine,
    licenseType,
    licenseUrl,
    usageRestrictions,
    copyrightStatus,
    width: normalizePositiveInt(raw.width),
    height: normalizePositiveInt(raw.height),
    mimeType,
    rawMetadataSummary,
    createdAt: new Date().toISOString(),
  };
}
