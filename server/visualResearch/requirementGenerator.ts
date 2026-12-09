import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import type {
  ResearchEventRecord,
  StructuredSearchQuery,
} from '../../src/shared/visualResearchTypes.ts';
import {
  getApiKeys,
  isRateLimitError,
  isTransientServerError,
  withKeyRotation,
} from '../apiKeyPool.ts';

const QUERY_GEN_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

function extractYearsFromText(text: string | null | undefined): string[] {
  if (!text) return [];
  const matches = text.match(/\b(1[0-9]{3}|20[0-2][0-9])\b/g) || [];
  return Array.from(new Set(matches));
}

export function buildDeterministicSearchQueries(
  event: ResearchEventRecord
): {
  searchQueries: StructuredSearchQuery[];
  positiveKeywords: string[];
  negativeKeywords: string[];
} {
  const queries: StructuredSearchQuery[] = [];
  const seen = new Set<string>();
  const pushQuery = (
    rawQuery: string,
    language: StructuredSearchQuery['language'],
    strategy: string
  ) => {
    const clean = rawQuery.replace(/\s+/g, ' ').trim();
    if (clean.length < 3) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push({ query: clean, language, strategy });
  };

  const years = [
    ...extractYearsFromText(event.exactDate),
    ...extractYearsFromText(event.historicalPeriod),
    ...extractYearsFromText(event.approximateDate),
    ...extractYearsFromText(event.yearLocation),
  ];
  const primaryYear = years[0] || '';
  const location = event.geographicLocation || '';
  const aliases = event.historicalPlaceAliases || [];
  const people = event.peopleInvolved || [];
  const orgs = event.organizationsInvolved || [];

  // 1. Event + Primary Year
  if (event.eventName) {
    pushQuery(
      [event.eventName, primaryYear].filter(Boolean).join(' '),
      'en',
      'event_and_year'
    );
  }

  // 2. Historical Place Alias + Year + Archive terminology
  for (const alias of aliases.slice(0, 2)) {
    pushQuery(
      [alias, primaryYear, 'archival photograph'].filter(Boolean).join(' '),
      'en',
      'historical_alias_archive'
    );
  }

  // 3. People / Organizations + Event/Year
  for (const person of people.slice(0, 2)) {
    pushQuery(
      [person, primaryYear || location].filter(Boolean).join(' '),
      'original',
      'person_and_context'
    );
  }
  for (const org of orgs.slice(0, 2)) {
    pushQuery(
      [org, location || primaryYear, 'historical'].filter(Boolean).join(' '),
      'en',
      'organization_and_period'
    );
  }

  // 4. Required visual subjects & institutional archive queries
  if (event.requiredVisualType.includes('HISTORICAL_MAP') && (aliases[0] || location)) {
    pushQuery(
      [aliases[0] || location, primaryYear, 'historical map'].filter(Boolean).join(' '),
      'en',
      'historical_map'
    );
  }
  if (event.requiredVisualType.includes('ARCHIVAL_DOCUMENT')) {
    pushQuery(
      [event.eventName, primaryYear, 'document treaty archive'].filter(Boolean).join(' '),
      'en',
      'archival_document'
    );
  }

  // 5. Indonesian/Original local context fallback
  if (event.sceneTitle) {
    pushQuery(
      [event.sceneTitle, primaryYear].filter(Boolean).join(' '),
      'id',
      'scene_title_local'
    );
  }
  if (location && primaryYear) {
    pushQuery(`${location} ${primaryYear}`, 'original', 'location_and_year');
  }

  const positiveKeywords = Array.from(
    new Set(
      [
        event.eventName,
        location,
        ...aliases,
        ...people,
        ...orgs,
        ...years,
        ...event.requiredVisualSubject,
      ]
        .flatMap((item) =>
          String(item || '')
            .split(/[\s,;:/()]+/)
            .map((t) => t.trim())
            .filter((t) => t.length >= 3)
        )
        .slice(0, 24)
    )
  );

  const negativeKeywords = Array.from(
    new Set(
      event.excludedVisualContexts
        .map((s) => s.trim())
        .filter((s) => s.length >= 3)
        .slice(0, 12)
    )
  );

  return {
    searchQueries: queries.slice(0, 8),
    positiveKeywords,
    negativeKeywords,
  };
}

export async function generateVisualRequirements(
  event: ResearchEventRecord,
  options?: { customQueries?: string[] }
): Promise<ResearchEventRecord> {
  const custom = (options?.customQueries || [])
    .map((q) => String(q || '').trim())
    .filter((q) => q.length >= 2);

  if (custom.length > 0) {
    const det = buildDeterministicSearchQueries(event);
    const overrideQueries: StructuredSearchQuery[] = [];
    const seenCustom = new Set<string>();
    const addCustom = (q: string, strategy: string) => {
      const clean = q.replace(/\s+/g, ' ').trim();
      if (clean.length < 2) return;
      const key = clean.toLowerCase();
      if (seenCustom.has(key)) return;
      seenCustom.add(key);
      overrideQueries.push({ query: clean, language: 'original', strategy });
    };

    for (const q of custom) {
      addCustom(q, 'user_override');
      const words = q
        .split(/\s+/)
        .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
        .filter((w) => w.length >= 2);
      if (words.length > 4) {
        addCustom(words.slice(0, 4).join(' '), 'user_override_compact');
      }
    }

    const customTokens = Array.from(
      new Set(
        custom.flatMap((q) =>
          q
            .split(/[\s,;:/()]+/)
            .map((t) => t.trim())
            .filter((t) => t.length >= 2)
        )
      )
    );
    const positiveKeywords = Array.from(
      new Set([...customTokens, ...det.positiveKeywords])
    ).slice(0, 28);

    return {
      ...event,
      searchQueries: overrideQueries.slice(0, 6),
      positiveKeywords,
      negativeKeywords: det.negativeKeywords,
      updatedAt: new Date().toISOString(),
    };
  }

  const det = buildDeterministicSearchQueries(event);
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    return {
      ...event,
      searchQueries: det.searchQueries,
      positiveKeywords: det.positiveKeywords,
      negativeKeywords: det.negativeKeywords,
      updatedAt: new Date().toISOString(),
    };
  }

  const prompt = `Buat daftar kueri pencarian arsip foto dan berita yang sangat presisi untuk menemukan dokumentasi nyata (tanpa hasil generik).

Data Peristiwa:
- Nama Peristiwa: ${event.eventName}
- Deskripsi: ${event.eventDescription}
- Periode/Tanggal: ${event.exactDate || event.historicalPeriod || event.approximateDate || 'Tidak spesifik'}
- Lokasi & Alias Sejarah: ${[event.geographicLocation, ...event.historicalPlaceAliases].filter(Boolean).join(', ') || 'Tidak spesifik'}
- Tokoh Terlibat: ${event.peopleInvolved.join(', ') || '-'}
- Organisasi Terlibat: ${event.organizationsInvolved.join(', ') || '-'}
- Jenis Visual Dibutuhkan: ${event.requiredVisualType.join(', ')}
- Konteks Dilarang: ${event.excludedVisualContexts.join(', ') || '-'}

Tugas:
1. Hasilkan 5–7 kueri ringkas (2–6 kata per kueri) yang memadukan:
   - Nama peristiwa + tahun/rentang tahun
   - Nama historis wilayah / terminologi asli periode tersebut (mis. "Netherlands New Guinea 1962", "New York Agreement 1962", "Irian Barat 1962")
   - Tokoh/organisasi terlibat + kata kunci arsip ("photograph", "archive", "collection", "map", "document")
   - Kombinasi bahasa Inggris (wajib untuk Wikimedia/LOC/Europeana), Indonesia (untuk arsip/berita lokal), dan istilah asli.
2. Hasilkan positive_keywords (istilah kunci untuk verifikasi konteks) dan negative_keywords (istilah anakronisme/pengecualian untuk mendeteksi gambar salah).`;

  try {
    let response: GenerateContentResponse | null = null;
    for (let i = 0; i < QUERY_GEN_MODELS.length; i += 1) {
      const model = QUERY_GEN_MODELS[i];
      try {
        response = await withKeyRotation('GEMINI_API_KEY', async (apiKey) => {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          return ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              systemInstruction:
                'Hasilkan kueri riset foto arsip sejarah dan berita yang ringkas, faktual, multi-bahasa dalam JSON.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  queries: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        query: { type: Type.STRING },
                        language: { type: Type.STRING },
                        strategy: { type: Type.STRING },
                      },
                      required: ['query', 'language', 'strategy'],
                    },
                  },
                  positive_keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  negative_keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['queries', 'positive_keywords', 'negative_keywords'],
              },
            },
          });
        });
        break;
      } catch (err) {
        const canFallback =
          i < QUERY_GEN_MODELS.length - 1 &&
          (isTransientServerError(err) || isRateLimitError(err));
        if (!canFallback) throw err;
      }
    }

    const parsed = JSON.parse((response?.text ?? '{}').trim()) as {
      queries?: Array<{ query?: string; language?: string; strategy?: string }>;
      positive_keywords?: string[];
      negative_keywords?: string[];
    };

    const merged: StructuredSearchQuery[] = [];
    const seen = new Set<string>();
    const addQ = (q: string, lang: StructuredSearchQuery['language'], strat: string) => {
      const clean = q.replace(/\s+/g, ' ').trim();
      if (clean.length < 3) return;
      const k = clean.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      merged.push({ query: clean, language: lang, strategy: strat });
    };

    for (const item of parsed.queries || []) {
      if (!item?.query) continue;
      const lang: StructuredSearchQuery['language'] =
        item.language === 'id' || item.language === 'original' ? item.language : 'en';
      addQ(item.query, lang, item.strategy || 'ai_generated');
    }
    for (const item of det.searchQueries) {
      addQ(item.query, item.language, item.strategy);
    }

    const positiveKeywords = Array.from(
      new Set([
        ...(Array.isArray(parsed.positive_keywords) ? parsed.positive_keywords : []),
        ...det.positiveKeywords,
      ])
    )
      .map((s) => String(s).trim())
      .filter((s) => s.length >= 2)
      .slice(0, 28);

    const negativeKeywords = Array.from(
      new Set([
        ...(Array.isArray(parsed.negative_keywords) ? parsed.negative_keywords : []),
        ...det.negativeKeywords,
      ])
    )
      .map((s) => String(s).trim())
      .filter((s) => s.length >= 2)
      .slice(0, 16);

    return {
      ...event,
      searchQueries: merged.slice(0, 8),
      positiveKeywords,
      negativeKeywords,
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      ...event,
      searchQueries: det.searchQueries,
      positiveKeywords: det.positiveKeywords,
      negativeKeywords: det.negativeKeywords,
      updatedAt: new Date().toISOString(),
    };
  }
}
