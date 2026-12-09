import crypto from 'node:crypto';
import type {
  NewsArticleItem,
  NewsCategory,
  NewsFullArticle,
  NewsProviderHealthItem,
  NewsProviderHealthReport,
  NewsProviderId,
  NewsRegion,
  NewsTrendRadar,
  ProviderStatus,
} from '../src/shared/comicTypes.ts';
import { buildNewsTrendRadar } from '../src/shared/newsAnalytics.ts';
import { getApiKeys, withKeyRotation } from './apiKeyPool.ts';
import { isSafePublicHttpUrl, isUnsafeOrNsfwImage, sanitizePublicHttpUrl } from './urlSafety.ts';

const REQUEST_HEADERS = {
  'User-Agent': 'KronikStudio/1.0 (+https://kronik.studio)',
  Accept: 'application/json, application/xml, application/rss+xml, text/xml, */*',
};

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
};

function decodeXmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 65535 ? String.fromCharCode(n) : ' ';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n < 65535 ? String.fromCharCode(n) : ' ';
    });
}

function stripHtmlClean(raw: string): string {
  const decoded = decodeXmlEntities(raw);
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyDecorativeNewsImage(url: string): boolean {
  const low = url.toLowerCase();
  if (!isSafePublicHttpUrl(url)) return true;
  if (
    /(\.svg($|\?)|favicon|sprite|pixel|1x1|spacer|blank\.gif|transparent|gravatar|emoji|badge|googlelogo|googleusercontent\.com\/.*=s\d{2}\b)/i.test(
      low
    )
  ) {
    return true;
  }
  if (/(^|\/)(logo|icon|avatar)([._-]|\/|$)/i.test(low)) {
    return true;
  }
  return false;
}

function resolveMaybeRelativeHttpUrl(rawUrl: string, baseUrl?: string): string | null {
  const cleaned = decodeXmlEntities(String(rawUrl || '')).trim();
  if (!cleaned) return null;
  try {
    const resolved = baseUrl ? new URL(cleaned, baseUrl).href : new URL(cleaned).href;
    const safe = sanitizePublicHttpUrl(resolved);
    if (!safe || isLikelyDecorativeNewsImage(safe)) return null;
    return safe;
  } catch {
    return null;
  }
}

function extractImageUrlsFromXmlChunk(chunk: string, baseUrl?: string): string[] {
  const found = new Set<string>();
  const add = (candidate: string | undefined) => {
    if (!candidate) return;
    const safe = resolveMaybeRelativeHttpUrl(candidate, baseUrl);
    if (safe) found.add(safe);
  };

  // <media:content url="..."> or <media:thumbnail url="..."> or <enclosure url="...">
  const mediaAttrRe =
    /<(?:media:content|media:thumbnail|enclosure)\b[^>]*\burl=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = mediaAttrRe.exec(chunk)) !== null) {
    const tag = m[0];
    if (/<enclosure\b/i.test(tag) && /\btype=["'](audio|video)\//i.test(tag)) continue;
    add(m[1]);
  }

  // <image><url>...</url></image>
  const imageTagRe = /<image\b[^>]*>[\s\S]*?<url[^>]*>([\s\S]*?)<\/url>[\s\S]*?<\/image>/gi;
  while ((m = imageTagRe.exec(chunk)) !== null) {
    add(m[1]);
  }

  // <News:Image>...</News:Image> (Bing News RSS) & <img>URL</img> (Tempo.co RSS)
  const textImageTagRe = /<(?:News:Image|img)\b[^>]*>(\s*https?:\/\/[^<\s]+\s*)<\/(?:News:Image|img)>/gi;
  while ((m = textImageTagRe.exec(chunk)) !== null) {
    add(m[1]);
  }

  // <img src="..."> / data-src / data-original / data-lazy-src / srcset inside CDATA / description / content:encoded
  const decoded = decodeXmlEntities(chunk);
  const imgTagRe = /<img\b[^>]*\b(?:src|data-src|data-original|data-lazy-src)=["']([^"']+)["'][^>]*>/gi;
  while ((m = imgTagRe.exec(decoded)) !== null) {
    add(m[1]);
  }

  const srcsetRe = /<(?:img|source)\b[^>]*\bsrcset=["']([^"']+)["'][^>]*>/gi;
  while ((m = srcsetRe.exec(decoded)) !== null) {
    const firstCandidate = String(m[1] || '').split(',')[0]?.trim().split(/\s+/)[0];
    if (firstCandidate) add(firstCandidate);
  }

  return Array.from(found);
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? m[1] : '';
}

function extractAtomLink(block: string): string {
  const m = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/i);
  if (m?.[1]) return decodeXmlEntities(m[1]).trim();
  return decodeXmlEntities(extractXmlTag(block, 'link')).trim();
}

function makeNewsId(source: string, url: string, title: string): string {
  return crypto.createHash('sha1').update(`${source}:${url}:${title}`).digest('hex').slice(0, 14);
}

function normalizeNewsImageResolution(url: string): string {
  // Detik search cards sering memakai thumbnail ?w=300&q=90; tingkatkan agar layak dipakai untuk video HD
  if (/awsimages\.detik\.net\.id\/visual\//i.test(url) && /[?&]w=\d+/i.test(url)) {
    return url.replace(/([?&]w=)\d+/i, '$11200');
  }
  // Kompas sering memakai /crops/.../320x213/ atau /750x500/ -> tingkatkan ke 1200x800
  if (/asset\.kompas\.com\/crops\//i.test(url)) {
    return url.replace(/\/\d{2,4}x\d{2,4}\//, '/1200x800/');
  }
  // BBC News thumbnail sering memakai /news/240/ atau /news/480/
  if (/ichef\.bbci\.co\.uk\/news\/\d{2,3}\//i.test(url)) {
    return url.replace(/(\/news\/)\d{2,3}(\/)/i, '$11024$2');
  }
  return url;
}

function toIsoDateOrNull(raw: string): string | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;
  // Handle GDELT format YYYYMMDDHHMMSS
  const gdeltMatch = cleaned.match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})Z?$/);
  if (gdeltMatch) {
    const iso = `${gdeltMatch[1]}-${gdeltMatch[2]}-${gdeltMatch[3]}T${gdeltMatch[4]}:${gdeltMatch[5]}:${gdeltMatch[6]}Z`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  // Handle format YYYY-MM-DD HH:mm:ss (WIB +07:00 umum di portal Indonesia)
  const wibMatch = cleaned.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/);
  if (wibMatch) {
    const d = new Date(`${wibMatch[1]}T${wibMatch[2]}+07:00`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(cleaned);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

interface NormalizedDateRange {
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
  fromMs?: number;
  toMs?: number;
}

function normalizeDateInput(raw?: string): string | undefined {
  const val = String(raw || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : undefined;
}

function parseDateRangeBounds(dateFrom?: string, dateTo?: string): NormalizedDateRange {
  let from = normalizeDateInput(dateFrom);
  let to = normalizeDateInput(dateTo);
  if (from && to && from > to) {
    [from, to] = [to, from];
  }
  const fromMs = from ? Date.parse(`${from}T00:00:00+07:00`) : undefined;
  const toMs = to ? Date.parse(`${to}T23:59:59+07:00`) : undefined;
  return {
    dateFrom: from,
    dateTo: to,
    fromMs: typeof fromMs === 'number' && !Number.isNaN(fromMs) ? fromMs : undefined,
    toMs: typeof toMs === 'number' && !Number.isNaN(toMs) ? toMs : undefined,
  };
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function toDmySlash(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function isWithinDateRange(publishedAt: string | null, range: NormalizedDateRange): boolean {
  if (range.fromMs === undefined && range.toMs === undefined) return true;
  if (!publishedAt) return false;
  const ts = Date.parse(publishedAt);
  if (Number.isNaN(ts)) return false;
  if (range.fromMs !== undefined && ts < range.fromMs) return false;
  if (range.toMs !== undefined && ts > range.toMs) return false;
  return true;
}

function parseRssOrAtomFeed(
  xml: string,
  meta: {
    source: Exclude<NewsProviderId, 'auto'>;
    sourceLabel: string;
    region: 'id' | 'global';
    language: string;
    category?: string;
    baseUrl?: string;
    maxItems?: number;
  }
): NewsArticleItem[] {
  const items: NewsArticleItem[] = [];
  const itemMatches = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];
  const cap = Math.max(20, Math.min(100, meta.maxItems ?? 80));

  for (const rawBlock of itemMatches.slice(0, cap)) {
    const title = stripHtmlClean(extractXmlTag(rawBlock, 'title'));
    let rawLink = extractAtomLink(rawBlock) || decodeXmlEntities(extractXmlTag(rawBlock, 'guid')).trim();
    if (rawLink.includes('bing.com/news/apiclick.aspx')) {
      try {
        const parsedBing = new URL(rawLink);
        const target = parsedBing.searchParams.get('url');
        if (target) rawLink = target;
      } catch {
        // biarkan rawLink apa adanya
      }
    }
    const url = sanitizePublicHttpUrl(rawLink);
    if (!title || !url) continue;

    const rawDesc =
      extractXmlTag(rawBlock, 'description') ||
      extractXmlTag(rawBlock, 'summary') ||
      extractXmlTag(rawBlock, 'content:encoded') ||
      extractXmlTag(rawBlock, 'content');
    const summary = stripHtmlClean(rawDesc).slice(0, 280);
    const pubDateRaw =
      extractXmlTag(rawBlock, 'pubDate') ||
      extractXmlTag(rawBlock, 'published') ||
      extractXmlTag(rawBlock, 'updated') ||
      extractXmlTag(rawBlock, 'dc:date');

    const images = extractImageUrlsFromXmlChunk(rawBlock, meta.baseUrl || url);
    items.push({
      id: makeNewsId(meta.source, url, title),
      title,
      summary,
      url,
      imageUrl: images[0] || null,
      images,
      source: meta.source,
      sourceLabel: meta.sourceLabel,
      region: meta.region,
      language: meta.language,
      publishedAt: toIsoDateOrNull(stripHtmlClean(pubDateRaw)),
      category: meta.category,
    });
  }
  return items;
}

async function fetchRssSource(
  feedUrls: string[],
  meta: {
    source: Exclude<NewsProviderId, 'auto'>;
    sourceLabel: string;
    region: 'id' | 'global';
    language: string;
    category?: string;
  }
): Promise<NewsArticleItem[]> {
  const settled = await Promise.allSettled(
    feedUrls.map(async (feedUrl) => {
      if (!isSafePublicHttpUrl(feedUrl)) return [] as NewsArticleItem[];
      const res = await fetch(feedUrl, {
        headers: REQUEST_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return [] as NewsArticleItem[];
      const xml = await res.text();
      return parseRssOrAtomFeed(xml, { ...meta, baseUrl: feedUrl });
    })
  );
  const out: NewsArticleItem[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') out.push(...r.value);
  }
  return out;
}

function getAntaraFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'national':
      return ['https://www.antaranews.com/rss/nasional.xml'];
    case 'world':
      return ['https://www.antaranews.com/rss/dunia.xml'];
    case 'business':
      return ['https://www.antaranews.com/rss/ekonomi.xml'];
    case 'tech':
    case 'science':
      return ['https://www.antaranews.com/rss/tekno.xml'];
    case 'law':
      return ['https://www.antaranews.com/rss/hukum.xml'];
    default:
      return expanded
        ? [
            'https://www.antaranews.com/rss/terkini.xml',
            'https://www.antaranews.com/rss/nasional.xml',
            'https://www.antaranews.com/rss/dunia.xml',
            'https://www.antaranews.com/rss/ekonomi.xml',
            'https://www.antaranews.com/rss/tekno.xml',
            'https://www.antaranews.com/rss/hukum.xml',
          ]
        : [
            'https://www.antaranews.com/rss/terkini.xml',
            'https://www.antaranews.com/rss/nasional.xml',
          ];
  }
}

function getCnnIdFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'national':
      return ['https://www.cnnindonesia.com/nasional/rss'];
    case 'world':
      return ['https://www.cnnindonesia.com/internasional/rss'];
    case 'business':
      return ['https://www.cnnindonesia.com/ekonomi/rss'];
    case 'tech':
    case 'science':
      return ['https://www.cnnindonesia.com/teknologi/rss'];
    default:
      return expanded
        ? [
            'https://www.cnnindonesia.com/nasional/rss',
            'https://www.cnnindonesia.com/internasional/rss',
            'https://www.cnnindonesia.com/ekonomi/rss',
            'https://www.cnnindonesia.com/teknologi/rss',
            'https://www.cnnindonesia.com/olahraga/rss',
          ]
        : [
            'https://www.cnnindonesia.com/nasional/rss',
            'https://www.cnnindonesia.com/internasional/rss',
          ];
  }
}

function getCnbcIdFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'business':
      return ['https://www.cnbcindonesia.com/market/rss'];
    case 'tech':
    case 'science':
      return ['https://www.cnbcindonesia.com/tech/rss'];
    default:
      return expanded
        ? [
            'https://www.cnbcindonesia.com/news/rss',
            'https://www.cnbcindonesia.com/market/rss',
            'https://www.cnbcindonesia.com/tech/rss',
          ]
        : ['https://www.cnbcindonesia.com/news/rss'];
  }
}

function getTempoFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'world':
      return ['https://rss.tempo.co/dunia'];
    case 'business':
      return ['https://rss.tempo.co/bisnis'];
    case 'tech':
    case 'science':
      return ['https://rss.tempo.co/tekno'];
    default:
      return expanded
        ? [
            'https://rss.tempo.co/nasional',
            'https://rss.tempo.co/bisnis',
            'https://rss.tempo.co/dunia',
            'https://rss.tempo.co/tekno',
          ]
        : ['https://rss.tempo.co/nasional'];
  }
}

function getRepublikaFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'national':
      return ['https://www.republika.co.id/rss/nasional'];
    case 'world':
      return ['https://www.republika.co.id/rss/internasional'];
    case 'business':
      return ['https://www.republika.co.id/rss/ekonomi'];
    default:
      return expanded
        ? [
            'https://www.republika.co.id/rss',
            'https://www.republika.co.id/rss/nasional',
            'https://www.republika.co.id/rss/ekonomi',
            'https://www.republika.co.id/rss/internasional',
          ]
        : ['https://www.republika.co.id/rss'];
  }
}

function getBbcWorldFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'business':
      return ['https://feeds.bbci.co.uk/news/business/rss.xml'];
    case 'tech':
      return ['https://feeds.bbci.co.uk/news/technology/rss.xml'];
    case 'science':
      return ['https://feeds.bbci.co.uk/news/science_and_environment/rss.xml'];
    default:
      return expanded
        ? [
            'https://feeds.bbci.co.uk/news/world/rss.xml',
            'https://feeds.bbci.co.uk/news/business/rss.xml',
            'https://feeds.bbci.co.uk/news/technology/rss.xml',
            'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml',
          ]
        : ['https://feeds.bbci.co.uk/news/world/rss.xml'];
  }
}

function getDetikFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'business':
      return ['https://finance.detik.com/rss'];
    case 'tech':
    case 'science':
      return ['https://inet.detik.com/rss'];
    default:
      return expanded
        ? [
            'https://news.detik.com/berita/rss',
            'https://finance.detik.com/rss',
            'https://inet.detik.com/rss',
            'https://sport.detik.com/rss',
            'https://hot.detik.com/rss',
          ]
        : ['https://news.detik.com/berita/rss'];
  }
}

function getSindonewsFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'world':
      return ['https://international.sindonews.com/rss'];
    case 'business':
      return ['https://ekbis.sindonews.com/rss'];
    case 'tech':
    case 'science':
      return ['https://tekno.sindonews.com/rss'];
    default:
      return expanded
        ? [
            'https://nasional.sindonews.com/rss',
            'https://ekbis.sindonews.com/rss',
            'https://tekno.sindonews.com/rss',
            'https://international.sindonews.com/rss',
          ]
        : ['https://nasional.sindonews.com/rss'];
  }
}

function getFrance24Feeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'business':
    case 'tech':
      return ['https://www.france24.com/en/business-tech/rss'];
    default:
      return expanded
        ? [
            'https://www.france24.com/en/rss',
            'https://www.france24.com/en/business-tech/rss',
          ]
        : ['https://www.france24.com/en/rss'];
  }
}

function getNytimesFeeds(category: NewsCategory, expanded = false): string[] {
  switch (category) {
    case 'business':
      return ['https://rss.nytimes.com/services/xml/rss/nyt/Business.xml'];
    case 'tech':
      return ['https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml'];
    case 'science':
      return ['https://rss.nytimes.com/services/xml/rss/nyt/Science.xml'];
    default:
      return expanded
        ? [
            'https://rss.nytimes.com/services/xml/rss/nyt/World.xml',
            'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml',
            'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml',
            'https://rss.nytimes.com/services/xml/rss/nyt/Science.xml',
          ]
        : ['https://rss.nytimes.com/services/xml/rss/nyt/World.xml'];
  }
}

async function searchBingNewsRss(
  region: 'id' | 'global',
  query: string,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  const isId = region === 'id';
  const mkt = isId ? 'id-ID' : 'en-US';
  const trimmedQ = query.trim();

  // Jika region global tanpa kata kunci & kategori all, jalankan beberapa topik besar agar hasil > 15 artikel (tidak cuma 3)
  if (!isId && !trimmedQ && category === 'all') {
    const queries = [
      'global politics economy',
      'international diplomacy conflict',
      'technology science climate',
    ];
    const feedUrls = queries.map(
      (q) => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=${mkt}`
    );
    return fetchRssSource(feedUrls, {
      source: 'bing-news-global',
      sourceLabel: 'Bing News Global',
      region,
      language: 'en',
      category,
    });
  }

  const catKeyword =
    category === 'business'
      ? isId
        ? 'ekonomi bisnis'
        : 'global business economy'
      : category === 'tech'
        ? isId
          ? 'teknologi'
          : 'technology innovation'
        : category === 'science'
          ? isId
            ? 'sains antariksa'
            : 'science climate space'
          : category === 'law'
            ? isId
              ? 'hukum kriminal'
              : 'international court justice'
            : category === 'national'
              ? isId
                ? 'indonesia nasional'
                : 'national politics economy'
              : category === 'world'
                ? isId
                  ? 'berita dunia internasional'
                  : 'international affairs world'
                : isId
                  ? 'berita terkini indonesia'
                  : 'global politics economy';

  const effectiveQ = trimmedQ || catKeyword;
  const feedUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(effectiveQ)}&format=rss&mkt=${mkt}`;
  return fetchRssSource([feedUrl], {
    source: isId ? 'bing-news-id' : 'bing-news-global',
    sourceLabel: isId ? 'Bing News ID' : 'Bing News Global',
    region,
    language: isId ? 'id' : 'en',
    category,
  });
}

async function searchWikiFeaturedNews(lang: 'id' | 'en', includeTrending = false): Promise<NewsArticleItem[]> {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const endpoint = `https://${lang}.wikipedia.org/api/rest_v1/feed/featured/${yyyy}/${mm}/${dd}`;
  const res = await fetch(endpoint, {
    headers: {
      ...REQUEST_HEADERS,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as {
    news?: Array<{
      story?: string;
      links?: Array<{
        titles?: { normalized?: string; display?: string };
        extract?: string;
        timestamp?: string;
        thumbnail?: { source?: string };
        originalimage?: { source?: string };
        content_urls?: { desktop?: { page?: string } };
      }>;
    }>;
    mostread?: {
      articles?: Array<{
        titles?: { normalized?: string; display?: string };
        extract?: string;
        timestamp?: string;
        thumbnail?: { source?: string };
        originalimage?: { source?: string };
        content_urls?: { desktop?: { page?: string } };
      }>;
    };
  };

  const out: NewsArticleItem[] = [];
  const seenUrls = new Set<string>();
  const source: Exclude<NewsProviderId, 'auto'> = lang === 'id' ? 'wiki-news-id' : 'wiki-news-en';
  const sourceLabel = lang === 'id' ? 'Wikipedia Berita ID' : 'Wikipedia In The News';
  const region: 'id' | 'global' = lang === 'id' ? 'id' : 'global';

  const newsEntries = Array.isArray(json?.news) ? json.news : [];
  for (const entry of newsEntries) {
    const storyText = stripHtmlClean(String(entry?.story || ''));
    const links = Array.isArray(entry?.links) ? entry.links : [];
    const primary = links.find((l) => l?.originalimage?.source || l?.thumbnail?.source) || links[0];
    if (!primary) continue;
    const pageUrl = sanitizePublicHttpUrl(String(primary?.content_urls?.desktop?.page || ''));
    const title = stripHtmlClean(
      String(primary?.titles?.normalized || storyText.slice(0, 90) || '')
    );
    if (!title || !pageUrl || seenUrls.has(pageUrl)) continue;
    seenUrls.add(pageUrl);
    const imgs = links
      .flatMap((l) => [l?.originalimage?.source, l?.thumbnail?.source])
      .map((u) => (u ? resolveMaybeRelativeHttpUrl(String(u), pageUrl) : null))
      .filter((u): u is string => Boolean(u));
    const uniqImgs = Array.from(new Set(imgs));
    out.push({
      id: makeNewsId(source, pageUrl, title),
      title: storyText ? `${title} — ${storyText.slice(0, 120)}` : title,
      summary: stripHtmlClean(String(primary?.extract || storyText || '')).slice(0, 260),
      url: pageUrl,
      imageUrl: uniqImgs[0] || null,
      images: uniqImgs,
      source,
      sourceLabel,
      region,
      language: lang,
      publishedAt: toIsoDateOrNull(String(primary?.timestamp || now.toISOString())),
      category: 'world',
    });
  }

  if (out.length === 0 || includeTrending) {
    const trending = Array.isArray(json?.mostread?.articles) ? json.mostread.articles : [];
    for (const art of trending.slice(0, 20)) {
      const pageUrl = sanitizePublicHttpUrl(String(art?.content_urls?.desktop?.page || ''));
      const title = stripHtmlClean(String(art?.titles?.normalized || ''));
      if (!title || !pageUrl || seenUrls.has(pageUrl)) continue;
      const img =
        resolveMaybeRelativeHttpUrl(
          String(art?.originalimage?.source || art?.thumbnail?.source || ''),
          pageUrl
        ) || null;
      if (!img) continue;
      seenUrls.add(pageUrl);
      out.push({
        id: makeNewsId(source, pageUrl, title),
        title,
        summary: stripHtmlClean(String(art?.extract || '')).slice(0, 260),
        url: pageUrl,
        imageUrl: img,
        images: [img],
        source,
        sourceLabel: lang === 'id' ? 'Wikipedia Populer ID' : 'Wikipedia Trending',
        region,
        language: lang,
        publishedAt: toIsoDateOrNull(String(art?.timestamp || now.toISOString())),
        category: 'general',
      });
    }
  }

  return out;
}

async function searchGoogleNewsRss(
  region: 'id' | 'global',
  query: string,
  category: NewsCategory,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  const isId = region === 'id';
  const catKeyword =
    category === 'business'
      ? isId
        ? 'ekonomi bisnis'
        : 'business economy'
      : category === 'tech'
        ? isId
          ? 'teknologi'
          : 'technology'
        : category === 'science'
          ? isId
            ? 'sains antariksa'
            : 'science discovery'
          : category === 'law'
            ? isId
              ? 'hukum kriminal'
              : 'law crime justice'
            : category === 'national'
              ? isId
                ? 'indonesia nasional'
                : 'national news'
              : category === 'world'
                ? isId
                  ? 'berita dunia internasional'
                  : 'world news'
                : '';

  const dateOps: string[] = [];
  if (dateRange?.dateFrom) dateOps.push(`after:${dateRange.dateFrom}`);
  if (dateRange?.dateTo) dateOps.push(`before:${addDaysYmd(dateRange.dateTo, 1)}`);

  const baseQ = query.trim() || catKeyword || (dateOps.length > 0 ? (isId ? 'berita indonesia' : 'world news') : '');
  const effectiveQ = [baseQ, query.trim() ? catKeyword : '', ...dateOps].filter(Boolean).join(' ').trim();
  const locale = isId ? 'hl=id&gl=ID&ceid=ID:id' : 'hl=en-US&gl=US&ceid=US:en';
  const feedUrl = effectiveQ
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(effectiveQ)}&${locale}`
    : `https://news.google.com/rss?${locale}`;

  return fetchRssSource([feedUrl], {
    source: isId ? 'gnews-rss-id' : 'gnews-rss-global',
    sourceLabel: isId ? 'Google News ID' : 'Google News Global',
    region,
    language: isId ? 'id' : 'en',
    category,
  });
}

async function searchGdeltNews(
  query: string,
  region: NewsRegion,
  category: NewsCategory,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  const qParts: string[] = [];
  if (query.trim()) {
    qParts.push(query.trim());
  } else if (category === 'business') {
    qParts.push('economy OR market OR trade');
  } else if (category === 'tech') {
    qParts.push('technology OR artificial intelligence OR cybersecurity');
  } else if (category === 'science') {
    qParts.push('science OR space OR climate research');
  } else if (category === 'law') {
    qParts.push('court OR investigation OR justice');
  } else {
    qParts.push(region === 'id' ? 'indonesia' : 'world news');
  }
  if (region === 'id') {
    qParts.push('sourcecountry:ID');
  }

  const gdeltQuery = qParts.join(' ');
  const startDt = dateRange?.dateFrom ? `&startdatetime=${dateRange.dateFrom.replace(/-/g, '')}000000` : '';
  const endDt = dateRange?.dateTo ? `&enddatetime=${dateRange.dateTo.replace(/-/g, '')}235959` : '';
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(
    gdeltQuery
  )}&mode=ArtList&format=json&maxrecords=28&sort=DateDesc${startDt}${endDt}`;

  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { articles?: Array<Record<string, unknown>> };
  const list = Array.isArray(json?.articles) ? json.articles : [];

  const out: NewsArticleItem[] = [];
  for (const row of list) {
    const title = stripHtmlClean(String(row?.title || ''));
    const link = sanitizePublicHttpUrl(String(row?.url || ''));
    if (!title || !link) continue;
    const rawImg = String(row?.socialimage || '').trim();
    const safeImg = rawImg ? resolveMaybeRelativeHttpUrl(rawImg, link) : null;
    const domain = stripHtmlClean(String(row?.domain || ''));
    const srcCountry = String(row?.sourcecountry || '').toLowerCase();
    const isIndo = srcCountry.includes('indonesia') || domain.endsWith('.id');
    out.push({
      id: makeNewsId('gdelt', link, title),
      title,
      summary: domain ? `Laporan terkini dari ${domain}${srcCountry ? ` (${String(row.sourcecountry)})` : ''}.` : '',
      url: link,
      imageUrl: safeImg,
      images: safeImg ? [safeImg] : [],
      source: 'gdelt',
      sourceLabel: domain ? `GDELT · ${domain}` : 'GDELT Global',
      region: isIndo ? 'id' : 'global',
      language: String(row?.language || (isIndo ? 'Indonesian' : 'English')).toLowerCase().startsWith('indo')
        ? 'id'
        : 'en',
      publishedAt: toIsoDateOrNull(String(row?.seendate || '')),
      category,
    });
  }
  return out;
}

async function searchGuardianNews(
  query: string,
  category: NewsCategory,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  const apiKey = getApiKeys('GUARDIAN_API_KEY')[0];
  if (!apiKey) return [];
  const section =
    category === 'world'
      ? 'world'
      : category === 'business'
        ? 'business'
        : category === 'tech'
          ? 'technology'
          : category === 'science'
            ? 'science'
            : category === 'law'
              ? 'law'
              : '';
  const url =
    `https://content.guardianapis.com/search?show-fields=thumbnail,trailText&page-size=20&order-by=newest` +
    `&api-key=${encodeURIComponent(apiKey)}` +
    (query.trim() ? `&q=${encodeURIComponent(query.trim())}` : '') +
    (section ? `&section=${encodeURIComponent(section)}` : '') +
    (dateRange?.dateFrom ? `&from-date=${encodeURIComponent(dateRange.dateFrom)}` : '') +
    (dateRange?.dateTo ? `&to-date=${encodeURIComponent(dateRange.dateTo)}` : '');

  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as {
    response?: { results?: Array<Record<string, unknown>> };
  };
  const results = Array.isArray(json?.response?.results) ? json.response.results : [];
  const out: NewsArticleItem[] = [];
  for (const row of results) {
    const title = stripHtmlClean(String(row?.webTitle || ''));
    const link = sanitizePublicHttpUrl(String(row?.webUrl || ''));
    if (!title || !link) continue;
    const fields = (row?.fields || {}) as Record<string, unknown>;
    const thumb = resolveMaybeRelativeHttpUrl(String(fields?.thumbnail || ''), link);
    const summary = stripHtmlClean(String(fields?.trailText || '')).slice(0, 260);
    out.push({
      id: makeNewsId('guardian', link, title),
      title,
      summary,
      url: link,
      imageUrl: thumb,
      images: thumb ? [thumb] : [],
      source: 'guardian',
      sourceLabel: 'The Guardian',
      region: 'global',
      language: 'en',
      publishedAt: toIsoDateOrNull(String(row?.webPublicationDate || '')),
      category: stripHtmlClean(String(row?.sectionName || category || '')),
    });
  }
  return out;
}

async function searchSpaceflightNews(query: string): Promise<NewsArticleItem[]> {
  const url = `https://api.spaceflightnewsapi.net/v4/articles/?limit=16${
    query.trim() ? `&search=${encodeURIComponent(query.trim())}` : ''
  }`;
  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
  const results = Array.isArray(json?.results) ? json.results : [];
  const out: NewsArticleItem[] = [];
  for (const row of results) {
    const title = stripHtmlClean(String(row?.title || ''));
    const link = sanitizePublicHttpUrl(String(row?.url || ''));
    if (!title || !link) continue;
    const img = resolveMaybeRelativeHttpUrl(String(row?.image_url || ''), link);
    out.push({
      id: makeNewsId('spaceflight', link, title),
      title,
      summary: stripHtmlClean(String(row?.summary || '')).slice(0, 260),
      url: link,
      imageUrl: img,
      images: img ? [img] : [],
      source: 'spaceflight',
      sourceLabel: stripHtmlClean(String(row?.news_site || 'Spaceflight News')),
      region: 'global',
      language: 'en',
      publishedAt: toIsoDateOrNull(String(row?.published_at || '')),
      category: 'science',
    });
  }
  return out;
}

async function searchGNewsApi(
  query: string,
  region: NewsRegion,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  if (getApiKeys('GNEWS_API_KEY').length === 0) return [];
  return withKeyRotation('GNEWS_API_KEY', async (apiKey) => {
    const langParam = region === 'id' ? 'lang=id&country=id' : region === 'global' ? 'lang=en' : '';
    const gCat =
      category === 'national'
        ? 'nation'
        : category === 'world'
          ? 'world'
          : category === 'business'
            ? 'business'
            : category === 'tech'
              ? 'technology'
              : category === 'science'
                ? 'science'
                : 'general';
    const endpoint = query.trim()
      ? `https://gnews.io/api/v4/search?q=${encodeURIComponent(query.trim())}&max=15&${langParam}&apikey=${encodeURIComponent(apiKey)}`
      : `https://gnews.io/api/v4/top-headlines?category=${gCat}&max=15&${langParam}&apikey=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(7500) });
    if (!res.ok) {
      const err = new Error(`GNews gagal (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as { articles?: Array<Record<string, unknown>> };
    const list = Array.isArray(json?.articles) ? json.articles : [];
    const out: NewsArticleItem[] = [];
    for (const row of list) {
      const title = stripHtmlClean(String(row?.title || ''));
      const link = sanitizePublicHttpUrl(String(row?.url || ''));
      if (!title || !link) continue;
      const img = resolveMaybeRelativeHttpUrl(String(row?.image || ''), link);
      const srcObj = (row?.source || {}) as Record<string, unknown>;
      out.push({
        id: makeNewsId('gnews-api', link, title),
        title,
        summary: stripHtmlClean(String(row?.description || '')).slice(0, 260),
        url: link,
        imageUrl: img,
        images: img ? [img] : [],
        source: 'gnews-api',
        sourceLabel: stripHtmlClean(String(srcObj?.name || 'GNews')),
        region: region === 'id' ? 'id' : 'global',
        language: region === 'id' ? 'id' : 'en',
        publishedAt: toIsoDateOrNull(String(row?.publishedAt || '')),
        category,
      });
    }
    return out;
  });
}

async function searchNewsDataApi(
  query: string,
  region: NewsRegion,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  if (getApiKeys('NEWSDATA_API_KEY').length === 0) return [];
  return withKeyRotation('NEWSDATA_API_KEY', async (apiKey) => {
    const countryParam = region === 'id' ? '&country=id' : '';
    const langParam = region === 'id' ? '&language=id' : region === 'global' ? '&language=en' : '&language=id,en';
    const ndCat =
      category === 'business'
        ? '&category=business'
        : category === 'tech'
          ? '&category=technology'
          : category === 'science'
            ? '&category=science'
            : category === 'world'
              ? '&category=world'
              : category === 'national'
                ? '&category=politics'
                : '';
    const qParam = query.trim() ? `&q=${encodeURIComponent(query.trim())}` : '';
    const url = `https://newsdata.io/api/1/latest?apikey=${encodeURIComponent(
      apiKey
    )}${countryParam}${langParam}${ndCat}${qParam}`;

    const res = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(7500) });
    if (!res.ok) {
      const err = new Error(`NewsData gagal (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const list = Array.isArray(json?.results) ? json.results : [];
    const out: NewsArticleItem[] = [];
    for (const row of list) {
      const title = stripHtmlClean(String(row?.title || ''));
      const link = sanitizePublicHttpUrl(String(row?.link || ''));
      if (!title || !link) continue;
      const img = resolveMaybeRelativeHttpUrl(String(row?.image_url || ''), link);
      const countries = Array.isArray(row?.country) ? row.country.map(String) : [];
      const isIndo = countries.some((c) => c.toLowerCase() === 'indonesia');
      out.push({
        id: makeNewsId('newsdata', link, title),
        title,
        summary: stripHtmlClean(String(row?.description || '')).slice(0, 260),
        url: link,
        imageUrl: img,
        images: img ? [img] : [],
        source: 'newsdata',
        sourceLabel: stripHtmlClean(String(row?.source_name || row?.source_id || 'NewsData')),
        region: isIndo ? 'id' : 'global',
        language: String(row?.language || 'id').toLowerCase().startsWith('indo') ? 'id' : 'en',
        publishedAt: toIsoDateOrNull(String(row?.pubDate || '')),
        category,
      });
    }
    return out;
  });
}

async function searchTheNewsApi(
  query: string,
  region: NewsRegion,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  if (getApiKeys('THENEWSAPI_KEY').length === 0) return [];
  return withKeyRotation('THENEWSAPI_KEY', async (apiKey) => {
    const locale = region === 'id' ? '&locale=id&language=id' : '&language=en,id';
    const catParam =
      category === 'business'
        ? '&categories=business'
        : category === 'tech'
          ? '&categories=tech'
          : category === 'science'
            ? '&categories=science'
            : '';
    const qParam = query.trim() ? `&search=${encodeURIComponent(query.trim())}` : '';
    const url = `https://api.thenewsapi.com/v1/news/top?api_token=${encodeURIComponent(
      apiKey
    )}&limit=15${locale}${catParam}${qParam}`;

    const res = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(7500) });
    if (!res.ok) {
      const err = new Error(`TheNewsAPI gagal (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const list = Array.isArray(json?.data) ? json.data : [];
    const out: NewsArticleItem[] = [];
    for (const row of list) {
      const title = stripHtmlClean(String(row?.title || ''));
      const link = sanitizePublicHttpUrl(String(row?.url || ''));
      if (!title || !link) continue;
      const img = resolveMaybeRelativeHttpUrl(String(row?.image_url || ''), link);
      const isIndo = String(row?.locale || '').toLowerCase() === 'id';
      out.push({
        id: makeNewsId('thenewsapi', link, title),
        title,
        summary: stripHtmlClean(String(row?.description || row?.snippet || '')).slice(0, 260),
        url: link,
        imageUrl: img,
        images: img ? [img] : [],
        source: 'thenewsapi',
        sourceLabel: stripHtmlClean(String(row?.source || 'TheNewsAPI')),
        region: isIndo ? 'id' : 'global',
        language: isIndo ? 'id' : 'en',
        publishedAt: toIsoDateOrNull(String(row?.published_at || '')),
        category,
      });
    }
    return out;
  });
}

async function searchNewsApiOrg(
  query: string,
  region: NewsRegion,
  category: NewsCategory,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  if (getApiKeys('NEWSAPI_KEY').length === 0) return [];
  return withKeyRotation('NEWSAPI_KEY', async (apiKey) => {
    const q = query.trim();
    const cat =
      category === 'business'
        ? 'business'
        : category === 'tech'
          ? 'technology'
          : category === 'science'
            ? 'science'
            : 'general';
    const fromP = dateRange?.dateFrom ? `&from=${encodeURIComponent(dateRange.dateFrom)}` : '';
    const toP = dateRange?.dateTo ? `&to=${encodeURIComponent(dateRange.dateTo)}` : '';
    const url = q
      ? `https://newsapi.org/v2/everything?q=${encodeURIComponent(q)}&sortBy=publishedAt&pageSize=15${fromP}${toP}&apiKey=${encodeURIComponent(apiKey)}`
      : `https://newsapi.org/v2/top-headlines?country=${region === 'id' ? 'id' : 'us'}&category=${cat}&pageSize=15&apiKey=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(7500) });
    if (!res.ok) {
      const err = new Error(`NewsAPI.org gagal (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as { articles?: Array<Record<string, unknown>> };
    const list = Array.isArray(json?.articles) ? json.articles : [];
    const out: NewsArticleItem[] = [];
    for (const row of list) {
      const title = stripHtmlClean(String(row?.title || ''));
      const link = sanitizePublicHttpUrl(String(row?.url || ''));
      if (!title || title === '[Removed]' || !link) continue;
      const img = resolveMaybeRelativeHttpUrl(String(row?.urlToImage || ''), link);
      const srcObj = (row?.source || {}) as Record<string, unknown>;
      out.push({
        id: makeNewsId('newsapi', link, title),
        title,
        summary: stripHtmlClean(String(row?.description || '')).slice(0, 260),
        url: link,
        imageUrl: img,
        images: img ? [img] : [],
        source: 'newsapi',
        sourceLabel: stripHtmlClean(String(srcObj?.name || 'NewsAPI.org')),
        region: region === 'id' ? 'id' : 'global',
        language: region === 'id' ? 'id' : 'en',
        publishedAt: toIsoDateOrNull(String(row?.publishedAt || '')),
        category,
      });
    }
    return out;
  });
}

async function searchDetikDirect(
  query: string,
  category: NewsCategory,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  const effectiveQ = query.trim() || (category === 'business' ? 'ekonomi' : category === 'tech' ? 'teknologi' : category === 'law' ? 'hukum' : 'indonesia');
  let url = `https://www.detik.com/search/searchall?query=${encodeURIComponent(effectiveQ)}&sortby=time`;
  if (dateRange?.dateFrom) url += `&fromdatex=${encodeURIComponent(toDmySlash(dateRange.dateFrom))}`;
  if (dateRange?.dateTo) url += `&todatex=${encodeURIComponent(toDmySlash(dateRange.dateTo))}`;

  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const blocks = html.match(/<article\b[\s\S]*?<\/article>/gi) || [];
    const out: NewsArticleItem[] = [];
    for (const card of blocks.slice(0, 24)) {
      const linkMatch =
        card.match(/<h3[^>]*class=["'][^"']*media__title[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i) ||
        card.match(/<a\b[^>]*\bhref=["'](https?:\/\/[^"']*detik\.com\/[^"']+)["'][^>]*\bdtr-ttl=["']([^"']+)["']/i);
      const rawHref = linkMatch?.[1] || '';
      const rawTitle = linkMatch?.[2] || '';
      const artUrl = sanitizePublicHttpUrl(decodeXmlEntities(rawHref));
      const title = stripHtmlClean(rawTitle);
      if (!artUrl || !title) continue;

      const subMatch = card.match(/<h2[^>]*class=["'][^"']*media__subtitle[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
      const subChannel = stripHtmlClean(subMatch?.[1] || '') || 'Detik.com';

      const dateMatch = card.match(/<div[^>]*class=["'][^"']*media__date[^"']*["'][^>]*>[\s\S]*?(?:title=["']([^"']+)["'][^>]*>)?([\s\S]*?)<\/div>/i);
      const rawDateTitle = stripHtmlClean(dateMatch?.[1] || dateMatch?.[2] || '');
      const unixTsMatch = card.match(/dtr-sec=["'][^"']*["']|data-date=["']([^"']+)["']/i);
      const parsedDate = parseIndonesianDateText(rawDateTitle || unixTsMatch?.[1] || '');

      const imgMatch = card.match(/<img\b[^>]*\b(?:src|data-src)=["']([^"']+)["'][^>]*>/i);
      const rawImg = imgMatch?.[1] ? resolveMaybeRelativeHttpUrl(imgMatch[1], artUrl) : null;
      const hdImg = rawImg ? normalizeNewsImageResolution(rawImg) : null;

      const descMatch = card.match(/<div[^>]*class=["'][^"']*media__desc[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const summary = stripHtmlClean(descMatch?.[1] || '').slice(0, 240);

      const item: NewsArticleItem = {
        id: makeNewsId('detik', artUrl, title),
        title,
        summary,
        url: artUrl,
        imageUrl: hdImg,
        images: hdImg ? [hdImg] : [],
        source: 'detik',
        sourceLabel: subChannel,
        region: 'id',
        language: 'id',
        publishedAt: parsedDate,
        category,
      };
      SITE_SEARCH_EXEMPT_ITEMS.add(item);
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

function parseIndonesianDateText(raw: string): string | null {
  const cleaned = stripHtmlClean(raw)
    .replace(/^[A-Za-z]+,\s*/, '') // Hapus nama hari ("Selasa, ")
    .replace(/\bWIB\b/gi, '+07:00')
    .replace(/\bWITA\b/gi, '+08:00')
    .replace(/\bWIT\b/gi, '+09:00')
    .trim();
  if (!cleaned) return null;
  const isoTry = toIsoDateOrNull(cleaned);
  if (isoTry) return isoTry;

  const months: Record<string, string> = {
    jan: '01', januari: '01',
    feb: '02', februari: '02',
    mar: '03', maret: '03',
    apr: '04', april: '04',
    mei: '05', may: '05',
    jun: '06', juni: '06',
    jul: '07', juli: '07',
    agu: '08', agustus: '08', aug: '08',
    sep: '09', september: '09',
    okt: '10', oktober: '10', oct: '10',
    nov: '11', november: '11',
    des: '12', desember: '12', dec: '12',
  };
  const m = cleaned.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const mon = months[m[2].toLowerCase()];
    const yr = m[3];
    const hh = (m[4] || '12').padStart(2, '0');
    const mm = (m[5] || '00').padStart(2, '0');
    if (mon) {
      const d = new Date(`${yr}-${mon}-${day}T${hh}:${mm}:00+07:00`);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  return null;
}

async function searchJawaPos(
  query: string,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  const q =
    query.trim() ||
    (category === 'business'
      ? 'ekonomi'
      : category === 'tech'
        ? 'teknologi'
        : category === 'law'
          ? 'hukum'
          : 'indonesia');
  const url = `https://www.jawapos.com/search?q=${encodeURIComponent(q)}&sort=latest&page=1`;
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const m = html.match(/<script\s+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m?.[1]) return [];
    const nd = JSON.parse(m[1]) as {
      props?: { pageProps?: { initialArticles?: Array<Record<string, unknown>> } };
    };
    const list = nd?.props?.pageProps?.initialArticles;
    if (!Array.isArray(list)) return [];
    const out: NewsArticleItem[] = [];
    for (const row of list) {
      const title = stripHtmlClean(String(row?.title || ''));
      const slug = String(row?.slug || '').trim();
      const articleId = String(row?.article_id || '').trim();
      const catObj = (row?.category || {}) as Record<string, unknown>;
      const catSlug = String(catObj?.slug || 'news').trim() || 'news';
      const catName = stripHtmlClean(String(catObj?.name || ''));
      if (!title || !slug || !articleId) continue;
      const artUrl = sanitizePublicHttpUrl(`https://www.jawapos.com/${catSlug}/${articleId}/${slug}`);
      if (!artUrl) continue;
      const cover = resolveMaybeRelativeHttpUrl(String(row?.cover || ''), artUrl);
      const authors = Array.isArray(row?.authors) ? row.authors : [];
      const firstAuthor = stripHtmlClean(String((authors[0] as Record<string, unknown>)?.name || '')) || null;
      const item: NewsArticleItem = {
        id: makeNewsId('jawapos', artUrl, title),
        title,
        summary: stripHtmlClean(String(row?.description || '')).slice(0, 260),
        url: artUrl,
        imageUrl: cover,
        images: cover ? [cover] : [],
        source: 'jawapos',
        sourceLabel: 'Jawa Pos',
        region: 'id',
        language: 'id',
        publishedAt: toIsoDateOrNull(String(row?.published_at || '')),
        category: catName || category,
        author: firstAuthor,
      };
      SITE_SEARCH_EXEMPT_ITEMS.add(item);
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWpJsonNews(params: {
  baseUrl: string;
  source: Exclude<NewsProviderId, 'auto'>;
  sourceLabel: string;
  query: string;
  category: NewsCategory;
  dateRange?: NormalizedDateRange;
}): Promise<NewsArticleItem[]> {
  const qs = new URLSearchParams({
    per_page: '20',
    _embed: '1',
  });
  if (params.query.trim()) {
    qs.set('search', params.query.trim());
  }
  if (params.dateRange?.dateFrom) {
    qs.set('after', `${params.dateRange.dateFrom}T00:00:00`);
  }
  if (params.dateRange?.dateTo) {
    qs.set('before', `${params.dateRange.dateTo}T23:59:59`);
  }
  const url = `${params.baseUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts?${qs.toString()}`;
  try {
    const res = await fetch(url, {
      headers: { ...BROWSER_HEADERS, Accept: 'application/json' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(data)) return [];
    const out: NewsArticleItem[] = [];
    for (const row of data) {
      const link = sanitizePublicHttpUrl(String(row?.link || ''));
      const title = stripHtmlClean(String((row?.title as Record<string, unknown>)?.rendered || ''));
      if (!link || !title) continue;
      const excerptHtml = String((row?.excerpt as Record<string, unknown>)?.rendered || '');
      const contentHtml = String((row?.content as Record<string, unknown>)?.rendered || '');
      const summary = stripHtmlClean(excerptHtml || contentHtml).slice(0, 260);
      const embedded = (row?._embedded || {}) as Record<string, unknown>;
      const featuredArr = Array.isArray(embedded['wp:featuredmedia']) ? embedded['wp:featuredmedia'] : [];
      const featuredUrl = String((featuredArr[0] as Record<string, unknown>)?.source_url || '');
      const authorArr = Array.isArray(embedded['author']) ? embedded['author'] : [];
      const authorName = stripHtmlClean(String((authorArr[0] as Record<string, unknown>)?.name || '')) || null;
      const inlineImgs = extractImageUrlsFromXmlChunk(contentHtml, link);
      const featuredSafe = featuredUrl ? resolveMaybeRelativeHttpUrl(featuredUrl, link) : null;
      const allImgs = Array.from(new Set([...(featuredSafe ? [featuredSafe] : []), ...inlineImgs]));

      const item: NewsArticleItem = {
        id: makeNewsId(params.source, link, title),
        title,
        summary,
        url: link,
        imageUrl: allImgs[0] || null,
        images: allImgs,
        source: params.source,
        sourceLabel: params.sourceLabel,
        region: 'id',
        language: 'id',
        publishedAt: toIsoDateOrNull(String(row?.date_gmt || row?.date || '')),
        category: params.category,
        author: authorName,
      };
      if (params.query.trim()) {
        SITE_SEARCH_EXEMPT_ITEMS.add(item);
      }
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

async function searchKompasDirect(
  query: string,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  const effectiveQ =
    query.trim() ||
    (category === 'business'
      ? 'ekonomi'
      : category === 'tech'
        ? 'teknologi'
        : category === 'science'
          ? 'sains'
          : category === 'law'
            ? 'hukum'
            : 'indonesia');
  const url = `https://search.kompas.com/search/?q=${encodeURIComponent(effectiveQ)}`;
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const blocks = html.match(/<div\b[^>]*class=["'][^"']*articleItem[^"']*["'][^>]*>[\s\S]*?(?=<div\b[^>]*class=["'][^"']*articleItem[^"']*["']|$)/gi) || [];
    const out: NewsArticleItem[] = [];
    for (const card of blocks.slice(0, 24)) {
      const linkMatch =
        card.match(/<a\b[^>]*class=["'][^"']*article-link[^"']*["'][^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i) ||
        card.match(/<a\b[^>]*\bhref=["'](https?:\/\/[^"']*kompas\.com\/read\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      const artUrl = sanitizePublicHttpUrl(decodeXmlEntities(linkMatch?.[1] || ''));
      const titleMatch = card.match(/<h2[^>]*class=["'][^"']*articleTitle[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
      const title = stripHtmlClean(titleMatch?.[1] || linkMatch?.[2] || '');
      if (!artUrl || !title) continue;

      const dateMatch = card.match(/<div[^>]*class=["'][^"']*articlePost-date[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const parsedDate = parseIndonesianDateText(dateMatch?.[1] || '');

      const imgMatch = card.match(/<img\b[^>]*\b(?:src|data-src)=["']([^"']+)["'][^>]*>/i);
      const rawImg = imgMatch?.[1] ? resolveMaybeRelativeHttpUrl(imgMatch[1], artUrl) : null;
      const hdImg = rawImg ? normalizeNewsImageResolution(rawImg) : null;

      const leadMatch = card.match(/<div[^>]*class=["'][^"']*articleLead[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const summary = stripHtmlClean(leadMatch?.[1] || '').slice(0, 240);

      const item: NewsArticleItem = {
        id: makeNewsId('kompas', artUrl, title),
        title,
        summary,
        url: artUrl,
        imageUrl: hdImg,
        images: hdImg ? [hdImg] : [],
        source: 'kompas',
        sourceLabel: 'Kompas.com',
        region: 'id',
        language: 'id',
        publishedAt: parsedDate,
        category,
      };
      SITE_SEARCH_EXEMPT_ITEMS.add(item);
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

async function searchTirtoDirect(
  query: string,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  const effectiveQ = query.trim();
  const url = effectiveQ
    ? `https://tirto.id/search?q=${encodeURIComponent(effectiveQ)}`
    : 'https://tirto.id/indeks';
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const out: NewsArticleItem[] = [];
    const seen = new Set<string>();
    const linkRe = /<a\b[^>]*\bhref=["'](https?:\/\/tirto\.id\/[a-z0-9-]+-[a-zA-Z0-9]{3,}|\/[a-z0-9-]+-[a-zA-Z0-9]{3,})["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(html)) !== null) {
      const resolvedUrl = resolveMaybeRelativeHttpUrl(m[1], 'https://tirto.id') || sanitizePublicHttpUrl(m[1].startsWith('/') ? `https://tirto.id${m[1]}` : m[1]);
      if (!resolvedUrl || seen.has(resolvedUrl)) continue;
      const title = stripHtmlClean(m[2]);
      if (title.length < 18 || /^(baca juga|indeks|tentang)/i.test(title)) continue;
      seen.add(resolvedUrl);

      const snippet = html.slice(Math.max(0, m.index - 450), m.index + m[0].length + 250);
      const imgMatch = snippet.match(/<img\b[^>]*\b(?:src|data-src)=["']([^"']+)["'][^>]*>/i);
      const rawImg = imgMatch?.[1] ? resolveMaybeRelativeHttpUrl(imgMatch[1], resolvedUrl) : null;
      const item: NewsArticleItem = {
        id: makeNewsId('tirto', resolvedUrl, title),
        title,
        summary: '',
        url: resolvedUrl,
        imageUrl: rawImg,
        images: rawImg ? [rawImg] : [],
        source: 'tirto',
        sourceLabel: 'Tirto.id',
        region: 'id',
        language: 'id',
        publishedAt: null,
        category,
      };
      if (effectiveQ) SITE_SEARCH_EXEMPT_ITEMS.add(item);
      out.push(item);
      if (out.length >= 20) break;
    }
    return out;
  } catch {
    return [];
  }
}

const CHANNEL_ARCHIVE_DOMAINS: Partial<
  Record<
    Exclude<NewsProviderId, 'auto'>,
    { domain: string; region: 'id' | 'global'; language: string; label: string }
  >
> = {
  kompas: { domain: 'kompas.com', region: 'id', language: 'id', label: 'Kompas.com' },
  antara: { domain: 'antaranews.com', region: 'id', language: 'id', label: 'ANTARA News' },
  detik: { domain: 'detik.com', region: 'id', language: 'id', label: 'Detik.com' },
  'cnn-id': { domain: 'cnnindonesia.com', region: 'id', language: 'id', label: 'CNN Indonesia' },
  'cnbc-id': { domain: 'cnbcindonesia.com', region: 'id', language: 'id', label: 'CNBC Indonesia' },
  liputan6: { domain: 'liputan6.com', region: 'id', language: 'id', label: 'Liputan6.com' },
  viva: { domain: 'viva.co.id', region: 'id', language: 'id', label: 'VIVA.co.id' },
  sindonews: { domain: 'sindonews.com', region: 'id', language: 'id', label: 'SINDOnews' },
  okezone: { domain: 'okezone.com', region: 'id', language: 'id', label: 'Okezone' },
  republika: { domain: 'republika.co.id', region: 'id', language: 'id', label: 'Republika' },
  tempo: { domain: 'tempo.co', region: 'id', language: 'id', label: 'Tempo.co' },
  tirto: { domain: 'tirto.id', region: 'id', language: 'id', label: 'Tirto.id' },
  kumparan: { domain: 'kumparan.com', region: 'id', language: 'id', label: 'Kumparan' },
  katadata: { domain: 'katadata.co.id', region: 'id', language: 'id', label: 'Katadata' },
  projectmultatuli: { domain: 'projectmultatuli.org', region: 'id', language: 'id', label: 'Project Multatuli' },
  kontan: { domain: 'kontan.co.id', region: 'id', language: 'id', label: 'Kontan.co.id' },
  bisnis: { domain: 'bisnis.com', region: 'id', language: 'id', label: 'Bisnis.com' },
  hukumonline: { domain: 'hukumonline.com', region: 'id', language: 'id', label: 'Hukumonline' },
  jawapos: { domain: 'jawapos.com', region: 'id', language: 'id', label: 'Jawa Pos' },
  'conversation-id': { domain: 'theconversation.com/id', region: 'id', language: 'id', label: 'The Conversation ID' },
  'mongabay-id': { domain: 'mongabay.co.id', region: 'id', language: 'id', label: 'Mongabay Indonesia' },
  beritajatim: { domain: 'beritajatim.com', region: 'id', language: 'id', label: 'Berita Jatim' },
  pikiranrakyat: { domain: 'pikiran-rakyat.com', region: 'id', language: 'id', label: 'Pikiran Rakyat' },
  harianjogja: { domain: 'harianjogja.com', region: 'id', language: 'id', label: 'Harian Jogja' },
  balipost: { domain: 'balipost.com', region: 'id', language: 'id', label: 'Bali Post' },
  tribunnews: { domain: 'tribunnews.com', region: 'id', language: 'id', label: 'Tribunnews' },
  suara: { domain: 'suara.com', region: 'id', language: 'id', label: 'Suara.com' },
  merdeka: { domain: 'merdeka.com', region: 'id', language: 'id', label: 'Merdeka.com' },
  mediaindonesia: { domain: 'mediaindonesia.com', region: 'id', language: 'id', label: 'Media Indonesia' },
  rri: { domain: 'rri.co.id', region: 'id', language: 'id', label: 'RRI.co.id' },
  tvri: { domain: 'tvrinews.com', region: 'id', language: 'id', label: 'TVRI News' },
  beritasatu: { domain: 'beritasatu.com', region: 'id', language: 'id', label: 'BeritaSatu' },
  idntimes: { domain: 'idntimes.com', region: 'id', language: 'id', label: 'IDN Times' },
  jakartapost: { domain: 'thejakartapost.com', region: 'id', language: 'en', label: 'The Jakarta Post' },
  voi: { domain: 'voi.id', region: 'id', language: 'id', label: 'VOI.id' },
  alinea: { domain: 'alinea.id', region: 'id', language: 'id', label: 'Alinea.id' },
  mojok: { domain: 'mojok.co', region: 'id', language: 'id', label: 'Mojok.co' },
  'bbc-id': { domain: 'bbc.com/indonesia', region: 'id', language: 'id', label: 'BBC Indonesia' },
  'bbc-world': { domain: 'bbc.com/news', region: 'global', language: 'en', label: 'BBC News' },
  apnews: { domain: 'apnews.com', region: 'global', language: 'en', label: 'AP News' },
  cna: { domain: 'channelnewsasia.com', region: 'global', language: 'en', label: 'CNA Asia' },
  france24: { domain: 'france24.com', region: 'global', language: 'en', label: 'France 24' },
  euronews: { domain: 'euronews.com', region: 'global', language: 'en', label: 'Euronews' },
  nytimes: { domain: 'nytimes.com', region: 'global', language: 'en', label: 'The New York Times' },
  'un-news': { domain: 'news.un.org', region: 'global', language: 'en', label: 'UN News' },
  aljazeera: { domain: 'aljazeera.com', region: 'global', language: 'en', label: 'Al Jazeera' },
  dw: { domain: 'dw.com', region: 'global', language: 'en', label: 'DW News' },
  npr: { domain: 'npr.org', region: 'global', language: 'en', label: 'NPR News' },
  'theconversation-en': { domain: 'theconversation.com', region: 'global', language: 'en', label: 'The Conversation Global' },
};

const SITE_SEARCH_EXEMPT_ITEMS = new WeakSet<NewsArticleItem>();

async function searchSingleChannelArchive(
  provider: Exclude<NewsProviderId, 'auto'>,
  query: string,
  category: NewsCategory,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  const cfg = CHANNEL_ARCHIVE_DOMAINS[provider];
  const q = query.trim();
  const hasDate = Boolean(dateRange?.dateFrom || dateRange?.dateTo);
  if (!cfg || (!q && !hasDate)) return [];
  const isId = cfg.region === 'id';
  const mkt = isId ? 'id-ID' : 'en-US';
  const locale = isId ? 'hl=id&gl=ID&ceid=ID:id' : 'hl=en-US&gl=US&ceid=US:en';
  const dateOps: string[] = [];
  if (dateRange?.dateFrom) dateOps.push(`after:${dateRange.dateFrom}`);
  if (dateRange?.dateTo) dateOps.push(`before:${addDaysYmd(dateRange.dateTo, 1)}`);
  const siteQ = [`site:${cfg.domain}`, q, ...dateOps].filter(Boolean).join(' ');
  const urls = [
    `https://news.google.com/rss/search?q=${encodeURIComponent(siteQ)}&${locale}`,
    ...(hasDate ? [] : [`https://www.bing.com/news/search?q=${encodeURIComponent(`site:${cfg.domain} ${q}`)}&format=rss&mkt=${mkt}`]),
  ];
  const items = await fetchRssSource(urls, {
    source: provider,
    sourceLabel: cfg.label,
    region: cfg.region,
    language: cfg.language,
    category,
  });
  for (const item of items) {
    SITE_SEARCH_EXEMPT_ITEMS.add(item);
  }
  return items;
}

async function runSingleNewsProvider(
  provider: Exclude<NewsProviderId, 'auto'>,
  query: string,
  region: NewsRegion,
  category: NewsCategory,
  expanded = false,
  dateRange?: NormalizedDateRange
): Promise<NewsArticleItem[]> {
  switch (provider) {
    case 'antara':
      return fetchRssSource(getAntaraFeeds(category, expanded), {
        source: 'antara',
        sourceLabel: 'ANTARA News',
        region: 'id',
        language: 'id',
        category,
      });
    case 'detik': {
      const hasDateOrQuery = Boolean(query.trim() || dateRange?.dateFrom || dateRange?.dateTo);
      if (hasDateOrQuery) {
        const [rssItems, searchItems] = await Promise.all([
          fetchRssSource(getDetikFeeds(category, expanded), {
            source: 'detik',
            sourceLabel: 'Detik.com',
            region: 'id',
            language: 'id',
            category,
          }),
          searchDetikDirect(query, category, dateRange),
        ]);
        return [...searchItems, ...rssItems];
      }
      return fetchRssSource(getDetikFeeds(category, expanded), {
        source: 'detik',
        sourceLabel: 'Detik.com',
        region: 'id',
        language: 'id',
        category,
      });
    }
    case 'cnn-id':
      return fetchRssSource(getCnnIdFeeds(category, expanded), {
        source: 'cnn-id',
        sourceLabel: 'CNN Indonesia',
        region: 'id',
        language: 'id',
        category,
      });
    case 'cnbc-id':
      return fetchRssSource(getCnbcIdFeeds(category, expanded), {
        source: 'cnbc-id',
        sourceLabel: 'CNBC Indonesia',
        region: 'id',
        language: 'id',
        category,
      });
    case 'liputan6':
      return fetchRssSource(['https://feed.liputan6.com/rss/news'], {
        source: 'liputan6',
        sourceLabel: 'Liputan6.com',
        region: 'id',
        language: 'id',
        category,
      });
    case 'viva':
      return fetchRssSource(
        expanded
          ? [
              'https://www.viva.co.id/get/all',
              'https://www.viva.co.id/get/berita',
              'https://www.viva.co.id/get/bola',
            ]
          : ['https://www.viva.co.id/get/all'],
        {
          source: 'viva',
          sourceLabel: 'VIVA.co.id',
          region: 'id',
          language: 'id',
          category,
        }
      );
    case 'sindonews':
      return fetchRssSource(getSindonewsFeeds(category, expanded), {
        source: 'sindonews',
        sourceLabel: 'SINDOnews',
        region: 'id',
        language: 'id',
        category,
      });
    case 'okezone':
      return fetchRssSource(
        expanded
          ? [
              'https://sindikasi.okezone.com/index.php/rss/1/RSS2.0',
              'https://sindikasi.okezone.com/index.php/rss/11/RSS2.0',
              'https://sindikasi.okezone.com/index.php/rss/12/RSS2.0',
            ]
          : ['https://sindikasi.okezone.com/index.php/rss/1/RSS2.0'],
        {
          source: 'okezone',
          sourceLabel: 'Okezone',
          region: 'id',
          language: 'id',
          category,
        }
      );
    case 'republika':
      return fetchRssSource(getRepublikaFeeds(category, expanded), {
        source: 'republika',
        sourceLabel: 'Republika',
        region: 'id',
        language: 'id',
        category,
      });
    case 'tempo':
      return fetchRssSource(getTempoFeeds(category, expanded), {
        source: 'tempo',
        sourceLabel: 'Tempo.co',
        region: 'id',
        language: 'id',
        category,
      });
    case 'kumparan':
      return fetchRssSource(['https://lapi.kumparan.com/v2.0/rss/'], {
        source: 'kumparan',
        sourceLabel: 'Kumparan',
        region: 'id',
        language: 'id',
        category,
      });
    case 'katadata':
      return fetchRssSource(['https://katadata.co.id/rss'], {
        source: 'katadata',
        sourceLabel: 'Katadata',
        region: 'id',
        language: 'id',
        category: category === 'all' ? 'business' : category,
      });
    case 'jawapos':
      return searchJawaPos(query, category);
    case 'conversation-id':
      return fetchRssSource(['https://theconversation.com/id/articles.atom'], {
        source: 'conversation-id',
        sourceLabel: 'The Conversation ID',
        region: 'id',
        language: 'id',
        category,
      });
    case 'mongabay-id':
      return searchWpJsonNews({
        baseUrl: 'https://mongabay.co.id',
        source: 'mongabay-id',
        sourceLabel: 'Mongabay Indonesia',
        query,
        category: category === 'all' ? 'science' : category,
        dateRange,
      });
    case 'beritajatim':
      return searchWpJsonNews({
        baseUrl: 'https://beritajatim.com',
        source: 'beritajatim',
        sourceLabel: 'Berita Jatim',
        query,
        category,
        dateRange,
      });
    case 'voi':
      return fetchRssSource(['https://voi.id/rss'], {
        source: 'voi',
        sourceLabel: 'VOI.id',
        region: 'id',
        language: 'id',
        category,
      });
    case 'alinea':
      return fetchRssSource(['https://www.alinea.id/rss'], {
        source: 'alinea',
        sourceLabel: 'Alinea.id',
        region: 'id',
        language: 'id',
        category,
      });
    case 'mojok':
      return searchWpJsonNews({
        baseUrl: 'https://mojok.co',
        source: 'mojok',
        sourceLabel: 'Mojok.co',
        query,
        category,
        dateRange,
      });
    case 'bbc-id':
      return fetchRssSource(['https://feeds.bbci.co.uk/indonesia/rss.xml'], {
        source: 'bbc-id',
        sourceLabel: 'BBC Indonesia',
        region: 'id',
        language: 'id',
        category,
      });
    case 'wiki-news-id':
      return searchWikiFeaturedNews('id', expanded);
    case 'bing-news-id':
      return searchBingNewsRss('id', query, category);
    case 'gnews-rss-id':
      return searchGoogleNewsRss('id', query, category, dateRange);
    case 'gdelt': {
      const gdeltArts = await searchGdeltNews(query, region, category, dateRange).catch(() => []);
      if (gdeltArts.length === 0 && expanded) {
        const fallbackReg = region === 'id' ? 'id' : 'global';
        return searchGoogleNewsRss(fallbackReg, query, category, dateRange);
      }
      return gdeltArts;
    }
    case 'bbc-world':
      return fetchRssSource(getBbcWorldFeeds(category, expanded), {
        source: 'bbc-world',
        sourceLabel: 'BBC News',
        region: 'global',
        language: 'en',
        category,
      });
    case 'france24':
      return fetchRssSource(getFrance24Feeds(category, expanded), {
        source: 'france24',
        sourceLabel: 'France 24',
        region: 'global',
        language: 'en',
        category,
      });
    case 'euronews':
      return fetchRssSource(['https://www.euronews.com/rss?format=mrss'], {
        source: 'euronews',
        sourceLabel: 'Euronews',
        region: 'global',
        language: 'en',
        category,
      });
    case 'nytimes':
      return fetchRssSource(getNytimesFeeds(category, expanded), {
        source: 'nytimes',
        sourceLabel: 'The New York Times',
        region: 'global',
        language: 'en',
        category,
      });
    case 'un-news':
      return fetchRssSource(['https://news.un.org/feed/subscribe/en/news/all/rss.xml'], {
        source: 'un-news',
        sourceLabel: 'UN News',
        region: 'global',
        language: 'en',
        category,
      });
    case 'wiki-news-en':
      return searchWikiFeaturedNews('en', expanded);
    case 'aljazeera':
      return fetchRssSource(['https://www.aljazeera.com/xml/rss/all.xml'], {
        source: 'aljazeera',
        sourceLabel: 'Al Jazeera',
        region: 'global',
        language: 'en',
        category,
      });
    case 'guardian':
      return searchGuardianNews(query, category, dateRange);
    case 'dw':
      return fetchRssSource(['https://rss.dw.com/xml/rss-en-all'], {
        source: 'dw',
        sourceLabel: 'DW News',
        region: 'global',
        language: 'en',
        category,
      });
    case 'npr':
      return fetchRssSource(
        expanded
          ? [
              'https://feeds.npr.org/1001/rss.xml',
              'https://feeds.npr.org/1004/rss.xml',
              'https://feeds.npr.org/1006/rss.xml',
              'https://feeds.npr.org/1019/rss.xml',
            ]
          : ['https://feeds.npr.org/1001/rss.xml'],
        {
          source: 'npr',
          sourceLabel: 'NPR News',
          region: 'global',
          language: 'en',
          category,
        }
      );
    case 'spaceflight':
      return searchSpaceflightNews(query);
    case 'bing-news-global':
      return searchBingNewsRss('global', query, category);
    case 'gnews-rss-global':
      return searchGoogleNewsRss('global', query, category, dateRange);
    case 'kompas': {
      const [direct, archive] = await Promise.all([
        searchKompasDirect(query, category),
        expanded || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('kompas', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...direct, ...archive];
    }
    case 'tirto': {
      const [direct, archive] = await Promise.all([
        searchTirtoDirect(query, category),
        expanded || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('tirto', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...direct, ...archive];
    }
    case 'projectmultatuli': {
      const [wpItems, archive] = await Promise.all([
        searchWpJsonNews({
          baseUrl: 'https://projectmultatuli.org',
          source: 'projectmultatuli',
          sourceLabel: 'Project Multatuli',
          query,
          category: category === 'all' ? 'general' : category,
          dateRange,
        }),
        expanded || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('projectmultatuli', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...wpItems, ...archive];
    }
    case 'kontan':
      return searchSingleChannelArchive('kontan', query, category === 'all' ? 'business' : category, dateRange);
    case 'bisnis':
      return searchSingleChannelArchive('bisnis', query, category === 'all' ? 'business' : category, dateRange);
    case 'hukumonline':
      return searchSingleChannelArchive('hukumonline', query, category, dateRange);
    case 'pikiranrakyat':
      return searchSingleChannelArchive('pikiranrakyat', query, category, dateRange);
    case 'harianjogja':
      return searchSingleChannelArchive('harianjogja', query, category, dateRange);
    case 'balipost': {
      const [wpItems, archive] = await Promise.all([
        searchWpJsonNews({
          baseUrl: 'https://www.balipost.com',
          source: 'balipost',
          sourceLabel: 'Bali Post',
          query,
          category,
          dateRange,
        }),
        expanded || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('balipost', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...wpItems, ...archive];
    }
    case 'tribunnews': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://www.tribunnews.com/rss'], {
          source: 'tribunnews',
          sourceLabel: 'Tribunnews',
          region: 'id',
          language: 'id',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('tribunnews', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'suara': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://www.suara.com/rss'], {
          source: 'suara',
          sourceLabel: 'Suara.com',
          region: 'id',
          language: 'id',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('suara', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'merdeka':
      return searchSingleChannelArchive('merdeka', query, category, dateRange);
    case 'mediaindonesia':
      return searchSingleChannelArchive('mediaindonesia', query, category, dateRange);
    case 'rri': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://www.rri.co.id/rss', 'https://rri.co.id/rss/berita-nasional'], {
          source: 'rri',
          sourceLabel: 'RRI.co.id',
          region: 'id',
          language: 'id',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('rri', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'tvri': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://tvrinews.com/rss', 'https://www.tvrinews.com/feed'], {
          source: 'tvri',
          sourceLabel: 'TVRI News',
          region: 'id',
          language: 'id',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('tvri', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'beritasatu': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://www.beritasatu.com/rss/news.xml', 'https://www.beritasatu.com/rss'], {
          source: 'beritasatu',
          sourceLabel: 'BeritaSatu',
          region: 'id',
          language: 'id',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('beritasatu', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'idntimes': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://www.idntimes.com/rss'], {
          source: 'idntimes',
          sourceLabel: 'IDN Times',
          region: 'id',
          language: 'id',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('idntimes', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'jakartapost':
      return searchSingleChannelArchive('jakartapost', query, category, dateRange);
    case 'apnews':
      return searchSingleChannelArchive('apnews', query, category, dateRange);
    case 'cna': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml'], {
          source: 'cna',
          sourceLabel: 'CNA',
          region: 'global',
          language: 'en',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('cna', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'theconversation-en': {
      const [rssItems, archive] = await Promise.all([
        fetchRssSource(['https://theconversation.com/global/articles.atom'], {
          source: 'theconversation-en',
          sourceLabel: 'The Conversation Global',
          region: 'global',
          language: 'en',
          category,
        }),
        query.trim() || dateRange?.dateFrom || dateRange?.dateTo
          ? searchSingleChannelArchive('theconversation-en', query, category, dateRange)
          : Promise.resolve([]),
      ]);
      return [...archive, ...rssItems];
    }
    case 'gnews-api':
      return searchGNewsApi(query, region, category);
    case 'newsdata':
      return searchNewsDataApi(query, region, category);
    case 'thenewsapi':
      return searchTheNewsApi(query, region, category);
    case 'newsapi':
      return searchNewsApiOrg(query, region, category, dateRange);
  }
}

function extractMetaValue(html: string, attrValue: string): string {
  const esc = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m1 = html.match(
    new RegExp(`<meta\\b[^>]*\\b(?:property|name)=["']${esc}["'][^>]*\\bcontent=["']([^"']+)["'][^>]*>`, 'i')
  );
  if (m1?.[1]) return decodeXmlEntities(m1[1]).trim();
  const m2 = html.match(
    new RegExp(`<meta\\b[^>]*\\bcontent=["']([^"']+)["'][^>]*\\b(?:property|name)=["']${esc}["'][^>]*>`, 'i')
  );
  return m2?.[1] ? decodeXmlEntities(m2[1]).trim() : '';
}

function collectJsonLdArticleObjects(node: unknown, out: Array<Record<string, unknown>>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const it of node) collectJsonLdArticleObjects(it, out);
    return;
  }
  if (typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  const rawType = obj['@type'];
  const types = Array.isArray(rawType) ? rawType.map(String) : rawType ? [String(rawType)] : [];
  if (types.some((t) => /article|newsarticle|reportage|blogposting|webpage/i.test(t))) {
    out.push(obj);
  }
  if (obj['@graph']) collectJsonLdArticleObjects(obj['@graph'], out);
}

function cleanArticleParagraphs(rawParagraphs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of rawParagraphs) {
    const t = stripHtmlClean(p);
    if (t.length < 30) continue;
    if (
      /^(baca juga|lihat juga|simak juga|simak video|iklan|advertisement|subscribe|ikuti kami|gabung whatsapp|download aplikasi|scroll to continue|halaman selanjutnya|artikel ini telah tayang|sumber:|editor:|pewarta:|reporter:|tags:|bagikan artikel|dapatkan update|copyright)/i.test(
        t
      )
    ) {
      continue;
    }
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= 45) break;
  }
  return out;
}

export async function extractFullNewsArticle(articleUrl: string): Promise<NewsFullArticle> {
  const safeUrl = sanitizePublicHttpUrl(articleUrl);
  if (!safeUrl) {
    throw new Error('URL artikel berita tidak valid atau tidak diizinkan.');
  }

  const res = await fetch(safeUrl, {
    headers: BROWSER_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    throw new Error(`Halaman berita merespons HTTP ${res.status}.`);
  }

  const finalUrl = res.url ? sanitizePublicHttpUrl(res.url) : safeUrl;
  if (!finalUrl) {
    throw new Error('URL tujuan redirect artikel tidak diizinkan.');
  }

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    throw new Error('Halaman artikel bukan dokumen HTML.');
  }

  const html = (await res.text()).slice(0, 600_000);
  const foundImages = new Set<string>();
  const addImg = (candidate: string | undefined) => {
    if (!candidate) return;
    const safe = resolveMaybeRelativeHttpUrl(candidate, finalUrl);
    if (safe) {
      const hd = normalizeNewsImageResolution(safe);
      if (!isUnsafeOrNsfwImage(hd)) foundImages.add(hd);
    }
  };

  // 1. Metadata dasar
  let title =
    extractMetaValue(html, 'og:title') ||
    extractMetaValue(html, 'twitter:title') ||
    stripHtmlClean(extractXmlTag(html, 'title'));
  let summary =
    extractMetaValue(html, 'og:description') ||
    extractMetaValue(html, 'description');
  let author =
    extractMetaValue(html, 'author') ||
    extractMetaValue(html, 'article:author') ||
    null;
  let publishedAt =
    toIsoDateOrNull(extractMetaValue(html, 'article:published_time')) ||
    toIsoDateOrNull(extractMetaValue(html, 'pubdate')) ||
    null;
  let category = extractMetaValue(html, 'article:section') || null;
  let sourceLabel =
    extractMetaValue(html, 'og:site_name') ||
    new URL(finalUrl).hostname.replace(/^www\./, '');

  for (const prop of ['og:image', 'og:image:secure_url', 'twitter:image', 'twitter:image:src', 'thumbnail']) {
    const val = extractMetaValue(html, prop);
    if (val) addImg(val);
  }

  // 2. JSON-LD NewsArticle / Article
  let jsonLdBody = '';
  const ldMatches = html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const lm of ldMatches) {
    try {
      const parsed = JSON.parse(lm[1].trim());
      const objs: Array<Record<string, unknown>> = [];
      collectJsonLdArticleObjects(parsed, objs);
      for (const obj of objs) {
        if (!title && typeof obj.headline === 'string') title = stripHtmlClean(obj.headline);
        if (!summary && typeof obj.description === 'string') summary = stripHtmlClean(obj.description);
        if (!publishedAt && typeof obj.datePublished === 'string') {
          publishedAt = toIsoDateOrNull(obj.datePublished);
        }
        if (!category && typeof obj.articleSection === 'string') {
          category = stripHtmlClean(obj.articleSection) || category;
        }
        if (!author && obj.author) {
          const authObj = Array.isArray(obj.author) ? obj.author[0] : obj.author;
          if (typeof authObj === 'string') author = stripHtmlClean(authObj) || null;
          else if (authObj && typeof (authObj as Record<string, unknown>).name === 'string') {
            author = stripHtmlClean(String((authObj as Record<string, unknown>).name)) || null;
          }
        }
        if (obj.publisher && typeof (obj.publisher as Record<string, unknown>).name === 'string') {
          sourceLabel = stripHtmlClean(String((obj.publisher as Record<string, unknown>).name)) || sourceLabel;
        }
        if (typeof obj.articleBody === 'string' && obj.articleBody.length > jsonLdBody.length) {
          jsonLdBody = decodeXmlEntities(obj.articleBody);
        }
        const imgField = obj.image;
        if (typeof imgField === 'string') addImg(imgField);
        else if (Array.isArray(imgField)) {
          for (const it of imgField) {
            if (typeof it === 'string') addImg(it);
            else if (it && typeof (it as Record<string, unknown>).url === 'string') {
              addImg(String((it as Record<string, unknown>).url));
            }
          }
        } else if (imgField && typeof (imgField as Record<string, unknown>).url === 'string') {
          addImg(String((imgField as Record<string, unknown>).url));
        }
      }
    } catch {
      // Abaikan JSON-LD yang tidak valid
    }
  }

  // 3. __NEXT_DATA__ (misal Jawa Pos / portal Next.js)
  let nextDataBody = '';
  const nextMatch = html.match(/<script\s+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextMatch?.[1]) {
    try {
      const nd = JSON.parse(nextMatch[1]) as {
        props?: { pageProps?: { article?: Record<string, unknown> } };
      };
      const art = nd?.props?.pageProps?.article;
      if (art) {
        if (!title && typeof art.title === 'string') title = stripHtmlClean(art.title);
        if (!publishedAt && typeof art.published_at === 'string') {
          publishedAt = toIsoDateOrNull(art.published_at);
        }
        if (typeof art.cover === 'string') addImg(art.cover);
        if (typeof art.content === 'string') nextDataBody = art.content;
      }
    } catch {
      // ignore
    }
  }

  // 4. Ekstraksi gambar isi artikel + paragraf bersih dari kontainer konten utama (selector portal berita Indonesia & global ala news-watch)
  const bodyCandidateMatch =
    html.match(/<div\b[^>]*class=["'][^"']*(?:detail__body-text|read__content|article-content-body__item-content|detail-konten|detail-in|detail-text|read-article|news-content|isi-berita|text-detail|content-text-editor|post-content|entry-content|entry-content-inner|article-content|article-body|story-body|td-post-content|RichTextStoryBody|wysiwyg--all-content|article__body)[^"']*["'][^>]*>[\s\S]*?(?=<div\b[^>]*class=["'][^"']*(?:detail__body-tag|related|comment|footer|sidebar|baca-juga|share|tags))/i) ||
    html.match(/<article\b[\s\S]*?<\/article>/i) ||
    html.match(/<main\b[\s\S]*?<\/main>/i);
  const contentZone = bodyCandidateMatch?.[0] || html;

  const imgRe = /<img\b[^>]*\b(?:src|data-src|data-original|data-lazy-src)=["']([^"']+)["'][^>]*>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(contentZone)) !== null) {
    addImg(im[1]);
    if (foundImages.size >= 16) break;
  }
  if (foundImages.size < 4) {
    while ((im = imgRe.exec(html)) !== null) {
      addImg(im[1]);
      if (foundImages.size >= 16) break;
    }
  }

  const cleanedZone = contentZone
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

  const htmlParagraphs: string[] = [];
  const pMatches = cleanedZone.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi);
  for (const pm of pMatches) {
    htmlParagraphs.push(pm[1]);
  }

  const nextParagraphs = nextDataBody
    ? nextDataBody
        .split(/<\/p>|\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const jsonLdParagraphs = jsonLdBody
    ? jsonLdBody
        .split(/\n{2,}|\r?\n|(?<=[.!?])\s+(?=[A-Z0-9"“])/)
        .reduce<string[]>((acc, sentence) => {
          const last = acc[acc.length - 1];
          if (!last || last.length > 260) acc.push(sentence);
          else acc[acc.length - 1] = `${last} ${sentence}`;
          return acc;
        }, [])
    : [];

  const chosenRaw =
    htmlParagraphs.join('').length >= nextParagraphs.join('').length &&
    htmlParagraphs.join('').length >= jsonLdBody.length * 0.7
      ? htmlParagraphs
      : nextParagraphs.length > 0
        ? nextParagraphs
        : jsonLdParagraphs;

  const paragraphs = cleanArticleParagraphs(chosenRaw);
  const fullContent = paragraphs.join('\n\n').slice(0, 12000);
  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const finalTitle = stripHtmlClean(title || h1Match?.[1] || '') || 'Artikel Berita';

  return {
    url: finalUrl,
    title: finalTitle,
    summary: stripHtmlClean(summary || paragraphs[0] || '').slice(0, 320),
    content: fullContent || stripHtmlClean(jsonLdBody || summary).slice(0, 12000),
    paragraphs: paragraphs.length > 0 ? paragraphs : fullContent ? [fullContent] : [],
    author,
    publishedAt,
    category,
    sourceLabel,
    images: Array.from(foundImages).slice(0, 16),
  };
}

export async function extractPhotosFromNewsArticle(articleUrl: string): Promise<string[]> {
  try {
    const full = await extractFullNewsArticle(articleUrl);
    return full.images;
  } catch (err) {
    if (err instanceof Error && /tidak valid|tidak diizinkan/i.test(err.message)) {
      throw err;
    }
    return [];
  }
}

const NEWS_QUERY_STOPWORDS = new Set([
  'di', 'ke', 'dari', 'dan', 'atau', 'yang', 'pada', 'untuk', 'dengan', 'dalam',
  'oleh', 'karena', 'sebagai', 'akan', 'telah', 'sudah', 'saat', 'ketika', 'atas',
  'ini', 'itu', 'tentang', 'secara', 'antara', 'agar', 'hingga', 'sampai',
  'the', 'and', 'or', 'for', 'from', 'with', 'in', 'on', 'at', 'of', 'to', 'by', 'as', 'is', 'are', 'was', 'were',
]);

const NEWS_GENERIC_TOKENS = new Set([
  'indonesia', 'dunia', 'berita', 'news', 'terkini', 'terbaru', 'hari', 'tahun',
  'gunung', 'kota', 'provinsi', 'negara', 'pemerintah', 'masyarakat', 'warga',
]);

function escapeNewsRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function newsHayMatchesToken(hay: string, tok: string): boolean {
  if (!tok) return false;
  if (tok.length <= 3) {
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeNewsRegex(tok)}([^\\p{L}\\p{N}]|$)`, 'iu').test(hay);
  }
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeNewsRegex(tok)}`, 'iu').test(hay);
}

export function extractNewsQueryTokens(query: string): string[] {
  const rawTokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !NEWS_QUERY_STOPWORDS.has(t));
  return Array.from(new Set(meaningful.length > 0 ? meaningful : rawTokens));
}

export function evaluateNewsQueryRelevance(
  item: Pick<NewsArticleItem, 'title' | 'summary'>,
  rawQuery: string,
  tokens: string[]
): {
  matched: boolean;
  totalMatched: number;
  titleMatched: number;
  specificMatched: number;
  allMatched: boolean;
  exactPhrase: boolean;
  tier: number;
  score: number;
} {
  if (tokens.length === 0) {
    return {
      matched: true,
      totalMatched: 0,
      titleMatched: 0,
      specificMatched: 0,
      allMatched: true,
      exactPhrase: false,
      tier: 0,
      score: 0,
    };
  }
  const titleLow = (item.title || '').toLowerCase();
  const summaryLow = (item.summary || '').toLowerCase();
  const hay = `${titleLow} ${summaryLow}`.trim();
  const specificTokens = tokens.filter((t) => !NEWS_GENERIC_TOKENS.has(t));

  let totalMatched = 0;
  let titleMatched = 0;
  let specificMatched = 0;

  for (const tok of tokens) {
    const inTitle = newsHayMatchesToken(titleLow, tok);
    const inHay = inTitle || newsHayMatchesToken(summaryLow, tok);
    if (inHay) {
      totalMatched += 1;
      if (!NEWS_GENERIC_TOKENS.has(tok)) specificMatched += 1;
    }
    if (inTitle) {
      titleMatched += 1;
    }
  }

  const phraseNorm = rawQuery.toLowerCase().replace(/\s+/g, ' ').trim();
  const exactInTitle = phraseNorm.length >= 4 && titleLow.includes(phraseNorm);
  const exactInHay = exactInTitle || (phraseNorm.length >= 4 && hay.includes(phraseNorm));
  const allMatched = totalMatched === tokens.length;

  // Reject if no meaningful tokens matched in title/summary, or if query had specific terms and none matched
  const matched =
    totalMatched > 0 && (specificTokens.length === 0 || specificMatched > 0);

  let tier = 0;
  if (exactInTitle) tier = 4;
  else if (allMatched && titleMatched === tokens.length) tier = 3;
  else if (allMatched || exactInHay) tier = 2;
  else if (totalMatched >= Math.min(2, tokens.length)) tier = 1;

  const score =
    (exactInTitle ? 500 : exactInHay ? 280 : 0) +
    (allMatched ? 180 : 0) +
    titleMatched * 45 +
    totalMatched * 20 +
    specificMatched * 30;

  return {
    matched,
    totalMatched,
    titleMatched,
    specificMatched,
    allMatched,
    exactPhrase: exactInHay,
    tier,
    score,
  };
}

export function getNewsProviderCatalog(): NonNullable<ProviderStatus['news']> {
  const hasGuardian = getApiKeys('GUARDIAN_API_KEY').length > 0;
  const hasGNews = getApiKeys('GNEWS_API_KEY').length > 0;
  const hasNewsData = getApiKeys('NEWSDATA_API_KEY').length > 0;
  const hasTheNewsApi = getApiKeys('THENEWSAPI_KEY').length > 0;
  const hasNewsApi = getApiKeys('NEWSAPI_KEY').length > 0;

  return [
    {
      id: 'auto',
      label: 'Auto · Semua API Berita Gratis (Indonesia & Dunia)',
      region: 'auto',
      category: 'auto',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gabungan Multi-Sumber Gratis',
    },
    {
      id: 'kompas',
      label: 'Kompas.com (Nasional, Ekonomi, Tekno, Pencarian)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto HD',
    },
    {
      id: 'antara',
      label: 'ANTARA News (Kantor Berita Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'detik',
      label: 'Detik.com (Berita, Finance, Tekno Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Banyak Foto',
    },
    {
      id: 'cnn-id',
      label: 'CNN Indonesia (Nasional, Ekonomi, Dunia, Tekno)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'cnbc-id',
      label: 'CNBC Indonesia (Berita, Pasar, Tekno)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'liputan6',
      label: 'Liputan6.com (Berita Nasional & Foto)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'viva',
      label: 'VIVA.co.id (Berita Indonesia & Foto)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'sindonews',
      label: 'SINDOnews (Nasional, Dunia, Bisnis, Tekno)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'okezone',
      label: 'Okezone (Berita Terkini Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'tempo',
      label: 'Tempo.co (Nasional, Bisnis, Dunia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'tirto',
      label: 'Tirto.id (Mendalam, Infografik & Fakta)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'kumparan',
      label: 'Kumparan (Berita & Topik Terkini Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'katadata',
      label: 'Katadata (Ekonomi, Data & Bisnis Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Berita Data',
    },
    {
      id: 'projectmultatuli',
      label: 'Project Multatuli (Liputan Investigasi & Publik)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Investigasi + Foto',
    },
    {
      id: 'kontan',
      label: 'Kontan.co.id (Ekonomi, Keuangan & Investasi)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Ekonomi',
    },
    {
      id: 'bisnis',
      label: 'Bisnis.com (Pasar, Korporasi & Industri)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Ekonomi',
    },
    {
      id: 'hukumonline',
      label: 'Hukumonline (Hukum, Regulasi & Peradilan)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Hukum',
    },
    {
      id: 'jawapos',
      label: 'Jawa Pos (Nasional, Daerah & Pencarian Arsip)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'conversation-id',
      label: 'The Conversation ID (Analisis Riset & Fakta)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Artikel Penuh',
    },
    {
      id: 'mongabay-id',
      label: 'Mongabay Indonesia (Lingkungan & Investigasi)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto HD',
    },
    {
      id: 'beritajatim',
      label: 'Berita Jatim (Berita Regional Jawa Timur)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'pikiranrakyat',
      label: 'Pikiran Rakyat (Berita Regional Jawa Barat)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Regional',
    },
    {
      id: 'harianjogja',
      label: 'Harian Jogja (Regional DIY & Jawa Tengah)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'balipost',
      label: 'Bali Post (Regional Bali & Nusa Tenggara)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'tribunnews',
      label: 'Tribunnews (Jaringan Berita Daerah & Nasional)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'suara',
      label: 'Suara.com (Berita Terkini & Bisnis Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'merdeka',
      label: 'Merdeka.com (Berita Nasional & Peristiwa)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'mediaindonesia',
      label: 'Media Indonesia (Nasional, Editorial & Opini)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'rri',
      label: 'RRI.co.id (Radio Republik Indonesia · Nasional & Daerah)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Media Publik',
    },
    {
      id: 'tvri',
      label: 'TVRI News (Televisi Publik Nasional & Daerah)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Media Publik',
    },
    {
      id: 'beritasatu',
      label: 'BeritaSatu (Nasional, Ekonomi & Politik Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'idntimes',
      label: 'IDN Times (Berita Terkini, Sains & Milenial Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'jakartapost',
      label: 'The Jakarta Post (Indonesia Affairs in English)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Bahasa Inggris',
    },
    {
      id: 'voi',
      label: 'VOI.id (Nasional, Politik, Budaya Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'alinea',
      label: 'Alinea.id (Liputan Mendalam Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'mojok',
      label: 'Mojok.co (Esai Sosial & Budaya Indonesia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'republika',
      label: 'Republika (Indonesia & Internasional)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'bbc-id',
      label: 'BBC News Indonesia (Berita & Foto HD)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'wiki-news-id',
      label: 'Wikipedia Berita Indonesia (REST API)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'bing-news-id',
      label: 'Bing News Indonesia (Pencarian Berita & Foto)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'gnews-rss-id',
      label: 'Google News Indonesia (Pencarian Kata Kunci ID)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian',
    },
    {
      id: 'bbc-world',
      label: 'BBC World News (Berita Global & Foto HD)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'apnews',
      label: 'AP News · Associated Press (Kantor Berita Global)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Berita Dunia',
    },
    {
      id: 'cna',
      label: 'CNA · Channel NewsAsia (Asia & ASEAN)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Berita Asia',
    },
    {
      id: 'france24',
      label: 'France 24 English (Berita Dunia & Foto)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'euronews',
      label: 'Euronews (Berita Eropa & Dunia · MRSS Foto)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'nytimes',
      label: 'The New York Times (Dunia, Bisnis, Sains)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'un-news',
      label: 'UN News / PBB (Berita Global & Kemanusiaan)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto Artikel',
    },
    {
      id: 'wiki-news-en',
      label: 'Wikipedia In The News (Global REST API + Foto HD)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'aljazeera',
      label: 'Al Jazeera English (Berita Dunia & Foto)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'dw',
      label: 'Deutsche Welle · DW News (Internasional)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'npr',
      label: 'NPR News (AS & Dunia)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
    },
    {
      id: 'theconversation-en',
      label: 'The Conversation Global (Analisis Akademik)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Artikel Penuh',
    },
    {
      id: 'spaceflight',
      label: 'Spaceflight & Tech News API v4 (Sains & Antariksa)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto HD',
    },
    {
      id: 'gdelt',
      label: 'GDELT Project DOC 2.0 (Global & Indonesia Real-Time)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Foto & Pencarian',
    },
    {
      id: 'bing-news-global',
      label: 'Bing News Global (Pencarian Berita Dunia & Foto)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian + Foto',
    },
    {
      id: 'gnews-rss-global',
      label: 'Google News Global (Pencarian Berita Dunia)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key · Pencarian',
    },
    {
      id: 'guardian',
      label: 'The Guardian Open Platform (Pencarian & Foto)',
      region: 'global',
      category: 'kunci-gratis',
      free: true,
      configured: hasGuardian,
      requiresKey: true,
      envVar: 'GUARDIAN_API_KEY',
      quotaLabel: 'Gratis · 500 req/hari',
      keyCount: getApiKeys('GUARDIAN_API_KEY').length,
    },
    {
      id: 'gnews-api',
      label: 'GNews.io API (Global & Indonesia)',
      region: 'auto',
      category: 'kunci-gratis',
      free: true,
      configured: hasGNews,
      requiresKey: true,
      envVar: 'GNEWS_API_KEY',
      quotaLabel: 'Gratis · 100 req/hari',
      keyCount: getApiKeys('GNEWS_API_KEY').length,
    },
    {
      id: 'newsdata',
      label: 'NewsData.io API (Multi-Negara & ID)',
      region: 'auto',
      category: 'kunci-gratis',
      free: true,
      configured: hasNewsData,
      requiresKey: true,
      envVar: 'NEWSDATA_API_KEY',
      quotaLabel: 'Gratis · 200 req/hari',
      keyCount: getApiKeys('NEWSDATA_API_KEY').length,
    },
    {
      id: 'thenewsapi',
      label: 'TheNewsAPI (Top Headlines & Pencarian)',
      region: 'auto',
      category: 'kunci-gratis',
      free: true,
      configured: hasTheNewsApi,
      requiresKey: true,
      envVar: 'THENEWSAPI_KEY',
      quotaLabel: 'Gratis · 100 req/hari',
      keyCount: getApiKeys('THENEWSAPI_KEY').length,
    },
    {
      id: 'newsapi',
      label: 'NewsAPI.org (Berita & Foto Editorial)',
      region: 'auto',
      category: 'kunci-gratis',
      free: true,
      configured: hasNewsApi,
      requiresKey: true,
      envVar: 'NEWSAPI_KEY',
      quotaLabel: 'Gratis · 100 req/hari',
      keyCount: getApiKeys('NEWSAPI_KEY').length,
    },
  ];
}

export async function searchNewsArticles(params: {
  query?: string;
  region?: NewsRegion;
  category?: NewsCategory;
  provider?: NewsProviderId;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  enrichImages?: boolean;
  sortOrder?: 'latest' | 'oldest';
}): Promise<NewsArticleItem[]> {
  const provider: NewsProviderId = params.provider || 'auto';
  const region: NewsRegion = params.region || 'all';
  const category: NewsCategory = params.category || 'all';
  const query = String(params.query || '').trim();
  const limit = Math.max(4, Math.min(100, params.limit ?? 36));
  const sortOrder = params.sortOrder === 'oldest' ? 'oldest' : 'latest';
  const dateRange = parseDateRangeBounds(params.dateFrom, params.dateTo);
  const hasDateRange = dateRange.fromMs !== undefined || dateRange.toMs !== undefined;

  if (provider !== 'auto') {
    const info = getNewsProviderCatalog().find((p) => p.id === provider);
    if (info && info.requiresKey && !info.configured) {
      throw new Error(
        `Sumber berita ${info.label} membutuhkan ${info.envVar} di Secrets server. Pilih sumber gratis tanpa key (Kompas, Detik, ANTARA, Tirto, Project Multatuli, Kumparan, Katadata, Jawa Pos, Mongabay ID, Liputan6, Tempo, CNN ID, BBC, AP News, CNA, France24, Euronews, NYTimes, Wikipedia, Bing News, dll.) atau atur ${info.envVar}.`
      );
    }
  }

  let targetProviders: Array<Exclude<NewsProviderId, 'auto'>>;
  if (provider !== 'auto') {
    targetProviders = [provider];
  } else {
    const idProviders: Array<Exclude<NewsProviderId, 'auto'>> = [
      'kompas',
      'detik',
      'antara',
      'cnn-id',
      'cnbc-id',
      'liputan6',
      'tempo',
      'tirto',
      'kumparan',
      'katadata',
      'projectmultatuli',
      'kontan',
      'bisnis',
      'hukumonline',
      'jawapos',
      'conversation-id',
      'mongabay-id',
      'beritajatim',
      'pikiranrakyat',
      'harianjogja',
      'balipost',
      'tribunnews',
      'suara',
      'merdeka',
      'mediaindonesia',
      'rri',
      'tvri',
      'beritasatu',
      'idntimes',
      'jakartapost',
      'voi',
      'alinea',
      'mojok',
      'viva',
      'sindonews',
      'okezone',
      'bbc-id',
      'republika',
      'bing-news-id',
      ...(query || hasDateRange ? (['gnews-rss-id', 'wiki-news-id'] as const) : ['wiki-news-id' as const]),
    ];
    const globalProviders: Array<Exclude<NewsProviderId, 'auto'>> = [
      'bbc-world',
      'apnews',
      'cna',
      'france24',
      'euronews',
      'nytimes',
      'un-news',
      'wiki-news-en',
      'aljazeera',
      'dw',
      'npr',
      'theconversation-en',
      'bing-news-global',
      ...(category === 'science' || category === 'tech' ? (['spaceflight'] as const) : []),
      ...(query || hasDateRange ? (['gnews-rss-global', 'gdelt'] as const) : []),
    ];
    const keyedProviders: Array<Exclude<NewsProviderId, 'auto'>> = [
      ...(getApiKeys('GUARDIAN_API_KEY').length > 0 ? (['guardian'] as const) : []),
      ...(getApiKeys('GNEWS_API_KEY').length > 0 ? (['gnews-api'] as const) : []),
      ...(getApiKeys('NEWSDATA_API_KEY').length > 0 ? (['newsdata'] as const) : []),
      ...(getApiKeys('THENEWSAPI_KEY').length > 0 ? (['thenewsapi'] as const) : []),
      ...(getApiKeys('NEWSAPI_KEY').length > 0 ? (['newsapi'] as const) : []),
    ];
    targetProviders =
      region === 'id'
        ? [...idProviders, ...(query || hasDateRange ? (['gdelt'] as const) : []), ...keyedProviders]
        : region === 'global'
          ? [...globalProviders, ...keyedProviders]
          : [...idProviders, ...globalProviders, ...keyedProviders];
  }

  const expandSingleOrQuery = provider !== 'auto' || Boolean(query) || hasDateRange;
  const fetchPromises: Array<Promise<NewsArticleItem[]>> = targetProviders.map((prov) =>
    runSingleNewsProvider(prov, query, region, category, expandSingleOrQuery, dateRange)
  );
  // Jika pengguna memilih 1 channel spesifik sekaligus memasukkan kata kunci atau rentang tanggal, cari juga arsip domain channel tersebut
  if (provider !== 'auto' && (query || hasDateRange)) {
    fetchPromises.push(searchSingleChannelArchive(provider, query, category, dateRange));
  }

  const settled = await Promise.allSettled(fetchPromises);

  const rawArticles: NewsArticleItem[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      rawArticles.push(...item.value);
    }
  }

  const tokens = extractNewsQueryTokens(query);

  // Deduplikasi berdasarkan URL + terapkan filter kata kunci & rentang tanggal pada SEMUA sumber
  const dedup = new Map<string, { art: NewsArticleItem; rel: ReturnType<typeof evaluateNewsQueryRelevance> }>();
  for (const art of rawArticles) {
    if (region !== 'all' && provider === 'auto' && art.region !== region) continue;
    if (hasDateRange && !isWithinDateRange(art.publishedAt, dateRange)) continue;

    const rel = evaluateNewsQueryRelevance(art, query, tokens);
    if (tokens.length > 0 && !rel.matched) {
      continue;
    }

    const key = art.url.split('?')[0].toLowerCase();
    const prev = dedup.get(key);
    if (!prev || (!prev.art.imageUrl && art.imageUrl) || rel.score > prev.rel.score) {
      dedup.set(key, { art, rel });
    }
  }

  let matchedEntries = Array.from(dedup.values());
  if (tokens.length >= 2) {
    const minStrongTokens = Math.min(tokens.length, Math.max(2, Math.ceil(tokens.length * 0.6)));
    const strongMatches = matchedEntries.filter((e) => e.rel.totalMatched >= minStrongTokens);
    if (strongMatches.length >= 3) {
      matchedEntries = strongMatches;
    }
  }

  const compareByDateAndImage = (a: NewsArticleItem, b: NewsArticleItem) => {
    const imgDiff = Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl));
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (sortOrder === 'oldest') {
      if (ta !== tb) {
        if (!ta) return 1;
        if (!tb) return -1;
        return ta - tb;
      }
      return imgDiff;
    }
    if (tb !== ta) return tb - ta;
    return imgDiff;
  };

  const sortedEntries = matchedEntries.sort((a, b) => {
    if (tokens.length > 0) {
      if (b.rel.tier !== a.rel.tier) return b.rel.tier - a.rel.tier;
      if (Math.abs(b.rel.score - a.rel.score) >= 35) return b.rel.score - a.rel.score;
    }
    return compareByDateAndImage(a.art, b.art);
  });

  // Saat mode Auto, seimbangkan distribusi antar channel secara round-robin di dalam tier relevansi yang sama
  let sliced: NewsArticleItem[];
  if (provider === 'auto') {
    const balanced: NewsArticleItem[] = [];
    const tierOrder = tokens.length > 0 ? [4, 3, 2, 1, 0] : [0];
    for (const tier of tierOrder) {
      if (balanced.length >= limit) break;
      const tierItems = sortedEntries.filter((e) => e.rel.tier === tier).map((e) => e.art);
      if (tierItems.length === 0) continue;
      const bySource = new Map<string, NewsArticleItem[]>();
      for (const art of tierItems) {
        const arr = bySource.get(art.source) || [];
        arr.push(art);
        bySource.set(art.source, arr);
      }
      const queues = Array.from(bySource.values());
      let round = 0;
      while (balanced.length < limit) {
        let addedInRound = false;
        for (const q of queues) {
          if (round < q.length) {
            balanced.push(q[round]);
            addedInRound = true;
            if (balanced.length >= limit) break;
          }
        }
        if (!addedInRound) break;
        round += 1;
      }
    }
    sliced = balanced;
  } else {
    sliced = sortedEntries.slice(0, limit).map((e) => e.art);
  }

  // Perkaya foto berita (og:image) untuk hingga 12 artikel pertama yang belum memiliki thumbnail
  if (params.enrichImages !== false) {
    const missing = sliced
      .filter((a) => !a.imageUrl && !a.url.includes('news.google.com/rss/articles'))
      .slice(0, 12);
    if (missing.length > 0) {
      await Promise.allSettled(
        missing.map(async (art) => {
          try {
            const imgs = await extractPhotosFromNewsArticle(art.url);
            if (imgs.length > 0) {
              art.images = imgs;
              art.imageUrl = imgs[0];
            }
          } catch {
            // Abaikan error pengambilan OG image artikel tunggal
          }
        })
      );
    }
  }

  // Pastikan foto berita aman (bebas NSFW / URL vulgar)
  for (const art of sliced) {
    const safeImgs = (art.images || [])
      .map(normalizeNewsImageResolution)
      .filter((img) => !isUnsafeOrNsfwImage(img, art.title));
    art.images = safeImgs;
    const mainNorm = art.imageUrl ? normalizeNewsImageResolution(art.imageUrl) : undefined;
    art.imageUrl =
      mainNorm && !isUnsafeOrNsfwImage(mainNorm, art.title) ? mainNorm : safeImgs[0] || null;
  }

  return sliced;
}

export async function searchNewsWithAnalytics(params: {
  query?: string;
  region?: NewsRegion;
  category?: NewsCategory;
  provider?: NewsProviderId;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  enrichImages?: boolean;
  sortOrder?: 'latest' | 'oldest';
}): Promise<{ articles: NewsArticleItem[]; radar: NewsTrendRadar }> {
  const articles = await searchNewsArticles(params);
  const { annotatedArticles, radar } = buildNewsTrendRadar(articles);
  return { articles: annotatedArticles, radar };
}

const healthReportCache = new Map<string, { expiresAt: number; report: NewsProviderHealthReport }>();

export async function checkNewsProvidersHealth(options?: {
  region?: NewsRegion;
  refresh?: boolean;
}): Promise<NewsProviderHealthReport> {
  const region: NewsRegion =
    options?.region === 'id' || options?.region === 'global' ? options.region : 'all';
  const cacheKey = region;
  const now = Date.now();
  if (!options?.refresh) {
    const cached = healthReportCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.report;
    }
  }

  const catalog = getNewsProviderCatalog().filter((p) => {
    if (p.id === 'auto') return false;
    if (region === 'id') return p.region === 'id' || p.region === 'auto';
    if (region === 'global') return p.region === 'global' || p.region === 'auto';
    return true;
  });

  const checkedAt = new Date().toISOString();
  const items: NewsProviderHealthItem[] = await Promise.all(
    catalog.map(async (entry): Promise<NewsProviderHealthItem> => {
      const provId = entry.id as Exclude<NewsProviderId, 'auto'>;
      if (entry.requiresKey && !entry.configured) {
        return {
          id: provId,
          label: entry.label,
          region: entry.region,
          status: 'unconfigured',
          latencyMs: 0,
          sampleCount: 0,
          error: `Membutuhkan ${entry.envVar}`,
          checkedAt,
        };
      }

      const started = Date.now();
      const sampleQuery = entry.region === 'global' ? 'world' : 'indonesia';
      try {
        const result = await Promise.race([
          runSingleNewsProvider(provId, sampleQuery, region, 'all', false),
          new Promise<never>((_resolve, reject) => {
            setTimeout(() => reject(new Error('Timeout (>5 dtk)')), 5000);
          }),
        ]);
        const latencyMs = Date.now() - started;
        const count = Array.isArray(result) ? result.length : 0;
        const status: NewsProviderHealthItem['status'] =
          count === 0 ? 'empty' : latencyMs > 2400 ? 'slow' : 'ok';
        return {
          id: provId,
          label: entry.label,
          region: entry.region,
          status,
          latencyMs,
          sampleCount: count,
          checkedAt,
        };
      } catch (err) {
        const latencyMs = Date.now() - started;
        return {
          id: provId,
          label: entry.label,
          region: entry.region,
          status: 'error',
          latencyMs,
          sampleCount: 0,
          error: err instanceof Error ? err.message : 'Gagal terhubung',
          checkedAt,
        };
      }
    })
  );

  const orderRank: Record<NewsProviderHealthItem['status'], number> = {
    ok: 0,
    slow: 1,
    empty: 2,
    error: 3,
    unconfigured: 4,
  };
  items.sort((a, b) => {
    const r = orderRank[a.status] - orderRank[b.status];
    if (r !== 0) return r;
    return a.latencyMs - b.latencyMs;
  });

  const report: NewsProviderHealthReport = {
    checkedAt,
    totalChecked: items.length,
    healthyCount: items.filter((i) => i.status === 'ok').length,
    slowCount: items.filter((i) => i.status === 'slow').length,
    emptyCount: items.filter((i) => i.status === 'empty').length,
    errorCount: items.filter((i) => i.status === 'error').length,
    items,
  };

  healthReportCache.set(cacheKey, {
    expiresAt: now + 60_000,
    report,
  });

  return report;
}

