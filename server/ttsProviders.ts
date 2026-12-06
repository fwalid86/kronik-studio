import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { ProviderStatus, TtsProviderId } from '../src/shared/comicTypes.ts';
import { getProjectMediaDir, probeAudioDurationSec } from './storage.ts';
import { getApiKeys, withKeyRotation } from './apiKeyPool.ts';
import {
  findTtsCacheEntry,
  materializeTtsCacheEntry,
  resolveProjectMediaFile,
  storeTtsCacheEntry,
  touchTtsCacheEntry,
} from './ttsCache.ts';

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
  voice: string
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

    const { audioStream, metadataStream } = tts.toStream(escapeSsmlText(text));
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
  voice: string
): Promise<{ buffer: Buffer; words: { word: string; start: number; end: number }[] }> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= EDGE_TTS_MAX_ATTEMPTS; attempt++) {
    try {
      return await synthesizeEdgeTtsChunk(text, voice);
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

  return {
    tts: [
      {
        id: 'edge-tts',
        label: 'Edge Neural TTS (Gratis · Tanpa Kuota)',
        free: true,
        configured: true,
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
        id: 'gemini-tts',
        label: 'Gemini Studio TTS (gemini-3.8-flash-lite-tts)',
        free: false,
        configured: hasGemini,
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
        label: 'Flux Comic Generator (Gratis · Tanpa Kuota)',
        free: true,
        configured: true,
        keyCount: 0,
      },
      {
        id: 'gemini-image',
        label: 'Gemini Image (gemini-3.1-flash-lite-image)',
        free: false,
        configured: hasGemini,
        keyCount: getApiKeys('GEMINI_API_KEY').length,
      },
      {
        id: 'openai-image',
        label: 'OpenAI DALL-E 3',
        free: false,
        configured: hasOpenAi,
        keyCount: getApiKeys('OPENAI_API_KEY').length,
      },
    ],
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
      const result = await synthesizeEdgeTtsChunkWithRetry(chunk, voice);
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

  if (params.provider === 'gemini-tts') {
    if (getApiKeys('GEMINI_API_KEY').length === 0) {
      throw new Error(
        'GEMINI_API_KEY belum dikonfigurasi pada Secrets server. Gunakan Edge Neural TTS (Gratis) atau atur GEMINI_API_KEY.'
      );
    }
    const voiceName = params.voice || 'Kore';
    const base64Audio = await withKeyRotation('GEMINI_API_KEY', async (key) => {
      const ttsAi = createGeminiTtsClient(key);
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style:
                    params.stylePrompt ||
                    'Dramatic historical documentary narrator in Indonesian, warm and clear',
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
    const durationSec = await probeAudioDurationSec(filePath);

    return {
      audioUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      durationSec: durationSec || Math.max(2.5, cleanText.split(/\s+/).length * 0.42),
      provider: 'gemini-tts',
      voice: voiceName,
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

  const identity = {
    provider: params.provider,
    voice: params.voice || DEFAULT_TTS_VOICES[params.provider] || 'id-ID-GadisNeural',
    text: cleanText,
    stylePrompt: params.stylePrompt,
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
