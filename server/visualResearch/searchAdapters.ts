import type {
  ImageAssetRecord,
  ResearchEventRecord,
  ResearchProviderReport,
  VisualResearchProviderId,
} from '../../src/shared/visualResearchTypes.ts';
import { getApiKeys, withKeyRotation } from '../apiKeyPool.ts';
import { extractPhotosFromNewsArticle, searchNewsArticles } from '../newsProviders.ts';
import { isSafePublicHttpUrl } from '../urlSafety.ts';
import {
  readResearchQueryCache,
  writeResearchQueryCache,
} from '../visualResearchStore.ts';
import {
  normalizeExternalCandidateToAsset,
  stripHtmlToCleanText,
  type RawExternalImageCandidate,
} from './metadataExtractor.ts';

const REQUEST_HEADERS = {
  'User-Agent': 'KronikStudioEvidenceEngine/1.0 (https://kronik.studio)',
  Accept: 'application/json',
};

const domainNextAllowedAt = new Map<string, number>();

async function throttleDomain(domain: string, minIntervalMs = 250): Promise<void> {
  const now = Date.now();
  const nextAt = domainNextAllowedAt.get(domain) ?? 0;
  if (nextAt > now) {
    await new Promise((resolve) => setTimeout(resolve, nextAt - now));
  }
  domainNextAllowedAt.set(domain, Date.now() + minIntervalMs);
}

export interface VisualSearchAdapter {
  id: VisualResearchProviderId;
  label: string;
  category: 'archive' | 'news' | 'web' | 'agency';
  requiresKey: boolean;
  envVar?: string;
  isConfigured: () => boolean;
  search: (
    query: string,
    signal?: AbortSignal
  ) => Promise<RawExternalImageCandidate[]>;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Pencarian dibatalkan.');
  }
}

function mergeSignal(signal?: AbortSignal, timeoutMs = 10_000): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  return signal;
}

function isNonPhotographicIconUrl(url: string): boolean {
  const lower = url.toLowerCase();
  if (/\.(svg|djvu|pdf|ogv|webm|mp4)(\?|$)/i.test(lower)) return true;
  if (
    /(commons-logo|wiki-logo|ambox|padlock|nuvola|flag_of_|coat_of_arms|sprite|favicon)/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

const ADAPTER_QUERY_STOPWORDS = new Set([
  'the', 'and', 'for', 'from', 'with', 'into', 'over', 'near', 'about',
  'archival', 'archive', 'photograph', 'photo', 'historical', 'history',
  'document', 'collection', 'dan', 'yang', 'dari', 'pada', 'atau', 'untuk',
  'dengan', 'dalam', 'tentang', 'arsip', 'foto', 'sejarah', 'dokumen',
]);

const ADAPTER_GENERIC_TERMS = new Set([
  'gunung', 'mount', 'mountain', 'kota', 'city', 'pulau', 'island',
  'perang', 'war', 'perjanjian', 'treaty', 'agreement', 'map', 'peta',
  'indonesia', 'dunia', 'world', 'berita', 'news',
]);

function escapeAdapterRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function candidateMatchesSearchQuery(
  asset: Pick<ImageAssetRecord, 'title' | 'caption' | 'description' | 'rawMetadataSummary' | 'imageUrl'>,
  query: string
): boolean {
  const tokens = Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !ADAPTER_QUERY_STOPWORDS.has(t))
    )
  );
  if (tokens.length === 0) return true;
  const hay = `${asset.title || ''} ${asset.caption || ''} ${asset.description || ''} ${asset.rawMetadataSummary || ''} ${asset.imageUrl || ''}`.toLowerCase();
  const specificTokens = tokens.filter((t) => !ADAPTER_GENERIC_TERMS.has(t));
  let totalMatches = 0;
  let specificMatches = 0;
  for (const tok of tokens) {
    const matched =
      tok.length <= 3
        ? new RegExp(`(^|[^\\p{L}\\p{N}])${escapeAdapterRegex(tok)}([^\\p{L}\\p{N}]|$)`, 'iu').test(hay)
        : new RegExp(`(^|[^\\p{L}\\p{N}])${escapeAdapterRegex(tok)}`, 'iu').test(hay);
    if (matched) {
      totalMatches += 1;
      if (!ADAPTER_GENERIC_TERMS.has(tok)) specificMatches += 1;
    }
  }
  if (specificTokens.length >= 1 && specificMatches === 0) return false;
  return totalMatches >= 1;
}

export function parseWikimediaCommonsPages(
  pagesObj: Record<string, any> | undefined | null
): RawExternalImageCandidate[] {
  const pages = Object.values(pagesObj || {}) as any[];
  const out: RawExternalImageCandidate[] = [];

  for (const p of pages) {
    const info = p?.imageinfo?.[0];
    if (!info) continue;
    const mime = String(info?.mime || '').toLowerCase();
    const rawUrl = String(info?.thumburl || info?.url || '').trim();
    if (!rawUrl || isNonPhotographicIconUrl(rawUrl)) continue;
    if (
      mime &&
      !mime.startsWith('image/') &&
      !/\.(jpe?g|png|webp|tiff?)(\?|$)/i.test(rawUrl)
    ) {
      continue;
    }

    const ext = (info?.extmetadata || {}) as Record<string, { value?: string }>;
    const rawTitle = String(p?.title || '');
    const pageTitle = rawTitle.replace(/^File:/i, '').replace(/\.[^.]+$/, '');
    const objectName = stripHtmlToCleanText(ext?.ObjectName?.value, 220);
    const description = stripHtmlToCleanText(ext?.ImageDescription?.value, 700);
    const artist = stripHtmlToCleanText(ext?.Artist?.value, 180);
    const credit = stripHtmlToCleanText(ext?.Credit?.value, 220);
    const dateTaken = stripHtmlToCleanText(
      ext?.DateTimeOriginal?.value || ext?.DateTime?.value,
      80
    );
    const licenseShort = stripHtmlToCleanText(
      ext?.LicenseShortName?.value || ext?.UsageTerms?.value,
      140
    );
    const licenseUrl = ext?.LicenseUrl?.value
      ? String(ext.LicenseUrl.value).trim()
      : null;
    const restrictions = stripHtmlToCleanText(ext?.Restrictions?.value, 200);
    const copyrighted = stripHtmlToCleanText(ext?.Copyrighted?.value, 80);
    const categories = stripHtmlToCleanText(ext?.Categories?.value, 300);

    const filePageUrl =
      typeof info?.descriptionurl === 'string' && isSafePublicHttpUrl(info.descriptionurl)
        ? info.descriptionurl
        : rawTitle
          ? `https://commons.wikimedia.org/wiki/${encodeURIComponent(
              rawTitle.replace(/\s+/g, '_')
            )}`
          : null;

    out.push({
      providerId: 'wikimedia-commons',
      imageUrl: rawUrl,
      thumbnailUrl: String(info?.thumburl || rawUrl),
      sourcePageUrl: filePageUrl,
      sourceName: 'Wikimedia Commons',
      title: objectName || pageTitle || null,
      caption: description ? description.slice(0, 260) : null,
      description,
      dateTaken,
      datePublished: null,
      authorOrPhotographer: artist,
      creditLine: credit,
      licenseType: licenseShort,
      licenseUrl,
      usageRestrictions: restrictions,
      copyrightStatus: copyrighted,
      width: Number(info?.thumbwidth || info?.width || 0) || null,
      height: Number(info?.thumbheight || info?.height || 0) || null,
      mimeType: mime || null,
      rawMetadataSummary: [objectName, description, categories].filter(Boolean).join(' · ') || null,
    });
  }
  return out;
}

export function parseLibraryOfCongressResults(
  items: any[] | undefined | null
): RawExternalImageCandidate[] {
  if (!Array.isArray(items)) return [];
  const out: RawExternalImageCandidate[] = [];

  for (const item of items) {
    const imgArr: string[] = Array.isArray(item?.image_url)
      ? item.image_url.map((u: unknown) => String(u || '').trim()).filter(Boolean)
      : [];
    const rasterImgs = imgArr.filter(
      (u) => isSafePublicHttpUrl(u) && !isNonPhotographicIconUrl(u)
    );
    if (rasterImgs.length === 0) continue;

    // LOC usually orders smallest -> largest; prefer a large jpg if present
    const fullUrl = rasterImgs[rasterImgs.length - 1];
    const thumbUrl = rasterImgs[0] || fullUrl;

    const sourcePage = String(item?.url || item?.id || '').trim();
    const title = typeof item?.title === 'string' ? item.title : null;
    const descArr = Array.isArray(item?.description)
      ? item.description
      : item?.description
        ? [item.description]
        : [];
    const description = descArr.map((d: unknown) => String(d || '').trim()).filter(Boolean).join(' ') || null;
    const contributors = Array.isArray(item?.contributor)
      ? item.contributor.map((c: unknown) => String(c || '').trim()).filter(Boolean).join(', ')
      : null;
    const subjects = Array.isArray(item?.subject)
      ? item.subject.map((s: unknown) => String(s || '').trim()).filter(Boolean).slice(0, 8).join(', ')
      : null;
    const rights = Array.isArray(item?.rights)
      ? item.rights.map((r: unknown) => String(r || '').trim()).filter(Boolean).join('; ')
      : typeof item?.rights_information === 'string'
        ? item.rights_information
        : null;

    out.push({
      providerId: 'loc',
      imageUrl: fullUrl,
      thumbnailUrl: thumbUrl,
      sourcePageUrl: isSafePublicHttpUrl(sourcePage) ? sourcePage : null,
      sourceName: 'Library of Congress',
      title,
      caption: description ? description.slice(0, 260) : null,
      description,
      dateTaken: typeof item?.date === 'string' ? item.date : null,
      datePublished: null,
      authorOrPhotographer: contributors,
      creditLine: 'Library of Congress Prints and Photographs Division',
      licenseType: rights,
      licenseUrl: null,
      usageRestrictions: rights,
      copyrightStatus: rights,
      width: null,
      height: null,
      mimeType: null,
      rawMetadataSummary: [title, description, subjects].filter(Boolean).join(' · ') || null,
    });
  }
  return out;
}

const wikimediaCommonsAdapter: VisualSearchAdapter = {
  id: 'wikimedia-commons',
  label: 'Wikimedia Commons (Arsip & Extmetadata)',
  category: 'archive',
  requiresKey: false,
  isConfigured: () => true,
  async search(query, signal) {
    await throttleDomain('commons.wikimedia.org', 200);
    throwIfAborted(signal);
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      query
    )}&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=1280&format=json&origin=*`;
    const res = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: mergeSignal(signal, 9000),
    });
    if (!res.ok) throw new Error(`Wikimedia Commons HTTP ${res.status}`);
    const json = (await res.json()) as { query?: { pages?: Record<string, any> } };
    return parseWikimediaCommonsPages(json?.query?.pages);
  },
};

const libraryOfCongressAdapter: VisualSearchAdapter = {
  id: 'loc',
  label: 'Library of Congress (Arsip Foto Sejarah)',
  category: 'archive',
  requiresKey: false,
  isConfigured: () => true,
  async search(query, signal) {
    await throttleDomain('www.loc.gov', 300);
    throwIfAborted(signal);
    const url = `https://www.loc.gov/photos/?q=${encodeURIComponent(
      query
    )}&fo=json&c=12`;
    const res = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: mergeSignal(signal, 11000),
    });
    if (!res.ok) throw new Error(`Library of Congress HTTP ${res.status}`);
    const json = (await res.json()) as { results?: any[] };
    const parsed = parseLibraryOfCongressResults(json?.results);
    if (parsed.length > 0) return parsed;

    // Fallback to general search with image online-format filter
    throwIfAborted(signal);
    const url2 = `https://www.loc.gov/search/?q=${encodeURIComponent(
      query
    )}&fa=online-format:image&fo=json&c=10`;
    const res2 = await fetch(url2, {
      headers: REQUEST_HEADERS,
      signal: mergeSignal(signal, 11000),
    });
    if (!res2.ok) return [];
    const json2 = (await res2.json()) as { results?: any[] };
    return parseLibraryOfCongressResults(json2?.results);
  },
};

const europeanaAdapter: VisualSearchAdapter = {
  id: 'europeana',
  label: 'Europeana (Arsip Sejarah & Budaya)',
  category: 'archive',
  requiresKey: true,
  envVar: 'EUROPEANA_API_KEY',
  isConfigured: () => getApiKeys('EUROPEANA_API_KEY').length > 0,
  async search(query, signal) {
    if (!this.isConfigured()) return [];
    await throttleDomain('api.europeana.eu', 250);
    throwIfAborted(signal);
    return withKeyRotation('EUROPEANA_API_KEY', async (apiKey) => {
      const url = `https://api.europeana.eu/record/v2/search.json?wskey=${encodeURIComponent(
        apiKey
      )}&query=${encodeURIComponent(query)}&media=true&qf=TYPE:IMAGE&profile=rich&rows=12`;
      const res = await fetch(url, {
        headers: REQUEST_HEADERS,
        signal: mergeSignal(signal, 9000),
      });
      if (!res.ok) {
        const err = new Error(`Europeana HTTP ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      const json = (await res.json()) as { items?: any[] };
      const out: RawExternalImageCandidate[] = [];
      for (const item of json?.items || []) {
        const imgUrl = String(item?.edmIsShownBy?.[0] || item?.edmPreview?.[0] || '').trim();
        if (!imgUrl || isNonPhotographicIconUrl(imgUrl)) continue;
        const pageUrl = String(item?.guid || item?.edmIsShownAt?.[0] || '').trim();
        const yearVal = item?.year?.[0] || item?.dcDate?.[0] || item?.edmTimespanLabel?.[0]?.def || null;
        out.push({
          providerId: 'europeana',
          imageUrl: imgUrl,
          thumbnailUrl: String(item?.edmPreview?.[0] || imgUrl),
          sourcePageUrl: isSafePublicHttpUrl(pageUrl) ? pageUrl : null,
          sourceName: item?.dataProvider?.[0] ? `Europeana · ${item.dataProvider[0]}` : 'Europeana',
          title: item?.title?.[0] || null,
          caption: item?.dcDescription?.[0] ? String(item.dcDescription[0]).slice(0, 260) : null,
          description: item?.dcDescription?.[0] ? String(item.dcDescription[0]) : null,
          dateTaken: yearVal ? String(yearVal) : null,
          datePublished: null,
          authorOrPhotographer: item?.dcCreator?.[0] ? String(item.dcCreator[0]) : null,
          creditLine: item?.dataProvider?.[0] ? String(item.dataProvider[0]) : null,
          licenseType: item?.rights?.[0] ? String(item.rights[0]) : null,
          licenseUrl: item?.rights?.[0] && isSafePublicHttpUrl(String(item.rights[0])) ? String(item.rights[0]) : null,
          usageRestrictions: null,
          copyrightStatus: item?.rights?.[0] ? String(item.rights[0]) : null,
          width: null,
          height: null,
          mimeType: null,
          rawMetadataSummary: [item?.title?.[0], item?.dcDescription?.[0], item?.country?.[0]].filter(Boolean).join(' · ') || null,
        });
      }
      return out;
    });
  },
};

const openverseAdapter: VisualSearchAdapter = {
  id: 'openverse',
  label: 'Openverse (Foto CC & Domain Publik)',
  category: 'archive',
  requiresKey: false,
  isConfigured: () => true,
  async search(query, signal) {
    await throttleDomain('api.openverse.org', 250);
    throwIfAborted(signal);
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(
      query
    )}&mature=false&filter_dead=true&page_size=12&format=json`;
    const res = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: mergeSignal(signal, 9000),
    });
    if (!res.ok) throw new Error(`Openverse HTTP ${res.status}`);
    const json = (await res.json()) as { results?: any[] };
    const out: RawExternalImageCandidate[] = [];
    for (const item of json?.results || []) {
      if (item?.mature) continue;
      const imgUrl = String(item?.url || '').trim();
      if (!imgUrl || isNonPhotographicIconUrl(imgUrl)) continue;
      const tags = Array.isArray(item?.tags)
        ? item.tags.map((t: any) => String(t?.name || t || '')).filter(Boolean).join(', ')
        : '';
      out.push({
        providerId: 'openverse',
        imageUrl: imgUrl,
        thumbnailUrl: String(item?.thumbnail || imgUrl),
        sourcePageUrl: isSafePublicHttpUrl(String(item?.foreign_landing_url || ''))
          ? String(item.foreign_landing_url)
          : null,
        sourceName: item?.source ? `Openverse · ${item.source}` : 'Openverse',
        title: item?.title || null,
        caption: tags || null,
        description: tags || null,
        dateTaken: null,
        datePublished: null,
        authorOrPhotographer: item?.creator || null,
        creditLine: item?.attribution || null,
        licenseType: item?.license ? String(item.license).toUpperCase() : null,
        licenseUrl: isSafePublicHttpUrl(String(item?.license_url || ''))
          ? String(item.license_url)
          : null,
        usageRestrictions: null,
        copyrightStatus: item?.license_version || null,
        width: Number(item?.width || 0) || null,
        height: Number(item?.height || 0) || null,
        mimeType: null,
        rawMetadataSummary: [item?.title, tags, item?.source].filter(Boolean).join(' · ') || null,
      });
    }
    return out;
  },
};

const internetArchiveAdapter: VisualSearchAdapter = {
  id: 'archive',
  label: 'Internet Archive (Arsip Foto & Dokumen)',
  category: 'archive',
  requiresKey: false,
  isConfigured: () => true,
  async search(query, signal) {
    await throttleDomain('archive.org', 300);
    throwIfAborted(signal);
    const expr = `mediatype:image AND (${query})`;
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      expr
    )}&fl[]=identifier,title,creator,date,description,licenseurl,subject&rows=12&output=json`;
    const res = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: mergeSignal(signal, 9500),
    });
    if (!res.ok) throw new Error(`Internet Archive HTTP ${res.status}`);
    const json = (await res.json()) as { response?: { docs?: any[] } };
    const out: RawExternalImageCandidate[] = [];
    for (const doc of json?.response?.docs || []) {
      const id = String(doc?.identifier || '').trim();
      if (!id) continue;
      const title = Array.isArray(doc?.title) ? doc.title[0] : doc?.title;
      const desc = Array.isArray(doc?.description) ? doc.description[0] : doc?.description;
      const creator = Array.isArray(doc?.creator) ? doc.creator[0] : doc?.creator;
      const dateVal = Array.isArray(doc?.date) ? doc.date[0] : doc?.date;
      const subjects = Array.isArray(doc?.subject) ? doc.subject.join(', ') : doc?.subject;
      out.push({
        providerId: 'archive',
        imageUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        sourcePageUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
        sourceName: 'Internet Archive',
        title: title ? String(title) : id,
        caption: desc ? String(desc).slice(0, 260) : null,
        description: desc ? String(desc) : null,
        dateTaken: dateVal ? String(dateVal) : null,
        datePublished: null,
        authorOrPhotographer: creator ? String(creator) : null,
        creditLine: 'Internet Archive',
        licenseType: null,
        licenseUrl: isSafePublicHttpUrl(String(doc?.licenseurl || ''))
          ? String(doc.licenseurl)
          : null,
        usageRestrictions: null,
        copyrightStatus: null,
        width: null,
        height: null,
        mimeType: null,
        rawMetadataSummary: [title, desc, subjects].filter(Boolean).join(' · ') || null,
      });
    }
    return out;
  },
};

const nasaAdapter: VisualSearchAdapter = {
  id: 'nasa-images',
  label: 'NASA Image Library',
  category: 'archive',
  requiresKey: false,
  isConfigured: () => true,
  async search(query, signal) {
    await throttleDomain('images-api.nasa.gov', 250);
    throwIfAborted(signal);
    const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(
      query
    )}&media_type=image&page_size=10`;
    const res = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: mergeSignal(signal, 9000),
    });
    if (!res.ok) throw new Error(`NASA Images HTTP ${res.status}`);
    const json = (await res.json()) as { collection?: { items?: any[] } };
    const out: RawExternalImageCandidate[] = [];
    for (const item of json?.collection?.items || []) {
      const data = item?.data?.[0] || {};
      const links: any[] = Array.isArray(item?.links) ? item.links : [];
      const link =
        links.find((l) => l?.rel === 'alternate' && /\.(jpe?g|png|webp)/i.test(String(l?.href || ''))) ||
        links.find((l) => l?.rel === 'preview') ||
        links[0];
      const rawUrl = String(link?.href || '').trim();
      if (!rawUrl || isNonPhotographicIconUrl(rawUrl)) continue;
      const fullUrl = rawUrl.replace(/~thumb\.(jpe?g|png)$/i, '~medium.$1');
      const nasaId = data?.nasa_id ? String(data.nasa_id) : '';
      out.push({
        providerId: 'nasa-images',
        imageUrl: fullUrl,
        thumbnailUrl: String(links.find((l) => l?.rel === 'preview')?.href || fullUrl),
        sourcePageUrl: nasaId
          ? `https://images.nasa.gov/details/${encodeURIComponent(nasaId)}`
          : null,
        sourceName: data?.center ? `NASA (${data.center})` : 'NASA Image Library',
        title: data?.title || null,
        caption: data?.description ? String(data.description).slice(0, 260) : null,
        description: data?.description ? String(data.description) : null,
        dateTaken: data?.date_created ? String(data.date_created).slice(0, 10) : null,
        datePublished: data?.date_created ? String(data.date_created).slice(0, 10) : null,
        authorOrPhotographer: data?.photographer || data?.secondary_creator || 'NASA',
        creditLine: data?.center ? `NASA ${data.center}` : 'NASA',
        licenseType: 'Public Domain (NASA)',
        licenseUrl: 'https://www.nasa.gov/multimedia/guidelines/index.html',
        usageRestrictions: null,
        copyrightStatus: 'Public Domain',
        width: Number(link?.width || 0) || null,
        height: Number(link?.height || 0) || null,
        mimeType: null,
        rawMetadataSummary: [data?.title, data?.description, data?.location].filter(Boolean).join(' · ') || null,
      });
    }
    return out;
  },
};

const newsGdeltAdapter: VisualSearchAdapter = {
  id: 'news-gdelt',
  label: 'GDELT & Foto Liputan Berita',
  category: 'news',
  requiresKey: false,
  isConfigured: () => true,
  async search(query, signal) {
    throwIfAborted(signal);
    const articles = await searchNewsArticles({
      query,
      region: 'all',
      category: 'all',
      provider: 'auto',
      limit: 12,
      enrichImages: true,
    });
    throwIfAborted(signal);
    const out: RawExternalImageCandidate[] = [];
    const seenImgs = new Set<string>();

    for (const art of articles) {
      const imgs = [art.imageUrl, ...(art.images || [])].filter((u): u is string => Boolean(u));
      for (const imgUrl of imgs) {
        if (seenImgs.has(imgUrl) || isNonPhotographicIconUrl(imgUrl)) continue;
        seenImgs.add(imgUrl);
        out.push({
          providerId: 'news-gdelt',
          imageUrl: imgUrl,
          thumbnailUrl: imgUrl,
          sourcePageUrl: art.url || null,
          sourceName: art.sourceLabel || 'Berita',
          title: art.title || null,
          caption: art.summary || null,
          description: art.summary || null,
          dateTaken: null,
          datePublished: art.publishedAt || null,
          authorOrPhotographer: art.author || null,
          creditLine: art.sourceLabel || null,
          licenseType: 'Editorial News Source (Check Reuse Rights)',
          licenseUrl: null,
          usageRestrictions: 'Hak cipta media berita; verifikasi izin penggunaan ulang.',
          copyrightStatus: 'Copyrighted / Editorial',
          width: null,
          height: null,
          mimeType: null,
          rawMetadataSummary: [art.title, art.summary, art.sourceLabel, art.publishedAt].filter(Boolean).join(' · ') || null,
        });
      }
    }

    if (out.length < 3 && articles.length > 0) {
      const top = articles.slice(0, 2);
      const extracted = await Promise.allSettled(
        top.map(async (art) => ({
          art,
          photos: await extractPhotosFromNewsArticle(art.url),
        }))
      );
      for (const res of extracted) {
        if (res.status !== 'fulfilled') continue;
        const { art, photos } = res.value;
        for (const imgUrl of photos.slice(0, 4)) {
          if (seenImgs.has(imgUrl) || isNonPhotographicIconUrl(imgUrl)) continue;
          seenImgs.add(imgUrl);
          out.push({
            providerId: 'news-gdelt',
            imageUrl: imgUrl,
            thumbnailUrl: imgUrl,
            sourcePageUrl: art.url || null,
            sourceName: art.sourceLabel || 'Berita',
            title: art.title || null,
            caption: art.summary || null,
            description: art.summary || null,
            dateTaken: null,
            datePublished: art.publishedAt || null,
            authorOrPhotographer: art.author || null,
            creditLine: art.sourceLabel || null,
            licenseType: 'Editorial News Source (Check Reuse Rights)',
            licenseUrl: null,
            usageRestrictions: 'Hak cipta media berita; verifikasi izin penggunaan ulang.',
            copyrightStatus: 'Copyrighted / Editorial',
            width: null,
            height: null,
            mimeType: null,
            rawMetadataSummary: [art.title, art.summary, art.sourceLabel].filter(Boolean).join(' · ') || null,
          });
        }
      }
    }

    return out;
  },
};

const braveImagesAdapter: VisualSearchAdapter = {
  id: 'brave-images',
  label: 'Brave Image Search',
  category: 'web',
  requiresKey: true,
  envVar: 'BRAVE_SEARCH_API_KEY',
  isConfigured: () => getApiKeys('BRAVE_SEARCH_API_KEY').length > 0,
  async search(query, signal) {
    if (!this.isConfigured()) return [];
    await throttleDomain('api.search.brave.com', 300);
    throwIfAborted(signal);
    return withKeyRotation('BRAVE_SEARCH_API_KEY', async (apiKey) => {
      const url = `https://api.search.brave.com/res/v1/images/search?q=${encodeURIComponent(
        query
      )}&safesearch=strict&count=12`;
      const res = await fetch(url, {
        headers: {
          ...REQUEST_HEADERS,
          'X-Subscription-Token': apiKey,
        },
        signal: mergeSignal(signal, 9000),
      });
      if (!res.ok) {
        const err = new Error(`Brave Search HTTP ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      const json = (await res.json()) as { results?: any[] };
      const out: RawExternalImageCandidate[] = [];
      for (const item of json?.results || []) {
        const imgUrl = String(item?.properties?.url || item?.url || '').trim();
        if (!imgUrl || isNonPhotographicIconUrl(imgUrl)) continue;
        const pageUrl = String(item?.url || '').trim();
        out.push({
          providerId: 'brave-images',
          imageUrl: imgUrl,
          thumbnailUrl: String(item?.thumbnail?.src || imgUrl),
          sourcePageUrl: isSafePublicHttpUrl(pageUrl) ? pageUrl : null,
          sourceName: item?.source || item?.meta_url?.hostname || 'Brave Web Search',
          title: item?.title || null,
          caption: null,
          description: null,
          dateTaken: null,
          datePublished: item?.page_fetched || null,
          authorOrPhotographer: null,
          creditLine: item?.source || null,
          licenseType: null,
          licenseUrl: null,
          usageRestrictions: null,
          copyrightStatus: null,
          width: Number(item?.properties?.width || 0) || null,
          height: Number(item?.properties?.height || 0) || null,
          mimeType: null,
          rawMetadataSummary: [item?.title, item?.source].filter(Boolean).join(' · ') || null,
        });
      }
      return out;
    });
  },
};

const bingImagesAdapter: VisualSearchAdapter = {
  id: 'bing-images',
  label: 'Bing Image Search',
  category: 'web',
  requiresKey: true,
  envVar: 'BING_SEARCH_API_KEY',
  isConfigured: () => getApiKeys('BING_SEARCH_API_KEY').length > 0,
  async search(query, signal) {
    if (!this.isConfigured()) return [];
    await throttleDomain('api.bing.microsoft.com', 300);
    throwIfAborted(signal);
    return withKeyRotation('BING_SEARCH_API_KEY', async (apiKey) => {
      const url = `https://api.bing.microsoft.com/v7.0/images/search?q=${encodeURIComponent(
        query
      )}&safeSearch=Strict&count=12`;
      const res = await fetch(url, {
        headers: {
          ...REQUEST_HEADERS,
          'Ocp-Apim-Subscription-Key': apiKey,
        },
        signal: mergeSignal(signal, 9000),
      });
      if (!res.ok) {
        const err = new Error(`Bing Search HTTP ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      const json = (await res.json()) as { value?: any[] };
      const out: RawExternalImageCandidate[] = [];
      for (const item of json?.value || []) {
        const imgUrl = String(item?.contentUrl || '').trim();
        if (!imgUrl || isNonPhotographicIconUrl(imgUrl)) continue;
        out.push({
          providerId: 'bing-images',
          imageUrl: imgUrl,
          thumbnailUrl: String(item?.thumbnailUrl || imgUrl),
          sourcePageUrl: isSafePublicHttpUrl(String(item?.hostPageUrl || ''))
            ? String(item.hostPageUrl)
            : null,
          sourceName: item?.hostPageDisplayUrl || 'Bing Web Search',
          title: item?.name || null,
          caption: null,
          description: null,
          dateTaken: null,
          datePublished: item?.datePublished || null,
          authorOrPhotographer: null,
          creditLine: null,
          licenseType: null,
          licenseUrl: null,
          usageRestrictions: null,
          copyrightStatus: null,
          width: Number(item?.width || 0) || null,
          height: Number(item?.height || 0) || null,
          mimeType: item?.encodingFormat ? `image/${String(item.encodingFormat)}` : null,
          rawMetadataSummary: [item?.name, item?.hostPageDisplayUrl].filter(Boolean).join(' · ') || null,
        });
      }
      return out;
    });
  },
};

function createNotConfiguredAgencyAdapter(
  id: 'ap-images' | 'reuters-images' | 'getty-images',
  label: string,
  envVar: string
): VisualSearchAdapter {
  return {
    id,
    label,
    category: 'agency',
    requiresKey: true,
    envVar,
    isConfigured: () => getApiKeys(envVar).length > 0,
    async search() {
      // Honest reporting: licensed agency endpoint requires active partner credentials
      return [];
    },
  };
}

export const VISUAL_RESEARCH_ADAPTERS: VisualSearchAdapter[] = [
  wikimediaCommonsAdapter,
  libraryOfCongressAdapter,
  europeanaAdapter,
  openverseAdapter,
  internetArchiveAdapter,
  nasaAdapter,
  newsGdeltAdapter,
  braveImagesAdapter,
  bingImagesAdapter,
  createNotConfiguredAgencyAdapter('ap-images', 'Associated Press (AP Archive)', 'AP_IMAGES_API_KEY'),
  createNotConfiguredAgencyAdapter('reuters-images', 'Reuters Pictures', 'REUTERS_API_KEY'),
  createNotConfiguredAgencyAdapter('getty-images', 'Getty Images Editorial', 'GETTY_API_KEY'),
];

export function getVisualResearchProviderCatalog(): ResearchProviderReport[] {
  return VISUAL_RESEARCH_ADAPTERS.map((adapter) => {
    const configured = adapter.isConfigured();
    return {
      providerId: adapter.id,
      label: adapter.label,
      category: adapter.category,
      status: configured ? 'empty' : 'not_configured',
      configured,
      requiresKey: adapter.requiresKey,
      envVar: adapter.envVar,
      resultCount: 0,
      message: configured
        ? 'Siap digunakan'
        : `not configured (${adapter.envVar || 'API key'} belum diatur)`,
    };
  });
}

export async function searchMultiSourceVisualEvidence(params: {
  projectId: string;
  sceneId: string;
  event: ResearchEventRecord;
  enabledProviders?: VisualResearchProviderId[];
  signal?: AbortSignal;
}): Promise<{
  assets: ImageAssetRecord[];
  providerReports: ResearchProviderReport[];
}> {
  const { projectId, sceneId, event, enabledProviders, signal } = params;
  const queries = event.searchQueries
    .map((q) => q.query.trim())
    .filter((q) => q.length >= 2)
    .slice(0, 4);

  if (queries.length === 0 && event.eventName) {
    queries.push(event.eventName);
  }

  const activeFilter = enabledProviders?.length ? new Set(enabledProviders) : null;
  const adapters = activeFilter
    ? VISUAL_RESEARCH_ADAPTERS.filter((a) => activeFilter.has(a.id))
    : VISUAL_RESEARCH_ADAPTERS;

  const reportsMap = new Map<VisualResearchProviderId, ResearchProviderReport>();
  const assetsByUrl = new Map<string, ImageAssetRecord>();

  for (const adapter of adapters) {
    const configured = adapter.isConfigured();
    reportsMap.set(adapter.id, {
      providerId: adapter.id,
      label: adapter.label,
      category: adapter.category,
      status: configured ? 'empty' : 'not_configured',
      configured,
      requiresKey: adapter.requiresKey,
      envVar: adapter.envVar,
      resultCount: 0,
      message: configured
        ? undefined
        : `not configured (${adapter.envVar || 'API key'} belum diatur)`,
    });
  }

  const configuredAdapters = adapters.filter((a) => a.isConfigured());

  for (const q of queries) {
    throwIfAborted(signal);
    const settled = await Promise.allSettled(
      configuredAdapters.map(async (adapter) => {
        const cacheKey = `${adapter.id}:${q.toLowerCase()}`;
        const cached = readResearchQueryCache<RawExternalImageCandidate[]>(cacheKey);
        if (cached) {
          return { adapter, rawList: cached };
        }
        const rawList = await adapter.search(q, signal);
        writeResearchQueryCache(cacheKey, rawList);
        return { adapter, rawList };
      })
    );

    for (let i = 0; i < settled.length; i += 1) {
      const adapter = configuredAdapters[i];
      const item = settled[i];
      const rep = reportsMap.get(adapter.id)!;

      if (item.status === 'rejected') {
        if (rep.status !== 'ok') {
          rep.status = 'error';
          rep.message =
            item.reason instanceof Error ? item.reason.message : String(item.reason);
        }
        continue;
      }

      for (const raw of item.value.rawList) {
        const asset = normalizeExternalCandidateToAsset({
          projectId,
          sceneId,
          raw,
        });
        if (!asset) continue;
        if (!candidateMatchesSearchQuery(asset, q)) continue;
        const canonKey = asset.imageUrl.split('?')[0];
        if (!assetsByUrl.has(canonKey)) {
          assetsByUrl.set(canonKey, asset);
          rep.resultCount += 1;
        }
      }
      if (rep.resultCount > 0) {
        rep.status = 'ok';
        rep.message = undefined;
      }
    }

    // Stop early if we already gathered strong multi-source pool (>= 28 unique candidates)
    if (assetsByUrl.size >= 28) break;
  }

  return {
    assets: Array.from(assetsByUrl.values()),
    providerReports: Array.from(reportsMap.values()),
  };
}
