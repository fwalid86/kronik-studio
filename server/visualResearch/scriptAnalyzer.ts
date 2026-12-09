import crypto from 'node:crypto';
import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import type {
  DateConfidence,
  ImageClassification,
  ResearchEventRecord,
  SearchPriority,
  SegmentCategory,
} from '../../src/shared/visualResearchTypes.ts';
import {
  getApiKeys,
  isRateLimitError,
  isTransientServerError,
  withKeyRotation,
} from '../apiKeyPool.ts';

const GEMINI_ANALYSIS_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const ANALYSIS_TIMEOUT_MS = 45_000;

const VALID_SEGMENT_CATEGORIES = new Set<SegmentCategory>([
  'DOCUMENTED_EVENT',
  'GENERAL_SITUATION',
  'GEOGRAPHIC_LOCATION',
  'PERSON_OR_ORG',
  'CONCEPTUAL_EXPLANATION',
]);

const VALID_DATE_CONFIDENCE = new Set<DateConfidence>([
  'exact',
  'year',
  'decade',
  'approximate',
  'unknown',
]);

const VALID_PRIORITIES = new Set<SearchPriority>(['high', 'medium', 'low']);

const VALID_VISUAL_TYPES = new Set<ImageClassification>([
  'AUTHENTIC_EVENT_PHOTO',
  'CONTEMPORARY_ARCHIVE_PHOTO',
  'HISTORICAL_PERSON_PORTRAIT',
  'ARCHIVAL_DOCUMENT',
  'HISTORICAL_MAP',
  'HISTORICAL_ILLUSTRATION',
  'MODERN_LOCATION_PHOTO',
  'NEWS_PHOTO',
  'CONTEXTUAL_STOCK',
  'UNVERIFIED_IMAGE',
]);

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Analisis naskah (${model}) melebihi batas waktu ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function callGeminiWithFallback(
  run: (ai: GoogleGenAI, model: string) => Promise<GenerateContentResponse>
): Promise<GenerateContentResponse> {
  let lastError: unknown;
  for (let i = 0; i < GEMINI_ANALYSIS_MODELS.length; i += 1) {
    const model = GEMINI_ANALYSIS_MODELS[i];
    try {
      return await withKeyRotation('GEMINI_API_KEY', (key) =>
        withTimeout(run(createGeminiClient(key), model), ANALYSIS_TIMEOUT_MS, model)
      );
    } catch (err) {
      lastError = err;
      const canFallback =
        i < GEMINI_ANALYSIS_MODELS.length - 1 &&
        (isTransientServerError(err) || isRateLimitError(err));
      if (!canFallback) throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function cleanStringArray(raw: unknown, max = 10): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((x) => (typeof x === 'string' ? x.trim() : ''))
        .filter((x) => x.length > 0)
    )
  ).slice(0, max);
}

function nullableString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(null|none|unknown|tidak diketahui|n\/a|-)$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export interface RawScriptAnalysisOutput {
  factual_claims?: unknown;
  event_name?: unknown;
  event_description?: unknown;
  historical_period?: unknown;
  exact_date?: unknown;
  approximate_date?: unknown;
  date_confidence?: unknown;
  geographic_location?: unknown;
  historical_place_aliases?: unknown;
  people_involved?: unknown;
  organizations_involved?: unknown;
  historical_context?: unknown;
  segment_category?: unknown;
  required_visual_subject?: unknown;
  required_visual_type?: unknown;
  excluded_visual_contexts?: unknown;
  search_priority?: unknown;
  allow_supporting_visuals?: unknown;
}

export function normalizeExtractedEvent(params: {
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  yearLocation: string;
  narrationText: string;
  raw: RawScriptAnalysisOutput;
}): ResearchEventRecord {
  const { projectId, sceneId, sceneTitle, yearLocation, narrationText, raw } = params;
  const rawCategory = String(raw.segment_category || '').trim() as SegmentCategory;
  const segmentCategory: SegmentCategory = VALID_SEGMENT_CATEGORIES.has(rawCategory)
    ? rawCategory
    : 'GENERAL_SITUATION';

  const rawDateConf = String(raw.date_confidence || '').trim() as DateConfidence;
  const dateConfidence: DateConfidence = VALID_DATE_CONFIDENCE.has(rawDateConf)
    ? rawDateConf
    : 'unknown';

  const rawPriority = String(raw.search_priority || '').trim() as SearchPriority;
  const searchPriority: SearchPriority = VALID_PRIORITIES.has(rawPriority)
    ? rawPriority
    : segmentCategory === 'DOCUMENTED_EVENT'
      ? 'high'
      : 'medium';

  const visualTypesRaw = cleanStringArray(raw.required_visual_type, 6).filter((t) =>
    VALID_VISUAL_TYPES.has(t as ImageClassification)
  ) as ImageClassification[];

  const requiredVisualType: ImageClassification[] =
    visualTypesRaw.length > 0
      ? visualTypesRaw
      : segmentCategory === 'DOCUMENTED_EVENT'
        ? ['AUTHENTIC_EVENT_PHOTO', 'CONTEMPORARY_ARCHIVE_PHOTO', 'ARCHIVAL_DOCUMENT']
        : segmentCategory === 'GEOGRAPHIC_LOCATION'
          ? ['CONTEMPORARY_ARCHIVE_PHOTO', 'HISTORICAL_MAP', 'MODERN_LOCATION_PHOTO']
          : segmentCategory === 'PERSON_OR_ORG'
            ? ['HISTORICAL_PERSON_PORTRAIT', 'CONTEMPORARY_ARCHIVE_PHOTO', 'ARCHIVAL_DOCUMENT']
            : ['CONTEMPORARY_ARCHIVE_PHOTO', 'ARCHIVAL_DOCUMENT', 'HISTORICAL_MAP'];

  const eventName =
    nullableString(raw.event_name) || sceneTitle.trim() || 'Segmen Narasi Dokumenter';
  const eventDescription =
    nullableString(raw.event_description) || narrationText.trim().slice(0, 260);
  const geographicLocation = nullableString(raw.geographic_location) || nullableString(yearLocation);
  const historicalPeriod = nullableString(raw.historical_period);
  const exactDate = nullableString(raw.exact_date);
  const approximateDate = nullableString(raw.approximate_date);

  const allowSupportingVisuals =
    typeof raw.allow_supporting_visuals === 'boolean'
      ? raw.allow_supporting_visuals
      : segmentCategory !== 'DOCUMENTED_EVENT' || requiredVisualType.length > 1;

  const id = `evt-${crypto
    .createHash('sha1')
    .update(`${projectId}:${sceneId}`)
    .digest('hex')
    .slice(0, 12)}`;

  return {
    id,
    projectId,
    sceneId,
    sceneTitle,
    yearLocation,
    narrationText,
    factualClaims: cleanStringArray(raw.factual_claims, 8),
    eventName,
    eventDescription,
    historicalPeriod,
    exactDate,
    approximateDate,
    dateConfidence,
    geographicLocation,
    historicalPlaceAliases: cleanStringArray(raw.historical_place_aliases, 8),
    peopleInvolved: cleanStringArray(raw.people_involved, 8),
    organizationsInvolved: cleanStringArray(raw.organizations_involved, 8),
    historicalContext:
      nullableString(raw.historical_context) ||
      [eventName, historicalPeriod, geographicLocation].filter(Boolean).join(' · '),
    segmentCategory,
    requiredVisualSubject: cleanStringArray(raw.required_visual_subject, 6),
    requiredVisualType,
    excludedVisualContexts: cleanStringArray(raw.excluded_visual_contexts, 8),
    searchPriority,
    allowSupportingVisuals,
    searchQueries: [],
    positiveKeywords: [],
    negativeKeywords: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function analyzeScriptSegment(params: {
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  yearLocation: string;
  narrationText: string;
  projectTitle?: string;
}): Promise<ResearchEventRecord> {
  const narration = String(params.narrationText || '').trim();
  if (!narration) {
    throw new Error('Teks narasi adegan kosong sehingga tidak dapat dianalisis sebagai klaim fakta.');
  }
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi pada Secrets server untuk menjalankan Script Analyzer.'
    );
  }

  const prompt = `Anda adalah Documentary Visual Research Architect. Analisis segmen narasi video berikut untuk mengekstrak kebutuhan riset gambar dokumenter berbasis fakta.

Konteks Proyek: ${params.projectTitle || 'Video Dokumenter'}
Judul Adegan: ${params.sceneTitle}
Tag Tahun/Lokasi Adegan: ${params.yearLocation || '-'}
Narasi Segmen:
"""
${narration}
"""

Aturan Ketat:
1. Bedakan secara eksplisit segment_category:
   - DOCUMENTED_EVENT: Peristiwa sejarah atau berita spesifik yang terdokumentasi.
   - GENERAL_SITUATION: Situasi historis/sosial umum di suatu periode.
   - GEOGRAPHIC_LOCATION: Fokus utama berupa wilayah/kota/lokasi geografis.
   - PERSON_OR_ORG: Fokus utama tokoh, pemimpin, atau organisasi tertentu.
   - CONCEPTUAL_EXPLANATION: Penjelasan konsep, proses ekonomi/politik/teknis, atau latar abstrak.
2. Jangan pernah mengarang tanggal pasti (exact_date) jika tidak ada atau tidak jelas di narasi; isi null dan turunkan date_confidence.
3. Sertakan historical_place_aliases jika lokasi memiliki nama historis (contoh: "West New Guinea", "Netherlands New Guinea", "Irian Barat", "Batavia", "Siam", "Leningrad").
4. Pada required_visual_type pilih dari nilai valid: AUTHENTIC_EVENT_PHOTO, CONTEMPORARY_ARCHIVE_PHOTO, HISTORICAL_PERSON_PORTRAIT, ARCHIVAL_DOCUMENT, HISTORICAL_MAP, HISTORICAL_ILLUSTRATION, MODERN_LOCATION_PHOTO, NEWS_PHOTO, CONTEXTUAL_STOCK.
5. Pada excluded_visual_contexts cantumkan hal yang wajib dihindari (misalnya "Foto modern lokasi tersebut", "Peristiwa politik negara lain", "Ilustrasi generik anakronistik").
6. Jangan berasumsi setiap segmen wajib punya foto peristiwa tepat; aktifkan allow_supporting_visuals=true bila dokumen arsip, peta sejarah, atau foto sezaman dapat mendukung segmen tersebut.`;

  const response = await callGeminiWithFallback((ai, model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'Ekstrak klaim faktual dan kebutuhan riset visual dokumenter secara presisi dalam JSON terstruktur tanpa mengarang fakta yang tidak didukung teks.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            factual_claims: { type: Type.ARRAY, items: { type: Type.STRING } },
            event_name: { type: Type.STRING },
            event_description: { type: Type.STRING },
            historical_period: { type: Type.STRING },
            exact_date: { type: Type.STRING },
            approximate_date: { type: Type.STRING },
            date_confidence: {
              type: Type.STRING,
              description: 'exact | year | decade | approximate | unknown',
            },
            geographic_location: { type: Type.STRING },
            historical_place_aliases: { type: Type.ARRAY, items: { type: Type.STRING } },
            people_involved: { type: Type.ARRAY, items: { type: Type.STRING } },
            organizations_involved: { type: Type.ARRAY, items: { type: Type.STRING } },
            historical_context: { type: Type.STRING },
            segment_category: {
              type: Type.STRING,
              description:
                'DOCUMENTED_EVENT | GENERAL_SITUATION | GEOGRAPHIC_LOCATION | PERSON_OR_ORG | CONCEPTUAL_EXPLANATION',
            },
            required_visual_subject: { type: Type.ARRAY, items: { type: Type.STRING } },
            required_visual_type: { type: Type.ARRAY, items: { type: Type.STRING } },
            excluded_visual_contexts: { type: Type.ARRAY, items: { type: Type.STRING } },
            search_priority: {
              type: Type.STRING,
              description: 'high | medium | low',
            },
            allow_supporting_visuals: { type: Type.BOOLEAN },
          },
          required: [
            'factual_claims',
            'event_name',
            'event_description',
            'date_confidence',
            'segment_category',
            'required_visual_subject',
            'required_visual_type',
            'excluded_visual_contexts',
            'search_priority',
          ],
        },
      },
    })
  );

  const rawText = (response.text ?? '{}').trim();
  let parsed: RawScriptAnalysisOutput = {};
  try {
    parsed = JSON.parse(rawText) as RawScriptAnalysisOutput;
  } catch {
    throw new Error('Respons Script Analyzer AI bukan JSON yang valid.');
  }

  return normalizeExtractedEvent({
    ...params,
    raw: parsed,
  });
}
