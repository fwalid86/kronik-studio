import crypto from 'node:crypto';
import type {
  NewsArticleItem,
  NewsCategory,
  NewsProviderId,
  NewsRegion,
  ProviderStatus,
} from '../src/shared/comicTypes.ts';
import { getApiKeys, withKeyRotation } from './apiKeyPool.ts';
import { isSafePublicHttpUrl, sanitizePublicHttpUrl } from './urlSafety.ts';

const REQUEST_HEADERS = {
  'User-Agent': 'KronikStudio/1.0 (+https://kronik.studio)',
  Accept: 'application/json, application/xml, application/rss+xml, text/xml, */*',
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

  // <img src="..."> or data-src="..." inside CDATA / description / content:encoded
  const decoded = decodeXmlEntities(chunk);
  const imgTagRe = /<img\b[^>]*\b(?:src|data-src)=["']([^"']+)["'][^>]*>/gi;
  while ((m = imgTagRe.exec(decoded)) !== null) {
    add(m[1]);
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
  const d = new Date(cleaned);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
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
  }
): NewsArticleItem[] {
  const items: NewsArticleItem[] = [];
  const itemMatches = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];

  for (const rawBlock of itemMatches.slice(0, 35)) {
    const title = stripHtmlClean(extractXmlTag(rawBlock, 'title'));
    const rawLink = extractAtomLink(rawBlock) || decodeXmlEntities(extractXmlTag(rawBlock, 'guid')).trim();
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

function getAntaraFeeds(category: NewsCategory): string[] {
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
      return [
        'https://www.antaranews.com/rss/terkini.xml',
        'https://www.antaranews.com/rss/nasional.xml',
      ];
  }
}

function getCnnIdFeeds(category: NewsCategory): string[] {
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
      return [
        'https://www.cnnindonesia.com/nasional/rss',
        'https://www.cnnindonesia.com/internasional/rss',
      ];
  }
}

function getCnbcIdFeeds(category: NewsCategory): string[] {
  switch (category) {
    case 'business':
      return ['https://www.cnbcindonesia.com/market/rss'];
    case 'tech':
    case 'science':
      return ['https://www.cnbcindonesia.com/tech/rss'];
    default:
      return ['https://www.cnbcindonesia.com/news/rss'];
  }
}

function getTempoFeeds(category: NewsCategory): string[] {
  switch (category) {
    case 'world':
      return ['https://rss.tempo.co/dunia'];
    case 'business':
      return ['https://rss.tempo.co/bisnis'];
    case 'tech':
    case 'science':
      return ['https://rss.tempo.co/tekno'];
    default:
      return ['https://rss.tempo.co/nasional'];
  }
}

function getRepublikaFeeds(category: NewsCategory): string[] {
  switch (category) {
    case 'national':
      return ['https://www.republika.co.id/rss/nasional'];
    case 'world':
      return ['https://www.republika.co.id/rss/internasional'];
    case 'business':
      return ['https://www.republika.co.id/rss/ekonomi'];
    default:
      return ['https://www.republika.co.id/rss'];
  }
}

function getBbcWorldFeeds(category: NewsCategory): string[] {
  switch (category) {
    case 'business':
      return ['https://feeds.bbci.co.uk/news/business/rss.xml'];
    case 'tech':
      return ['https://feeds.bbci.co.uk/news/technology/rss.xml'];
    case 'science':
      return ['https://feeds.bbci.co.uk/news/science_and_environment/rss.xml'];
    default:
      return ['https://feeds.bbci.co.uk/news/world/rss.xml'];
  }
}

async function searchGoogleNewsRss(
  region: 'id' | 'global',
  query: string,
  category: NewsCategory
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

  const effectiveQ = [query.trim(), catKeyword].filter(Boolean).join(' ').trim();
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
  category: NewsCategory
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
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(
    gdeltQuery
  )}&mode=ArtList&format=json&maxrecords=28&sort=DateDesc`;

  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(7500),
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
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  const apiKey = getApiKeys('GUARDIAN_API_KEY')[0] || 'test';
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
    (section ? `&section=${encodeURIComponent(section)}` : '');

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
  category: NewsCategory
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
    const url = q
      ? `https://newsapi.org/v2/everything?q=${encodeURIComponent(q)}&sortBy=publishedAt&pageSize=15&apiKey=${encodeURIComponent(apiKey)}`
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

async function runSingleNewsProvider(
  provider: Exclude<NewsProviderId, 'auto'>,
  query: string,
  region: NewsRegion,
  category: NewsCategory
): Promise<NewsArticleItem[]> {
  switch (provider) {
    case 'antara':
      return fetchRssSource(getAntaraFeeds(category), {
        source: 'antara',
        sourceLabel: 'ANTARA News',
        region: 'id',
        language: 'id',
        category,
      });
    case 'cnn-id':
      return fetchRssSource(getCnnIdFeeds(category), {
        source: 'cnn-id',
        sourceLabel: 'CNN Indonesia',
        region: 'id',
        language: 'id',
        category,
      });
    case 'cnbc-id':
      return fetchRssSource(getCnbcIdFeeds(category), {
        source: 'cnbc-id',
        sourceLabel: 'CNBC Indonesia',
        region: 'id',
        language: 'id',
        category,
      });
    case 'republika':
      return fetchRssSource(getRepublikaFeeds(category), {
        source: 'republika',
        sourceLabel: 'Republika',
        region: 'id',
        language: 'id',
        category,
      });
    case 'tempo':
      return fetchRssSource(getTempoFeeds(category), {
        source: 'tempo',
        sourceLabel: 'Tempo.co',
        region: 'id',
        language: 'id',
        category,
      });
    case 'bbc-id':
      return fetchRssSource(['https://feeds.bbci.co.uk/indonesia/rss.xml'], {
        source: 'bbc-id',
        sourceLabel: 'BBC Indonesia',
        region: 'id',
        language: 'id',
        category,
      });
    case 'gnews-rss-id':
      return searchGoogleNewsRss('id', query, category);
    case 'gdelt':
      return searchGdeltNews(query, region, category);
    case 'bbc-world':
      return fetchRssSource(getBbcWorldFeeds(category), {
        source: 'bbc-world',
        sourceLabel: 'BBC News',
        region: 'global',
        language: 'en',
        category,
      });
    case 'aljazeera':
      return fetchRssSource(['https://www.aljazeera.com/xml/rss/all.xml'], {
        source: 'aljazeera',
        sourceLabel: 'Al Jazeera',
        region: 'global',
        language: 'en',
        category,
      });
    case 'guardian':
      return searchGuardianNews(query, category);
    case 'dw':
      return fetchRssSource(['https://rss.dw.com/xml/rss-en-all'], {
        source: 'dw',
        sourceLabel: 'DW News',
        region: 'global',
        language: 'en',
        category,
      });
    case 'npr':
      return fetchRssSource(['https://feeds.npr.org/1001/rss.xml'], {
        source: 'npr',
        sourceLabel: 'NPR News',
        region: 'global',
        language: 'en',
        category,
      });
    case 'spaceflight':
      return searchSpaceflightNews(query);
    case 'gnews-rss-global':
      return searchGoogleNewsRss('global', query, category);
    case 'gnews-api':
      return searchGNewsApi(query, region, category);
    case 'newsdata':
      return searchNewsDataApi(query, region, category);
    case 'thenewsapi':
      return searchTheNewsApi(query, region, category);
    case 'newsapi':
      return searchNewsApiOrg(query, region, category);
  }
}

export async function extractPhotosFromNewsArticle(articleUrl: string): Promise<string[]> {
  const safeUrl = sanitizePublicHttpUrl(articleUrl);
  if (!safeUrl) {
    throw new Error('URL artikel berita tidak valid atau tidak diizinkan.');
  }

  const res = await fetch(safeUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; KronikStudio/1.0; +https://kronik.studio)',
      Accept: 'text/html,application/xhtml+xml,*/*',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];

  // Periksa ulang URL setelah redirect untuk mencegah redirect ke host privat/lokal
  const finalUrl = res.url ? sanitizePublicHttpUrl(res.url) : safeUrl;
  if (!finalUrl) return [];

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    return [];
  }

  // Batasi ukuran HTML yang dibaca (maks 350 KB)
  const html = (await res.text()).slice(0, 350_000);
  const found = new Set<string>();
  const add = (candidate: string | undefined) => {
    if (!candidate) return;
    const safe = resolveMaybeRelativeHttpUrl(candidate, finalUrl);
    if (safe) found.add(safe);
  };

  let m: RegExpExecArray | null;
  const metaRe1 =
    /<meta\b[^>]*\b(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image|twitter:image:src|thumbnail)["'][^>]*\bcontent=["']([^"']+)["'][^>]*>/gi;
  while ((m = metaRe1.exec(html)) !== null) add(m[1]);

  const metaRe2 =
    /<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\b(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image|twitter:image:src|thumbnail)["'][^>]*>/gi;
  while ((m = metaRe2.exec(html)) !== null) add(m[1]);

  const figureImgRe = /<img\b[^>]*\b(?:src|data-src)=["']([^"']+)["'][^>]*>/gi;
  while ((m = figureImgRe.exec(html)) !== null) {
    add(m[1]);
    if (found.size >= 14) break;
  }

  return Array.from(found).slice(0, 14);
}

function matchesQueryTokens(item: NewsArticleItem, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const hay = `${item.title} ${item.summary} ${item.sourceLabel}`.toLowerCase();
  return tokens.some((tok) => hay.includes(tok));
}

export function getNewsProviderCatalog(): NonNullable<ProviderStatus['news']> {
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
      id: 'tempo',
      label: 'Tempo.co (Nasional, Bisnis, Dunia)',
      region: 'id',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      quotaLabel: 'Gratis · Tanpa Key',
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
      id: 'guardian',
      label: 'The Guardian Open Platform (Pencarian & Foto)',
      region: 'global',
      category: 'gratis',
      free: true,
      configured: true,
      requiresKey: false,
      envVar: 'GUARDIAN_API_KEY',
      quotaLabel: 'Gratis · Akses Publik + Pencarian',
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
  limit?: number;
  enrichImages?: boolean;
}): Promise<NewsArticleItem[]> {
  const provider: NewsProviderId = params.provider || 'auto';
  const region: NewsRegion = params.region || 'all';
  const category: NewsCategory = params.category || 'all';
  const query = String(params.query || '').trim();
  const limit = Math.max(4, Math.min(48, params.limit ?? 24));

  if (provider !== 'auto') {
    const info = getNewsProviderCatalog().find((p) => p.id === provider);
    if (info && info.requiresKey && !info.configured) {
      throw new Error(
        `Sumber berita ${info.label} membutuhkan ${info.envVar} di Secrets server. Pilih sumber gratis tanpa key (ANTARA, CNN ID, BBC, GDELT, The Guardian, dll.) atau atur ${info.envVar}.`
      );
    }
  }

  let targetProviders: Array<Exclude<NewsProviderId, 'auto'>>;
  if (provider !== 'auto') {
    targetProviders = [provider];
  } else {
    const idProviders: Array<Exclude<NewsProviderId, 'auto'>> = [
      'antara',
      'cnn-id',
      'cnbc-id',
      'bbc-id',
      'tempo',
      'republika',
      ...(query ? (['gnews-rss-id'] as const) : []),
    ];
    const globalProviders: Array<Exclude<NewsProviderId, 'auto'>> = [
      'bbc-world',
      'guardian',
      'aljazeera',
      'gdelt',
      'dw',
      'npr',
      ...(category === 'science' || category === 'tech' ? (['spaceflight'] as const) : []),
      ...(query ? (['gnews-rss-global'] as const) : []),
    ];
    const keyedProviders: Array<Exclude<NewsProviderId, 'auto'>> = [
      ...(getApiKeys('GNEWS_API_KEY').length > 0 ? (['gnews-api'] as const) : []),
      ...(getApiKeys('NEWSDATA_API_KEY').length > 0 ? (['newsdata'] as const) : []),
      ...(getApiKeys('THENEWSAPI_KEY').length > 0 ? (['thenewsapi'] as const) : []),
      ...(getApiKeys('NEWSAPI_KEY').length > 0 ? (['newsapi'] as const) : []),
    ];
    targetProviders =
      region === 'id'
        ? [...idProviders, ...(query ? (['gdelt'] as const) : []), ...keyedProviders]
        : region === 'global'
          ? [...globalProviders, ...keyedProviders]
          : [...idProviders, ...globalProviders, ...keyedProviders];
  }

  const settled = await Promise.allSettled(
    targetProviders.map((prov) => runSingleNewsProvider(prov, query, region, category))
  );

  const rawArticles: NewsArticleItem[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      rawArticles.push(...item.value);
    }
  }

  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9\u00C0-\u024F-]/g, ''))
    .filter((t) => t.length >= 2);

  // Deduplikasi berdasarkan URL / judul mirip
  const dedup = new Map<string, NewsArticleItem>();
  for (const art of rawArticles) {
    if (region !== 'all' && provider === 'auto' && art.region !== region) continue;
    // Filter query pada RSS feed statis; API pencarian sudah relevan
    const isFeedOnly =
      art.source !== 'gdelt' &&
      art.source !== 'guardian' &&
      art.source !== 'spaceflight' &&
      art.source !== 'gnews-rss-id' &&
      art.source !== 'gnews-rss-global' &&
      art.source !== 'gnews-api' &&
      art.source !== 'newsdata' &&
      art.source !== 'thenewsapi' &&
      art.source !== 'newsapi';
    if (tokens.length > 0 && isFeedOnly && !matchesQueryTokens(art, tokens)) {
      continue;
    }

    const key = art.url.split('?')[0].toLowerCase();
    const prev = dedup.get(key);
    if (!prev || (!prev.imageUrl && art.imageUrl)) {
      dedup.set(key, art);
    }
  }

  const sorted = Array.from(dedup.values()).sort((a, b) => {
    const imgDiff = Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl));
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (tb !== ta) return tb - ta;
    return imgDiff;
  });

  const sliced = sorted.slice(0, limit);

  // Perkaya foto berita (og:image) untuk hingga 6 artikel pertama yang belum memiliki thumbnail
  if (params.enrichImages !== false) {
    const missing = sliced
      .filter((a) => !a.imageUrl && !a.url.includes('news.google.com/rss/articles'))
      .slice(0, 6);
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

  return sliced;
}
