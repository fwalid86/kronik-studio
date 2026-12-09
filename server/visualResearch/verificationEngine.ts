import crypto from 'node:crypto';
import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import type {
  ImageAssetRecord,
  ImageClassification,
  ImageVerificationRecord,
  ResearchCandidateBundle,
  ResearchEventRecord,
  VerificationStatus,
  VisionVerificationResult,
} from '../../src/shared/visualResearchTypes.ts';
import {
  getApiKeys,
  isRateLimitError,
  isTransientServerError,
  withKeyRotation,
} from '../apiKeyPool.ts';
import { isSafePublicHttpUrl } from '../urlSafety.ts';

const GEMINI_VISION_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const MAX_VISION_IMAGE_BYTES = 6 * 1024 * 1024;

const WATERMARK_PATTERN =
  /\b(getty\s*images?|shutterstock|istockphoto|alamy|123rf|depositphotos|dreamstime|vecteezy|watermark|sample\s*preview|stock\s*photo\s*preview)\b/i;

const ILLUSTRATION_KEYWORDS =
  /\b(illustration|painting|engraving|lithograph|etching|woodcut|drawing|sketch|caricature|cartoon|artwork|lukisan|ilustrasi|sketsa|gambar\s*tangan|ai\s*generated|midjourney|dall-e)\b/i;

const MAP_KEYWORDS =
  /\b(map|atlas|chart|cartography|territory\s*map|peta|atlas|kartografi)\b/i;

const DOCUMENT_KEYWORDS =
  /\b(treaty|agreement|charter|letter|manuscript|decree|proclamation|newspaper\s*page|front\s*page|memorandum|contract|perjanjian|dokumen|surat\s*kabar|arsip\s*surat|naskah|piagam)\b/i;

const PORTRAIT_KEYWORDS =
  /\b(portrait|potret|headshot|official\s*photo\s*of|governor|president|minister|general|ambassador|commander)\b/i;

const MODERN_KEYWORDS =
  /\b(modern|contemporary|2020|2021|2022|2023|2024|2025|2026|tourist|resort|smartphone|selfie|drone\s*view|skyline\s*20)\b/i;

const INSTITUTIONAL_DOMAINS = new Set([
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'en.wikipedia.org',
  'id.wikipedia.org',
  'loc.gov',
  'www.loc.gov',
  'tile.loc.gov',
  'europeana.eu',
  'api.europeana.eu',
  'si.edu',
  'ids.si.edu',
  'nasa.gov',
  'images-assets.nasa.gov',
  'artic.edu',
  'clevelandart.org',
  'vam.ac.uk',
  'archive.org',
]);

const GENERIC_STOCK_DOMAINS = new Set([
  'pexels.com',
  'images.pexels.com',
  'unsplash.com',
  'images.unsplash.com',
  'pixabay.com',
  'wallhaven.cc',
]);

function extractYears(text: string | null | undefined): number[] {
  if (!text) return [];
  const matches = text.match(/\b(1[5-9][0-9]{2}|20[0-2][0-9])\b/g) || [];
  return Array.from(new Set(matches.map((m) => Number(m)))).filter(
    (y) => Number.isFinite(y) && y >= 1500 && y <= 2030
  );
}

function tokenize(text: string | null | undefined): string[] {
  if (!text) return [];
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  );
}

function computeSourceCredibility(asset: ImageAssetRecord): {
  score: number;
  licenseStatus: 'open' | 'editorial_review' | 'restricted' | 'unknown';
  reason: string;
} {
  const domain = (asset.sourceDomain || '').toLowerCase();
  const licenseRaw = `${asset.licenseType || ''} ${asset.copyrightStatus || ''} ${asset.usageRestrictions || ''}`.toLowerCase();

  let licenseStatus: 'open' | 'editorial_review' | 'restricted' | 'unknown' = 'unknown';
  if (/(public\s*domain|cc0|cc-by|cc\s*by|open\s*access|no\s*known\s*restrictions)/i.test(licenseRaw)) {
    licenseStatus = 'open';
  } else if (/(editorial|news|fair\s*use|berhak\s*cipta|copyrighted)/i.test(licenseRaw)) {
    licenseStatus = 'editorial_review';
  } else if (/(all\s*rights\s*reserved|restricted|non-commercial\s*prohibited|commercial\s*prohibited)/i.test(licenseRaw)) {
    licenseStatus = 'restricted';
  } else if (asset.licenseType) {
    licenseStatus = 'editorial_review';
  }

  if (
    asset.providerId === 'loc' ||
    asset.providerId === 'nasa-images' ||
    asset.providerId === 'smithsonian' ||
    asset.providerId === 'europeana' ||
    asset.providerId === 'artic' ||
    asset.providerId === 'cleveland' ||
    asset.providerId === 'vam' ||
    INSTITUTIONAL_DOMAINS.has(domain)
  ) {
    return {
      score: 92,
      licenseStatus,
      reason: `Sumber arsip/institusi bereputasi tinggi (${asset.sourceName}).`,
    };
  }

  if (asset.providerId === 'wikimedia-commons' || asset.providerId === 'archive' || asset.providerId === 'openverse') {
    return {
      score: 80,
      licenseStatus,
      reason: `Repositori arsip/komunitas terbuka (${asset.sourceName}).`,
    };
  }

  if (asset.providerId === 'news-gdelt' || asset.providerId === 'ap-images' || asset.providerId === 'reuters-images') {
    return {
      score: 84,
      licenseStatus: licenseStatus === 'unknown' ? 'editorial_review' : licenseStatus,
      reason: `Sumber pemberitaan/jurnalistik (${asset.sourceName}).`,
    };
  }

  if (GENERIC_STOCK_DOMAINS.has(domain)) {
    return {
      score: 52,
      licenseStatus,
      reason: `Situs foto stok umum (${asset.sourceName}) tanpa konteks peristiwa spesifik.`,
    };
  }

  return {
    score: asset.sourcePageUrl ? 62 : 45,
    licenseStatus,
    reason: asset.sourcePageUrl
      ? `Sumber web dengan halaman referensi (${asset.sourceDomain || asset.sourceName}).`
      : 'Sumber web tanpa halaman referensi asli.',
  };
}

function evaluateTemporalConsistency(
  event: ResearchEventRecord,
  asset: ImageAssetRecord
): {
  score: number;
  status: 'match' | 'uncertain' | 'mismatch';
  conflict: string | null;
  evidence: string | null;
} {
  const targetYears = [
    ...extractYears(event.exactDate),
    ...extractYears(event.historicalPeriod),
    ...extractYears(event.approximateDate),
  ];

  if (targetYears.length === 0) {
    return {
      score: 65,
      status: 'uncertain',
      conflict: null,
      evidence: 'Narasi tidak mencantumkan tahun spesifik sebagai patokan temporal ketat.',
    };
  }

  const targetMin = Math.min(...targetYears);
  const targetMax = Math.max(...targetYears);
  const isHistoricalEvent = targetMax <= 1999;

  // Prefer explicit photo capture dates over upload/publication metadata where available
  const dateTakenYears = extractYears(asset.dateTaken);
  const datePubYears = extractYears(asset.datePublished);
  const textYears = extractYears(
    `${asset.title || ''} ${asset.caption || ''} ${asset.description || ''}`
  );
  const assetYears =
    dateTakenYears.length > 0
      ? dateTakenYears
      : textYears.length > 0
        ? textYears
        : datePubYears;

  if (assetYears.length === 0) {
    return {
      score: 50,
      status: 'uncertain',
      conflict: 'Tanggal pemotretan gambar tidak tersedia dari metadata sumber.',
      evidence: null,
    };
  }

  // Check closest distance between any asset year and target event span
  let bestDiff = Number.POSITIVE_INFINITY;
  let closestYear = assetYears[0];
  for (const ay of assetYears) {
    const diff =
      ay < targetMin ? targetMin - ay : ay > targetMax ? ay - targetMax : 0;
    if (diff < bestDiff) {
      bestDiff = diff;
      closestYear = ay;
    }
  }

  const maxAllowedSpan =
    event.dateConfidence === 'exact' || event.dateConfidence === 'year' ? 8 : 15;

  // Notice: Wikimedia Commons / LOC upload timestamps can be 2010+ even for 1962 scans,
  // so only hard-reject on datePublished when there is NO historical year in title/description/dateTaken
  // OR when dateTaken itself clearly belongs to a much newer/older era.
  const hasExplicitTakenMismatch =
    dateTakenYears.length > 0 && bestDiff > maxAllowedSpan;
  const hasExplicitTextMismatch =
    dateTakenYears.length === 0 &&
    textYears.length > 0 &&
    bestDiff > maxAllowedSpan &&
    !(isHistoricalEvent && closestYear >= 2005 && asset.providerId === 'wikimedia-commons');

  const isNewsModernOnHistorical =
    isHistoricalEvent &&
    asset.providerId === 'news-gdelt' &&
    datePubYears.some((y) => y >= 2015) &&
    textYears.every((y) => y >= 2015);

  if (hasExplicitTakenMismatch || hasExplicitTextMismatch || isNewsModernOnHistorical) {
    return {
      score: 12,
      status: 'mismatch',
      conflict: `Ketidakcocokan waktu: gambar merujuk tahun ${closestYear}, sedangkan narasi membahas periode ${targetMin}${targetMax !== targetMin ? `–${targetMax}` : ''}.`,
      evidence: null,
    };
  }

  if (bestDiff <= 2) {
    return {
      score: 95,
      status: 'match',
      conflict: null,
      evidence: `Tahun metadata gambar (${closestYear}) cocok dengan periode peristiwa (${targetMin}${targetMax !== targetMin ? `–${targetMax}` : ''}).`,
    };
  }

  if (bestDiff <= 8) {
    return {
      score: 78,
      status: 'match',
      conflict: null,
      evidence: `Tahun metadata gambar (${closestYear}) berada dalam rentang historis peristiwa.`,
    };
  }

  return {
    score: 52,
    status: 'uncertain',
    conflict: `Tahun gambar (${closestYear}) cukup jauh dari target (${targetMin}); perlu tinjauan konteks arsip.`,
    evidence: null,
  };
}

function evaluateGeographicConsistency(
  event: ResearchEventRecord,
  asset: ImageAssetRecord
): {
  score: number;
  status: 'match' | 'uncertain' | 'mismatch';
  conflict: string | null;
  evidence: string | null;
} {
  const placeTerms = [
    event.geographicLocation,
    ...(event.historicalPlaceAliases || []),
  ]
    .filter((s): s is string => Boolean(s && s.trim()))
    .flatMap((s) =>
      s
        .split(/[,/()]+/)
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p.length >= 3)
    );

  if (placeTerms.length === 0) {
    return {
      score: 65,
      status: 'uncertain',
      conflict: null,
      evidence: null,
    };
  }

  const hay = `${asset.title || ''} ${asset.caption || ''} ${asset.description || ''} ${asset.rawMetadataSummary || ''}`.toLowerCase();
  const matchedTerms = placeTerms.filter((t) => hay.includes(t));

  if (matchedTerms.length >= 1) {
    return {
      score: Math.min(96, 75 + matchedTerms.length * 10),
      status: 'match',
      conflict: null,
      evidence: `Lokasi/istilah wilayah cocok (${matchedTerms.slice(0, 3).join(', ')}).`,
    };
  }

  // Check if excluded visual context contains explicit geographic exclusions
  const excludedHits = (event.excludedVisualContexts || []).filter((ex) => {
    const tokens = tokenize(ex).filter((t) => t.length >= 4);
    return tokens.length > 0 && tokens.every((t) => hay.includes(t));
  });

  if (excludedHits.length > 0) {
    return {
      score: 18,
      status: 'mismatch',
      conflict: `Konteks lokasi bertentangan dengan batasan adegan (${excludedHits[0]}).`,
      evidence: null,
    };
  }

  return {
    score: 50,
    status: 'uncertain',
    conflict: 'Lokasi geografis tidak disebutkan secara eksplisit pada keterangan gambar.',
    evidence: null,
  };
}

function classifyImageCandidate(params: {
  event: ResearchEventRecord;
  asset: ImageAssetRecord;
  temporalStatus: 'match' | 'uncertain' | 'mismatch';
  eventMatchScore: number;
  vision: VisionVerificationResult;
}): { classification: ImageClassification; reason: string } {
  const { event, asset, temporalStatus, eventMatchScore, vision } = params;
  const hay = `${asset.title || ''} ${asset.caption || ''} ${asset.description || ''} ${asset.rawMetadataSummary || ''}`;

  if (vision.checked && vision.isIllustrationOrAi) {
    return {
      classification: 'HISTORICAL_ILLUSTRATION',
      reason: 'Pemeriksaan visual mendeteksi karya ilustrasi, lukisan, atau rekonstruksi non-fotografis.',
    };
  }

  if (ILLUSTRATION_KEYWORDS.test(hay)) {
    return {
      classification: 'HISTORICAL_ILLUSTRATION',
      reason: 'Metadata menandai gambar ini sebagai ilustrasi, lukisan, atau grafis historis.',
    };
  }

  if (GENERIC_STOCK_DOMAINS.has((asset.sourceDomain || '').toLowerCase())) {
    return {
      classification: 'CONTEXTUAL_STOCK',
      reason: 'Berasal dari pustaka foto stok kontekstual umum, bukan dokumentasi peristiwa spesifik.',
    };
  }

  if (MAP_KEYWORDS.test(hay)) {
    return {
      classification: 'HISTORICAL_MAP',
      reason: 'Metadata/konten teridentifikasi sebagai peta atau materi kartografi.',
    };
  }

  const looksLikeEventPhotograph =
    /\b(photograph|photo|ceremony|signing|delegation|conference|meeting|press|foto|penandatanganan|upacara|konferensi)\b/i.test(
      hay
    ) && !/\b(scan|facsimile|manuscript|transcript|page\s*\d|newspaper\s*page|front\s*page)\b/i.test(hay);

  if (DOCUMENT_KEYWORDS.test(hay) && !looksLikeEventPhotograph) {
    return {
      classification: 'ARCHIVAL_DOCUMENT',
      reason: 'Metadata teridentifikasi sebagai dokumen arsip, perjanjian, atau halaman cetak.',
    };
  }

  if (asset.providerId === 'news-gdelt' || asset.providerId === 'ap-images' || asset.providerId === 'reuters-images') {
    return {
      classification: 'NEWS_PHOTO',
      reason: `Berasal dari sumber pemberitaan jurnalistik (${asset.sourceName}).`,
    };
  }

  const targetYears = [
    ...extractYears(event.exactDate),
    ...extractYears(event.historicalPeriod),
  ];
  const isHistoricalTarget = targetYears.some((y) => y <= 2000);
  if (isHistoricalTarget && (MODERN_KEYWORDS.test(hay) || (vision.checked && vision.eraConsistency === 'anachronistic'))) {
    return {
      classification: 'MODERN_LOCATION_PHOTO',
      reason: 'Foto tampak diambil pada era modern untuk topik peristiwa sejarah.',
    };
  }

  const peopleMatched = event.peopleInvolved.some((p) =>
    hay.toLowerCase().includes(p.toLowerCase())
  );
  if (peopleMatched && PORTRAIT_KEYWORDS.test(hay)) {
    return {
      classification: 'HISTORICAL_PERSON_PORTRAIT',
      reason: 'Potret tokoh yang terkait dengan peristiwa pada narasi.',
    };
  }

  if (
    eventMatchScore >= 65 &&
    temporalStatus === 'match' &&
    (asset.providerId === 'wikimedia-commons' ||
      asset.providerId === 'loc' ||
      asset.providerId === 'europeana' ||
      asset.providerId === 'archive' ||
      asset.providerId === 'nasa-images' ||
      asset.providerId === 'smithsonian')
  ) {
    return {
      classification: 'AUTHENTIC_EVENT_PHOTO',
      reason: 'Cocok dengan peristiwa, periode waktu, dan berasal dari arsip terpercaya.',
    };
  }

  if (temporalStatus === 'match' || (isHistoricalTarget && asset.providerId === 'loc')) {
    return {
      classification: 'CONTEMPORARY_ARCHIVE_PHOTO',
      reason: 'Foto arsip dari era yang sama yang mendukung konteks historis.',
    };
  }

  return {
    classification: 'UNVERIFIED_IMAGE',
    reason: 'Bukti metadata belum cukup kuat untuk mengonfirmasi jenis dokumentasi.',
  };
}

export function evaluateMetadataAndScoreCandidate(params: {
  event: ResearchEventRecord;
  asset: ImageAssetRecord;
  visionAnalysis?: VisionVerificationResult;
}): ImageVerificationRecord {
  const { event, asset } = params;
  const vision: VisionVerificationResult = params.visionAnalysis ?? {
    checked: false,
    checkedAt: null,
    visualDescription: null,
    detectedObjects: [],
    eraConsistency: 'uncertain',
    eraReasoning: null,
    visibleTextOrWatermarks: [],
    hasWatermark: false,
    isIllustrationOrAi: false,
    matchesRequiredSubject: null,
    visualMatchScore: null,
    modelUsed: null,
    error: null,
  };

  const hardRejectionReasons: string[] = [];
  const evidenceSummary: string[] = [];
  const conflictsOrWarnings: string[] = [];

  // Stage 1: Format & Resolution Integrity
  const badExt = /\.(svg|djvu|pdf|mp4|webm)(\?|$)/i.test(asset.imageUrl);
  const tooSmall =
    (asset.width !== null && asset.width < 320) ||
    (asset.height !== null && asset.height < 220);
  const formatOk = !badExt && !tooSmall;
  if (badExt) {
    hardRejectionReasons.push('Format berkas bukan gambar raster siap tayang.');
  }
  if (tooSmall) {
    hardRejectionReasons.push(
      `Resolusi gambar terlalu rendah (${asset.width ?? '?'}×${asset.height ?? '?'}px, minimum 320×220px).`
    );
  }

  // Stage 2: Duplicate & Watermark Check
  const watermarkTextHay = `${asset.imageUrl} ${asset.title || ''} ${asset.caption || ''} ${asset.creditLine || ''} ${asset.usageRestrictions || ''}`;
  const hasMetadataWatermark = WATERMARK_PATTERN.test(watermarkTextHay);
  const hasWatermark = hasMetadataWatermark || Boolean(vision.checked && vision.hasWatermark);
  const dedupOk = !hasWatermark;
  if (hasWatermark) {
    hardRejectionReasons.push('Terdeteksi indikasi watermark atau pratinjau bermerk agensi.');
  }

  // Stage 3: Source Text Context Verification
  const assetHay = `${asset.title || ''} ${asset.caption || ''} ${asset.description || ''} ${asset.rawMetadataSummary || ''}`.toLowerCase();
  const overrideTokens = Array.from(
    new Set(
      event.searchQueries
        .filter((sq) => sq.strategy === 'user_override' || sq.strategy === 'user_override_compact')
        .flatMap((sq) => tokenize(sq.query))
    )
  ).filter((t) => t.length >= 3);

  const posTokens = Array.from(
    new Set([
      ...overrideTokens,
      ...event.positiveKeywords.map((t) => t.toLowerCase()),
      ...tokenize(event.eventName),
      ...event.peopleInvolved.flatMap((p) => tokenize(p)),
      ...event.organizationsInvolved.flatMap((o) => tokenize(o)),
    ])
  ).filter((t) => t.length >= 3);

  const matchedPos = posTokens.filter((tok) => assetHay.includes(tok));
  const matchedOverride = overrideTokens.filter((tok) => assetHay.includes(tok));
  const negHits = event.negativeKeywords.filter((neg) => {
    const toks = tokenize(neg).filter((t) => t.length >= 4);
    return toks.length >= 2 && toks.every((t) => assetHay.includes(t));
  });

  let eventMatchScore = 20;
  if (posTokens.length > 0) {
    const ratio = matchedPos.length / Math.min(posTokens.length, 6);
    eventMatchScore = Math.round(Math.min(96, 18 + ratio * 76));
  }
  if (overrideTokens.length > 0 && matchedOverride.length > 0) {
    const overrideRatio = matchedOverride.length / Math.min(overrideTokens.length, 4);
    eventMatchScore = Math.max(
      eventMatchScore,
      Math.round(Math.min(96, 22 + overrideRatio * 74))
    );
  }
  if (matchedPos.length >= 2) {
    evidenceSummary.push(
      `Konteks teks cocok pada kata kunci: ${matchedPos.slice(0, 4).join(', ')}.`
    );
  } else if (matchedPos.length === 0) {
    eventMatchScore = Math.min(eventMatchScore, 14);
    conflictsOrWarnings.push('Judul maupun deskripsi sumber tidak memuat kata kunci utama peristiwa.');
  }
  if (negHits.length > 0) {
    eventMatchScore = Math.max(5, eventMatchScore - 35);
    conflictsOrWarnings.push(`Terdeteksi kata kunci pengecualian: ${negHits[0]}.`);
  }

  // Stage 4: Temporal & Geographic Verification
  const temporal = evaluateTemporalConsistency(event, asset);
  const geo = evaluateGeographicConsistency(event, asset);
  if (temporal.evidence) evidenceSummary.push(temporal.evidence);
  if (temporal.conflict) conflictsOrWarnings.push(temporal.conflict);
  if (geo.evidence) evidenceSummary.push(geo.evidence);
  if (geo.conflict) conflictsOrWarnings.push(geo.conflict);

  if (temporal.status === 'mismatch') {
    hardRejectionReasons.push(
      temporal.conflict || 'Ketidakcocokan periode waktu antara foto dan narasi sejarah.'
    );
  }
  if (geo.status === 'mismatch') {
    hardRejectionReasons.push(
      geo.conflict || 'Lokasi geografis gambar bertentangan dengan segmen narasi.'
    );
  }

  // Stage 5: Vision feedback integration (when checked)
  if (vision.checked) {
    if (vision.eraConsistency === 'anachronistic') {
      hardRejectionReasons.push(
        vision.eraReasoning || 'Analisis visual mendeteksi elemen era modern/anakronistik.'
      );
    } else if (vision.eraReasoning) {
      evidenceSummary.push(`Vision AI: ${vision.eraReasoning}`);
    }
    if (vision.matchesRequiredSubject === false && (vision.visualMatchScore ?? 0) < 25) {
      hardRejectionReasons.push(
        'Analisis visual menyimpulkan isi gambar tidak relevan dengan subjek segmen.'
      );
    }
  }

  // Stage 6: 9-Class Image Classification
  const classified = classifyImageCandidate({
    event,
    asset,
    temporalStatus: temporal.status,
    eventMatchScore,
    vision,
  });

  // Strict non-substitution check: illustrations/stock cannot be claimed as authentic photos
  const requiresStrictPhotoOnly =
    event.requiredVisualType.length > 0 &&
    event.requiredVisualType.every(
      (t) =>
        t === 'AUTHENTIC_EVENT_PHOTO' ||
        t === 'CONTEMPORARY_ARCHIVE_PHOTO' ||
        t === 'NEWS_PHOTO'
    ) &&
    !event.allowSupportingVisuals;

  if (
    requiresStrictPhotoOnly &&
    (classified.classification === 'CONTEXTUAL_STOCK' ||
      classified.classification === 'HISTORICAL_ILLUSTRATION')
  ) {
    conflictsOrWarnings.push(
      'Segmen ini mensyaratkan foto dokumentasi nyata, bukan ilustrasi atau foto stok.'
    );
  }

  // Stage 7: Credibility & License Check
  const cred = computeSourceCredibility(asset);
  evidenceSummary.push(cred.reason);
  if (cred.licenseStatus === 'restricted') {
    hardRejectionReasons.push('Lisensi sumber bersifat terbatas/terlarang untuk penggunaan ulang langsung.');
  } else if (cred.licenseStatus === 'unknown') {
    conflictsOrWarnings.push('Informasi lisensi hak cipta tidak tersedia dari sumber; perlu verifikasi manual.');
  } else if (cred.licenseStatus === 'editorial_review') {
    conflictsOrWarnings.push('Konten bersifat editorial/berhak cipta; pastikan kepatuhan atribusi sebelum publikasi.');
  }

  if (!asset.authorOrPhotographer) {
    conflictsOrWarnings.push('Nama fotografer/kreator tidak tercantum di metadata sumber.');
  }

  const contextMatched = matchedPos.length >= 1 && negHits.length === 0;
  if (
    matchedPos.length === 0 &&
    (!vision.checked || vision.matchesRequiredSubject === false)
  ) {
    hardRejectionReasons.push('Tidak ditemukan kesesuaian konteks faktual dengan narasi adegan.');
  }

  const visualScoreForWeight =
    vision.checked && typeof vision.visualMatchScore === 'number'
      ? vision.visualMatchScore
      : Math.round(eventMatchScore * 0.7 + cred.score * 0.3);

  const rawConfidence = Math.round(
    eventMatchScore * 0.32 +
      temporal.score * 0.24 +
      geo.score * 0.16 +
      cred.score * 0.14 +
      visualScoreForWeight * 0.14
  );

  const overallConfidenceScore =
    hardRejectionReasons.length > 0 ? Math.min(28, rawConfidence) : rawConfidence;

  // Section 10 Verification Status Determination
  let verificationStatus: VerificationStatus;
  if (hardRejectionReasons.length > 0) {
    verificationStatus = 'REJECTED';
  } else if (
    (classified.classification === 'AUTHENTIC_EVENT_PHOTO' ||
      classified.classification === 'CONTEMPORARY_ARCHIVE_PHOTO' ||
      classified.classification === 'HISTORICAL_PERSON_PORTRAIT' ||
      classified.classification === 'NEWS_PHOTO') &&
    overallConfidenceScore >= 72 &&
    temporal.status !== 'mismatch' &&
    geo.status !== 'mismatch'
  ) {
    verificationStatus = 'VERIFIED_PRIMARY';
  } else if (
    overallConfidenceScore >= 54 &&
    (event.allowSupportingVisuals ||
      classified.classification === 'ARCHIVAL_DOCUMENT' ||
      classified.classification === 'HISTORICAL_MAP' ||
      classified.classification === 'CONTEMPORARY_ARCHIVE_PHOTO' ||
      classified.classification === 'HISTORICAL_ILLUSTRATION' ||
      classified.classification === 'MODERN_LOCATION_PHOTO')
  ) {
    verificationStatus = 'VERIFIED_SUPPORTING';
  } else {
    verificationStatus = 'UNVERIFIED_NEEDS_REVIEW';
  }

  const id = `ver-${crypto
    .createHash('sha1')
    .update(`${event.id}:${asset.id}`)
    .digest('hex')
    .slice(0, 12)}`;

  return {
    id,
    projectId: event.projectId,
    sceneId: event.sceneId,
    eventId: event.id,
    assetId: asset.id,
    imageClassification: classified.classification,
    verificationStatus,
    eventMatchScore,
    temporalAccuracyScore: temporal.score,
    geographicAccuracyScore: geo.score,
    sourceCredibilityScore: cred.score,
    visualMatchScore: vision.checked ? vision.visualMatchScore : null,
    overallConfidenceScore,
    hardRejectionReasons: Array.from(new Set(hardRejectionReasons)),
    stageResults: {
      formatOk,
      dedupOk,
      contextMatched,
      temporalStatus: temporal.status,
      geographicStatus: geo.status,
      visionChecked: vision.checked,
      classificationReason: classified.reason,
      licenseStatus: cred.licenseStatus,
    },
    evidenceSummary: Array.from(new Set(evidenceSummary)),
    conflictsOrWarnings: Array.from(new Set(conflictsOrWarnings)),
    visionAnalysis: vision,
    verifiedAt: new Date().toISOString(),
  };
}

export async function runStage5VisionCheck(params: {
  event: ResearchEventRecord;
  asset: ImageAssetRecord;
  signal?: AbortSignal;
}): Promise<VisionVerificationResult> {
  const { event, asset, signal } = params;

  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    return {
      checked: false,
      checkedAt: null,
      visualDescription: null,
      detectedObjects: [],
      eraConsistency: 'uncertain',
      eraReasoning: null,
      visibleTextOrWatermarks: [],
      hasWatermark: false,
      isIllustrationOrAi: false,
      matchesRequiredSubject: null,
      visualMatchScore: null,
      modelUsed: null,
      error: 'GEMINI_API_KEY belum dikonfigurasi untuk Stage 5 Vision verification.',
    };
  }

  if (!isSafePublicHttpUrl(asset.thumbnailUrl || asset.imageUrl)) {
    return {
      checked: false,
      checkedAt: new Date().toISOString(),
      visualDescription: null,
      detectedObjects: [],
      eraConsistency: 'uncertain',
      eraReasoning: null,
      visibleTextOrWatermarks: [],
      hasWatermark: false,
      isIllustrationOrAi: false,
      matchesRequiredSubject: null,
      visualMatchScore: null,
      modelUsed: null,
      error: 'URL gambar tidak lolos validasi keamanan jaringan.',
    };
  }

  const targetUrl = asset.thumbnailUrl || asset.imageUrl;
  let imageBuf: Buffer;
  let mimeType = 'image/jpeg';

  try {
    const dl = await fetch(targetUrl, {
      headers: { 'User-Agent': 'KronikStudioEvidenceEngine/1.0' },
      redirect: 'follow',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });
    if (dl.url && !isSafePublicHttpUrl(dl.url)) {
      throw new Error('Redirect gambar menuju alamat jaringan yang dibatasi.');
    }
    if (!dl.ok) {
      throw new Error(`HTTP ${dl.status} saat mengambil gambar untuk Vision check.`);
    }
    const ctype = String(dl.headers.get('content-type') || '').toLowerCase();
    if (!ctype.startsWith('image/') || ctype.includes('svg')) {
      throw new Error('Berkas bukan gambar raster valid untuk Vision check.');
    }
    mimeType = ctype.split(';')[0].trim();
    const arr = await dl.arrayBuffer();
    if (arr.byteLength > MAX_VISION_IMAGE_BYTES) {
      throw new Error('Ukuran gambar melebihi batas analisis Vision (6MB).');
    }
    imageBuf = Buffer.from(arr);
  } catch (err) {
    return {
      checked: false,
      checkedAt: new Date().toISOString(),
      visualDescription: null,
      detectedObjects: [],
      eraConsistency: 'uncertain',
      eraReasoning: null,
      visibleTextOrWatermarks: [],
      hasWatermark: false,
      isIllustrationOrAi: false,
      matchesRequiredSubject: null,
      visualMatchScore: null,
      modelUsed: null,
      error: err instanceof Error ? err.message : 'Gagal mengunduh gambar untuk Vision check.',
    };
  }

  const prompt = `Lakukan inspeksi visual faktual untuk verifikasi foto dokumenter.

Konteks Adegan yang Dicari:
- Peristiwa: ${event.eventName}
- Periode/Tahun Target: ${event.exactDate || event.historicalPeriod || event.approximateDate || 'Tidak spesifik'}
- Lokasi Target: ${event.geographicLocation || 'Tidak spesifik'}
- Subjek Visual Dibutuhkan: ${event.requiredVisualSubject.join(', ') || event.eventDescription}
- Konteks Dilarang: ${event.excludedVisualContexts.join(', ') || '-'}

Metadata Gambar dari Sumber:
- Judul: ${asset.title || '-'}
- Keterangan: ${asset.caption || asset.description || '-'}
- Sumber: ${asset.sourceName}

Periksa isi gambar secara objektif:
1. Apa yang terlihat di foto (objek, pakaian, kendaraan, arsitektur, kualitas fotografi)?
2. Apakah era visual konsisten dengan periode target (${event.historicalPeriod || event.exactDate || 'narasi'}) atau justru terlihat modern/anakronistik (mis. pakaian/mobil/gedung/kamera digital modern)?
3. Apakah terdapat watermark agensi stok atau teks overlay promosi?
4. Apakah ini foto nyata atau ilustrasi/lukisan/peta/rekonstruksi AI?
5. Berikan skor visual_match_score (0-100).`;

  for (let i = 0; i < GEMINI_VISION_MODELS.length; i += 1) {
    const model = GEMINI_VISION_MODELS[i];
    try {
      const response: GenerateContentResponse = await withKeyRotation(
        'GEMINI_API_KEY',
        async (apiKey) => {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          return ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: imageBuf.toString('base64'),
                  },
                },
                { text: prompt },
              ],
            },
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  visual_description: { type: Type.STRING },
                  detected_objects: { type: Type.ARRAY, items: { type: Type.STRING } },
                  era_consistency: {
                    type: Type.STRING,
                    description: 'consistent | anachronistic | uncertain',
                  },
                  era_reasoning: { type: Type.STRING },
                  visible_text_or_watermarks: { type: Type.ARRAY, items: { type: Type.STRING } },
                  has_watermark: { type: Type.BOOLEAN },
                  is_illustration_or_ai: { type: Type.BOOLEAN },
                  matches_required_subject: { type: Type.BOOLEAN },
                  visual_match_score: { type: Type.NUMBER },
                },
                required: [
                  'visual_description',
                  'detected_objects',
                  'era_consistency',
                  'era_reasoning',
                  'has_watermark',
                  'is_illustration_or_ai',
                  'matches_required_subject',
                  'visual_match_score',
                ],
              },
            },
          });
        }
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, any>;
      const eraRaw = String(parsed.era_consistency || '').toLowerCase();
      const eraConsistency: VisionVerificationResult['eraConsistency'] =
        eraRaw === 'consistent' || eraRaw === 'anachronistic' ? eraRaw : 'uncertain';
      const rawScore = Number(parsed.visual_match_score);
      const visualMatchScore = Number.isFinite(rawScore)
        ? Math.max(0, Math.min(100, Math.round(rawScore)))
        : 50;

      return {
        checked: true,
        checkedAt: new Date().toISOString(),
        visualDescription: typeof parsed.visual_description === 'string' ? parsed.visual_description : null,
        detectedObjects: Array.isArray(parsed.detected_objects)
          ? parsed.detected_objects.map((s) => String(s)).slice(0, 12)
          : [],
        eraConsistency,
        eraReasoning: typeof parsed.era_reasoning === 'string' ? parsed.era_reasoning : null,
        visibleTextOrWatermarks: Array.isArray(parsed.visible_text_or_watermarks)
          ? parsed.visible_text_or_watermarks.map((s) => String(s)).slice(0, 10)
          : [],
        hasWatermark: Boolean(parsed.has_watermark),
        isIllustrationOrAi: Boolean(parsed.is_illustration_or_ai),
        matchesRequiredSubject:
          typeof parsed.matches_required_subject === 'boolean'
            ? parsed.matches_required_subject
            : null,
        visualMatchScore,
        modelUsed: model,
        error: null,
      };
    } catch (err) {
      const canFallback =
        i < GEMINI_VISION_MODELS.length - 1 &&
        (isTransientServerError(err) || isRateLimitError(err));
      if (!canFallback) {
        return {
          checked: false,
          checkedAt: new Date().toISOString(),
          visualDescription: null,
          detectedObjects: [],
          eraConsistency: 'uncertain',
          eraReasoning: null,
          visibleTextOrWatermarks: [],
          hasWatermark: false,
          isIllustrationOrAi: false,
          matchesRequiredSubject: null,
          visualMatchScore: null,
          modelUsed: model,
          error: err instanceof Error ? err.message : 'Vision verification gagal.',
        };
      }
    }
  }

  return {
    checked: false,
    checkedAt: new Date().toISOString(),
    visualDescription: null,
    detectedObjects: [],
    eraConsistency: 'uncertain',
    eraReasoning: null,
    visibleTextOrWatermarks: [],
    hasWatermark: false,
    isIllustrationOrAi: false,
    matchesRequiredSubject: null,
    visualMatchScore: null,
    modelUsed: null,
    error: 'Vision verification tidak menghasilkan respons.',
  };
}

const STATUS_RANK_ORDER: Record<VerificationStatus, number> = {
  VERIFIED_PRIMARY: 4,
  VERIFIED_SUPPORTING: 3,
  UNVERIFIED_NEEDS_REVIEW: 2,
  REJECTED: 1,
};

export function sortVerifiedCandidates(
  candidates: ResearchCandidateBundle[]
): ResearchCandidateBundle[] {
  return [...candidates].sort((a, b) => {
    const rankA = STATUS_RANK_ORDER[a.verification.verificationStatus] ?? 0;
    const rankB = STATUS_RANK_ORDER[b.verification.verificationStatus] ?? 0;
    if (rankA !== rankB) return rankB - rankA;
    if (b.verification.overallConfidenceScore !== a.verification.overallConfidenceScore) {
      return b.verification.overallConfidenceScore - a.verification.overallConfidenceScore;
    }
    return b.verification.eventMatchScore - a.verification.eventMatchScore;
  });
}

export async function verifyAndRankSceneCandidates(params: {
  event: ResearchEventRecord;
  assets: ImageAssetRecord[];
  autoVisionTopK?: number;
  signal?: AbortSignal;
}): Promise<ResearchCandidateBundle[]> {
  const { event, assets, autoVisionTopK = 3, signal } = params;

  // First pass: Stages 1–4 + 6–7 metadata verification
  let bundles: ResearchCandidateBundle[] = assets.map((asset) => ({
    asset,
    verification: evaluateMetadataAndScoreCandidate({ event, asset }),
  }));

  bundles = sortVerifiedCandidates(bundles);

  // Stage 5: Automatic Vision Check on Top-K non-rejected candidates
  if (autoVisionTopK > 0 && getApiKeys('GEMINI_API_KEY').length > 0) {
    const topIndices: number[] = [];
    for (let i = 0; i < bundles.length && topIndices.length < autoVisionTopK; i += 1) {
      if (bundles[i].verification.verificationStatus !== 'REJECTED') {
        topIndices.push(i);
      }
    }

    await Promise.all(
      topIndices.map(async (idx) => {
        if (signal?.aborted) return;
        const target = bundles[idx];
        const vision = await runStage5VisionCheck({
          event,
          asset: target.asset,
          signal,
        });
        bundles[idx] = {
          asset: target.asset,
          verification: evaluateMetadataAndScoreCandidate({
            event,
            asset: target.asset,
            visionAnalysis: vision,
          }),
        };
      })
    );
  }

  return sortVerifiedCandidates(bundles);
}
