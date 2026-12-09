import fs from 'node:fs';
import path from 'node:path';
import type { FreeImageProviderId, ProviderStatus } from '../src/shared/comicTypes.ts';
import { getApiKeys, withKeyRotation } from './apiKeyPool.ts';
import { extractPhotosFromNewsArticle, searchNewsArticles } from './newsProviders.ts';
import { getProjectMediaDir, sanitizeId } from './storage.ts';
import { isSafePublicHttpUrl, isUnsafeOrNsfwImage } from './urlSafety.ts';

export { isUnsafeOrNsfwImage };

export interface FreeImageCandidate {
  url: string;
  thumbUrl: string;
  title: string;
  source: Exclude<FreeImageProviderId, 'auto'>;
  sourceLabel: string;
  width: number;
  height: number;
  author?: string;
  license?: string;
  score: number;
}

const FREE_IMAGE_STOPWORDS = new Set([
  'close', 'closeup', 'close-up', 'wide', 'medium', 'shot', 'angle', 'view', 'bird', 'aerial',
  'dramatic', 'cinematic', 'lighting', 'shadow', 'shadows', 'dark', 'moody', 'vibrant', 'color',
  'hyperrealistic', 'photorealistic', 'realistic', 'archival', 'documentary', 'photograph',
  'photography', 'photo', 'picture', 'image', 'illustration', 'painting', 'vintage', 'retro',
  'historic', 'historical', 'scene', 'depiction', 'showing', 'background', 'foreground',
  'portrait', 'vertical', 'horizontal', 'landscape', 'widescreen', 'framing', 'detailed',
  'high', 'resolution', '4k', '8k', 'text', 'watermark', 'watermarks', 'bubbles', 'speech',
  'with', 'and', 'the', 'for', 'from', 'into', 'onto', 'over', 'under', 'near', 'about',
  'this', 'that', 'these', 'those', 'were', 'was', 'are', 'have', 'has', 'had', 'been',
  'ilustrasi', 'foto', 'nyata', 'gambar', 'suasana', 'adegan', 'latar', 'tampak', 'sudut',
  'kamera', 'dengan', 'yang', 'dari', 'pada', 'atau', 'dan', 'tanpa', 'teks', 'dramatis',
  'sinematik', 'arsip', 'dokumenter', 'rekonstruksi', 'secara', 'sedang', 'dalam', 'untuk',
  'adalah', 'akan', 'telah', 'sudah', 'masih', 'belum', 'tidak', 'bukan', 'sangat', 'lebih',
  'paling', 'hanya', 'saja', 'juga', 'karena', 'oleh', 'saat', 'ketika', 'setelah', 'sebelum',
  'melalui', 'menjadi', 'terjadi', 'terlihat', 'tampak', 'dapat', 'bisa', 'agar', 'supaya',
]);

const REQUEST_HEADERS = {
  'User-Agent': 'KronikStudio/1.0 (https://kronik.studio)',
  Accept: 'application/json',
};

function cleanTokenList(text: string): string[] {
  const normalized = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return [];
  const tokens = normalized
    .split(' ')
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !FREE_IMAGE_STOPWORDS.has(t.toLowerCase()));
  return Array.from(new Set(tokens));
}

export function extractCleanSearchQueries(keywords?: string, query?: string): string[] {
  const kwRaw = String(keywords || '').trim();
  const qRaw = String(query || '').trim();
  const kwTokens = cleanTokenList(kwRaw);
  const qTokens = cleanTokenList(qRaw);

  const rankTokens = (arr: string[]) =>
    [...arr].sort((a, b) => {
      const aSpecific = GENERIC_CATEGORY_TERMS.has(a.toLowerCase()) ? 0 : 1;
      const bSpecific = GENERIC_CATEGORY_TERMS.has(b.toLowerCase()) ? 0 : 1;
      if (aSpecific !== bSpecific) return bSpecific - aSpecific;
      const aProper = /^[A-Z0-9]/.test(a) ? 1 : 0;
      const bProper = /^[A-Z0-9]/.test(b) ? 1 : 0;
      if (aProper !== bProper) return bProper - aProper;
      return b.length - a.length;
    });

  const rankedKw = rankTokens(kwTokens);
  const rankedQ = rankTokens(qTokens);
  const out: string[] = [];
  const pushQ = (s: string) => {
    const trimmed = s.replace(/\s+/g, ' ').trim();
    if (trimmed.length >= 2 && !out.includes(trimmed)) out.push(trimmed);
  };

  if (kwRaw && kwRaw.split(/\s+/).length <= 5 && kwTokens.length > 0) {
    pushQ(kwRaw);
  }
  if (kwTokens.length >= 2) {
    pushQ(kwTokens.slice(0, 4).join(' '));
    pushQ(rankedKw.slice(0, 3).join(' '));
    pushQ(rankedKw.slice(0, 2).join(' '));
  } else if (kwTokens.length === 1 && (/^[A-Z]/.test(kwTokens[0]) || kwTokens[0].length >= 5)) {
    pushQ(kwTokens[0]);
  }

  if (qTokens.length >= 2) {
    pushQ(qTokens.slice(0, 4).join(' '));
    pushQ(rankedQ.slice(0, 3).join(' '));
    pushQ(rankedQ.slice(0, 2).join(' '));
  } else if (out.length === 0 && rankedQ.length === 1 && (/^[A-Z]/.test(rankedQ[0]) || rankedQ[0].length >= 4)) {
    // Hanya izinkan 1 kata jika memang hanya ada 1 kata kunci spesifik (mis. "Borobudur")
    pushQ(rankedQ[0]);
  }

  if (out.length === 0 && qRaw && qRaw.split(/\s+/).length <= 4) {
    pushQ(qRaw);
  }
  return out.slice(0, 5);
}

function isBadImageUrl(url: string, queryText: string): boolean {
  const lower = url.toLowerCase();
  if (!lower.startsWith('http')) return true;
  if (/\.(svg|djvu|tiff?|pdf|ogv|webm|mp4)(\?|$)/i.test(lower)) return true;
  if (/\.(pdf|djvu)\//i.test(lower)) return true;
  if (/logo|icon|emblem|coat_of_arms|flag_of_|nuvola|commons-logo|wiki-logo|ambox|padlock|placeholder|avatar|sprite/i.test(lower)) {
    return true;
  }
  const wantsMap = /\b(map|peta|atlas|chart|globe)\b/i.test(queryText);
  if (!wantsMap && /blank_map|location_map|locator_map/i.test(lower)) return true;
  return false;
}

const GENERIC_CATEGORY_TERMS = new Set([
  'gunung', 'mount', 'mountain', 'mountains', 'kota', 'city', 'pulau', 'island',
  'sungai', 'river', 'laut', 'sea', 'danau', 'lake', 'benteng', 'fort', 'fortress',
  'perang', 'war', 'pertempuran', 'battle', 'perjanjian', 'treaty', 'agreement',
  'presiden', 'president', 'raja', 'king', 'ratu', 'queen', 'museum', 'masjid',
  'mosque', 'candi', 'temple', 'gedung', 'building', 'berita', 'news', 'indonesia',
  'dunia', 'world', 'sejarah', 'history', 'letusan', 'eruption', 'meletus', 'daftar',
  'list', 'foto', 'photo', 'gambar', 'image', 'tahun', 'year', 'hari', 'day',
]);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWholeToken(hay: string, token: string): boolean {
  const lowTok = token.toLowerCase();
  if (!lowTok) return false;
  if (lowTok.length <= 3) {
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(lowTok)}([^\\p{L}\\p{N}]|$)`, 'iu').test(hay);
  }
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(lowTok)}`, 'iu').test(hay);
}

export function evaluateQueryMatch(
  candidateText: string,
  queryText: string
): {
  totalMatches: number;
  specificMatches: number;
  tokenCount: number;
  specificTokenCount: number;
  isRelevant: boolean;
} {
  const qTokens = cleanTokenList(queryText).filter((t) => t.length >= 2);
  if (qTokens.length === 0) {
    return { totalMatches: 0, specificMatches: 0, tokenCount: 0, specificTokenCount: 0, isRelevant: true };
  }
  const hay = candidateText.toLowerCase();
  const specificTokens = qTokens.filter((t) => !GENERIC_CATEGORY_TERMS.has(t.toLowerCase()));
  let totalMatches = 0;
  let specificMatches = 0;
  for (const tok of qTokens) {
    if (matchesWholeToken(hay, tok)) {
      totalMatches += 1;
      if (!GENERIC_CATEGORY_TERMS.has(tok.toLowerCase())) {
        specificMatches += 1;
      }
    }
  }
  let isRelevant = true;
  if (specificTokens.length >= 1 && specificMatches === 0) {
    isRelevant = false;
  } else if (qTokens.length >= 2 && totalMatches === 0) {
    isRelevant = false;
  } else if (qTokens.length === 1 && totalMatches === 0) {
    isRelevant = false;
  }
  return {
    totalMatches,
    specificMatches,
    tokenCount: qTokens.length,
    specificTokenCount: specificTokens.length,
    isRelevant,
  };
}

function countQueryMatches(candidateText: string, queryText: string): number {
  return evaluateQueryMatch(candidateText, queryText).totalMatches;
}

function scoreImageCandidate(
  url: string,
  width: number,
  height: number,
  baseBoost: number,
  aspectRatio?: string,
  relevanceMatches = 0,
  queryTokenCount = 0
): number {
  let score = baseBoost;
  if (queryTokenCount > 0) {
    if (relevanceMatches >= 2) score += 34 + Math.min(24, (relevanceMatches - 2) * 10);
    else if (relevanceMatches === 1) score += 16;
    else score -= 35;
  }
  if (/\.(jpe?g|webp)(\?|$)/i.test(url)) score += 10;
  else if (/\.png(\?|$)/i.test(url)) score += 5;
  if (width >= 600 && height >= 400) score += 6;
  if (width > 0 && height > 0) {
    const isPortraitImg = height >= width;
    if (aspectRatio === '9:16' && isPortraitImg) score += 7;
    else if (aspectRatio === '16:9' && !isPortraitImg) score += 7;
  }
  return score;
}

async function searchWikipediaImages(
  host: 'en.wikipedia.org' | 'id.wikipedia.org',
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const source: 'wikipedia-en' | 'wikipedia-id' =
    host === 'id.wikipedia.org' ? 'wikipedia-id' : 'wikipedia-en';
  const sourceLabel = host === 'id.wikipedia.org' ? 'Wikipedia ID' : 'Wikipedia EN';
  const url = `https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    q
  )}&gsrlimit=8&prop=pageimages&piprop=original|thumbnail&pithumbsize=1280&format=json&origin=*`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  if (json?.error) return [];
  const pages = Object.values(json?.query?.pages || {}) as any[];
  const out: FreeImageCandidate[] = [];
  for (const p of pages) {
    const thumb = p?.thumbnail;
    const orig = p?.original;
    const chosen = thumb?.source
      ? { url: String(thumb.source), w: Number(thumb.width || 0), h: Number(thumb.height || 0) }
      : orig?.source
        ? { url: String(orig.source), w: Number(orig.width || 0), h: Number(orig.height || 0) }
        : null;
    if (!chosen || !chosen.url) continue;
    const pageTitle = String(p?.title || q);
    if (isBadImageUrl(chosen.url, q) || isUnsafeOrNsfwImage(chosen.url, pageTitle, orig?.source)) continue;
    if (chosen.w > 0 && chosen.w < 320) continue;
    if (chosen.h > 0 && chosen.h < 220) continue;
    const rel = evaluateQueryMatch(`${pageTitle} ${chosen.url}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: chosen.url,
      thumbUrl: String(thumb?.source || chosen.url),
      title: pageTitle,
      source,
      sourceLabel,
      width: chosen.w,
      height: chosen.h,
      license: 'Wikimedia / Wikipedia',
      score: scoreImageCandidate(chosen.url, chosen.w, chosen.h, 30, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchWikimediaCommonsImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    q
  )}&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json&origin=*`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  if (json?.error) return [];
  const pages = Object.values(json?.query?.pages || {}) as any[];
  const out: FreeImageCandidate[] = [];
  for (const p of pages) {
    const info = p?.imageinfo?.[0];
    if (!info) continue;
    const mime = String(info?.mime || '').toLowerCase();
    const isRasterMime = mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
    const rawUrl = String(info?.thumburl || info?.url || '');
    if (!rawUrl || (!isRasterMime && !/\.(jpe?g|png|webp)(\?|$)/i.test(rawUrl))) continue;
    const title = String(p?.title || q).replace(/^File:/i, '').replace(/\.[^.]+$/, '');
    if (isBadImageUrl(rawUrl, q) || isUnsafeOrNsfwImage(rawUrl, title, String(p?.title || ''))) continue;
    const w = Number(info?.thumbwidth || info?.width || 0);
    const h = Number(info?.thumbheight || info?.height || 0);
    if (w > 0 && w < 320) continue;
    if (h > 0 && h < 220) continue;
    const rel = evaluateQueryMatch(`${title} ${rawUrl}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: rawUrl,
      thumbUrl: rawUrl,
      title,
      source: 'wikimedia-commons',
      sourceLabel: 'Wikimedia Commons',
      width: w,
      height: h,
      license: 'Wikimedia Commons',
      score: scoreImageCandidate(rawUrl, w, h, 24, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchOpenverseImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&mature=false&filter_dead=true&page_size=12&format=json`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const results = Array.isArray(json?.results) ? json.results : [];
  const out: FreeImageCandidate[] = [];
  for (const item of results) {
    if (item?.mature === true) continue;
    const u = String(item?.url || '');
    const title = String(item?.title || q);
    const tagsStr = Array.isArray(item?.tags)
      ? item.tags.map((t: any) => String(t?.name || t || '')).join(' ')
      : '';
    const author = item?.creator ? String(item.creator) : undefined;
    if (!u || isBadImageUrl(u, q) || isUnsafeOrNsfwImage(u, title, `${author || ''} ${tagsStr}`)) continue;
    const w = Number(item?.width || 0);
    const h = Number(item?.height || 0);
    if (w > 0 && w < 320) continue;
    if (h > 0 && h < 220) continue;
    const rel = evaluateQueryMatch(`${title} ${tagsStr} ${u}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: u,
      thumbUrl: String(item?.thumbnail || u),
      title,
      source: 'openverse',
      sourceLabel: 'Openverse',
      width: w,
      height: h,
      author,
      license: item?.license ? String(item.license).toUpperCase() : 'CC',
      score: scoreImageCandidate(u, w, h, 26, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchNasaImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page_size=12`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const items = Array.isArray(json?.collection?.items) ? json.collection.items : [];
  const out: FreeImageCandidate[] = [];
  for (const item of items) {
    const data = item?.data?.[0] ?? {};
    const links: any[] = Array.isArray(item?.links) ? item.links : [];
    const altLink =
      links.find((l) => l?.rel === 'alternate' && /\.(jpe?g|png|webp)(\?|$)/i.test(String(l?.href || ''))) ||
      links.find((l) => l?.rel === 'canonical' && /\.(jpe?g|png|webp)(\?|$)/i.test(String(l?.href || ''))) ||
      links.find((l) => l?.rel === 'preview') ||
      links[0];
    const thumbLink = links.find((l) => l?.rel === 'preview') || altLink;
    const rawUrl = String(altLink?.href || '');
    const title = String(data?.title || q);
    if (!rawUrl || isBadImageUrl(rawUrl, q) || isUnsafeOrNsfwImage(rawUrl, title)) continue;
    // Upgrade ~thumb.jpg -> ~medium.jpg for higher res when NASA canonical is thumb
    const fullUrl = rawUrl.replace(/~thumb\.(jpe?g|png)$/i, '~medium.$1');
    const w = Number(altLink?.width || thumbLink?.width || 0);
    const h = Number(altLink?.height || thumbLink?.height || 0);
    const rel = evaluateQueryMatch(`${title} ${data?.description || ''} ${fullUrl}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: fullUrl,
      thumbUrl: String(thumbLink?.href || fullUrl),
      title,
      source: 'nasa-images',
      sourceLabel: 'NASA Library',
      width: w,
      height: h,
      author: data?.center ? `NASA ${data.center}` : 'NASA',
      license: 'Public Domain (NASA)',
      score: scoreImageCandidate(fullUrl, w, h, 24, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchArticImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(
    q
  )}&limit=12&fields=id,title,image_id,artist_display`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const iiif = String(json?.config?.iiif_url || 'https://www.artic.edu/iiif/2').replace(/\/+$/, '');
  const items = Array.isArray(json?.data) ? json.data : [];
  const out: FreeImageCandidate[] = [];
  for (const item of items) {
    if (!item?.image_id) continue;
    const fullUrl = `${iiif}/${item.image_id}/full/1200,/0/default.jpg`;
    const thumbUrl = `${iiif}/${item.image_id}/full/400,/0/default.jpg`;
    const title = String(item?.title || q);
    const author = item?.artist_display ? String(item.artist_display).split('\n')[0] : undefined;
    if (isUnsafeOrNsfwImage(fullUrl, title, author)) continue;
    const rel = evaluateQueryMatch(`${title} ${author || ''}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: fullUrl,
      thumbUrl,
      title,
      source: 'artic',
      sourceLabel: 'Art Institute of Chicago',
      width: 1200,
      height: 900,
      author,
      license: 'CC0 Public Domain',
      score: scoreImageCandidate(fullUrl, 1200, 900, 21, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchClevelandImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://openaccess-api.clevelandart.org/api/artworks/?q=${encodeURIComponent(
    q
  )}&has_image=1&limit=12`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const items = Array.isArray(json?.data) ? json.data : [];
  const out: FreeImageCandidate[] = [];
  for (const item of items) {
    const web = item?.images?.web;
    const print = item?.images?.print;
    const fullUrl = String(web?.url || print?.url || '');
    const title = String(item?.title || q);
    const author = item?.creators?.[0]?.description ? String(item.creators[0].description) : undefined;
    if (!fullUrl || isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title, author)) continue;
    const w = Number(web?.width || print?.width || 0);
    const h = Number(web?.height || print?.height || 0);
    const rel = evaluateQueryMatch(`${title} ${author || ''}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: fullUrl,
      thumbUrl: String(web?.url || fullUrl),
      title,
      source: 'cleveland',
      sourceLabel: 'Cleveland Museum',
      width: w,
      height: h,
      author,
      license: String(item?.share_license_status || 'CC0'),
      score: scoreImageCandidate(fullUrl, w, h, 21, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchVamImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://api.vam.ac.uk/v2/objects/search?q=${encodeURIComponent(
    q
  )}&images_exist=1&page_size=12`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const records = Array.isArray(json?.records) ? json.records : [];
  const out: FreeImageCandidate[] = [];
  for (const rec of records) {
    const base = String(rec?._images?._iiif_image_base_url || '').replace(/\/+$/, '');
    const thumb = String(rec?._images?._primary_thumbnail || '');
    const fullUrl = base ? `${base}/full/!1200,1200/0/default.jpg` : thumb;
    const title = String(rec?._primaryTitle || rec?.objectType || q);
    const author = rec?._primaryMaker?.name ? String(rec._primaryMaker.name) : undefined;
    if (!fullUrl || isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title, author)) continue;
    const rel = evaluateQueryMatch(`${title} ${author || ''}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: fullUrl,
      thumbUrl: thumb || fullUrl,
      title,
      source: 'vam',
      sourceLabel: 'V&A Museum',
      width: 1200,
      height: 1200,
      author,
      license: 'V&A Open Access',
      score: scoreImageCandidate(fullUrl, 1200, 1200, 20, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchInternetArchiveImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const queryExpr = `mediatype:image AND (${q})`;
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
    queryExpr
  )}&fl[]=identifier,title,creator&rows=12&output=json`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const docs = Array.isArray(json?.response?.docs) ? json.response.docs : [];
  const out: FreeImageCandidate[] = [];
  for (const doc of docs) {
    const id = String(doc?.identifier || '').trim();
    if (!id) continue;
    const imgUrl = `https://archive.org/services/img/${encodeURIComponent(id)}`;
    const title = Array.isArray(doc?.title) ? String(doc.title[0] || id) : String(doc?.title || id);
    const author = Array.isArray(doc?.creator) ? String(doc.creator[0]) : doc?.creator ? String(doc.creator) : undefined;
    if (isUnsafeOrNsfwImage(imgUrl, title, `${id} ${author || ''}`)) continue;
    const rel = evaluateQueryMatch(`${title} ${id}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: imgUrl,
      thumbUrl: imgUrl,
      title,
      source: 'archive',
      sourceLabel: 'Internet Archive',
      width: 800,
      height: 600,
      author,
      license: 'Archive.org',
      score: scoreImageCandidate(imgUrl, 800, 600, 18, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchINaturalistImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://api.inaturalist.org/v1/observations?q=${encodeURIComponent(
    q
  )}&photos=true&per_page=12`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const results = Array.isArray(json?.results) ? json.results : [];
  const out: FreeImageCandidate[] = [];
  for (const obs of results) {
    const photo = obs?.photos?.[0];
    const sqUrl = String(photo?.url || '');
    if (!sqUrl) continue;
    const fullUrl = sqUrl.replace('/square.', '/large.');
    const thumbUrl = sqUrl.replace('/square.', '/medium.');
    const title = String(
      obs?.taxon?.preferred_common_name || obs?.taxon?.name || obs?.species_guess || q
    );
    if (isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title)) continue;
    const w = Number(photo?.original_dimensions?.width || 1024);
    const h = Number(photo?.original_dimensions?.height || 768);
    const rel = evaluateQueryMatch(`${title} ${obs?.place_guess || ''}`, q);
    if (!rel.isRelevant) continue;
    out.push({
      url: fullUrl,
      thumbUrl,
      title,
      source: 'inaturalist',
      sourceLabel: 'iNaturalist',
      width: w,
      height: h,
      author: obs?.user?.name || obs?.user?.login || undefined,
      license: photo?.license_code ? String(photo.license_code).toUpperCase() : 'CC',
      score: scoreImageCandidate(fullUrl, w, h, 20, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  }
  return out;
}

async function searchWallhavenImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const url = `https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(q)}&purity=100`;
  const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const items = Array.isArray(json?.data) ? json.data : [];
  const out: FreeImageCandidate[] = [];
  for (const item of items.slice(0, 12)) {
    if (item?.purity && item.purity !== 'sfw') continue;
    const fullUrl = String(item?.path || '');
    const category = item?.category ? String(item.category) : 'general';
    const title = `Wallpaper (${category} · ${item?.resolution || 'HD'})`;
    if (!fullUrl || isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title, category)) continue;
    const w = Number(item?.dimension_x || 0);
    const h = Number(item?.dimension_y || 0);
    const thumbUrl = String(item?.thumbs?.large || item?.thumbs?.original || fullUrl);
    out.push({
      url: fullUrl,
      thumbUrl,
      title,
      source: 'wallhaven',
      sourceLabel: 'Wallhaven HD',
      width: w,
      height: h,
      license: 'Wallhaven',
      score: scoreImageCandidate(fullUrl, w, h, 10, aspectRatio, 0, 0),
    });
  }
  return out;
}

async function searchPexelsImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  if (getApiKeys('PEXELS_API_KEY').length === 0) return [];
  return withKeyRotation('PEXELS_API_KEY', async (apiKey) => {
    const orient = aspectRatio === '9:16' ? '&orientation=portrait' : aspectRatio === '16:9' ? '&orientation=landscape' : '';
    const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=12${orient}`;
    const r = await fetch(url, {
      headers: { Authorization: apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const err = new Error(`Pexels gagal (${r.status})`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    const json = (await r.json()) as any;
    const photos = Array.isArray(json?.photos) ? json.photos : [];
    return photos
      .map((p: any) => {
        const fullUrl = String(p?.src?.large2x || p?.src?.large || p?.src?.original || '');
        const thumbUrl = String(p?.src?.medium || fullUrl);
        if (!fullUrl) return null;
        const w = Number(p?.width || 0);
        const h = Number(p?.height || 0);
        const alt = String(p?.alt || '');
        const rel = evaluateQueryMatch(`${alt} ${String(p?.url || '')}`, q);
        if (alt && !rel.isRelevant) return null;
        return {
          url: fullUrl,
          thumbUrl,
          title: alt || q,
          source: 'pexels' as const,
          sourceLabel: 'Pexels',
          width: w,
          height: h,
          author: p?.photographer ? String(p.photographer) : undefined,
          license: 'Pexels Free',
          score: scoreImageCandidate(fullUrl, w, h, 34, aspectRatio, rel.totalMatches, rel.tokenCount),
        };
      })
      .filter(Boolean) as FreeImageCandidate[];
  });
}

async function searchUnsplashImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  if (getApiKeys('UNSPLASH_ACCESS_KEY').length === 0) return [];
  return withKeyRotation('UNSPLASH_ACCESS_KEY', async (apiKey) => {
    const orient = aspectRatio === '9:16' ? '&orientation=portrait' : aspectRatio === '16:9' ? '&orientation=landscape' : '';
    const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=12${orient}`;
    const r = await fetch(url, {
      headers: { Authorization: `Client-ID ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const err = new Error(`Unsplash gagal (${r.status})`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    const json = (await r.json()) as any;
    const results = Array.isArray(json?.results) ? json.results : [];
    return results
      .map((p: any) => {
        const fullUrl = String(p?.urls?.regular || p?.urls?.full || '');
        const thumbUrl = String(p?.urls?.small || fullUrl);
        if (!fullUrl) return null;
        const w = Number(p?.width || 0);
        const h = Number(p?.height || 0);
        const desc = String(p?.alt_description || p?.description || '');
        const tagsStr = Array.isArray(p?.tags) ? p.tags.map((t: any) => String(t?.title || '')).join(' ') : '';
        const rel = evaluateQueryMatch(`${desc} ${tagsStr}`, q);
        if ((desc || tagsStr) && !rel.isRelevant) return null;
        return {
          url: fullUrl,
          thumbUrl,
          title: desc || q,
          source: 'unsplash' as const,
          sourceLabel: 'Unsplash',
          width: w,
          height: h,
          author: p?.user?.name ? String(p.user.name) : undefined,
          license: 'Unsplash License',
          score: scoreImageCandidate(fullUrl, w, h, 34, aspectRatio, rel.totalMatches, rel.tokenCount),
        };
      })
      .filter(Boolean) as FreeImageCandidate[];
  });
}

async function searchPixabayImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  if (getApiKeys('PIXABAY_API_KEY').length === 0) return [];
  return withKeyRotation('PIXABAY_API_KEY', async (apiKey) => {
    const orient = aspectRatio === '9:16' ? 'vertical' : aspectRatio === '16:9' ? 'horizontal' : 'all';
    const url = `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(
      q
    )}&image_type=photo&safesearch=true&per_page=12&orientation=${orient}`;
    const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      const err = new Error(`Pixabay gagal (${r.status})`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    const json = (await r.json()) as any;
    const hits = Array.isArray(json?.hits) ? json.hits : [];
    return hits
      .map((p: any) => {
        const fullUrl = String(p?.largeImageURL || p?.webformatURL || '');
        const thumbUrl = String(p?.webformatURL || p?.previewURL || fullUrl);
        if (!fullUrl) return null;
        const w = Number(p?.imageWidth || p?.webformatWidth || 0);
        const h = Number(p?.imageHeight || p?.webformatHeight || 0);
        const tags = String(p?.tags || '');
        const rel = evaluateQueryMatch(tags, q);
        if (tags && !rel.isRelevant) return null;
        return {
          url: fullUrl,
          thumbUrl,
          title: tags || q,
          source: 'pixabay' as const,
          sourceLabel: 'Pixabay',
          width: w,
          height: h,
          author: p?.user ? String(p.user) : undefined,
          license: 'Pixabay Free',
          score: scoreImageCandidate(fullUrl, w, h, 33, aspectRatio, rel.totalMatches, rel.tokenCount),
        };
      })
      .filter(Boolean) as FreeImageCandidate[];
  });
}

async function searchSmithsonianImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  if (getApiKeys('SMITHSONIAN_API_KEY').length === 0) return [];
  return withKeyRotation('SMITHSONIAN_API_KEY', async (apiKey) => {
    const url = `https://api.si.edu/openaccess/api/v1.0/search?q=${encodeURIComponent(
      q
    )}&rows=12&api_key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      const err = new Error(`Smithsonian gagal (${r.status})`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    const json = (await r.json()) as any;
    const rows = Array.isArray(json?.response?.rows) ? json.response.rows : [];
    const out: FreeImageCandidate[] = [];
    for (const row of rows) {
      const media = row?.content?.descriptiveNonRepeating?.online_media?.media;
      const first = Array.isArray(media) ? media.find((m: any) => m?.content || m?.thumbnail) : null;
      const fullUrl = String(first?.content || first?.thumbnail || '');
      const title = String(row?.title || q);
      if (!fullUrl || isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title)) continue;
      const rel = evaluateQueryMatch(`${title} ${fullUrl}`, q);
      if (!rel.isRelevant) continue;
      out.push({
        url: fullUrl,
        thumbUrl: String(first?.thumbnail || fullUrl),
        title,
        source: 'smithsonian',
        sourceLabel: 'Smithsonian',
        width: 1000,
        height: 800,
        license: 'Smithsonian CC0',
        score: scoreImageCandidate(fullUrl, 1000, 800, 25, aspectRatio, rel.totalMatches, rel.tokenCount),
      });
    }
    return out;
  });
}

async function searchHarvardImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  if (getApiKeys('HARVARD_ART_API_KEY').length === 0) return [];
  return withKeyRotation('HARVARD_ART_API_KEY', async (apiKey) => {
    const url = `https://api.harvardartmuseums.org/object?q=${encodeURIComponent(
      q
    )}&hasimage=1&size=12&apikey=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      const err = new Error(`Harvard Art Museums gagal (${r.status})`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    const json = (await r.json()) as any;
    const records = Array.isArray(json?.records) ? json.records : [];
    const out: FreeImageCandidate[] = [];
    for (const rec of records) {
      const fullUrl = String(rec?.primaryimageurl || rec?.images?.[0]?.baseimageurl || '');
      const title = String(rec?.title || q);
      const author = rec?.people?.[0]?.name ? String(rec.people[0].name) : undefined;
      if (!fullUrl || isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title, author)) continue;
      const w = Number(rec?.images?.[0]?.width || 1000);
      const h = Number(rec?.images?.[0]?.height || 800);
      const rel = evaluateQueryMatch(`${title} ${author || ''}`, q);
      if (!rel.isRelevant) continue;
      out.push({
        url: fullUrl,
        thumbUrl: fullUrl,
        title,
        source: 'harvard',
        sourceLabel: 'Harvard Art',
        width: w,
        height: h,
        author,
        license: 'Harvard Open Access',
        score: scoreImageCandidate(fullUrl, w, h, 24, aspectRatio, rel.totalMatches, rel.tokenCount),
      });
    }
    return out;
  });
}

async function searchEuropeanaImages(
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  if (getApiKeys('EUROPEANA_API_KEY').length === 0) return [];
  return withKeyRotation('EUROPEANA_API_KEY', async (apiKey) => {
    const url = `https://api.europeana.eu/record/v2/search.json?wskey=${encodeURIComponent(
      apiKey
    )}&query=${encodeURIComponent(q)}&media=true&qf=TYPE:IMAGE&rows=12`;
    const r = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      const err = new Error(`Europeana gagal (${r.status})`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    const json = (await r.json()) as any;
    const items = Array.isArray(json?.items) ? json.items : [];
    const out: FreeImageCandidate[] = [];
    for (const item of items) {
      const fullUrl = String(item?.edmIsShownBy?.[0] || item?.edmPreview?.[0] || '');
      const thumbUrl = String(item?.edmPreview?.[0] || fullUrl);
      const title = String(item?.title?.[0] || q);
      const desc = item?.dcDescription?.[0] ? String(item.dcDescription[0]) : '';
      const author = item?.dcCreator?.[0] ? String(item.dcCreator[0]) : undefined;
      if (!fullUrl || isBadImageUrl(fullUrl, q) || isUnsafeOrNsfwImage(fullUrl, title, author)) continue;
      const rel = evaluateQueryMatch(`${title} ${desc} ${author || ''}`, q);
      if (!rel.isRelevant) continue;
      out.push({
        url: fullUrl,
        thumbUrl,
        title,
        source: 'europeana',
        sourceLabel: 'Europeana',
        width: 900,
        height: 700,
        author,
        license: item?.rights?.[0] ? String(item.rights[0]) : 'Europeana',
        score: scoreImageCandidate(fullUrl, 900, 700, 23, aspectRatio, rel.totalMatches, rel.tokenCount),
      });
    }
    return out;
  });
}

async function searchNewsPhotoCandidates(
  region: 'all' | 'id' | 'global',
  q: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  const sourceId: Exclude<FreeImageProviderId, 'auto'> =
    region === 'id' ? 'news-id' : region === 'global' ? 'news-global' : 'news-auto';
  const articles = await searchNewsArticles({
    query: q,
    region,
    category: 'all',
    provider: 'auto',
    limit: 16,
    enrichImages: true,
  });

  const out: FreeImageCandidate[] = [];
  const seen = new Set<string>();
  const pushImg = (imgUrl: string, artTitle: string, srcLabel: string, artSummary?: string) => {
    const clean = String(imgUrl || '').trim();
    if (!clean || seen.has(clean)) return;
    if (isBadImageUrl(clean, q) || isUnsafeOrNsfwImage(clean, artTitle, artSummary)) return;
    const rel = evaluateQueryMatch(`${artTitle} ${artSummary || ''} ${clean}`, q);
    if (!rel.isRelevant) return;
    seen.add(clean);
    out.push({
      url: clean,
      thumbUrl: clean,
      title: artTitle || q,
      source: sourceId,
      sourceLabel: `Berita · ${srcLabel}`,
      width: 1200,
      height: 675,
      license: `Berita (${srcLabel})`,
      score: scoreImageCandidate(clean, 1200, 675, 34, aspectRatio, rel.totalMatches, rel.tokenCount),
    });
  };

  for (const art of articles) {
    const imgs = [art.imageUrl, ...(art.images || [])].filter((u): u is string => Boolean(u));
    for (const u of imgs) {
      pushImg(u, art.title, art.sourceLabel, art.summary);
    }
  }

  // Jika artikel cocok ditemukan namun foto artikel masih < 4, ekstrak galeri foto dari 3 artikel teratas
  if (out.length < 4 && articles.length > 0) {
    const topRelevant = articles
      .filter((a) => evaluateQueryMatch(`${a.title} ${a.summary || ''}`, q).isRelevant)
      .slice(0, 3);
    const extractedLists = await Promise.allSettled(
      topRelevant.map(async (art) => ({
        art,
        photos: await extractPhotosFromNewsArticle(art.url),
      }))
    );
    for (const item of extractedLists) {
      if (item.status !== 'fulfilled') continue;
      const { art, photos } = item.value;
      for (const pUrl of photos.slice(0, 5)) {
        pushImg(pUrl, art.title, art.sourceLabel, art.summary);
      }
    }
  }

  return out;
}

export function getFreeImageProviderCatalog(): ProviderStatus['freeImage'] {
  const hasPexels = getApiKeys('PEXELS_API_KEY').length > 0;
  const hasUnsplash = getApiKeys('UNSPLASH_ACCESS_KEY').length > 0;
  const hasPixabay = getApiKeys('PIXABAY_API_KEY').length > 0;
  const hasSmithsonian = getApiKeys('SMITHSONIAN_API_KEY').length > 0;
  const hasHarvard = getApiKeys('HARVARD_ART_API_KEY').length > 0;
  const hasEuropeana = getApiKeys('EUROPEANA_API_KEY').length > 0;

  return [
    {
      id: 'auto',
      label: 'Auto · Semua Sumber Gratis (Multi-Provider)',
      category: 'auto',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Tanpa Batas / Gabungan',
    },
    {
      id: 'news-auto',
      label: 'Berita Terkini ID & Dunia (Foto Artikel Berita)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'news-id',
      label: 'Berita Indonesia (Detik, ANTARA, Liputan6, Tempo...)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'news-global',
      label: 'Berita Dunia (BBC, France24, Euronews, NYTimes...)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'wikipedia-en',
      label: 'Wikipedia EN (Foto Artikel & Tokoh)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'wikipedia-id',
      label: 'Wikipedia ID (Konteks Indonesia)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'wikimedia-commons',
      label: 'Wikimedia Commons (Arsip & Sejarah)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'openverse',
      label: 'Openverse (Foto CC & Domain Publik)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'nasa-images',
      label: 'NASA Image Library (Sains & Antariksa)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'artic',
      label: 'Art Institute of Chicago (Seni & Lukisan)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · CC0',
    },
    {
      id: 'cleveland',
      label: 'Cleveland Museum (Karya Klasik CC0)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · CC0',
    },
    {
      id: 'vam',
      label: 'Victoria & Albert Museum (Desain & Sejarah)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'archive',
      label: 'Internet Archive (Arsip Foto & Dokumen)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'inaturalist',
      label: 'iNaturalist (Alam, Flora & Satwa Nyata)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'wallhaven',
      label: 'Wallhaven (Latar Sinematik HD)',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · 45 req/menit',
    },
    {
      id: 'pexels',
      label: 'Pexels (Stock Foto HD)',
      category: 'kunci-gratis',
      free: true,
      configured: hasPexels,
      requiresKey: true,
      envVar: 'PEXELS_API_KEY',
      quotaLabel: 'Gratis · 200 req/jam',
      keyCount: getApiKeys('PEXELS_API_KEY').length,
    },
    {
      id: 'unsplash',
      label: 'Unsplash (Fotografi Editorial HD)',
      category: 'kunci-gratis',
      free: true,
      configured: hasUnsplash,
      requiresKey: true,
      envVar: 'UNSPLASH_ACCESS_KEY',
      quotaLabel: 'Gratis · 50 req/jam',
      keyCount: getApiKeys('UNSPLASH_ACCESS_KEY').length,
    },
    {
      id: 'pixabay',
      label: 'Pixabay (Foto & Ilustrasi Bebas Royalti)',
      category: 'kunci-gratis',
      free: true,
      configured: hasPixabay,
      requiresKey: true,
      envVar: 'PIXABAY_API_KEY',
      quotaLabel: 'Gratis · 100 req/menit',
      keyCount: getApiKeys('PIXABAY_API_KEY').length,
    },
    {
      id: 'smithsonian',
      label: 'Smithsonian Open Access (Museum & Sejarah)',
      category: 'kunci-gratis',
      free: true,
      configured: hasSmithsonian,
      requiresKey: true,
      envVar: 'SMITHSONIAN_API_KEY',
      quotaLabel: 'Gratis · Key data.gov',
      keyCount: getApiKeys('SMITHSONIAN_API_KEY').length,
    },
    {
      id: 'harvard',
      label: 'Harvard Art Museums (Koleksi Arsip & Seni)',
      category: 'kunci-gratis',
      free: true,
      configured: hasHarvard,
      requiresKey: true,
      envVar: 'HARVARD_ART_API_KEY',
      quotaLabel: 'Gratis · 2.500 req/hari',
      keyCount: getApiKeys('HARVARD_ART_API_KEY').length,
    },
    {
      id: 'europeana',
      label: 'Europeana (Arsip Budaya & Sejarah Eropa)',
      category: 'kunci-gratis',
      free: true,
      configured: hasEuropeana,
      requiresKey: true,
      envVar: 'EUROPEANA_API_KEY',
      quotaLabel: 'Gratis · Kuota Harian',
      keyCount: getApiKeys('EUROPEANA_API_KEY').length,
    },
  ];
}

async function runSingleProvider(
  provider: Exclude<FreeImageProviderId, 'auto'>,
  query: string,
  aspectRatio?: string
): Promise<FreeImageCandidate[]> {
  switch (provider) {
    case 'news-auto':
      return searchNewsPhotoCandidates('all', query, aspectRatio);
    case 'news-id':
      return searchNewsPhotoCandidates('id', query, aspectRatio);
    case 'news-global':
      return searchNewsPhotoCandidates('global', query, aspectRatio);
    case 'wikipedia-en':
      return searchWikipediaImages('en.wikipedia.org', query, aspectRatio);
    case 'wikipedia-id':
      return searchWikipediaImages('id.wikipedia.org', query, aspectRatio);
    case 'wikimedia-commons':
      return searchWikimediaCommonsImages(query, aspectRatio);
    case 'openverse':
      return searchOpenverseImages(query, aspectRatio);
    case 'nasa-images':
      return searchNasaImages(query, aspectRatio);
    case 'artic':
      return searchArticImages(query, aspectRatio);
    case 'cleveland':
      return searchClevelandImages(query, aspectRatio);
    case 'vam':
      return searchVamImages(query, aspectRatio);
    case 'archive':
      return searchInternetArchiveImages(query, aspectRatio);
    case 'inaturalist':
      return searchINaturalistImages(query, aspectRatio);
    case 'wallhaven':
      return searchWallhavenImages(query, aspectRatio);
    case 'pexels':
      return searchPexelsImages(query, aspectRatio);
    case 'unsplash':
      return searchUnsplashImages(query, aspectRatio);
    case 'pixabay':
      return searchPixabayImages(query, aspectRatio);
    case 'smithsonian':
      return searchSmithsonianImages(query, aspectRatio);
    case 'harvard':
      return searchHarvardImages(query, aspectRatio);
    case 'europeana':
      return searchEuropeanaImages(query, aspectRatio);
  }
}

export async function searchFreeImages(params: {
  query?: string;
  keywords?: string;
  provider?: FreeImageProviderId;
  excludeUrls?: string[];
  aspectRatio?: string;
  limit?: number;
}): Promise<FreeImageCandidate[]> {
  const provider: FreeImageProviderId = params.provider || 'auto';

  // Validasi awal bila memilih provider yang butuh API key gratis tetapi belum diisi di Secrets
  if (provider !== 'auto') {
    const info = getFreeImageProviderCatalog().find((p) => p.id === provider);
    if (info && info.requiresKey && !info.configured) {
      throw new Error(
        `Provider ${info.label} membutuhkan ${info.envVar} gratis pada panel Secrets server. Pilih sumber lain tanpa API key (Wikipedia, Openverse, NASA, Art Institute, Wallhaven, dll.) atau atur ${info.envVar}.`
      );
    }
  }

  const excluded = new Set(
    (Array.isArray(params.excludeUrls) ? params.excludeUrls : [])
      .map((u) => String(u || '').trim().split('?')[0])
      .filter(Boolean)
  );

  // Prioritaskan kata kunci spesifik (`keywords`) atau query ringkas, jangan mengirim kalimat prompt AI yang panjang
  const rawExact = String(params.query || '').trim();
  const extracted = extractCleanSearchQueries(params.keywords, params.query);
  const searchQueries =
    rawExact && rawExact.split(/\s+/).length <= 5 && !extracted.includes(rawExact)
      ? [rawExact, ...extracted].slice(0, 5)
      : extracted;

  const collected = new Map<string, FreeImageCandidate>();

  const targetProviders: Array<Exclude<FreeImageProviderId, 'auto'>> =
    provider === 'auto'
      ? [
          ...(getApiKeys('PEXELS_API_KEY').length > 0 ? (['pexels'] as const) : []),
          ...(getApiKeys('UNSPLASH_ACCESS_KEY').length > 0 ? (['unsplash'] as const) : []),
          ...(getApiKeys('PIXABAY_API_KEY').length > 0 ? (['pixabay'] as const) : []),
          ...(getApiKeys('SMITHSONIAN_API_KEY').length > 0 ? (['smithsonian'] as const) : []),
          ...(getApiKeys('HARVARD_ART_API_KEY').length > 0 ? (['harvard'] as const) : []),
          ...(getApiKeys('EUROPEANA_API_KEY').length > 0 ? (['europeana'] as const) : []),
          'wikipedia-en',
          'openverse',
          'wikipedia-id',
          'wikimedia-commons',
          'nasa-images',
          'artic',
          'cleveland',
          'vam',
          'inaturalist',
        ]
      : [provider];

  for (const cq of searchQueries) {
    const settled = await Promise.allSettled(
      targetProviders.map((prov) => runSingleProvider(prov, cq, params.aspectRatio))
    );
    for (const item of settled) {
      if (item.status !== 'fulfilled') continue;
      for (const cand of item.value) {
        if (isUnsafeOrNsfwImage(cand.url, cand.title, cand.author)) continue;
        const norm = cand.url.split('?')[0];
        if (excluded.has(norm) || excluded.has(cand.url)) continue;
        const prev = collected.get(norm);
        if (!prev || cand.score > prev.score) {
          collected.set(norm, cand);
        }
      }
    }
    const relevantCount = Array.from(collected.values()).filter((c) => c.score >= 48).length;
    if (provider === 'auto' ? relevantCount >= 6 : relevantCount >= 4) {
      break;
    }
  }

  const isConciseUserQuery = Boolean(rawExact && rawExact.split(/\s+/).length <= 5);
  const maxLimit = Math.max(1, Math.min(36, params.limit ?? 20));
  return Array.from(collected.values())
    .filter((c) => {
      if (isUnsafeOrNsfwImage(c.url, c.title, c.author)) return false;
      if (isConciseUserQuery && c.title !== rawExact) {
        return evaluateQueryMatch(`${c.title} ${c.url}`, rawExact).isRelevant;
      }
      return true;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxLimit);
}

export async function downloadImageToProjectMedia(
  imageUrl: string,
  projectId: string,
  sceneId?: string
): Promise<string> {
  if (!isSafePublicHttpUrl(imageUrl)) {
    throw new Error('URL gambar tidak valid atau menuju alamat jaringan yang dibatasi.');
  }
  const safeProject = sanitizeId(projectId);
  const mediaDir = getProjectMediaDir(safeProject);
  const safeScene = String(sceneId || 'free').replace(/[^a-zA-Z0-9_-]/g, '') || 'free';

  const imgRes = await fetch(imageUrl, {
    headers: { 'User-Agent': 'KronikStudio/1.0 (https://kronik.studio)' },
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  if (imgRes.url && !isSafePublicHttpUrl(imgRes.url)) {
    throw new Error('Redirect gambar menuju alamat yang tidak diizinkan.');
  }
  if (!imgRes.ok) {
    throw new Error(`Gagal mengunduh gambar (${imgRes.status}).`);
  }
  const contentType = String(imgRes.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/') || contentType.includes('svg')) {
    throw new Error('URL tidak mengembalikan berkas gambar raster yang valid.');
  }
  const buf = Buffer.from(await imgRes.arrayBuffer());
  if (buf.length < 1500) {
    throw new Error('Berkas gambar yang diunduh terlalu kecil atau kosong.');
  }
  const ext = contentType.includes('png')
    ? '.png'
    : contentType.includes('webp')
      ? '.webp'
      : '.jpg';
  const filename = `free-${safeScene}-${Date.now()}${ext}`;
  const filePath = path.resolve(mediaDir, filename);
  fs.writeFileSync(filePath, buf);
  return `/api/media/${encodeURIComponent(safeProject)}/${encodeURIComponent(filename)}`;
}
