import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type {
  NarrationStyleId,
  ProviderStatus,
  TtsProviderId,
} from '../src/shared/comicTypes.ts';
import { getNarrationStyle, NARRATION_STYLES } from '../src/shared/narrationStyles.ts';
import { getFreeImageProviderCatalog } from './freeImageProviders.ts';
import { getNewsProviderCatalog } from './newsProviders.ts';
import { getProjectMediaDir, probeAudioDurationSec } from './storage.ts';
import { getApiKeys, withKeyRotation } from './apiKeyPool.ts';
import {
  findTtsCacheEntry,
  materializeTtsCacheEntry,
  resolveProjectMediaFile,
  storeTtsCacheEntry,
  touchTtsCacheEntry,
  type TtsBatchSegmentMeta,
} from './ttsCache.ts';
import {
  autoComputeSceneBoundaries,
  buildWordTimingsForSlice,
  detectAudioSilences,
  sliceAudioSegments,
  type AudioSilenceInterval,
  type BatchSceneInput,
} from './ttsBatchSplit.ts';

// Edge Read Aloud adalah endpoint tidak resmi yang cukup sering menutup
// koneksi sebelum `turn.end` (terutama untuk teks panjang). Karena itu kita:
// 1) memecah narasi menjadi potongan kecil yang aman,
// 2) mengulang tiap potongan beberapa kali dengan jeda, dan
// 3) menulis hasil akhir secara atomik agar tidak ada file 0 byte tertinggal.
const EDGE_TTS_MAX_CHUNK_CHARS = 700;
const EDGE_TTS_MAX_TOTAL_CHARS = 20_000;
const EDGE_TTS_MAX_ATTEMPTS = 4;
const EDGE_TTS_CONNECTION_TIMEOUT_MS = 20_000;
const EDGE_TTS_SYNTHESIS_IDLE_TIMEOUT_MS = 60_000;
const EDGE_TTS_ATTEMPT_TIMEOUT_MS = 120_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeNarrationText(raw: string): string {
  return String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// msedge-tts menempelkan teks langsung ke dalam SSML tanpa escaping.
// Karakter seperti &, <, > akan membuat SSML invalid dan koneksi ditutup.
function escapeSsmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function splitNarrationIntoChunks(text: string, maxChars: number): string[] {
  const sentenceParts =
    text.match(/[^.!?…]+[.!?…]+[)"'”’]*\s*|[^.!?…]+$/g) ?? [text];
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    const value = current.trim();
    if (value) chunks.push(value);
    current = '';
  };

  for (const part of sentenceParts) {
    const sentence = part.trim();
    if (!sentence) continue;

    if (sentence.length > maxChars) {
      flush();
      let buffer = '';
      for (const word of sentence.split(/\s+/)) {
        if (word.length > maxChars) {
          if (buffer) {
            chunks.push(buffer);
            buffer = '';
          }
          for (let i = 0; i < word.length; i += maxChars) {
            chunks.push(word.slice(i, i + maxChars));
          }
          continue;
        }
        const candidate = buffer ? `${buffer} ${word}` : word;
        if (candidate.length > maxChars && buffer) {
          chunks.push(buffer);
          buffer = word;
        } else {
          buffer = candidate;
        }
      }
      if (buffer) chunks.push(buffer);
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChars) {
      flush();
      current = sentence;
    } else {
      current = candidate;
    }
  }

  flush();
  return chunks;
}

function isRetryableEdgeTtsError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (/\b(400|401|403|404)\b/.test(message)) return false;
  if (/voice|locale/i.test(message)) return false;
  return true;
}

interface EdgeWordTiming {
  word: string;
  start: number;
  end: number;
}

async function synthesizeEdgeTtsChunk(
  text: string,
  voice: string,
  prosody?: { rate?: string; pitch?: string; volume?: string }
): Promise<{ buffer: Buffer; words: EdgeWordTiming[] }> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: EDGE_TTS_CONNECTION_TIMEOUT_MS,
    synthesisTimeoutMs: EDGE_TTS_SYNTHESIS_IDLE_TIMEOUT_MS,
  });

  try {
    await tts.setMetadata(
      voice,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      { wordBoundaryEnabled: true }
    );

    const { audioStream, metadataStream } = tts.toStream(escapeSsmlText(text), prosody);
    const buffers: Buffer[] = [];
    const words: EdgeWordTiming[] = [];

    if (metadataStream) {
      metadataStream.on('data', (chunk: Buffer) => {
        try {
          const parsed = JSON.parse(chunk.toString());
          const meta = parsed?.Metadata ?? [];
          for (const item of meta) {
            if (item?.Type !== 'WordBoundary') continue;
            const data = item.Data;
            const offset = Number(data?.Offset ?? 0) / 1e7;
            const duration = Number(data?.Duration ?? 0) / 1e7;
            const word = String(data?.text?.Text ?? '').trim();
            if (word) {
              words.push({ word, start: offset, end: offset + duration });
            }
          }
        } catch {
          // ignore malformed metadata
        }
      });
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };

      timer = setTimeout(() => {
        const error = new Error(
          `Edge TTS melewati batas waktu ${EDGE_TTS_ATTEMPT_TIMEOUT_MS / 1000} detik.`
        );
        audioStream.destroy(error);
        finish(error);
      }, EDGE_TTS_ATTEMPT_TIMEOUT_MS);

      audioStream.on('data', (chunk: Buffer) => {
        buffers.push(Buffer.from(chunk));
      });
      audioStream.once('end', () => finish());
      audioStream.once('error', (error) =>
        finish(error instanceof Error ? error : new Error(String(error)))
      );
      audioStream.once('close', () => {
        if (!settled) {
          finish(
            new Error(
              'Edge TTS menutup stream sebelum sintesis selesai (audio terpotong).'
            )
          );
        }
      });
    });

    const audio = Buffer.concat(buffers);
    if (audio.length === 0) {
      throw new Error('Edge TTS tidak mengembalikan data audio.');
    }
    return { buffer: audio, words };
  } finally {
    tts.close();
  }
}

async function synthesizeEdgeTtsChunkWithRetry(
  text: string,
  voice: string,
  prosody?: { rate?: string; pitch?: string; volume?: string }
): Promise<{ buffer: Buffer; words: { word: string; start: number; end: number }[] }> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= EDGE_TTS_MAX_ATTEMPTS; attempt++) {
    try {
      return await synthesizeEdgeTtsChunk(text, voice, prosody);
    } catch (error) {
      lastError = error;
      if (!isRetryableEdgeTtsError(error) || attempt === EDGE_TTS_MAX_ATTEMPTS) {
        break;
      }
      await delay(1000 * attempt);
    }
  }

  const detail =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `Edge TTS gagal setelah ${EDGE_TTS_MAX_ATTEMPTS} percobaan. ${detail} ` +
      'Periksa koneksi internet server lalu coba lagi; jika tetap gagal, pilih provider TTS lain.'
  );
}

function createGeminiTtsClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getProviderCatalog(): ProviderStatus {
  const hasGemini = getApiKeys('GEMINI_API_KEY').length > 0;
  const hasOpenAi = getApiKeys('OPENAI_API_KEY').length > 0;
  const hasElevenLabs = getApiKeys('ELEVENLABS_API_KEY').length > 0;
  const hasPollinationsKey = getApiKeys('POLLINATIONS_API_KEY').length > 0;
  const hasCloudflare =
    Boolean(process.env.CLOUDFLARE_ACCOUNT_ID?.trim()) &&
    getApiKeys('CLOUDFLARE_API_TOKEN').length > 0;
  const hasHf = getApiKeys('HF_TOKEN').length > 0;
  const hasTogether = getApiKeys('TOGETHER_API_KEY').length > 0;
  const hasSiliconFlow = getApiKeys('SILICONFLOW_API_KEY').length > 0;
  const hasSegmind = getApiKeys('SEGMIND_API_KEY').length > 0;
  const hasNvidia = getApiKeys('NVIDIA_API_KEY').length > 0;

  return {
    tts: [
      {
        id: 'edge-tts',
        label: 'Edge Neural TTS (Gratis · Tanpa Kuota)',
        free: true,
        configured: true,
        quotaLabel: 'Gratis · Tanpa Batas Kuota',
        voices: [
          { id: 'id-ID-GadisNeural', label: 'Indonesia · Gadis (Wanita Natural)' },
          { id: 'id-ID-ArdiNeural', label: 'Indonesia · Ardi (Pria Natural)' },
          { id: 'ms-MY-YasminNeural', label: 'Melayu · Yasmin (Wanita)' },
          { id: 'en-US-AriaNeural', label: 'English · Aria (Natural)' },
          { id: 'en-US-GuyNeural', label: 'English · Guy (Natural)' },
          { id: 'ja-JP-NanamiNeural', label: 'Japanese · Nanami' },
        ],
      },
      {
        id: 'gemini-tts-expressive',
        label: 'Google Gemini TTS · Natural Ekspresif Gratis (Flash TTS)',
        free: true,
        configured: hasGemini,
        quotaLabel: 'Gratis · Terbatas Kuota (Hemat via 1-Batch + Cache Server)',
        keyCount: getApiKeys('GEMINI_API_KEY').length,
        voices: [
          { id: 'Puck', label: 'Puck (Hangat, Natural & Ekspresif)' },
          { id: 'Kore', label: 'Kore (Tegas, Jernih & Ekspresif)' },
          { id: 'Charon', label: 'Charon (Berat, Dalam & Dramatis)' },
          { id: 'Fenrir', label: 'Fenrir (Dokumenter & Berwibawa)' },
          { id: 'Zephyr', label: 'Zephyr (Lembut, Emosional & Puitis)' },
        ],
      },
      {
        id: 'gemini-tts',
        label: 'Google Gemini TTS · Natural Ringan Gratis (Flash Lite)',
        free: true,
        configured: hasGemini,
        quotaLabel: 'Gratis · Terbatas Kuota (Hemat via 1-Batch + Cache Server)',
        keyCount: getApiKeys('GEMINI_API_KEY').length,
        voices: [
          { id: 'Kore', label: 'Kore (Tegas & Jernih)' },
          { id: 'Charon', label: 'Charon (Berat & Dramatis)' },
          { id: 'Puck', label: 'Puck (Hangat & Ekspresif)' },
          { id: 'Fenrir', label: 'Fenrir (Mendalam & Dokumenter)' },
          { id: 'Zephyr', label: 'Zephyr (Lembut & Puitis)' },
        ],
      },
      {
        id: 'openai-tts',
        label: 'OpenAI Neural TTS (tts-1)',
        free: false,
        configured: hasOpenAi,
        keyCount: getApiKeys('OPENAI_API_KEY').length,
        voices: [
          { id: 'onyx', label: 'Onyx (Narator Dalam)' },
          { id: 'nova', label: 'Nova (Jernih & Hangat)' },
          { id: 'alloy', label: 'Alloy (Netral)' },
          { id: 'echo', label: 'Echo (Pria Klasik)' },
          { id: 'shimmer', label: 'Shimmer (Ekspresif)' },
        ],
      },
      {
        id: 'elevenlabs-tts',
        label: 'ElevenLabs Multilingual v2',
        free: false,
        configured: hasElevenLabs,
        keyCount: getApiKeys('ELEVENLABS_API_KEY').length,
        voices: [
          { id: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel (Narator Klasik)' },
          { id: 'pNInz6obpgDQGcFmaJgB', label: 'Adam (Dokumenter Berat)' },
          { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Bella (Dramatis)' },
        ],
      },
    ],
    aiImage: [
      {
        id: 'pollinations-flux',
        label: 'Pollinations · Flux (Gratis · Tanpa Key)',
        free: true,
        configured: true,
        requiresKey: false,
        quotaLabel: 'Gratis · ~1 req/45d per IP',
        keyCount: 0,
      },
      {
        id: 'pollinations-sana',
        label: 'Pollinations · Sana Fast (Gratis · Tanpa Key)',
        free: true,
        configured: true,
        requiresKey: false,
        quotaLabel: 'Gratis · Cepat Tanpa Key',
        keyCount: 0,
      },
      {
        id: 'aihorde',
        label: 'AI Horde / Stable Horde (Gratis · Tanpa Key)',
        free: true,
        configured: true,
        requiresKey: false,
        quotaLabel: 'Gratis · Antrean Komunitas',
        envVar: 'AI_HORDE_API_KEY',
        keyCount: getApiKeys('AI_HORDE_API_KEY').length,
      },
      {
        id: 'pollinations-zimage',
        label: 'Pollinations · Z-Image Turbo (Kuota Harian)',
        free: true,
        configured: hasPollinationsKey,
        requiresKey: true,
        envVar: 'POLLINATIONS_API_KEY',
        quotaLabel: 'Kuota Pollen Harian Gratis',
        keyCount: getApiKeys('POLLINATIONS_API_KEY').length,
      },
      {
        id: 'pollinations-klein',
        label: 'Pollinations · Flux.2 Klein 4B (Kuota Harian)',
        free: true,
        configured: hasPollinationsKey,
        requiresKey: true,
        envVar: 'POLLINATIONS_API_KEY',
        quotaLabel: 'Kuota Pollen Harian Gratis',
        keyCount: getApiKeys('POLLINATIONS_API_KEY').length,
      },
      {
        id: 'pollinations-mai',
        label: 'Pollinations · MAI Image 2.7 (Kuota Harian)',
        free: true,
        configured: hasPollinationsKey,
        requiresKey: true,
        envVar: 'POLLINATIONS_API_KEY',
        quotaLabel: 'Kuota Pollen Harian Gratis',
        keyCount: getApiKeys('POLLINATIONS_API_KEY').length,
      },
      {
        id: 'cloudflare-flux',
        label: 'Cloudflare Workers AI · Flux-1 Schnell',
        free: true,
        configured: hasCloudflare,
        requiresKey: true,
        envVar: 'CLOUDFLARE_API_TOKEN',
        quotaLabel: 'Gratis · 10.000 Neurons/Hari',
        keyCount: getApiKeys('CLOUDFLARE_API_TOKEN').length,
      },
      {
        id: 'huggingface-flux',
        label: 'Hugging Face · FLUX.1 Schnell',
        free: true,
        configured: hasHf,
        requiresKey: true,
        envVar: 'HF_TOKEN',
        quotaLabel: 'Kuota Harian / Bulanan Gratis',
        keyCount: getApiKeys('HF_TOKEN').length,
      },
      {
        id: 'huggingface-sdxl',
        label: 'Hugging Face · SDXL Base 1.0',
        free: true,
        configured: hasHf,
        requiresKey: true,
        envVar: 'HF_TOKEN',
        quotaLabel: 'Kuota Harian / Bulanan Gratis',
        keyCount: getApiKeys('HF_TOKEN').length,
      },
      {
        id: 'together-flux',
        label: 'Together AI · FLUX.1-schnell-Free',
        free: true,
        configured: hasTogether,
        requiresKey: true,
        envVar: 'TOGETHER_API_KEY',
        quotaLabel: 'Gratis · Rate-Limited Tier',
        keyCount: getApiKeys('TOGETHER_API_KEY').length,
      },
      {
        id: 'siliconflow-flux',
        label: 'SiliconFlow · FLUX.1 Schnell',
        free: true,
        configured: hasSiliconFlow,
        requiresKey: true,
        envVar: 'SILICONFLOW_API_KEY',
        quotaLabel: 'Kredit & Kuota Gratis',
        keyCount: getApiKeys('SILICONFLOW_API_KEY').length,
      },
      {
        id: 'segmind-sdxl',
        label: 'Segmind · SDXL 1.0 Fast',
        free: true,
        configured: hasSegmind,
        requiresKey: true,
        envVar: 'SEGMIND_API_KEY',
        quotaLabel: 'Kuota Harian Gratis',
        keyCount: getApiKeys('SEGMIND_API_KEY').length,
      },
      {
        id: 'nvidia-flux',
        label: 'NVIDIA NIM · FLUX.1 Schnell',
        free: true,
        configured: hasNvidia,
        requiresKey: true,
        envVar: 'NVIDIA_API_KEY',
        quotaLabel: 'Kredit Developer Gratis',
        keyCount: getApiKeys('NVIDIA_API_KEY').length,
      },
      {
        id: 'gemini-image',
        label: 'Gemini Image (gemini-3.1-flash-lite-image)',
        free: false,
        configured: hasGemini,
        requiresKey: true,
        envVar: 'GEMINI_API_KEY',
        quotaLabel: 'Kuota Harian / Billing Gemini',
        keyCount: getApiKeys('GEMINI_API_KEY').length,
      },
      {
        id: 'openai-image',
        label: 'OpenAI DALL-E 3',
        free: false,
        configured: hasOpenAi,
        requiresKey: true,
        envVar: 'OPENAI_API_KEY',
        quotaLabel: 'Berbayar (API Key)',
        keyCount: getApiKeys('OPENAI_API_KEY').length,
      },
    ],
    freeImage: getFreeImageProviderCatalog(),
    news: getNewsProviderCatalog(),
    narrationStyles: NARRATION_STYLES.map(({ id, label, shortDesc, badge }) => ({
      id,
      label,
      shortDesc,
      badge,
    })),
    aiWriterConfigured: hasGemini,
    geminiKeyCount: getApiKeys('GEMINI_API_KEY').length,
  };
}

export interface GenerateTtsParams {
  projectId: string;
  sceneId: string;
  text: string;
  provider: TtsProviderId;
  voice: string;
  style?: NarrationStyleId;
  stylePrompt?: string;
}

export interface GenerateTtsResult {
  audioUrl: string;
  durationSec: number;
  provider: TtsProviderId;
  voice: string;
  wordTimings?: Array<{ word: string; start: number; end: number }>;
  /** true bila audio diambil dari cache TTS, bukan disintesis ulang. */
  cached?: boolean;
  cacheKey?: string;
  cachedAt?: string;
}

const DEFAULT_TTS_VOICES: Record<TtsProviderId, string> = {
  'edge-tts': 'id-ID-GadisNeural',
  'gemini-tts': 'Kore',
  'gemini-tts-expressive': 'Puck',
  'openai-tts': 'onyx',
  'elevenlabs-tts': '21m00Tcm4TlvDq8ikWAM',
};

async function generateTtsAudioUncached(
  params: GenerateTtsParams
): Promise<GenerateTtsResult> {
  const cleanText = String(params.text || '').trim();
  if (!cleanText) {
    throw new Error('Teks narasi tidak boleh kosong.');
  }

  const mediaDir = getProjectMediaDir(params.projectId);
  const stamp = Date.now();
  const safeScene = params.sceneId.replace(/[^a-zA-Z0-9_-]/g, '');

  if (params.provider === 'edge-tts') {
    const voice = params.voice || 'id-ID-GadisNeural';
    const styleDef = getNarrationStyle(params.style);
    const normalizedText = normalizeNarrationText(cleanText);

    if (normalizedText.length > EDGE_TTS_MAX_TOTAL_CHARS) {
      throw new Error(
        `Teks narasi terlalu panjang (${normalizedText.length} karakter). ` +
          `Maksimal ${EDGE_TTS_MAX_TOTAL_CHARS} karakter per adegan; pecah narasi menjadi beberapa adegan.`
      );
    }

    const textChunks = splitNarrationIntoChunks(
      normalizedText,
      EDGE_TTS_MAX_CHUNK_CHARS
    );
    const audioParts: Buffer[] = [];
    const allWords: { word: string; start: number; end: number }[] = [];
    let timeOffset = 0;

    for (const chunk of textChunks) {
      const result = await synthesizeEdgeTtsChunkWithRetry(chunk, voice, styleDef.edgeProsody);
      audioParts.push(result.buffer);
      // probe this chunk's duration to offset subsequent word timings
      const tempName = `tts-chunk-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`;
      const tempPath = path.resolve(mediaDir, tempName);
      fs.writeFileSync(tempPath, result.buffer);
      const chunkDur = await probeAudioDurationSec(tempPath);
      fs.rmSync(tempPath, { force: true });
      const dur = chunkDur > 0 ? chunkDur : Math.max(0.2, chunk.split(/\s+/).length * 0.42);
      for (const w of result.words) {
        allWords.push({ word: w.word, start: w.start + timeOffset, end: w.end + timeOffset });
      }
      timeOffset += dur;
    }

    const audioBuffer = Buffer.concat(audioParts);
    if (audioBuffer.length === 0) {
      throw new Error('Edge TTS tidak mengembalikan data audio.');
    }

    const filename = `tts-${safeScene}-${stamp}.mp3`;
    const filePath = path.resolve(mediaDir, filename);
    const tempPath = `${filePath}.part`;

    try {
      fs.writeFileSync(tempPath, audioBuffer);
      fs.renameSync(tempPath, filePath);
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      throw error;
    }

    const durationSec = await probeAudioDurationSec(filePath);
    const finalDuration = durationSec || Math.max(2.5, normalizedText.split(/\s+/).length * 0.42);
    // scale word timings to final duration if needed (keep as is)
    return {
      audioUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      durationSec: finalDuration,
      provider: 'edge-tts',
      voice,
      wordTimings: allWords.length ? allWords : undefined,
    };
  }

  if (params.provider === 'gemini-tts' || params.provider === 'gemini-tts-expressive') {
    if (getApiKeys('GEMINI_API_KEY').length === 0) {
      throw new Error(
        'GEMINI_API_KEY belum dikonfigurasi pada Secrets server. Gunakan Edge Neural TTS (Gratis) atau atur GEMINI_API_KEY.'
      );
    }
    const isExpressive = params.provider === 'gemini-tts-expressive';
    const modelName = isExpressive ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
    const voiceName = params.voice || (isExpressive ? 'Puck' : 'Kore');
    const styleDef = getNarrationStyle(params.style);
    const custom = params.stylePrompt?.trim();
    const expressiveLead = isExpressive
      ? 'Deliver with deeply natural, human-like emotional expression, dynamic intonation, storytelling pacing, and clear breath pauses between sentences.'
      : 'Deliver clearly with natural human cadence and crisp pauses between sentences.';
    const combinedStyle = [expressiveLead, styleDef.geminiStylePrompt, custom]
      .filter(Boolean)
      .join(' ');

    const base64Audio = await withKeyRotation('GEMINI_API_KEY', async (key) => {
      const ttsAi = createGeminiTtsClient(key);
      const response = await ttsAi.models.generateContent({
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: combinedStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!audio) {
        throw new Error('Gemini TTS tidak mengembalikan data audio.');
      }
      return audio;
    });

    const filename = `tts-${safeScene}-${stamp}.wav`;
    const filePath = path.resolve(mediaDir, filename);
    fs.writeFileSync(filePath, Buffer.from(base64Audio, 'base64'));
    const probed = await probeAudioDurationSec(filePath);
    const finalDur = probed || Math.max(2.5, cleanText.split(/\s+/).length * 0.42);
    let wordTimings: Array<{ word: string; start: number; end: number }> | undefined;
    try {
      const detected = await detectAudioSilences(filePath);
      const built = buildWordTimingsForSlice(cleanText, finalDur, detected.silences);
      if (built.length > 0) wordTimings = built;
    } catch {
      wordTimings = buildWordTimingsForSlice(cleanText, finalDur);
    }

    return {
      audioUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      durationSec: finalDur,
      provider: params.provider,
      voice: voiceName,
      wordTimings,
    };
  }

  if (params.provider === 'openai-tts') {
    if (getApiKeys('OPENAI_API_KEY').length === 0) {
      throw new Error(
        'OPENAI_API_KEY belum tersedia di Secrets server. Pilih Edge Neural TTS gratis atau konfigurasikan OPENAI_API_KEY.'
      );
    }
    const voice = params.voice || 'onyx';
    const buf = await withKeyRotation('OPENAI_API_KEY', async (apiKey) => {
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'tts-1',
          voice,
          input: cleanText,
          response_format: 'mp3',
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        const err = new Error(`OpenAI TTS gagal (${res.status}): ${errText.slice(0, 180)}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return Buffer.from(await res.arrayBuffer());
    });
    const filename = `tts-${safeScene}-${stamp}.mp3`;
    const filePath = path.resolve(mediaDir, filename);
    fs.writeFileSync(filePath, buf);
    const durationSec = await probeAudioDurationSec(filePath);

    return {
      audioUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      durationSec,
      provider: 'openai-tts',
      voice,
    };
  }

  if (params.provider === 'elevenlabs-tts') {
    if (getApiKeys('ELEVENLABS_API_KEY').length === 0) {
      throw new Error(
        'ELEVENLABS_API_KEY belum tersedia di Secrets server. Pilih Edge Neural TTS gratis atau konfigurasikan ELEVENLABS_API_KEY.'
      );
    }
    const voiceId = params.voice || '21m00Tcm4TlvDq8ikWAM';
    const buf = await withKeyRotation('ELEVENLABS_API_KEY', async (apiKey) => {
      const res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: cleanText,
            model_id: 'eleven_multilingual_v2',
          }),
        }
      );
      if (!res.ok) {
        const errText = await res.text();
        const err = new Error(`ElevenLabs TTS gagal (${res.status}): ${errText.slice(0, 180)}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return Buffer.from(await res.arrayBuffer());
    });
    const filename = `tts-${safeScene}-${stamp}.mp3`;
    const filePath = path.resolve(mediaDir, filename);
    fs.writeFileSync(filePath, buf);
    const durationSec = await probeAudioDurationSec(filePath);

    return {
      audioUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      durationSec,
      provider: 'elevenlabs-tts',
      voice: voiceId,
    };
  }

  throw new Error('Provider TTS tidak dikenali.');
}

/**
 * Cache TTS: teks + provider + suara + gaya yang sama tidak disintesis ulang.
 * Audio cache disalin ke media proyek, sehingga menghapus entri cache tidak
 * memutus audio yang sudah terpasang pada adegan.
 */
export async function generateTtsAudio(
  params: GenerateTtsParams
): Promise<GenerateTtsResult> {
  const cleanText = String(params.text || '').trim();
  if (!cleanText) {
    throw new Error('Teks narasi tidak boleh kosong.');
  }

  const styleDef = getNarrationStyle(params.style);
  const customStylePrompt = String(params.stylePrompt || '').trim();
  const effectiveCacheStyle = `${styleDef.id}${customStylePrompt ? `|${customStylePrompt}` : ''}`;

  const identity = {
    provider: params.provider,
    voice: params.voice || DEFAULT_TTS_VOICES[params.provider] || 'id-ID-GadisNeural',
    text: cleanText,
    stylePrompt: effectiveCacheStyle,
  };

  const cached = findTtsCacheEntry(identity);
  if (cached) {
    try {
      const materialized = await materializeTtsCacheEntry(
        cached,
        params.projectId,
        params.sceneId
      );
      touchTtsCacheEntry(cached.key);
      return {
        audioUrl: materialized.audioUrl,
        durationSec: cached.durationSec || materialized.durationSec,
        provider: cached.provider,
        voice: cached.voice,
        wordTimings: cached.wordTimings,
        cached: true,
        cacheKey: cached.key,
        cachedAt: cached.createdAt,
      };
    } catch {
      // Cache rusak/tidak terbaca: lanjut sintesis ulang di bawah.
    }
  }

  const generated = await generateTtsAudioUncached({ ...params, ...identity });

  try {
    const entry = storeTtsCacheEntry({
      identity,
      projectId: params.projectId,
      sceneId: params.sceneId,
      sourcePath: resolveProjectMediaFile(params.projectId, generated.audioUrl),
      durationSec: generated.durationSec,
      wordTimings: generated.wordTimings,
    });
    return { ...generated, cached: false, cacheKey: entry.key };
  } catch {
    // Kegagalan menulis cache tidak boleh menggagalkan TTS yang sudah jadi.
    return { ...generated, cached: false };
  }
}

export interface GenerateBatchTtsParams {
  projectId: string;
  scenes: BatchSceneInput[];
  provider: TtsProviderId;
  voice: string;
  style?: NarrationStyleId;
  stylePrompt?: string;
  forceRegenerate?: boolean;
}

export interface GenerateBatchTtsResult {
  masterAudioUrl: string;
  masterDurationSec: number;
  provider: TtsProviderId;
  voice: string;
  cached: boolean;
  cacheKey?: string;
  silences: AudioSilenceInterval[];
  segments: Array<{
    sceneId: string;
    startSec: number;
    endSec: number;
    audioUrl: string;
    durationSec: number;
    snappedToSilence: boolean;
    wordTimings: Array<{ word: string; start: number; end: number }>;
  }>;
}

function buildBatchJoinedText(scenes: BatchSceneInput[]): string {
  // Jeda paragraf & elipsis menghasilkan hening alami (~0.4-0.8s) antar adegan dalam 1 request API
  return scenes
    .map((sc) => {
      const t = normalizeNarrationText(sc.text);
      if (!t) return '';
      return /[.!?…]$/.test(t) ? t : `${t}.`;
    })
    .filter(Boolean)
    .join('\n\n... \n\n');
}

/**
 * Unduh seluruh narasi proyek dalam 1 request TTS batch, simpan master audio di server cache,
 * lalu pecah otomatis per adegan berdasarkan jeda suara & sinkronkan wordTimings.
 */
export async function generateBatchTtsAudio(
  params: GenerateBatchTtsParams
): Promise<GenerateBatchTtsResult> {
  const validScenes = (params.scenes || [])
    .map((sc) => ({
      sceneId: String(sc.sceneId || '').trim(),
      title: sc.title,
      text: String(sc.text || '').trim(),
    }))
    .filter((sc) => sc.sceneId && sc.text.length > 0);

  if (validScenes.length === 0) {
    throw new Error('Tidak ada adegan dengan teks narasi untuk dibuat suara batch.');
  }

  const provider: TtsProviderId = params.provider || 'edge-tts';
  const voice = params.voice || DEFAULT_TTS_VOICES[provider] || 'id-ID-GadisNeural';
  const styleDef = getNarrationStyle(params.style);
  const customStylePrompt = String(params.stylePrompt || '').trim();
  const effectiveCacheStyle = `batch-v1|${styleDef.id}${customStylePrompt ? `|${customStylePrompt}` : ''}`;
  const batchText = buildBatchJoinedText(validScenes);

  const identity = {
    provider,
    voice,
    text: batchText,
    stylePrompt: effectiveCacheStyle,
  };

  let masterAudioUrl = '';
  let masterFilePath = '';
  let masterDurationSec = 0;
  let cached = false;
  let cacheKey: string | undefined;
  let cachedBatchSegments: TtsBatchSegmentMeta[] | undefined;

  const existingCache = !params.forceRegenerate ? findTtsCacheEntry(identity) : null;
  if (existingCache) {
    try {
      const materialized = await materializeTtsCacheEntry(
        existingCache,
        params.projectId,
        'batch-master'
      );
      touchTtsCacheEntry(existingCache.key);
      masterAudioUrl = materialized.audioUrl;
      masterFilePath = materialized.filePath;
      masterDurationSec = existingCache.durationSec || materialized.durationSec;
      cached = true;
      cacheKey = existingCache.key;
      cachedBatchSegments = existingCache.batchSegments;
    } catch {
      // Cache master gagal disalin -> sintesis ulang di bawah
    }
  }

  if (!masterFilePath) {
    const generated = await generateTtsAudioUncached({
      projectId: params.projectId,
      sceneId: 'batch-master',
      text: batchText,
      provider,
      voice,
      style: params.style,
      stylePrompt: customStylePrompt,
    });
    masterAudioUrl = generated.audioUrl;
    masterFilePath = resolveProjectMediaFile(params.projectId, generated.audioUrl);
    masterDurationSec = generated.durationSec;
    cached = false;
  }

  const detected = await detectAudioSilences(masterFilePath);
  const effectiveMasterDur =
    detected.durationSec > 0 ? detected.durationSec : masterDurationSec;

  const canReuseCachedBounds =
    Boolean(cachedBatchSegments) &&
    cachedBatchSegments!.length === validScenes.length &&
    cachedBatchSegments!.every(
      (seg, idx) =>
        seg.sceneId === validScenes[idx].sceneId &&
        seg.endSec > seg.startSec
    );

  const boundaries = canReuseCachedBounds
    ? cachedBatchSegments!.map((seg) => ({
        sceneId: seg.sceneId,
        startSec: seg.startSec,
        endSec: seg.endSec,
        snappedToSilence: true,
      }))
    : autoComputeSceneBoundaries(validScenes, effectiveMasterDur, detected.silences);

  const sliced = await sliceAudioSegments({
    projectId: params.projectId,
    sourcePath: masterFilePath,
    masterDurationSec: effectiveMasterDur,
    masterSilences: detected.silences,
    segments: boundaries.map((b, idx) => ({
      sceneId: validScenes[idx].sceneId,
      text: validScenes[idx].text,
      startSec: b.startSec,
      endSec: b.endSec,
    })),
  });

  const batchSegmentsMeta: TtsBatchSegmentMeta[] = sliced.segments.map((seg, idx) => ({
    sceneId: seg.sceneId,
    title: validScenes[idx]?.title,
    text: validScenes[idx]?.text || '',
    startSec: seg.startSec,
    endSec: seg.endSec,
  }));

  if (!cached) {
    try {
      const savedEntry = storeTtsCacheEntry({
        identity,
        projectId: params.projectId,
        sceneId: `batch-${validScenes.length}-adegan`,
        sourcePath: masterFilePath,
        durationSec: effectiveMasterDur,
        isBatch: true,
        sceneCount: validScenes.length,
        batchSegments: batchSegmentsMeta,
      });
      cacheKey = savedEntry.key;
    } catch {
      // Abaikan error penyimpanan cache agar hasil batch tetap kembali ke user
    }
  }

  return {
    masterAudioUrl,
    masterDurationSec: effectiveMasterDur,
    provider,
    voice,
    cached,
    cacheKey,
    silences: detected.silences,
    segments: sliced.segments.map((seg, idx) => ({
      ...seg,
      snappedToSilence: Boolean(boundaries[idx]?.snappedToSilence),
    })),
  };
}
