import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentResponse } from '@google/genai';
import type {
  AiImageProviderId,
  AspectRatioMode,
  ComicProject,
  NarrationStyleId,
  NewsKronikMode,
  NewsStoryboardSource,
  NewsTrendRadar,
  ObjectBorderStyle,
  TtsProviderId,
  VisualSourceMode,
  VisualStoryContext,
} from '../src/shared/comicTypes.ts';
import {
  interpretQuickPromptDirectives,
  type QuickPromptDirectives,
} from '../src/shared/quickPromptDirectives.ts';
import {
  buildLocalSocialCaption,
  type SocialCaptionResult,
  type SocialPlatform,
} from '../src/shared/socialCaption.ts';
import type { AiSceneCuePlanResult } from '../src/shared/quickShotPlanner.ts';
import { getNarrationStyle, NARRATION_STYLES } from '../src/shared/narrationStyles.ts';
import { getProjectMediaDir } from './storage.ts';
import {
  getApiKeys,
  isRateLimitError,
  isTransientServerError,
  withKeyRotation,
} from './apiKeyPool.ts';

const GEMINI_TEXT_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const GEMINI_TEXT_TIMEOUT_MS = 45_000;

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

function withRequestTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Permintaan model ${model} melebihi batas waktu (${Math.round(ms / 1000)}s).`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateContentWithModelFallback(
  runWithModel: (ai: GoogleGenAI, model: string) => Promise<GenerateContentResponse>,
  onStatus?: (message: string) => void
): Promise<GenerateContentResponse> {
  let lastError: unknown;
  for (let i = 0; i < GEMINI_TEXT_MODELS.length; i += 1) {
    const model = GEMINI_TEXT_MODELS[i];
    try {
      return await withKeyRotation(
        'GEMINI_API_KEY',
        async (key) =>
          withRequestTimeout(
            runWithModel(createGeminiClient(key), model),
            GEMINI_TEXT_TIMEOUT_MS,
            model
          ),
        onStatus
      );
    } catch (err) {
      lastError = err;
      const canFallback =
        i < GEMINI_TEXT_MODELS.length - 1 &&
        (isTransientServerError(err) || isRateLimitError(err));
      if (!canFallback) {
        throw err;
      }
      const nextModel = GEMINI_TEXT_MODELS[i + 1];
      onStatus?.(
        `Model ${model} sedang mengalami lonjakan trafik (503/limit), beralih ke ${nextModel}...`
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export interface GenerateComicImageParams {
  projectId: string;
  sceneId: string;
  narrationText: string;
  customVisualPrompt?: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  provider: AiImageProviderId;
  storyContext?: VisualStoryContext;
}

const POLLINATIONS_MAX_ATTEMPTS = 3;
const POLLINATIONS_ATTEMPT_TIMEOUT_MS = 60_000;
const POLLINATIONS_MAX_BACKOFF_MS = 30_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pollinations membatasi permintaan gambar anonim per IP (satu gambar sekaligus)
 * dan membalas 429/503 saat antreannya penuh. Kunci URL tetap sama di setiap
 * percobaan (seed tidak diubah) agar percobaan ulang menunggu generasi yang
 * sedang berjalan atau menerima hasil cache, bukan memulai generasi baru.
 */
async function fetchPollinationsImage(url: string): Promise<Buffer> {
  let lastStatus: number | null = null;
  let lastDetail = '';

  for (let attempt = 1; attempt <= POLLINATIONS_MAX_ATTEMPTS; attempt += 1) {
    let retryAfterMs = Math.min(2_000 * attempt, 8_000);
    let res: Response | null = null;

    try {
      res = await fetch(url, {
        signal: AbortSignal.timeout(POLLINATIONS_ATTEMPT_TIMEOUT_MS),
      });
    } catch {
      // Jaringan/waktu tunggu habis: perlakukan sebagai kegagalan sementara.
    }

    if (res?.ok) {
      return Buffer.from(await res.arrayBuffer());
    }

    lastStatus = res?.status ?? null;
    if (res) {
      const body = await res.text().catch(() => '');
      lastDetail = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

      // 4xx selain 408/429 tidak akan berubah bila diulang (mis. 401, 422).
      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (!retryable) {
        throw new Error(
          `Pollinations AI menolak permintaan (status ${res.status})${lastDetail ? `: ${lastDetail}` : '.'}`
        );
      }

      const retryAfter = Number(res.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) {
        retryAfterMs = Math.min(retryAfter * 1000, POLLINATIONS_MAX_BACKOFF_MS);
      }
    }

    if (attempt === POLLINATIONS_MAX_ATTEMPTS) break;
    await sleep(retryAfterMs);
  }

  if (lastStatus === null) {
    throw new Error(
      'Pollinations AI tidak merespons (jaringan bermasalah atau waktu tunggu habis). Coba lagi, atau gunakan provider Gemini Image.'
    );
  }
  throw new Error(
    `Pollinations AI sedang tidak tersedia (status ${lastStatus}) setelah ${POLLINATIONS_MAX_ATTEMPTS} percobaan. Server gratis mereka membatasi satu gambar per IP setiap ~45 detik — tunggu sebentar lalu coba lagi, atau gunakan provider Gemini Image.${lastDetail ? ` Detail: ${lastDetail}` : ''}`
  );
}

const VALID_AI_IMAGE_PROVIDERS = new Set<AiImageProviderId>([
  'pollinations-flux',
  'pollinations-sana',
  'aihorde',
  'pollinations-zimage',
  'pollinations-klein',
  'pollinations-mai',
  'cloudflare-flux',
  'huggingface-flux',
  'huggingface-sdxl',
  'together-flux',
  'siliconflow-flux',
  'segmind-sdxl',
  'nvidia-flux',
  'gemini-image',
  'openai-image',
]);

function normalizeImageProvider(provider: string | undefined): AiImageProviderId {
  if (provider && VALID_AI_IMAGE_PROVIDERS.has(provider as AiImageProviderId)) {
    return provider as AiImageProviderId;
  }
  return 'pollinations-flux';
}

function saveGeneratedImageBuffer(
  buf: Buffer,
  contentType: string,
  projectId: string,
  mediaDir: string,
  safeScene: string,
  stamp: number
): string {
  const lower = contentType.toLowerCase();
  const ext = lower.includes('png') ? 'png' : lower.includes('webp') ? 'webp' : 'jpg';
  const filename = `ai-${safeScene}-${stamp}.${ext}`;
  const filePath = path.resolve(mediaDir, filename);
  fs.writeFileSync(filePath, buf);
  return `/api/media/${encodeURIComponent(projectId)}/${encodeURIComponent(filename)}`;
}

async function generateWithPollinations(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number,
  model: 'flux' | 'sana' = 'flux'
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  const width = params.aspectRatio === '9:16' ? (model === 'sana' ? 576 : 768) : (model === 'sana' ? 1024 : 1344);
  const height = params.aspectRatio === '9:16' ? (model === 'sana' ? 1024 : 1344) : (model === 'sana' ? 576 : 768);
  const seed = Math.floor(Math.random() * 999999);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(
    fullPrompt
  )}?width=${width}&height=${height}&nologo=true&seed=${seed}&model=${model}`;

  const buf = await fetchPollinationsImage(url);
  const providerId: AiImageProviderId = model === 'sana' ? 'pollinations-sana' : 'pollinations-flux';
  return {
    imageUrl: saveGeneratedImageBuffer(buf, 'image/jpeg', params.projectId, mediaDir, safeScene, stamp),
    provider: providerId,
  };
}

async function generateWithPollinationsGenApi(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number,
  model: 'zimage' | 'flux-klein' | 'mai-image-2.7',
  providerId: AiImageProviderId
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (getApiKeys('POLLINATIONS_API_KEY').length === 0) {
    throw new Error(
      'POLLINATIONS_API_KEY belum diisi di Secrets server (dapatkan gratis dengan kuota Pollen harian di enter.pollinations.ai).'
    );
  }
  const width = params.aspectRatio === '9:16' ? 768 : 1344;
  const height = params.aspectRatio === '9:16' ? 1344 : 768;
  const seed = Math.floor(Math.random() * 999999);
  const { buf, contentType } = await withKeyRotation('POLLINATIONS_API_KEY', async (apiKey) => {
    const url = `https://gen.pollinations.ai/image/${encodeURIComponent(
      fullPrompt
    )}?model=${encodeURIComponent(model)}&width=${width}&height=${height}&nologo=true&seed=${seed}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Pollinations Pollen API gagal (${res.status}): ${txt.slice(0, 160)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return {
      buf: Buffer.from(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    };
  });
  return {
    imageUrl: saveGeneratedImageBuffer(buf, contentType, params.projectId, mediaDir, safeScene, stamp),
    provider: providerId,
  };
}

async function generateWithAiHorde(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  const keys = getApiKeys('AI_HORDE_API_KEY');
  const apiKey = keys[0] || '0000000000';
  // Kelipatan 64 sesuai batas Stable Horde anonim (<= 1024px)
  const width = params.aspectRatio === '9:16' ? 512 : 896;
  const height = params.aspectRatio === '9:16' ? 896 : 512;

  const submitRes = await fetch('https://stablehorde.net/api/v2/generate/async', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: apiKey,
      'Client-Agent': 'KronikStudio:1.0:kronik.studio',
    },
    body: JSON.stringify({
      prompt: fullPrompt,
      params: {
        width,
        height,
        steps: 22,
        n: 1,
        sampler_name: 'k_euler_a',
      },
      nsfw: false,
      censor_nsfw: true,
      r2: true,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!submitRes.ok) {
    const txt = await submitRes.text().catch(() => '');
    throw new Error(`AI Horde menolak permintaan (${submitRes.status}): ${txt.slice(0, 160)}`);
  }
  const submitted = (await submitRes.json()) as { id?: string };
  if (!submitted.id) {
    throw new Error('AI Horde tidak mengembalikan ID antrean.');
  }

  const startedAt = Date.now();
  const maxWaitMs = 55_000;
  while (Date.now() - startedAt < maxWaitMs) {
    await sleep(2500);
    const checkRes = await fetch(
      `https://stablehorde.net/api/v2/generate/check/${encodeURIComponent(submitted.id)}`,
      { headers: { 'Client-Agent': 'KronikStudio:1.0:kronik.studio' }, signal: AbortSignal.timeout(10_000) }
    );
    if (!checkRes.ok) continue;
    const check = (await checkRes.json()) as { done?: boolean; faulted?: boolean };
    if (check.faulted) {
      throw new Error('AI Horde mengalami kegagalan saat memproses antrean gambar.');
    }
    if (check.done) break;
  }

  const statusRes = await fetch(
    `https://stablehorde.net/api/v2/generate/status/${encodeURIComponent(submitted.id)}`,
    { headers: { 'Client-Agent': 'KronikStudio:1.0:kronik.studio' }, signal: AbortSignal.timeout(15_000) }
  );
  if (!statusRes.ok) {
    throw new Error(`AI Horde gagal membaca hasil (${statusRes.status}).`);
  }
  const statusJson = (await statusRes.json()) as {
    done?: boolean;
    generations?: Array<{ img?: string }>;
  };
  const imgData = statusJson.generations?.[0]?.img;
  if (!statusJson.done || !imgData) {
    throw new Error('Antrean AI Horde sedang penuh (batas waktu tercapai). Coba lagi atau pilih provider lain.');
  }

  let buf: Buffer;
  let contentType = 'image/webp';
  if (imgData.startsWith('http')) {
    const dl = await fetch(imgData, { signal: AbortSignal.timeout(15_000) });
    if (!dl.ok) throw new Error(`Gagal mengunduh gambar dari AI Horde (${dl.status}).`);
    contentType = dl.headers.get('content-type') || 'image/webp';
    buf = Buffer.from(await dl.arrayBuffer());
  } else {
    buf = Buffer.from(imgData, 'base64');
  }

  return {
    imageUrl: saveGeneratedImageBuffer(buf, contentType, params.projectId, mediaDir, safeScene, stamp),
    provider: 'aihorde',
  };
}

async function generateWithCloudflareFlux(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  if (!accountId || getApiKeys('CLOUDFLARE_API_TOKEN').length === 0) {
    throw new Error(
      'CLOUDFLARE_ACCOUNT_ID dan CLOUDFLARE_API_TOKEN belum diisi di Secrets server (kuota gratis 10.000 Neurons/hari).'
    );
  }
  const { buf, contentType } = await withKeyRotation('CLOUDFLARE_API_TOKEN', async (token) => {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt: fullPrompt, num_steps: 6 }),
        signal: AbortSignal.timeout(45_000),
      }
    );
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Cloudflare AI gagal (${res.status}): ${txt.slice(0, 160)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const ctype = res.headers.get('content-type') || '';
    if (ctype.includes('application/json')) {
      const json = (await res.json()) as { result?: { image?: string } };
      const b64 = json?.result?.image;
      if (!b64) throw new Error('Cloudflare AI tidak mengembalikan gambar.');
      return { buf: Buffer.from(b64, 'base64'), contentType: 'image/jpeg' };
    }
    return { buf: Buffer.from(await res.arrayBuffer()), contentType: ctype || 'image/png' };
  });
  return {
    imageUrl: saveGeneratedImageBuffer(buf, contentType, params.projectId, mediaDir, safeScene, stamp),
    provider: 'cloudflare-flux',
  };
}

async function generateWithHuggingFace(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number,
  modelId: 'black-forest-labs/FLUX.1-schnell' | 'stabilityai/stable-diffusion-xl-base-1.0',
  providerId: AiImageProviderId
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (getApiKeys('HF_TOKEN').length === 0) {
    throw new Error(
      'HF_TOKEN belum diisi di Secrets server (dapatkan gratis di huggingface.co/settings/tokens).'
    );
  }
  const width = params.aspectRatio === '9:16' ? 768 : 1024;
  const height = params.aspectRatio === '9:16' ? 1024 : 768;
  const { buf, contentType } = await withKeyRotation('HF_TOKEN', async (token) => {
    const res = await fetch(`https://router.huggingface.co/hf-inference/models/${modelId}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: fullPrompt,
        parameters: { width, height },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Hugging Face gagal (${res.status}): ${txt.slice(0, 160)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return {
      buf: Buffer.from(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    };
  });
  return {
    imageUrl: saveGeneratedImageBuffer(buf, contentType, params.projectId, mediaDir, safeScene, stamp),
    provider: providerId,
  };
}

async function generateWithOpenAiCompatibleImage(
  endpoint: string,
  envKey: 'TOGETHER_API_KEY' | 'SILICONFLOW_API_KEY',
  model: string,
  providerId: AiImageProviderId,
  providerName: string,
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (getApiKeys(envKey).length === 0) {
    throw new Error(`${envKey} belum diisi di Secrets server untuk ${providerName}.`);
  }
  const width = params.aspectRatio === '9:16' ? 768 : 1024;
  const height = params.aspectRatio === '9:16' ? 1024 : 768;
  const { buf, contentType } = await withKeyRotation(envKey, async (apiKey) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        prompt: fullPrompt,
        width,
        height,
        ...(envKey === 'SILICONFLOW_API_KEY' ? { image_size: `${width}x${height}` } : {}),
        n: 1,
        response_format: 'b64_json',
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`${providerName} gagal (${res.status}): ${txt.slice(0, 160)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = json?.data?.[0];
    if (first?.b64_json) {
      return { buf: Buffer.from(first.b64_json, 'base64'), contentType: 'image/png' };
    }
    if (first?.url) {
      const dl = await fetch(first.url, { signal: AbortSignal.timeout(15_000) });
      if (!dl.ok) throw new Error(`Gagal mengunduh hasil ${providerName}.`);
      return {
        buf: Buffer.from(await dl.arrayBuffer()),
        contentType: dl.headers.get('content-type') || 'image/jpeg',
      };
    }
    throw new Error(`${providerName} tidak mengembalikan gambar.`);
  });
  return {
    imageUrl: saveGeneratedImageBuffer(buf, contentType, params.projectId, mediaDir, safeScene, stamp),
    provider: providerId,
  };
}

async function generateWithSegmindSdxl(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (getApiKeys('SEGMIND_API_KEY').length === 0) {
    throw new Error('SEGMIND_API_KEY belum diisi di Secrets server (kuota harian gratis di segmind.com).');
  }
  const imgWidth = params.aspectRatio === '9:16' ? 768 : 1024;
  const imgHeight = params.aspectRatio === '9:16' ? 1024 : 768;
  const { buf, contentType } = await withKeyRotation('SEGMIND_API_KEY', async (apiKey) => {
    const res = await fetch('https://api.segmind.com/v1/sdxl1.0-txt2img', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: fullPrompt,
        negative_prompt: 'text, watermark, signature, blurry, low quality, speech bubble',
        samples: 1,
        scheduler: 'UniPC',
        num_inference_steps: 25,
        guidance_scale: 7.5,
        img_width: imgWidth,
        img_height: imgHeight,
        base64: false,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Segmind gagal (${res.status}): ${txt.slice(0, 160)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return {
      buf: Buffer.from(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    };
  });
  return {
    imageUrl: saveGeneratedImageBuffer(buf, contentType, params.projectId, mediaDir, safeScene, stamp),
    provider: 'segmind-sdxl',
  };
}

async function generateWithNvidiaFlux(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (getApiKeys('NVIDIA_API_KEY').length === 0) {
    throw new Error('NVIDIA_API_KEY belum diisi di Secrets server (kredit gratis build.nvidia.com).');
  }
  const width = params.aspectRatio === '9:16' ? 768 : 1024;
  const height = params.aspectRatio === '9:16' ? 1024 : 768;
  const buf = await withKeyRotation('NVIDIA_API_KEY', async (apiKey) => {
    const res = await fetch('https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        prompt: fullPrompt,
        width,
        height,
        steps: 4,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`NVIDIA NIM gagal (${res.status}): ${txt.slice(0, 160)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const json = (await res.json()) as {
      artifacts?: Array<{ base64?: string }>;
      image?: string;
    };
    const b64 = json?.artifacts?.[0]?.base64 || json?.image;
    if (!b64) throw new Error('NVIDIA NIM tidak mengembalikan data gambar.');
    return Buffer.from(b64, 'base64');
  });
  return {
    imageUrl: saveGeneratedImageBuffer(buf, 'image/jpeg', params.projectId, mediaDir, safeScene, stamp),
    provider: 'nvidia-flux',
  };
}

async function generateWithGeminiImage(
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi di Secrets. Gunakan provider gratis Pollinations/AI Horde atau atur GEMINI_API_KEY.'
    );
  }

  const { foundBase64, foundMime } = await withKeyRotation(
    'GEMINI_API_KEY',
    async (key) => {
      const ai = createGeminiClient(key);
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [{ text: fullPrompt }],
        },
        config: {
          imageConfig: {
            aspectRatio: params.aspectRatio,
          },
        },
      });

      let foundBase64: string | null = null;
      let foundMime = 'image/png';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if ((part as { thought?: boolean }).thought) continue;
        if (part.inlineData?.data) {
          foundBase64 = part.inlineData.data;
          foundMime = part.inlineData.mimeType ?? 'image/png';
          break;
        }
      }

      if (!foundBase64) {
        throw new Error('Gemini Image tidak mengembalikan gambar.');
      }
      return { foundBase64, foundMime };
    }
  );

  return {
    imageUrl: saveGeneratedImageBuffer(
      Buffer.from(foundBase64, 'base64'),
      foundMime,
      params.projectId,
      mediaDir,
      safeScene,
      stamp
    ),
    provider: 'gemini-image',
  };
}

function hasAmbiguousPronounsOrFragments(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 10) return true;
  return /\b(?:ia|dia|beliau|mereka|kalian|kami|kita|nya|ini|itu|tersebut|di sana|di sini|tempat itu|benda itu|orang itu|hal itu|hal ini|kejadian itu|suasana itu|he|she|they|them|it|this|that|there|here|someone|something)\b/i.test(
    text
  );
}

export function buildDeterministicContextualPrompt(params: {
  subject: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  storyContext?: VisualStoryContext;
}): { finalPrompt: string; resolvedSubject: string } {
  const subject = params.subject.trim();
  const ctx = params.storyContext;
  const parts: string[] = [];

  if (ctx) {
    const storyFacts = [
      ctx.projectTitle ? `Story "${ctx.projectTitle}"` : '',
      ctx.yearLocation ? `Era/Location: ${ctx.yearLocation}` : '',
      ctx.sceneTitle ? `Scene: ${ctx.sceneTitle}` : '',
    ].filter(Boolean);
    if (storyFacts.length > 0) {
      parts.push(storyFacts.join(', ') + '.');
    }
    if (ctx.layerRole === 'object') {
      parts.push(
        `Focused foreground subject/artifact${ctx.layerName ? ` (${ctx.layerName})` : ''}, clean isolated subject composition.`
      );
    } else if (ctx.layerRole === 'background') {
      parts.push('Cinematic environment and setting backdrop.');
    }
  }

  parts.push(`Moment to depict: ${subject}.`);

  const fullScene = ctx?.fullSceneNarration?.trim();
  const isDifferentFromFull =
    Boolean(fullScene) &&
    fullScene!.toLowerCase() !== subject.toLowerCase() &&
    !subject.toLowerCase().includes(fullScene!.toLowerCase());
  if (fullScene && (isDifferentFromFull || hasAmbiguousPronounsOrFragments(subject))) {
    parts.push(`Full scene context (for characters, era, and setting accuracy): ${fullScene}.`);
  }
  if (ctx?.prevSceneSummary && hasAmbiguousPronounsOrFragments(subject)) {
    parts.push(`Preceding story context: ${ctx.prevSceneSummary}.`);
  }

  const resolvedSubject = parts.join(' ').trim();
  const finalPrompt = `${params.stylePrompt}. ${resolvedSubject} Framing suited for ${params.aspectRatio}, rich atmospheric depth, sharp focal subject, no embedded text, no speech bubbles, no watermarks.`;
  return { finalPrompt, resolvedSubject };
}

export async function resolveContextAwareImagePrompt(params: {
  subject: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  storyContext?: VisualStoryContext;
  preferLlm?: boolean;
}): Promise<{
  finalPrompt: string;
  resolvedSubject: string;
  contextSource: 'gemini' | 'context-stitcher' | 'direct';
}> {
  const subject = params.subject.trim();
  const ctx = params.storyContext;
  const hasMeaningfulContext = Boolean(
    ctx &&
      (ctx.projectTitle ||
        ctx.yearLocation ||
        ctx.sceneTitle ||
        ctx.fullSceneNarration ||
        ctx.prevSceneSummary ||
        ctx.nextSceneSummary ||
        ctx.shotNarration ||
        ctx.layerRole)
  );

  if (!hasMeaningfulContext) {
    return {
      finalPrompt: `${params.stylePrompt}. Scene depiction: ${subject}. Framing suited for ${params.aspectRatio}, rich atmospheric depth, sharp focal subject, no embedded text, no speech bubbles, no watermarks.`,
      resolvedSubject: subject,
      contextSource: 'direct',
    };
  }

  const fallback = buildDeterministicContextualPrompt(params);

  if (params.preferLlm !== false && getApiKeys('GEMINI_API_KEY').length > 0) {
    try {
      const response = await generateContentWithModelFallback(async (ai, model) =>
        ai.models.generateContent({
          model,
          contents: `Kamu adalah Visual Continuity Director untuk generator gambar AI.
Tugasmu mengubah deskripsi visual mentah / potongan subtitle / narasi pendek menjadi SATU prompt gambar bahasa Inggris yang 100% spesifik, kaya detail visual, akurat zaman & lokasi, serta bebas ambiguitas kata ganti ("ia", "dia", "mereka", "tempat itu", "benda itu", "pintu tersebut").

DATA KONTEKS LENGKAP CERITA:
- Judul Proyek: ${ctx?.projectTitle || '-'}
- Subjudul / Topik: ${ctx?.projectSubtitle || '-'}
- Adegan ${ctx?.sceneIndex && ctx?.totalScenes ? `${ctx.sceneIndex}/${ctx.totalScenes}` : ''}: ${ctx?.sceneTitle || '-'}
- Era / Waktu & Lokasi: ${ctx?.yearLocation || '-'}
- Ringkasan Adegan Sebelumnya: ${ctx?.prevSceneSummary || '-'}
- Narasi Utuh Adegan Ini: ${ctx?.fullSceneNarration || '-'}
- Ringkasan Adegan Sesudahnya: ${ctx?.nextSceneSummary || '-'}
- Potongan Narasi/Subtitle Shot Saat Ini: ${ctx?.shotNarration || '-'}
- Peran Layer: ${ctx?.layerRole === 'object' ? 'OBJEK MELAYANG / FOKUS SUBJEK (potret tokoh, benda bukti, artefak, atau detail utama yang bersih dan terisolasi dengan komposisi tegas)' : ctx?.layerRole === 'background' ? 'LATAR ADEGAN FULL-SCREEN (lingkungan, suasana, arsitektur, pencahayaan)' : 'Umum'}
- Nama Layer: ${ctx?.layerName || '-'}
- Gaya Proyek: ${params.stylePrompt}
- Rasio Kanvas: ${params.aspectRatio}

INPUT VISUAL / SUBTITLE YANG INGIN DIGAMBAR:
"${subject}"

ATURAN KETAT:
1. Ganti semua kata ganti/rujukan samar ("ia", "mereka", "nya", "benda itu", "tempat itu") menjadi subjek nyata, pakaian/seragam/ciri fisik, objek, dan latar era yang tepat berdasarkan Narasi Utuh & Konteks Cerita!
2. Jika INPUT sudah menyebut detail konkret dari pengguna, PERTAHANKAN detail itu dan perkaya dengan latar era/lokasi/karakter yang konsisten — JANGAN bertentangan dengan input pengguna.
3. Tulis prompt gambar dalam BAHASA INGGRIS (50–90 kata), langsung menggambarkan apa yang terlihat kamera (komposisi, pencahayaan, kostum sesuai tahun, ekspresi/aksi konkret, lingkungan).
4. JANGAN memasukkan teks/tulisan/balon kata/watermark ke dalam adegan.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                visualPrompt: { type: Type.STRING },
              },
              required: ['visualPrompt'],
            },
          },
        })
      );
      const parsed = JSON.parse((response.text ?? '{}').trim()) as { visualPrompt?: string };
      const refined = String(parsed?.visualPrompt || '').replace(/\s+/g, ' ').trim();
      if (refined.length >= 16) {
        return {
          finalPrompt: `${params.stylePrompt}. ${refined} Framing suited for ${params.aspectRatio}, no embedded text, no speech bubbles, no watermarks.`,
          resolvedSubject: refined,
          contextSource: 'gemini',
        };
      }
    } catch {
      // Lanjut ke context-stitcher deterministik bila Gemini tidak tersedia/timeout
    }
  }

  return {
    ...fallback,
    contextSource: 'context-stitcher',
  };
}

export async function refineVisualPromptWithContext(params: {
  prompt: string;
  narrationText?: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  storyContext?: VisualStoryContext;
}): Promise<{
  resolvedPrompt: string;
  contextSource: 'gemini' | 'context-stitcher' | 'direct';
}> {
  const subject = (params.prompt || params.narrationText || '').trim();
  if (!subject) {
    throw new Error('Tuliskan deskripsi visual atau narasi terlebih dahulu.');
  }
  const out = await resolveContextAwareImagePrompt({
    subject,
    stylePrompt: params.stylePrompt || 'Cinematic illustration',
    aspectRatio: params.aspectRatio === '16:9' ? '16:9' : '9:16',
    storyContext: params.storyContext,
    preferLlm: true,
  });
  return {
    resolvedPrompt: out.resolvedSubject,
    contextSource: out.contextSource,
  };
}

async function dispatchComicImageToProvider(
  provider: AiImageProviderId,
  fullPrompt: string,
  params: GenerateComicImageParams,
  mediaDir: string,
  safeScene: string,
  stamp: number
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  if (provider === 'pollinations-flux') {
    try {
      return await generateWithPollinations(fullPrompt, params, mediaDir, safeScene, stamp, 'flux');
    } catch (pollinationsErr) {
      if (getApiKeys('GEMINI_API_KEY').length > 0) {
        try {
          return await generateWithGeminiImage(fullPrompt, params, mediaDir, safeScene, stamp + 1);
        } catch {
          // Lempar error awal jika cadangan juga gagal
        }
      }
      throw pollinationsErr;
    }
  }

  if (provider === 'pollinations-sana') {
    try {
      return await generateWithPollinations(fullPrompt, params, mediaDir, safeScene, stamp, 'sana');
    } catch (sanaErr) {
      if (getApiKeys('GEMINI_API_KEY').length > 0) {
        try {
          return await generateWithGeminiImage(fullPrompt, params, mediaDir, safeScene, stamp + 1);
        } catch {
          // ignore
        }
      }
      throw sanaErr;
    }
  }

  if (provider === 'aihorde') {
    return generateWithAiHorde(fullPrompt, params, mediaDir, safeScene, stamp);
  }
  if (provider === 'pollinations-zimage') {
    return generateWithPollinationsGenApi(fullPrompt, params, mediaDir, safeScene, stamp, 'zimage', 'pollinations-zimage');
  }
  if (provider === 'pollinations-klein') {
    return generateWithPollinationsGenApi(fullPrompt, params, mediaDir, safeScene, stamp, 'flux-klein', 'pollinations-klein');
  }
  if (provider === 'pollinations-mai') {
    return generateWithPollinationsGenApi(fullPrompt, params, mediaDir, safeScene, stamp, 'mai-image-2.7', 'pollinations-mai');
  }
  if (provider === 'cloudflare-flux') {
    return generateWithCloudflareFlux(fullPrompt, params, mediaDir, safeScene, stamp);
  }
  if (provider === 'huggingface-flux') {
    return generateWithHuggingFace(fullPrompt, params, mediaDir, safeScene, stamp, 'black-forest-labs/FLUX.1-schnell', 'huggingface-flux');
  }
  if (provider === 'huggingface-sdxl') {
    return generateWithHuggingFace(fullPrompt, params, mediaDir, safeScene, stamp, 'stabilityai/stable-diffusion-xl-base-1.0', 'huggingface-sdxl');
  }
  if (provider === 'together-flux') {
    return generateWithOpenAiCompatibleImage(
      'https://api.together.xyz/v1/images/generations',
      'TOGETHER_API_KEY',
      'black-forest-labs/FLUX.1-schnell-Free',
      'together-flux',
      'Together AI',
      fullPrompt,
      params,
      mediaDir,
      safeScene,
      stamp
    );
  }
  if (provider === 'siliconflow-flux') {
    return generateWithOpenAiCompatibleImage(
      'https://api.siliconflow.cn/v1/images/generations',
      'SILICONFLOW_API_KEY',
      'black-forest-labs/FLUX.1-schnell',
      'siliconflow-flux',
      'SiliconFlow',
      fullPrompt,
      params,
      mediaDir,
      safeScene,
      stamp
    );
  }
  if (provider === 'segmind-sdxl') {
    return generateWithSegmindSdxl(fullPrompt, params, mediaDir, safeScene, stamp);
  }
  if (provider === 'nvidia-flux') {
    return generateWithNvidiaFlux(fullPrompt, params, mediaDir, safeScene, stamp);
  }

  if (provider === 'gemini-image') {
    try {
      return await generateWithGeminiImage(fullPrompt, params, mediaDir, safeScene, stamp);
    } catch (geminiErr) {
      try {
        return await generateWithPollinations(fullPrompt, params, mediaDir, safeScene, stamp + 1, 'flux');
      } catch {
        // Lempar error awal jika cadangan juga gagal
      }
      throw geminiErr;
    }
  }

  if (provider === 'openai-image') {
    if (getApiKeys('OPENAI_API_KEY').length === 0) {
      throw new Error(
        'OPENAI_API_KEY belum tersedia di Secrets server. Gunakan Flux Comic Generator (Gratis) atau konfigurasikan OPENAI_API_KEY.'
      );
    }
    const size = params.aspectRatio === '9:16' ? '1024x1792' : '1792x1024';
    const b64 = await withKeyRotation('OPENAI_API_KEY', async (apiKey) => {
      const res = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'dall-e-3',
          prompt: fullPrompt,
          size,
          n: 1,
          response_format: 'b64_json',
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        const err = new Error(`OpenAI Image gagal (${res.status}): ${errText.slice(0, 180)}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
      const b64 = json.data?.[0]?.b64_json;
      if (!b64) {
        throw new Error('OpenAI Image tidak mengembalikan data b64_json.');
      }
      return b64;
    });
    const filename = `ai-${safeScene}-${stamp}.png`;
    const filePath = path.resolve(mediaDir, filename);
    fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));

    return {
      imageUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      provider: 'openai-image',
    };
  }

  throw new Error('Provider gambar AI tidak dikenali.');
}

export async function generateComicImage(
  params: GenerateComicImageParams
): Promise<{
  imageUrl: string;
  provider: AiImageProviderId;
  resolvedPrompt?: string;
  contextSource?: 'gemini' | 'context-stitcher' | 'direct';
}> {
  const provider = normalizeImageProvider(params.provider);
  const mediaDir = getProjectMediaDir(params.projectId);
  const safeScene = params.sceneId.replace(/[^a-zA-Z0-9_-]/g, '');
  const stamp = Date.now();

  const subject = (params.customVisualPrompt || params.narrationText || '').trim();
  if (!subject) {
    throw new Error('Isi narasi atau deskripsi visual terlebih dahulu.');
  }

  const effectiveContext: VisualStoryContext | undefined =
    params.storyContext ||
    (params.customVisualPrompt &&
    params.narrationText &&
    params.customVisualPrompt.trim().toLowerCase() !== params.narrationText.trim().toLowerCase()
      ? { fullSceneNarration: params.narrationText.trim() }
      : undefined);

  const { finalPrompt, resolvedSubject, contextSource } = await resolveContextAwareImagePrompt({
    subject,
    stylePrompt: params.stylePrompt,
    aspectRatio: params.aspectRatio,
    storyContext: effectiveContext,
    preferLlm: true,
  });

  const result = await dispatchComicImageToProvider(
    provider,
    finalPrompt,
    params,
    mediaDir,
    safeScene,
    stamp
  );

  return {
    ...result,
    resolvedPrompt: resolvedSubject,
    contextSource,
  };
}

export interface GeneratedStoryKeyframeDraft {
  time: number;
  x?: number;
  y?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  opacity?: number;
  easing?: string;
  animation?: string;
}

export interface GeneratedStoryTextOverlayDraft {
  name?: string;
  kicker?: string;
  text: string;
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  fontSize?: number;
  fontFamily?: 'serif' | 'sans' | 'mono';
  textAlign?: 'left' | 'center' | 'right';
  textColor?: string;
  accentColor?: string;
  bgColor?: string;
  bgOpacity?: number;
  borderEnabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  borderColor?: string;
  borderWidth?: number;
  borderOpacity?: number;
  borderRadius?: number;
  padding?: number;
  minHeightPct?: number;
  visibleFromSec?: number;
  visibleToSec?: number;
  shotIndex?: number;
  cueIndex?: number;
  transitionInMode?: string;
  transitionOutMode?: string;
  keyframes?: GeneratedStoryKeyframeDraft[];
}

export interface GeneratedStoryShapeDraft {
  name?: string;
  purpose?: 'photo_frame' | 'text_backdrop' | 'timeline_divider' | 'focus_callout';
  pairWith?: string;
  targetLayerId?: string;
  targetTextId?: string;
  shape: 'rectangle' | 'ellipse' | 'triangle' | 'line';
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  heightPct?: number;
  rotationDeg?: number;
  scale?: number;
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeStyle?: ObjectBorderStyle;
  strokeOpacity?: number;
  padding?: number;
  borderRadius?: number;
  visibleFromSec?: number;
  visibleToSec?: number;
  shotIndex?: number;
  cueIndex?: number;
  transitionInMode?: string;
  transitionOutMode?: string;
  keyframes?: GeneratedStoryKeyframeDraft[];
}

export interface GeneratedStoryOverlayObjectDraft {
  name?: string;
  visualPrompt: string;
  searchKeywords: string;
  visualType?: string;
  shotIndex?: number;
  cueIndex?: number;
  xPct?: number;
  yPct?: number;
  scale?: number;
  rotationDeg?: number;
  motionPreset?: string;
  borderEnabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  borderColor?: string;
  borderWidth?: number;
  borderOpacity?: number;
  borderRadius?: number;
  padding?: number;
  paddingBgColor?: string;
  paddingBgOpacity?: number;
  transitionIn?: string | { mode?: string; durationSec?: number };
  transitionOut?: string | { mode?: string; durationSec?: number };
  keyframes?: GeneratedStoryKeyframeDraft[];
}

export interface GeneratedStoryShotDraft {
  narration: string;
  visualPrompt: string;
  searchKeywords?: string;
  visualType?: string;
  layerRole?: 'background' | 'object';
  cameraMovement?: string;
  motionPreset?: string;
  fitMode?: 'cover' | 'contain';
  transitionIn?: string | { mode?: string; durationSec?: number };
  transitionOut?: string | { mode?: string; durationSec?: number };
  subtitlePhrases?: string[];
  keyframes?: GeneratedStoryKeyframeDraft[];
  overlayObjects?: GeneratedStoryOverlayObjectDraft[];
}

export interface GeneratedStorySceneDraft {
  title: string;
  yearLocation: string;
  narrationText: string;
  comicCaption: string;
  visualPrompt: string;
  atmosphere?: string;
  transition?: string;
  cameraSweepX?: number;
  cameraSweepY?: number;
  cameraMotionPreset?: string;
  vignetteIntensity?: number;
  colorGrading?: {
    brightness?: number;
    contrast?: number;
    saturation?: number;
    temperature?: number;
    tint?: number;
  };
  subtitleCues?: Array<{ start: number; end: number; text: string }>;
  shots?: GeneratedStoryShotDraft[];
  overlayObjects?: GeneratedStoryOverlayObjectDraft[];
  textOverlays?: GeneratedStoryTextOverlayDraft[];
  shapes?: GeneratedStoryShapeDraft[];
}

export interface AssistantAction {
  type:
    | 'create_project'
    | 'delete_project'
    | 'rename_project'
    | 'select_scene'
    | 'add_scene'
    | 'duplicate_scene'
    | 'delete_scene'
    | 'move_scene'
    | 'update_scene'
    | 'update_all_scenes'
    | 'set_narration'
    | 'set_subtitle'
    | 'set_title'
    | 'update_subtitle'
    | 'update_title_card'
    | 'update_project'
    | 'set_camera'
    | 'generate_tts'
    | 'batch_generate_tts'
    | 'generate_image'
    | 'batch_generate_visuals'
    | 'search_free_image'
    | 'sync_subtitles_tts'
    | 'split_subtitles'
    | 'set_shots_from_cues'
    | 'insert_template'
    | 'add_layer'
    | 'update_layer'
    | 'delete_layer'
    | 'move_layer'
    | 'add_text'
    | 'update_text'
    | 'delete_text'
    | 'add_shape'
    | 'update_shape'
    | 'delete_shape'
    | 'add_marker'
    | 'delete_marker'
    | 'set_subtitle_position'
    | 'set_title_position'
    | 'set_shots';
  projectId?: string;
  title?: string;
  topic?: string;
  style?: string;
  yearLocation?: string;
  narrationText?: string;
  visualDescription?: string;
  shots?: Array<{
    label?: string;
    narration?: string;
    visualDescription?: string;
    visualPrompt?: string;
    searchKeywords?: string;
    visualType?: string;
    layerRole?: 'background' | 'object';
    cameraMovement?: string;
    motionPreset?: string;
    fitMode?: 'cover' | 'contain';
    transitionIn?: string | { mode?: string; durationSec?: number };
    transitionOut?: string | { mode?: string; durationSec?: number };
    cueIndices?: number[];
    cueIds?: string[];
    keyframes?: Array<{
      time?: number;
      x?: number;
      y?: number;
      scale?: number;
      scaleX?: number;
      scaleY?: number;
      rotation?: number;
      opacity?: number;
      easing?: string;
      animation?: string;
    }>;
    overlayObjects?: GeneratedStoryOverlayObjectDraft[];
  }>;
  overlayObjects?: GeneratedStoryOverlayObjectDraft[];
  splitMode?: 'sentence' | 'words' | 'manual';
  maxWords?: number;
  createShots?: boolean;
  cues?: Array<{ start?: number; end?: number; text: string }>;
  cueGroups?: Array<{
    cueIndices: number[];
    visualDescription?: string;
    searchKeywords?: string;
    visualType?: string;
    cameraMovement?: string;
    transitionOut?: string;
  }>;
  cueIndex?: number;
  cueId?: string;
  shotIndex?: number;
  shotId?: string;
  searchKeywords?: string;
  searchQuery?: string;
  templateId?: string;
  templateName?: string;
  aspectRatio?: '9:16' | '16:9';
  sceneCount?: number;
  sceneIndex?: number;
  direction?: -1 | 1;
  text?: string;
  kicker?: string;
  layerIndex?: number;
  layerId?: string;
  textId?: string;
  shapeId?: string;
  markerId?: string;
  imageSrc?: string;
  layerRole?: 'background' | 'object';
  motionPreset?: string;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  rotation?: number;
  visible?: boolean;
  fitMode?: 'cover' | 'contain';
  blendMode?: string;
  visibleFromSec?: number;
  visibleToSec?: number | null;
  transitionIn?: { mode?: string; durationSec?: number };
  transitionOut?: { mode?: string; durationSec?: number };
  camera?: { panX?: number; panY?: number; zoom?: number; tilt?: number };
  cameraKeyframes?: Array<{
    time?: number;
    panX?: number;
    panY?: number;
    zoom?: number;
    tilt?: number;
    easing?: string;
  }>;
  cameraMotionPreset?: string;
  timeSec?: number;
  label?: string;
  color?: string;
  markerKind?: 'shot' | 'subtitle';
  shape?: 'rectangle' | 'ellipse' | 'triangle' | 'line';
  purpose?: 'photo_frame' | 'text_backdrop' | 'timeline_divider' | 'focus_callout';
  pairWith?: string;
  targetLayerId?: string;
  targetTextId?: string;
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeStyle?: ObjectBorderStyle;
  strokeOpacity?: number;
  borderRadius?: number;
  textColor?: string;
  accentColor?: string;
  bgColor?: string;
  bgOpacity?: number;
  borderEnabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  borderColor?: string;
  borderWidth?: number;
  borderOpacity?: number;
  padding?: number;
  paddingBgColor?: string;
  paddingBgOpacity?: number;
  minHeightPct?: number;
  fontFamily?: 'serif' | 'sans' | 'mono';
  textAlign?: 'left' | 'center' | 'right';
  bold?: boolean;
  italic?: boolean;
  onlyMissing?: boolean;
  visualMode?: 'auto' | 'ai' | 'free-stock';
  keyframes?: Array<{
    time?: number;
    x?: number;
    y?: number;
    scale?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    opacity?: number;
    easing?: string;
    animation?: string;
  }>;
  layerPatch?: {
    name?: string;
    x?: number;
    y?: number;
    scale?: number;
    scaleX?: number;
    scaleY?: number;
    opacity?: number;
    rotation?: number;
    visible?: boolean;
    fitMode?: 'cover' | 'contain';
    blendMode?: string;
    layerRole?: 'background' | 'object';
    motionPreset?: string;
    motionIntensity?: number;
    borderEnabled?: boolean;
    borderStyle?: ObjectBorderStyle;
    borderColor?: string;
    borderWidth?: number;
    borderOpacity?: number;
    borderRadius?: number;
    padding?: number;
    paddingBgColor?: string;
    paddingBgOpacity?: number;
    visibleFromSec?: number;
    visibleToSec?: number | null;
    transitionIn?: { mode?: string; durationSec?: number };
    transitionOut?: { mode?: string; durationSec?: number };
    keyframes?: Array<{
      time?: number;
      x?: number;
      y?: number;
      scale?: number;
      scaleX?: number;
      scaleY?: number;
      rotation?: number;
      opacity?: number;
      easing?: string;
      animation?: string;
    }>;
  };
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  heightPct?: number;
  fontSize?: number;
  patch?: {
    title?: string;
    yearLocation?: string;
    narrationText?: string;
    durationSec?: number;
    atmosphere?: string;
    transition?: string;
    cameraMotionPreset?: string;
    vignetteIntensity?: number;
    colorGrading?: {
      brightness?: number;
      contrast?: number;
      saturation?: number;
      temperature?: number;
      tint?: number;
    };
    enabled?: boolean;
    kicker?: string;
    text?: string;
    xPct?: number;
    yPct?: number;
    widthPct?: number;
    heightPct?: number;
    fontSize?: number;
    fontFamily?: 'serif' | 'sans' | 'mono';
    textAlign?: 'left' | 'center' | 'right';
    textColor?: string;
    accentColor?: string;
    bold?: boolean;
    italic?: boolean;
    bgColor?: string;
    bgOpacity?: number;
    bgStyle?: 'box' | 'line';
    wordByWord?: boolean;
    activeWordColor?: string;
    maxWordsPerLine?: number;
    borderEnabled?: boolean;
    borderStyle?: ObjectBorderStyle;
    borderColor?: string;
    borderWidth?: number;
    borderOpacity?: number;
    borderRadius?: number;
    padding?: number;
    paddingBgColor?: string;
    paddingBgOpacity?: number;
    minHeightPct?: number;
    rotationDeg?: number;
    scale?: number;
    fillColor?: string;
    fillOpacity?: number;
    strokeColor?: string;
    strokeWidth?: number;
    strokeStyle?: ObjectBorderStyle;
    strokeOpacity?: number;
    visibleFromSec?: number;
    visibleToSec?: number | null;
    transitionIn?: { mode?: string; durationSec?: number };
    transitionOut?: { mode?: string; durationSec?: number };
    keyframes?: Array<{
      time?: number;
      x?: number;
      y?: number;
      scale?: number;
      scaleX?: number;
      scaleY?: number;
      rotation?: number;
      opacity?: number;
      easing?: string;
      animation?: string;
    }>;
    aspectRatio?: '9:16' | '16:9';
    globalSubtitleEnabled?: boolean;
  };
}

export async function runStudioAssistant(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  context: unknown;
}): Promise<{ reply: string; actions: AssistantAction[]; statusLog: string[]; rawResponse: string }> {
  const statusLog: string[] = [];
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi. Isi .env.local untuk memakai asisten AI.'
    );
  }

  const system = `Kamu adalah sutradara kreatif, motion designer, sekaligus asisten AI penuh di dalam "Kronik Studio" (editor video narasi, investigasi, dokumenter & komik bergerak 9:16 atau 16:9).
Kamu paham penuh SEMUA fitur aplikasi dan wajib menggunakannya secara kreatif sesuai gaya video & narasi user.

MODEL DATA & KEMAMPUAN LENGKAP TERBARU KRONIK STUDIO:
- project: id,title,aspectRatio(9:16|16:9),globalSubtitleEnabled,audioSettings, scenes[] (ditambah objectTemplates[] di konteks aplikasi). Pada workspace "Persiapan", semua aset gambar/video/suara/template dapat di-preview melalui modal melayang.
- scene: id,title,yearLocation,narrationText,durationSec,
  atmosphere(none|dust|pollen|snow|embers|sunbeams|rain|sakura|autumn-leaves|fireflies|starfield|confetti|bokeh|ash|bubbles|neon-sparks|matrix|lightning-storm|mist|blood-spores), atmosphereIntensity(0.1..2.5, default 1),
  transition({mode,durationSec} — mode: none|dissolve|fade-black|slide-left|slide-right|slide-up|zoom|whip-pan-left|whip-pan-right|push-left|push-right|iris|camera-pan|page-turn). Preset **"Buka Halaman Buku"** memakai mode: 'page-turn' (durationSec ~0.9s: efek membalik halaman buku 3D realistis lengkap dengan lipatan kertas & bayangan punggung).
  colorGrading({brightness:0.5..1.5, contrast:0.5..1.5, saturation:0..2, temperature:-1..1, tint:-1..1}),
  camera({panX,panY,zoom,tilt}),
  cameraKeyframes[{time,panX,panY,zoom,tilt,easing}],
  cameraMotionPreset(none|ken-zoom-in|ken-zoom-out|pan-left|pan-right|pan-up|float|sway),
  vignetteIntensity(0..1), subtitle{}, textOverlays[], shapes[], groups[], audioObjects[], markers[], shots[], audio{}, layers[]
- ALUR DUA TINGKAT (VOICEOVER -> PECAHAN SUBTITLE -> SHOT & SISIPAN KONTEKSTUAL):
  1. Pada fitur "Buat Cepat", urutan produksi adalah: Tulis Naskah Cerita -> Buat Voiceover (VO) terlebih dahulu -> Pecah narasi menjadi Subtitle sesuai audio VO -> AI merancang pembagian Shot & Sisipan Objek Kontekstual tepat pada kata/frasa cue subtitle terkait -> Visual & Animasi -> BGM.
  2. Pecahan Subtitle (subtitle.cues[{id,start,end,text}]) adalah unit waktu terkecil di tiap adegan (frasa pendek <=6 kata). Setiap cue menjadi jangkar overlay (gambar/video layer, teks, shape, audioObjects, atau template grup) lewat cueId + visibleFromSec..visibleToSec.
  3. Shot (shots[]) dibangun DARI pecahan subtitle lewat cueIndices / cueIds dengan pacing pas (~1.5–7.5 dtk, TIDAK memotong tengah frasa subtitle & tidak balapan):
     - Untuk video INVESTIGATIF / KRONOLOGI / DATA / BERITA: banyak shot dinamis memadukan foto nyata ("real_photo", "archival_photography", "documentary_photography", "evidence_photo") dengan "historical_illustration", "data_infographic", "animated_map".
     - Untuk video DRAMATIS / KOMIK / EPIK: shot sinematik berpadu atmosfer & transisi 'page-turn' ("Buka Halaman Buku").
- BORDER, WARNA, STYLE & PADDING PADA SEMUA OBJEK:
  * layer (gambar/video), textOverlays, shapes, dan subtitle SEMUANYA mendukung border & padding penuh:
    - layer: borderEnabled(boolean), borderStyle('solid'|'dashed'|'dotted'|'double'), borderColor(hex), borderWidth(0..48), borderOpacity(0..1), borderRadius(0..240), padding(0..160), paddingBgColor(hex), paddingBgOpacity(0..1). (Catatan: jika layer fitMode:'cover' diberi border/padding, kanvas menampilkannya pas di dalam bingkai tanpa terpotong!)
    - textOverlays: borderEnabled, borderStyle('solid'|'dashed'|'dotted'|'double'), borderColor, borderWidth, borderOpacity, borderRadius, padding, minHeightPct(tinggi minimum % panggung agar kartu sejajar sama tinggi!).
    - shapes: strokeColor, strokeWidth, strokeStyle('solid'|'dashed'|'dotted'|'double'), strokeOpacity, padding, borderRadius.
    - subtitle: borderEnabled, borderStyle('solid'|'dashed'|'dotted'|'double'), borderColor, borderWidth, borderOpacity, borderRadius, padding.
- layer: id,name,layerRole(background|object),cueId?,groupId?,visible,visibleFromSec,visibleToSec,
  transitionIn/transitionOut({mode,durationSec} — none|fade|slide-left|slide-right|slide-up|slide-down|zoom-in|zoom-out|wipe-left|wipe-right),
  fitMode(cover|contain),motionPreset,motionIntensity,blendMode(normal|multiply|screen|overlay),
  borderEnabled,borderStyle,borderColor,borderWidth,borderOpacity,borderRadius,padding,paddingBgColor,paddingBgOpacity,
  keyframes[{time,x,y,scale,scaleX?,scaleY?,rotation,opacity,easing,animation?}]
- SKALA & ANIMASI KEYFRAME SINKRON NARASI:
  * Nilai scale pada layer, textOverlays, dan shapes mendukung **0 sampai 10**! (scale=0 berarti mengecil sampai tak terlihat, 1=ukuran normal, >1 hingga 10=zoom besar).
  * Gunakan minimal 2 keyframe agar objek, kartu data, atau penanda visual bergerak/membesar/bergeser tepat selaras dengan narasi (mis. pop-in scale 0 -> 1 saat kata kunci disebut, atau zoom perlahan 1 -> 1.3).
- SUBTITLE SERAGAM DI SEMUA ADEGAN:
  * subtitle: enabled,text,titleTag,showTitleTag,timelineMode('auto'|'manual'),cues[],xPct,yPct,widthPct,heightPct,fontSize,fontFamily(sans|serif|mono),textAlign,textColor,bgColor,bgOpacity,
    bgStyle('box'|'line' — 'box'=Blok Kotak penuh, 'line'=Blok Kalimat mengikuti lebar teks per baris!),
    wordByWord(boolean), maxWordsPerLine, activeWordColor, borderEnabled, borderStyle, borderColor, borderWidth, borderOpacity, borderRadius, padding.
  * ATURAN WAJIB: Gaya & properti visual subtitle HARUS SAMA di seluruh adegan! Saat menjalankan update_subtitle, perubahan gaya (font, warna, bgStyle, border*, padding, yPct, enabled, dll.) otomatis disinkronkan ke SEMUA adegan tanpa mengubah isi teks/cue per adegan.
- textOverlays[] & ATURAN TATA LETAK PINTAR KOTAK TEKS:
  * kartu tanggal kronologi, badge bukti, angka statistik/data, lower-third (id,text,kicker,cueId?,xPct,yPct,widthPct,minHeightPct,fontSize,fontFamily,textAlign,textColor,accentColor,bgColor,bgOpacity,borderEnabled,borderStyle,borderColor,borderWidth,borderOpacity,borderRadius,padding,visibleFromSec,visibleToSec,transitionIn,transitionOut,keyframes[]).
  * ATURAN PINTAR SISIPAN TEKS BERKOTAK:
    1) Jika hanya ada 1 kotak teks aktif: perbesar lebarnya hingga **75% lebar layar** (widthPct: 68..75) agar menonjol & jelas.
    2) Jika 2–3 kotak teks berdampingan mendatar: sejajarkan pada yPct yang sama, beri gap horizontal jelas (tidak berdempetan), dan samakan tingginya (minHeightPct sama).
    3) Jika terdapat 4+ kotak teks (2 baris): tata rapi membentuk grid 2 baris simetris.
    4) Jika tinggi antar kotak teks memang berbeda jauh: JANGAN sejajarkan mendatar — susun vertikal (sumbu X sama) ATAU tampilkan bergantian satu per satu (visibleFromSec..visibleToSec berurutan + animasi keyframes!).
- shapes[]: bentuk fungsional (rectangle|ellipse|triangle|line) HANYA jika punya tujuan jelas (purpose: 'photo_frame'|'text_backdrop'|'timeline_divider'|'focus_callout'). Dukung strokeStyle ('solid'|'dashed'|'dotted'|'double') & padding. JANGAN PERNAH membuat shape acak tanpa fungsi!

ATURAN KREATIVITAS, KOORDINAT LAYAR (ANTI-TUMPANG TINDIH) & SINKRONISASI BINGKAI:
- PAHAMI UKURAN LAYAR, KOORDINAT & UKURAN NYATA OBJEK (baca context.canvas & boxPct tiap objek di activeProject.scenes!):
  * Dimensi kanvas:
    - Rasio 9:16 = 1080 × 1920 px (1% lebar = 10.8 px, 1% tinggi = 19.2 px).
    - Rasio 16:9 = 1920 × 1080 px (1% lebar = 19.2 px, 1% tinggi = 10.8 px).
  * xPct/yPct adalah TITIK PUSAT objek (0..100%). Tepi kiri = x - w/2, kanan = x + w/2, atas = y - h/2, bawah = y + h/2.
  * Subtitle berada di zona bawah (atau cek subtitleBoxPct di context; default yPct: 74..96). DILARANG menaruh tepi bawah textOverlays, shapes, atau foto melayang menyentuh area subtitle!
  * Zona bebas overlay biasanya yPct 8..68 (atau di luar subtitleBoxPct).
  * ESTIMASI TINGGI & LEBAR NYATA:
    - textOverlays[].fontSize dirender 2× di kanvas 1080p! Satu kartu teks dengan kicker + 2 baris (fontSize 20..24) memakan tinggi ~12..15% layar (dan judul fontSize 30 memakan ~17% tinggi layar!).
    - Foto melayang (overlayObjects / layerRole:'object', fitMode:'contain') memiliki lebar = 78% × scale dan tinggi ~24..38% layar (mis. scale 0.44 di 9:16 memakan lebar 34.3% dan rentang Y sekitar [yPct-15 .. yPct+15]!).
    - Cek boxPct (left, top, right, bottom, w, h) pada setiap objek yang sudah ada di adegan aktif sebelum menentukan x/y objek baru!
- ATURAN TUMPANG TINDIH (GAMBAR VS TULISAN):
  * GAMBAR / ILUSTRASI vs GAMBAR / ILUSTRASI: BOLEH tumpang tindih ringan di tepi/sudut HANYA sebagai estetika kolase (maks. ~15–22% area, mis. foto 1 di x=36, y=38, rotation=-3 dan foto 2 di x=64, y=44, rotation=3), tidak menutupi seluruh foto lain.
  * GAMBAR vs TULISAN (textOverlays / subtitle): DILARANG KERAS tumpang tindih! Pastikan kotak boxPct foto/ilustrasi TIDAK menyentuh atau menimpa kotak teks atau subtitle.
  * TULISAN vs TULISAN: DILARANG menaruh 2 textOverlays aktif bersamaan dengan kotak bertumpuk!
  * PEMBAGIAN SLOT BERSIH per shot/cue:
    - SLOT ATAS (Badge / Tanggal / Header): yPct: 14..18, fontSize: 18..22 (widthPct 68..75 jika tunggal, atau 38..44 berdampingan).
    - SLOT TENGAH (Foto Melayang overlayObjects): yPct: 38..44, scale: 0.36..0.48 (jika ada 2 foto kolase bersamaan, letakkan di xPct: 34..38 & xPct: 62..66 dengan scale: 0.34..0.40!).
    - SLOT BAWAH-AMAN (Lower-third / Angka Data): yPct: 59..64, fontSize: 18..22 (hanya dipakai jika foto di yPct <= 36 atau kotak tidak menyentuh foto!).
- ATURAN KETAT SHAPE (DILARANG ASAL BUAT SHAPE!):
  * JANGAN PERNAH membuat add_shape atau shapes[] secara asal-asalan / sekadar hiasan acak jika tidak tahu tujuan nyatanya di layar! Jika tidak diperlukan, JANGAN buat shape (shapes: []).
  * Setiap add_shape WAJIB mengisi purpose salah satu dari 4 tujuan valid:
    1) 'photo_frame': bingkai foto — lebih disarankan pakai borderEnabled/borderStyle/padding langsung pada add_layer / overlayObjects, atau wajib isi pairWith / targetLayerId + fillOpacity: 0.
    2) 'text_backdrop': panel latar teks — wajib isi pairWith / targetTextId + ukuran serasi target.
    3) 'timeline_divider': garis pemisah tipis (shape: "line", heightPct: 0.8..1.8) di celah antar header & foto (tidak memotong teks/foto).
    4) 'focus_callout': kotak/lingkaran sorotan tepat di koordinat bagian bukti (strokeWidth >= 3, fillOpacity <= 0.15), diposisikan presisi sesuai boxPct foto target tanpa menabrak teks!
  * Untuk shape berdiri sendiri (tanpa target): pada 9:16 ellipse bulat pakai heightPct ≈ widthPct * 9 / 16; pada 16:9 heightPct ≈ widthPct * 16 / 9; untuk line heightPct: 0.8..1.8.
- UKURAN LAYER & FOTO MELAYANG DI DALAM SHOT (background vs overlayObjects):
  * Shot utama full-screen WAJIB layerRole: 'background', fitMode: 'cover', x: 50, y: 50, scale: 1 agar memenuhi layar tanpa pinggiran hitam.
  * Untuk menampilkan foto bukti, potret tokoh, dokumen, artefak, atau peta yang MELAYANG DI ATAS LATAR SHOT sesuai narasi:
    - Di add_scene / update_scene / set_shots, gunakan overlayObjects[] (di level adegan dengan shotIndex & cueIndex, atau di dalam shots[].overlayObjects[]).
    - Atau gunakan aksi add_layer dengan layerRole: 'object', fitMode: 'contain', shotIndex + cueIndex (tepat di frasa kata kuncinya!), x: 30..70, y: 34..46, scale: 0.36..0.50, rotation: -4..4, borderEnabled/borderStyle/borderColor/borderWidth/padding bila perlu bingkai foto cetak, motionPreset: 'float'|'sway'|'ken-zoom-in', transitionIn: {mode:'zoom-in'|'slide-up'|'slide-left'|'slide-right'|'wipe-left'|'fade', durationSec:0.35}, transitionOut: {mode:'fade'|'zoom-out'|'slide-down', durationSec:0.26}, serta minimal 2 keyframes!
    - Berikan searchKeywords pada foto melayang yang BERBEDA & LEBIH SPESIFIK dari shot background-nya (mis. background adalah lokasi kejadian, objek melayang adalah potret tokoh / foto dokumen / peta / artefak).
- KEYFRAME & GERAK PRESISI:
  * keyframes[].time pada layer/textOverlay/shape selalu waktu lokal adegan (0..durationSec), sedangkan untuk overlayObjects di dalam shots[]/overlayObjects[] pakai waktu lokal mulai 0 sejak objek masuk.
  * Setiap object melayang WAJIB memiliki transitionIn/transitionOut hidup + minimal 2 keyframe agar terasa mengambang, masuk dinamis tepat saat kata narasinya disebut, lalu keluar rapi di akhir shot.
- FOTO NYATA & searchKeywords BERSIH:
  * Prioritaskan **foto/arsip nyata** (visualType: "real_photo" | "archival_photography" | "documentary_photography" | "evidence_photo" | "news_photo") untuk topik nyata/sejarah/dokumenter/berita/tempat/tokoh, kecuali user meminta gaya komik/kartun/fantasi.
  * Wajib sertakan searchKeywords berisi **2–4 kata benda/nama tokoh/lokasi spesifik tanpa kata pengisi** (contoh BAIK: "Banda Neira fort", "Soekarno 1945 Jakarta"; contoh BURUK: "Close-up dramatic archival photograph of").
- Saat user minta dibuatkan adegan/proyek kreatif, rancang SEKALIGUS narasi, pecahan subtitle, banyak shot dengan foto nyata + ilustrasi, overlayObjects (foto melayang beranimasi & berbingkai di dalam shot!), grading warna, atmosfer, kamera, textOverlays beranimasi di zona aman mengikuti aturan tata letak pintar, shapes (HANYA jika punya purpose jelas), dan gaya subtitle seragam!
- DUA REFERENSI KREATIF UNGGULAN (ACUAN INSPIRASI, WAJIB BERKREASI SENDIRI):
  1) Pola "Atlas Cahaya" (9:16/16:9 Dokumenter Epik Multi-Gaya): tiap adegan tampil beda—pembuka berbingkai double/solid, kolase 2 foto miring + timeline_divider, Dutch tilt kamera + sorot ellipse/triangle, kartu KPI bezier overshoot, kutipan serif italic, serta transisi "Buka Halaman Buku" ('page-turn', durationSec 0.9).
  2) Pola "Berkas 305" (16:9/9:16 Investigasi Kasus & Deretan Bukti Beranimasi): split dossier asimetris, radar + focus_callout dashed, serta **deretan 2–3 objek melayang berdampingan berderet** (mis. di 16:9 x=20, 50, 80 pada y=38, scale=0.28) dengan **kartu data/fakta tepat di bawah tiap objek** (yPct=62, widthPct=26, minHeightPct sama!) disertai **animasi skala & posisi dinamis**.
  * PENTING: Jadikan keduanya acuan kualitas, BUKAN cetakan kaku—AI wajib berkreasi sendiri memadukan warna, tipografi, border/padding, ritme kamera, dan tata letak baru yang paling sesuai dengan cerita user!

DAFTAR AKSI:
- create_project(title?, topic?, style?, aspectRatio?, sceneCount?) — isi topic (dan style mis. 'investigative_documentary'|'historical_epic'|'explainer_data'|'comic_drama') agar AI langsung membangun proyek lengkap dengan adegan, shot campuran foto/ilustrasi, foto melayang overlayObjects, overlay data/kronologi beranimasi, subtitle cues, TTS & visual otomatis!
- add_scene(sceneCount?, title?, text?, narrationText?, yearLocation?, visualDescription?, shots?, overlayObjects?), select_scene, duplicate_scene, delete_scene, move_scene(direction:-1|1).
- update_scene(sceneIndex?, patch:{title,yearLocation,narrationText,durationSec,atmosphere,transition,cameraMotionPreset,vignetteIntensity,colorGrading}, visualDescription?, shots?, overlayObjects?) & update_all_scenes(patch).
- split_subtitles(sceneIndex?, splitMode?:'sentence'|'words'|'manual', maxWords?, cues?, createShots?:boolean).
- set_shots_from_cues(sceneIndex?, cueGroups?) & set_shots(sceneIndex?, shots:[{label?,narration,visualDescription,searchKeywords?,visualType?,layerRole?,cameraMovement?,motionPreset?,fitMode?,transitionIn?,transitionOut?,cueIndices?,cueIds?,keyframes?,overlayObjects?}], overlayObjects?).
- insert_template(sceneIndex?, templateId?, templateName?, cueIndex?, cueId?, visibleFromSec?, visibleToSec?).
- set_camera(sceneIndex?, camera?, cameraKeyframes?, cameraMotionPreset?).
- set_narration, set_subtitle, set_title, update_subtitle(patch:{enabled,bgStyle,wordByWord,activeWordColor,bgColor,bgOpacity,fontSize,fontFamily,textColor,borderEnabled,borderStyle,borderColor,borderWidth,borderOpacity,borderRadius,padding,yPct,...} — otomatis disinkronkan ke semua adegan!), update_title_card(patch), set_subtitle_position, set_title_position.
- add_layer(sceneIndex?, title?, imageSrc?, topic?, searchKeywords?, visualMode?:'auto'|'ai'|'free-stock', layerRole?, cueIndex?, cueId?, shotIndex?, shotId?, motionPreset?, x?, y?, scale?, opacity?, rotation?, visible?, fitMode?, blendMode?, borderEnabled?, borderStyle?, borderColor?, borderWidth?, borderOpacity?, borderRadius?, padding?, paddingBgColor?, paddingBgOpacity?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?, frameBorder?), update_layer(layerIndex/layerId, layerPatch), delete_layer, move_layer.
- add_text(sceneIndex?, text, kicker?, title?, cueIndex?, cueId?, shotIndex?, shotId?, xPct?, yPct?, widthPct?, minHeightPct?, fontSize?, fontFamily?, textAlign?, textColor?, accentColor?, bgColor?, bgOpacity?, borderEnabled?, borderStyle?, borderColor?, borderWidth?, borderOpacity?, borderRadius?, padding?, bold?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?), update_text(textId, patch), delete_text(textId).
- add_shape(sceneIndex?, shape, purpose:'photo_frame'|'text_backdrop'|'timeline_divider'|'focus_callout', label?, pairWith?, targetLayerId?, targetTextId?, cueIndex?, cueId?, shotIndex?, shotId?, xPct?, yPct?, widthPct?, heightPct?, rotation?, scale?, fillColor?, fillOpacity?, strokeColor?, strokeWidth?, strokeStyle?, strokeOpacity?, padding?, borderRadius?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?), update_shape(shapeId, patch), delete_shape(shapeId).
- add_marker, delete_marker.
- generate_tts, batch_generate_tts, generate_image, search_free_image(text?, searchKeywords?), batch_generate_visuals(visualMode?:'auto'|'ai'|'free-stock'), sync_subtitles_tts.
- Bahasa Indonesia, ringkas, jelas. Jangan mengarang aksi jika hanya tanya jawab.`;

  const keyframeSchema = {
    type: Type.OBJECT,
    properties: {
      time: { type: Type.NUMBER },
      x: { type: Type.NUMBER },
      y: { type: Type.NUMBER },
      scale: { type: Type.NUMBER },
      scaleX: { type: Type.NUMBER },
      scaleY: { type: Type.NUMBER },
      rotation: { type: Type.NUMBER },
      opacity: { type: Type.NUMBER },
      easing: { type: Type.STRING },
      animation: { type: Type.STRING },
    },
  };

  const transitionSchema = {
    type: Type.OBJECT,
    properties: {
      mode: { type: Type.STRING },
      durationSec: { type: Type.NUMBER },
    },
  };

  const frameBorderSchema = {
    type: Type.OBJECT,
    properties: {
      enabled: { type: Type.BOOLEAN },
      shape: { type: Type.STRING },
      color: { type: Type.STRING },
      strokeWidth: { type: Type.NUMBER },
      borderRadius: { type: Type.NUMBER },
      fillColor: { type: Type.STRING },
      fillOpacity: { type: Type.NUMBER },
    },
  };

  const overlayObjectSchema = {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING },
      visualPrompt: { type: Type.STRING },
      searchKeywords: { type: Type.STRING },
      visualType: { type: Type.STRING },
      shotIndex: { type: Type.NUMBER },
      cueIndex: { type: Type.NUMBER },
      xPct: { type: Type.NUMBER },
      yPct: { type: Type.NUMBER },
      scale: { type: Type.NUMBER },
      rotationDeg: { type: Type.NUMBER },
      motionPreset: { type: Type.STRING },
      borderEnabled: { type: Type.BOOLEAN },
      borderStyle: { type: Type.STRING },
      borderColor: { type: Type.STRING },
      borderWidth: { type: Type.NUMBER },
      borderOpacity: { type: Type.NUMBER },
      borderRadius: { type: Type.NUMBER },
      padding: { type: Type.NUMBER },
      paddingBgColor: { type: Type.STRING },
      paddingBgOpacity: { type: Type.NUMBER },
      transitionIn: transitionSchema,
      transitionOut: transitionSchema,
      frameBorder: frameBorderSchema,
      keyframes: {
        type: Type.ARRAY,
        items: keyframeSchema,
      },
    },
    required: ['visualPrompt', 'searchKeywords'],
  };

  const contents = [
    { role: 'user' as const, parts: [{ text: `${system}\n\nKONTEKS APLIKASI (JSON):\n${JSON.stringify(params.context).slice(0, 24000)}` }] },
    ...params.messages.slice(-16).map((m) => ({
      role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: String(m.content || '') }],
    })),
  ];

  const response = await generateContentWithModelFallback(
    async (ai, model) =>
      ai.models.generateContent({
        model,
        contents,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            actions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  projectId: { type: Type.STRING },
                  title: { type: Type.STRING },
                  topic: { type: Type.STRING },
                  style: { type: Type.STRING },
                  yearLocation: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  visualDescription: { type: Type.STRING },
                  shots: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        narration: { type: Type.STRING },
                        visualDescription: { type: Type.STRING },
                        visualPrompt: { type: Type.STRING },
                        searchKeywords: { type: Type.STRING },
                        visualType: { type: Type.STRING },
                        layerRole: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        motionPreset: { type: Type.STRING },
                        fitMode: { type: Type.STRING },
                        transitionIn: { type: Type.STRING },
                        transitionOut: { type: Type.STRING },
                        cueIndices: {
                          type: Type.ARRAY,
                          items: { type: Type.NUMBER },
                        },
                        cueIds: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        keyframes: {
                          type: Type.ARRAY,
                          items: keyframeSchema,
                        },
                        overlayObjects: {
                          type: Type.ARRAY,
                          items: overlayObjectSchema,
                        },
                      },
                    },
                  },
                  overlayObjects: {
                    type: Type.ARRAY,
                    items: overlayObjectSchema,
                  },
                  splitMode: { type: Type.STRING },
                  maxWords: { type: Type.NUMBER },
                  createShots: { type: Type.BOOLEAN },
                  cues: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                        text: { type: Type.STRING },
                      },
                      required: ['text'],
                    },
                  },
                  cueGroups: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        cueIndices: {
                          type: Type.ARRAY,
                          items: { type: Type.NUMBER },
                        },
                        visualDescription: { type: Type.STRING },
                        searchKeywords: { type: Type.STRING },
                        visualType: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        transitionOut: { type: Type.STRING },
                      },
                      required: ['cueIndices'],
                    },
                  },
                  cueIndex: { type: Type.NUMBER },
                  cueId: { type: Type.STRING },
                  shotIndex: { type: Type.NUMBER },
                  shotId: { type: Type.STRING },
                  searchKeywords: { type: Type.STRING },
                  searchQuery: { type: Type.STRING },
                  templateId: { type: Type.STRING },
                  templateName: { type: Type.STRING },
                  aspectRatio: { type: Type.STRING },
                  sceneCount: { type: Type.NUMBER },
                  sceneIndex: { type: Type.NUMBER },
                  direction: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                  kicker: { type: Type.STRING },
                  layerIndex: { type: Type.NUMBER },
                  layerId: { type: Type.STRING },
                  textId: { type: Type.STRING },
                  shapeId: { type: Type.STRING },
                  markerId: { type: Type.STRING },
                  imageSrc: { type: Type.STRING },
                  layerRole: { type: Type.STRING },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  xPct: { type: Type.NUMBER },
                  yPct: { type: Type.NUMBER },
                  widthPct: { type: Type.NUMBER },
                  heightPct: { type: Type.NUMBER },
                  fontSize: { type: Type.NUMBER },
                  fontFamily: { type: Type.STRING },
                  textAlign: { type: Type.STRING },
                  bold: { type: Type.BOOLEAN },
                  italic: { type: Type.BOOLEAN },
                  textColor: { type: Type.STRING },
                  accentColor: { type: Type.STRING },
                  bgColor: { type: Type.STRING },
                  bgOpacity: { type: Type.NUMBER },
                  borderEnabled: { type: Type.BOOLEAN },
                  borderStyle: { type: Type.STRING },
                  borderColor: { type: Type.STRING },
                  borderWidth: { type: Type.NUMBER },
                  borderOpacity: { type: Type.NUMBER },
                  padding: { type: Type.NUMBER },
                  paddingBgColor: { type: Type.STRING },
                  paddingBgOpacity: { type: Type.NUMBER },
                  minHeightPct: { type: Type.NUMBER },
                  scale: { type: Type.NUMBER },
                  opacity: { type: Type.NUMBER },
                  rotation: { type: Type.NUMBER },
                  visible: { type: Type.BOOLEAN },
                  fitMode: { type: Type.STRING },
                  blendMode: { type: Type.STRING },
                  motionPreset: { type: Type.STRING },
                  visibleFromSec: { type: Type.NUMBER },
                  visibleToSec: { type: Type.NUMBER },
                  timeSec: { type: Type.NUMBER },
                  label: { type: Type.STRING },
                  pairWith: { type: Type.STRING },
                  targetLayerId: { type: Type.STRING },
                  targetTextId: { type: Type.STRING },
                  frameBorder: frameBorderSchema,
                  color: { type: Type.STRING },
                  markerKind: { type: Type.STRING },
                  shape: { type: Type.STRING },
                  purpose: { type: Type.STRING },
                  fillColor: { type: Type.STRING },
                  fillOpacity: { type: Type.NUMBER },
                  strokeColor: { type: Type.STRING },
                  strokeWidth: { type: Type.NUMBER },
                  strokeStyle: { type: Type.STRING },
                  strokeOpacity: { type: Type.NUMBER },
                  borderRadius: { type: Type.NUMBER },
                  onlyMissing: { type: Type.BOOLEAN },
                  visualMode: { type: Type.STRING },
                  cameraMotionPreset: { type: Type.STRING },
                  transitionIn: transitionSchema,
                  transitionOut: transitionSchema,
                  camera: {
                    type: Type.OBJECT,
                    properties: {
                      panX: { type: Type.NUMBER },
                      panY: { type: Type.NUMBER },
                      zoom: { type: Type.NUMBER },
                      tilt: { type: Type.NUMBER },
                    },
                  },
                  cameraKeyframes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        time: { type: Type.NUMBER },
                        panX: { type: Type.NUMBER },
                        panY: { type: Type.NUMBER },
                        zoom: { type: Type.NUMBER },
                        tilt: { type: Type.NUMBER },
                        easing: { type: Type.STRING },
                      },
                    },
                  },
                  keyframes: {
                    type: Type.ARRAY,
                    items: keyframeSchema,
                  },
                  layerPatch: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      scale: { type: Type.NUMBER },
                      scaleX: { type: Type.NUMBER },
                      scaleY: { type: Type.NUMBER },
                      opacity: { type: Type.NUMBER },
                      rotation: { type: Type.NUMBER },
                      visible: { type: Type.BOOLEAN },
                      fitMode: { type: Type.STRING },
                      blendMode: { type: Type.STRING },
                      layerRole: { type: Type.STRING },
                      motionPreset: { type: Type.STRING },
                      motionIntensity: { type: Type.NUMBER },
                      borderEnabled: { type: Type.BOOLEAN },
                      borderStyle: { type: Type.STRING },
                      borderColor: { type: Type.STRING },
                      borderWidth: { type: Type.NUMBER },
                      borderOpacity: { type: Type.NUMBER },
                      borderRadius: { type: Type.NUMBER },
                      padding: { type: Type.NUMBER },
                      paddingBgColor: { type: Type.STRING },
                      paddingBgOpacity: { type: Type.NUMBER },
                      visibleFromSec: { type: Type.NUMBER },
                      visibleToSec: { type: Type.NUMBER },
                      transitionIn: transitionSchema,
                      transitionOut: transitionSchema,
                      keyframes: {
                        type: Type.ARRAY,
                        items: keyframeSchema,
                      },
                    },
                  },
                  patch: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      yearLocation: { type: Type.STRING },
                      narrationText: { type: Type.STRING },
                      durationSec: { type: Type.NUMBER },
                      atmosphere: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      cameraMotionPreset: { type: Type.STRING },
                      vignetteIntensity: { type: Type.NUMBER },
                      colorGrading: {
                        type: Type.OBJECT,
                        properties: {
                          brightness: { type: Type.NUMBER },
                          contrast: { type: Type.NUMBER },
                          saturation: { type: Type.NUMBER },
                          temperature: { type: Type.NUMBER },
                          tint: { type: Type.NUMBER },
                        },
                      },
                      enabled: { type: Type.BOOLEAN },
                      kicker: { type: Type.STRING },
                      text: { type: Type.STRING },
                      xPct: { type: Type.NUMBER },
                      yPct: { type: Type.NUMBER },
                      widthPct: { type: Type.NUMBER },
                      heightPct: { type: Type.NUMBER },
                      fontSize: { type: Type.NUMBER },
                      fontFamily: { type: Type.STRING },
                      textAlign: { type: Type.STRING },
                      textColor: { type: Type.STRING },
                      accentColor: { type: Type.STRING },
                      bold: { type: Type.BOOLEAN },
                      italic: { type: Type.BOOLEAN },
                      bgColor: { type: Type.STRING },
                      bgOpacity: { type: Type.NUMBER },
                      bgStyle: { type: Type.STRING },
                      wordByWord: { type: Type.BOOLEAN },
                      activeWordColor: { type: Type.STRING },
                      maxWordsPerLine: { type: Type.NUMBER },
                      borderEnabled: { type: Type.BOOLEAN },
                      borderStyle: { type: Type.STRING },
                      borderColor: { type: Type.STRING },
                      borderWidth: { type: Type.NUMBER },
                      borderOpacity: { type: Type.NUMBER },
                      borderRadius: { type: Type.NUMBER },
                      padding: { type: Type.NUMBER },
                      paddingBgColor: { type: Type.STRING },
                      paddingBgOpacity: { type: Type.NUMBER },
                      minHeightPct: { type: Type.NUMBER },
                      rotationDeg: { type: Type.NUMBER },
                      scale: { type: Type.NUMBER },
                      fillColor: { type: Type.STRING },
                      fillOpacity: { type: Type.NUMBER },
                      strokeColor: { type: Type.STRING },
                      strokeWidth: { type: Type.NUMBER },
                      strokeStyle: { type: Type.STRING },
                      strokeOpacity: { type: Type.NUMBER },
                      visibleFromSec: { type: Type.NUMBER },
                      visibleToSec: { type: Type.NUMBER },
                      transitionIn: transitionSchema,
                      transitionOut: transitionSchema,
                      keyframes: {
                        type: Type.ARRAY,
                        items: keyframeSchema,
                      },
                      aspectRatio: { type: Type.STRING },
                      globalSubtitleEnabled: { type: Type.BOOLEAN },
                    },
                  },
                },
                required: ['type'],
              },
            },
          },
          required: ['reply', 'actions'],
        },
      },
    }),
    (msg) => statusLog.push(msg)
  );

  const raw = (response.text ?? '{}').trim();
  // Simpan raw response ke file log untuk analisis.
  try {
    const logDir = path.resolve(process.cwd(), 'data');
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.resolve(logDir, 'ai-raw-log.jsonl');
    fs.appendFileSync(
      logPath,
      JSON.stringify({ ts: new Date().toISOString(), raw, messages: params.messages }) + '\n'
    );
  } catch {
    // Abaikan error penulisan log.
  }
  let parsed: { reply?: string; actions?: AssistantAction[] } = {};
  try {
    parsed = JSON.parse(raw) as { reply?: string; actions?: AssistantAction[] };
  } catch {
    parsed = {};
  }
  return {
    reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply : 'Siap.',
    actions: Array.isArray(parsed.actions) ? (parsed.actions as AssistantAction[]) : [],
    statusLog,
    rawResponse: raw,
  };
}

export interface GeneratedSubtitleStyleDraft {
  bgStyle?: 'box' | 'line';
  bgColor?: string;
  bgOpacity?: number;
  wordByWord?: boolean;
  activeWordColor?: string;
  fontFamily?: 'sans' | 'serif' | 'mono';
  borderEnabled?: boolean;
  borderStyle?: ObjectBorderStyle;
  borderColor?: string;
  borderWidth?: number;
  borderOpacity?: number;
  borderRadius?: number;
  padding?: number;
}

export interface GeneratedProjectDirectivesDraft {
  aspectRatio?: AspectRatioMode;
  sceneCount?: number;
  visualMode?: VisualSourceMode;
  includeNewsPhotos?: boolean;
  ttsProvider?: TtsProviderId;
  ttsVoice?: string;
  voiceGender?: 'male' | 'female';
  narrationStyle?: NarrationStyleId;
  bgmEnabled?: boolean;
  bgmVolume?: number;
  subtitleEnabled?: boolean;
  interpretationSummary?: string;
}

export async function generateStoryboardFromTopic(params: {
  topic: string;
  sceneCount: number;
  style?: string;
  narrationStyle?: NarrationStyleId;
  aspectRatio?: AspectRatioMode;
  visualMode?: VisualSourceMode;
  ttsVoice?: string;
  ttsProvider?: TtsProviderId;
  newsSources?: NewsStoryboardSource[];
  newsMode?: NewsKronikMode;
  newsTrendRadar?: NewsTrendRadar;
  newsIncludeTrendCard?: boolean;
}): Promise<{
  projectTitle: string;
  stylePreset?: string;
  comicStylePrompt?: string;
  subtitleStyle?: GeneratedSubtitleStyleDraft;
  projectDirectives?: GeneratedProjectDirectivesDraft;
  scenes: GeneratedStorySceneDraft[];
}> {
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi untuk penulis naskah AI. Anda tetap dapat menulis narasi dan membuat gambar dengan Flux gratis secara manual.'
    );
  }

  const ruleDirectives = interpretQuickPromptDirectives(params.topic);
  const resolvedStyle =
    (typeof params.style === 'string' && params.style.trim() ? params.style.trim() : undefined) ??
    ruleDirectives.style;
  const resolvedVisualMode: VisualSourceMode =
    params.visualMode && params.visualMode !== 'auto'
      ? params.visualMode
      : ruleDirectives.visualMode ??
        (resolvedStyle && /(komik|comic|kartun|cartoon|anime|manga)/i.test(resolvedStyle)
          ? 'ai-only'
          : 'auto');
  const count = Math.max(
    1,
    Math.min(12, Math.round(ruleDirectives.sceneCount ?? params.sceneCount ?? 4))
  );
  const ratio: AspectRatioMode =
    (ruleDirectives.aspectRatio ?? params.aspectRatio) === '16:9' ? '16:9' : '9:16';
  const ratioDesc =
    ratio === '16:9'
      ? '16:9 lanskap widescreen (1920x1080)'
      : '9:16 potret vertikal (1080x1920)';
  const styleInstruction = resolvedStyle
    ? `Gaya video yang diminta: "${resolvedStyle}".`
    : 'Deteksi gaya video terbaik secara otomatis dari prompt/topik pengguna (prioritaskan gaya dokumenter/investigasi dengan foto nyata KECUALI prompt meminta komik, kartun, anime, fantasi, atau melarang foto asli).';
  const visualSourceInstruction =
    resolvedVisualMode === 'ai-only'
      ? 'ATURAN KERAS VISUAL (WAJIB DIPATUHI): Pengguna meminta ilustrasi/komik AI MURNI dan MELARANG foto asli! Seluruh shots[] dan overlayObjects[] WAJIB memakai visualType "comic_panel", "historical_illustration", atau "ai_illustration" (DILARANG KERAS memakai "real_photo", "archival_photography", "documentary_photography", "evidence_photo", atau "news_photo"). Tulis visualPrompt & comicStylePrompt dengan gaya komik/ilustrasi yang konsisten!'
      : resolvedVisualMode === 'real-photo-only'
        ? 'ATURAN KERAS VISUAL: Pengguna meminta FOTO NYATA / ARSIP / BERITA asli. Gunakan visualType "real_photo" | "archival_photography" | "documentary_photography" | "news_photo" pada semua shot utama.'
        : 'Pemilihan visual cerdas: utamakan foto nyata untuk topik fakta/sejarah/kasus/berita, atau ilustrasi AI untuk komik/fantasi/rekonstruksi.';
  const effectiveNarrationStyleId = ruleDirectives.narrationStyle ?? params.narrationStyle;
  const narrationStyleDef = effectiveNarrationStyleId
    ? getNarrationStyle(effectiveNarrationStyleId)
    : null;
  const narrationToneInstruction = narrationStyleDef
    ? `Gaya narasi / voiceover yang wajib digunakan di seluruh narrationText & shot.narration: "${narrationStyleDef.label}" — ${narrationStyleDef.writerInstruction}`
    : '';
  const allNarrationStylesList = NARRATION_STYLES.map(
    (st) => `${st.id} ("${st.label}": ${st.shortDesc})`
  ).join(', ');

  const newsMode: NewsKronikMode =
    params.newsMode === 'chronology' ||
    params.newsMode === 'multi-perspective' ||
    params.newsMode === 'daily-digest'
      ? params.newsMode
      : 'auto';

  const rawValidNews = (params.newsSources || []).filter(
    (n) => n && n.title?.trim() && (n.content?.trim() || n.url?.trim())
  );
  const orderedNewsSources =
    newsMode === 'chronology'
      ? [...rawValidNews].sort((a, b) => {
          const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : Number.MAX_SAFE_INTEGER;
          const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : Number.MAX_SAFE_INTEGER;
          return (Number.isFinite(ta) ? ta : Number.MAX_SAFE_INTEGER) - (Number.isFinite(tb) ? tb : Number.MAX_SAFE_INTEGER);
        })
      : rawValidNews;
  const selectedNews = orderedNewsSources.slice(0, 6);
  const mediaOutlets = Array.from(new Set(selectedNews.map((s) => s.sourceLabel).filter(Boolean)));

  const newsModeInstruction =
    newsMode === 'chronology'
      ? `- MODE TIMELINE / KRONOLOGI KETAT: Susun adegan dari peristiwa paling awal ke paling baru berdasarkan tanggal di atas. Setiap adegan WAJIB mencantumkan tanggal/periode spesifik pada field "yearLocation" (mis. "12 Jan 2026 · Jakarta") dan kartu stempel tanggal di textOverlays (fontFamily: "mono").`
      : newsMode === 'multi-perspective'
        ? `- MODE MULTI-SUDUT PANDANG (${mediaOutlets.join(', ') || 'Multi-Media'}): Bandingkan penekanan fakta, sudut pandang, atau narasi antar media sumber secara berimbang. Sebutkan nama media saat mengutip poin berbeda dan tampilkan kartu perbandingan singkat pada textOverlays.`
        : newsMode === 'daily-digest'
          ? `- MODE RANGKUMAN BERITA HARIAN: Sajikan ringkasan berita harian bergaya news anchor yang padat, objektif, dan cepat; tiap adegan membahas satu perkembangan utama lengkap dengan badge media sumber dan angka kunci di textOverlays.`
          : `- Jika terdapat lebih dari 1 sumber berita, gabungkan secara kronologis atau bandingkan sudut pandangnya dengan menyebut nama media secara natural (mis. "Dilaporkan oleh ${selectedNews[0]?.sourceLabel || 'media'}...").`;

  const radarSummaryBlock = (() => {
    const radar = params.newsTrendRadar;
    if (!radar || radar.totalArticles === 0 || params.newsIncludeTrendCard === false) return '';
    const outletsText = radar.topOutlets
      .slice(0, 5)
      .map((o) => `${o.label}: ${o.count} artikel (${o.sharePct}%)`)
      .join(', ');
    const keywordsText = radar.topKeywords
      .slice(0, 6)
      .map((k) => `${k.word} (${k.count}×)`)
      .join(', ');
    const timelineText = radar.timelineBuckets
      .slice(-7)
      .map((t) => `${t.date}: ${t.count}`)
      .join(' | ');
    const sent = radar.sentimentCounts;
    const spanText =
      radar.dateSpan.earliest && radar.dateSpan.latest
        ? `${radar.dateSpan.earliest} s/d ${radar.dateSpan.latest}`
        : 'terkini';
    return `\nRADAR TREN & STATISTIK LIPUTAN MEDIA (${radar.totalArticles} ARTIKEL DARI ${radar.uniqueOutlets} MEDIA · PERIODE ${spanText}):
- Media Teraktif: ${outletsText || '-'}
- Kata Kunci Dominan: ${keywordsText || '-'}
- Sebaran Kronologi: ${timelineText || '-'}
- Nada Liputan: ${sent.positive} positif · ${sent.neutral} netral · ${sent.negative} kritis/peringatan
WAJIB: Buat minimal 1 kartu data/radar tren pada adegan pembuka atau adegan analisis menggunakan textOverlays (fontFamily: "mono", kicker: "RADAR MEDIA", teks ringkas bermuatan angka nyata dari statistik di atas seperti jumlah media, rentang tanggal, atau topik dominan) serta bila cocok sertakan visualType "data_infographic" pada salah satu shot!`;
  })();

  const newsDossierBlock =
    selectedNews.length > 0
      ? `\nSUMBER BERITA NYATA TERVERIFIKASI (${selectedNews.length} ARTIKEL — WAJIB DIJADIKAN DASAR FAKTA & KRONOLOGI):
${selectedNews
  .map((art, idx) => {
    const dt = art.publishedAt ? art.publishedAt.slice(0, 10) : 'terbaru';
    const auth = art.author ? ` · Penulis: ${art.author}` : '';
    const body = String(art.content || '').trim().slice(0, 2800);
    return `[SUMBER ${idx + 1}] ${art.sourceLabel} (${dt}${auth})
Judul: ${art.title}
Isi Berita:
${body}`;
  })
  .join('\n\n')}${radarSummaryBlock}

ATURAN KHUSUS KRONIK BERBASIS BERITA:
- Susun naskah berdasar fakta, angka, tanggal, lokasi, nama tokoh, dan kutipan langsung dari SUMBER BERITA di atas (JANGAN mengarang data di luar sumber).
${newsModeInstruction}
- Gunakan visualType "news_photo" / "documentary_photography" pada mayoritas shot serta overlayObjects untuk foto tokoh/lokasi, dan sertakan tanggal berita serta angka/fakta kunci ke dalam textOverlays (di area aman yPct <= 66).
`
      : '';

  const keyframeSchema = {
    type: Type.OBJECT,
    properties: {
      time: { type: Type.NUMBER },
      x: { type: Type.NUMBER },
      y: { type: Type.NUMBER },
      scale: { type: Type.NUMBER },
      rotation: { type: Type.NUMBER },
      opacity: { type: Type.NUMBER },
      easing: { type: Type.STRING },
    },
  };

  const transitionSchema = {
    type: Type.OBJECT,
    properties: {
      mode: { type: Type.STRING },
      durationSec: { type: Type.NUMBER },
    },
  };

  const overlayObjectSchema = {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING },
      visualPrompt: { type: Type.STRING },
      searchKeywords: { type: Type.STRING },
      visualType: { type: Type.STRING },
      shotIndex: { type: Type.NUMBER },
      cueIndex: { type: Type.NUMBER },
      xPct: { type: Type.NUMBER },
      yPct: { type: Type.NUMBER },
      scale: { type: Type.NUMBER },
      rotationDeg: { type: Type.NUMBER },
      motionPreset: { type: Type.STRING },
      borderEnabled: { type: Type.BOOLEAN },
      borderStyle: { type: Type.STRING },
      borderColor: { type: Type.STRING },
      borderWidth: { type: Type.NUMBER },
      borderOpacity: { type: Type.NUMBER },
      borderRadius: { type: Type.NUMBER },
      padding: { type: Type.NUMBER },
      paddingBgColor: { type: Type.STRING },
      paddingBgOpacity: { type: Type.NUMBER },
      transitionIn: transitionSchema,
      transitionOut: transitionSchema,
      keyframes: {
        type: Type.ARRAY,
        items: keyframeSchema,
      },
    },
    required: ['visualPrompt', 'searchKeywords'],
  };

  const response = await generateContentWithModelFallback(async (ai, model) =>
    ai.models.generateContent({
      model,
      contents: `Kamu adalah sutradara kreatif, motion designer, sekaligus AI Assistant ahli di Kronik Studio.
Tugasmu menerjemahkan SEMUA maksud & instruksi teknis di dalam prompt pengguna berikut menjadi konfigurasi proyek + naskah produksi lengkap dalam Bahasa Indonesia:
Prompt Pengguna: "${params.topic}"

KONTEKS TERDETEKSI & TARGET:
- Rasio kanvas target: ${ratioDesc}
- ${styleInstruction}
- ${visualSourceInstruction}
- ${narrationToneInstruction || 'Sesuaikan gaya narasi dengan permintaan prompt pengguna.'}${newsDossierBlock}
- Bagi menjadi tepat ${count} adegan yang saling bersambung dengan alur memikat sejak detik pertama.
- PENTING: Pisahkan antara INSTRUKSI PRODUKSI (seperti "pakai suara pria", "buat gaya komik jangan pakai foto asli", "tanpa musik", "versi short") dengan ISI CERITA! JANGAN menulis kalimat perintah seperti "pakai suara pria" atau "jangan pakai foto asli" ke dalam teks narasi (narrationText/subtitle)! Terapkan instruksi itu ke dalam "projectDirectives", "visualType", "comicStylePrompt", dan "subtitleStyle".

PENGETAHUAN LENGKAP FITUR & FUNGSI KRONIK STUDIO (GUNAKAN & PETAKAN KE "projectDirectives"):
1. VOICEOVER / SUARA AI (ttsProvider & ttsVoice):
   - edge-tts (Gratis):
     * "id-ID-ArdiNeural" (Indonesia Pria Natural — pilih ini bila user minta suara pria / laki-laki / cowok / bapak!)
     * "id-ID-GadisNeural" (Indonesia Wanita Natural — pilih ini bila user minta suara wanita / perempuan / cewek / ibu!)
     * "en-US-GuyNeural" (English Pria), "en-US-AriaNeural" (English Wanita)
     * "ms-MY-YasminNeural" (Melayu Wanita), "ja-JP-NanamiNeural" (Jepang Wanita)
   - gemini-tts (Google Gemini TTS Natural Gratis · Terbatas Kuota): "Charon" (Pria Berat/Dramatis), "Fenrir" (Pria Mendalam/Dokumenter), "Puck" (Pria Hangat), "Kore" (Wanita Tegas), "Zephyr" (Wanita Puitis)
   - gemini-tts-expressive (Google Gemini TTS Ekspresif Bercerita Gratis · Terbatas Kuota): suara natural ekspresif ("Puck", "Kore", "Charon", "Fenrir", "Zephyr", "Aoede")
   - openai-tts: "onyx" (Pria Dalam), "echo" (Pria Klasik), "nova" (Wanita Hangat), "alloy" (Netral), "shimmer" (Ekspresif)
   - elevenlabs-tts: "pNInz6obpgDQGcFmaJgB" (Adam · Pria), "21m00Tcm4TlvDq8ikWAM" (Rachel · Wanita), "EXAVITQu4vr4xnSDxMaL" (Bella)
2. 12 GAYA NARASI (narrationStyle): ${allNarrationStylesList}.
3. MODE VISUAL (visualMode):
   - "ai-only": Ilustrasi / Komik / Kartun / Anime AI penuh — TANPA foto asli/berita (isi includeNewsPhotos: false, semua shot & overlay pakai "comic_panel" / "ai_illustration" / "historical_illustration"). WAJIB dipilih bila user minta komik, kartun, anime, atau mengatakan "jangan pakai foto asli / tanpa foto nyata"!
   - "real-photo-only": Foto nyata/arsip/berita saja ("real_photo", "archival_photography", "documentary_photography", "news_photo").
   - "auto": Campuran cerdas (foto nyata untuk fakta/kasus/sejarah + ilustrasi/peta/infografik untuk rekonstruksi).
4. RASIO, ADEGAN, SUBTITLE SERAGAM & MUSIK:
   - aspectRatio: "9:16" (Short/Reels/TikTok/Vertikal) | "16:9" (YouTube/Lanskap/Widescreen).
   - subtitleStyle: berlaku SERAGAM di seluruh adegan! { bgStyle: "box"|"line", wordByWord: boolean, activeWordColor, fontFamily: "sans"|"serif"|"mono", bgColor, bgOpacity, borderEnabled, borderStyle: "solid"|"dashed"|"dotted"|"double", borderColor, borderWidth, borderOpacity, borderRadius, padding }; global subtitleEnabled (false hanya jika user minta tanpa subtitle).
   - bgmEnabled (false jika user minta tanpa musik/backsound), bgmVolume (0.1..0.4, otomatis ducking saat narasi bicara).
5. EFEK, BORDER OBJEK, TATA LETAK KOTAK TEKS & KAMERA KRONIK STUDIO:
   - atmosphere: "none"|"dust"|"pollen"|"snow"|"embers"|"sunbeams"|"rain"|"sakura"|"autumn-leaves"|"fireflies"|"starfield"|"confetti"|"bokeh"|"ash"|"bubbles"|"neon-sparks"|"matrix"|"lightning-storm"|"mist"|"blood-spores" (plus atmosphereIntensity 0.1..2.5)
   - transition: "none"|"dissolve"|"fade-black"|"slide-left"|"slide-right"|"slide-up"|"zoom"|"whip-pan-left"|"whip-pan-right"|"push-left"|"push-right"|"iris"|"camera-pan"|"page-turn" (gunakan "page-turn" = "Buka Halaman Buku" untuk bab buku/komik/kronik halaman!).
   - BORDER & PADDING OBJEK: overlayObjects[], textOverlays[], shapes[] mendukung borderEnabled, borderStyle ('solid'|'dashed'|'dotted'|'double'), borderColor, borderWidth, borderOpacity, borderRadius, padding (serta paddingBgColor/paddingBgOpacity pada overlayObjects; strokeStyle pada shapes).
   - ATURAN PINTAR KOTAK TEKS (textOverlays[]): 1 kotak teks -> perbesar lebar hingga 75% (widthPct 68..75); 2–3 kotak mendatar -> yPct sama, gap horizontal rapi, minHeightPct sama; 4+ kotak -> grid 2 baris; jika tinggi jauh berbeda -> tumpuk vertikal atau tampilkan bergiliran via visibleFromSec/keyframes.
   - colorGrading ({brightness, contrast, saturation, temperature, tint}), vignetteIntensity (0..1), cameraMotionPreset, keyframes skala/posisi (scale 0..10), overlayObjects, textOverlays, shapes (hanya 4 purpose valid: photo_frame|text_backdrop|timeline_divider|focus_callout).

ARAHAN KREATIVITAS SESUAI GAYA & NARASI:
1. GAYA INVESTIGATIF / KRONOLOGI / KASUS NYATA / SEJARAH NYATA / DATA / BERITA:
   - Gunakan BANYAK shot cepat per adegan (3 hingga 7 shot per adegan, tiap fakta/lokasi/kronologi ganti visual!).
   - Jika visualMode != "ai-only", UTAMAKAN foto nyata/arsip nyata ("real_photo", "archival_photography", "documentary_photography", "evidence_photo", "news_photo") pada mayoritas shot (minimal 60–80%), padukan dengan "historical_reconstruction" / "animated_map" / "data_infographic". Jika visualMode === "ai-only", tetap buat adegan cepat namun semua shot pakai "comic_panel" / "historical_illustration" / "ai_illustration"!
   - Sertakan "textOverlays" (stempel tanggal/jam kronologi, angka data/statistik, label bukti, lower-third dengan kicker, fontFamily:"mono"|"sans", bgColor, bgOpacity, borderColor, & animasi keyframes pop-in!).
   - Hanya tambahkan "shapes" jika memiliki fungsi jelas (purpose: "photo_frame" | "text_backdrop" | "timeline_divider" | "focus_callout") dengan pairWith bila berpasangan; jika tidak perlu, biarkan shapes: [].
   - Atur colorGrading agak tegas/kontras (mis. contrast 1.1, saturation 0.88, temperature -0.1) & subtitleStyle { bgStyle: "line", wordByWord: true, activeWordColor: "#FACC15" }.
2. GAYA KOMIK / KARTUN / FANTASI / FIKSI (atau jika user meminta komik / tanpa foto asli):
   - 2–5 shot sinematik bergaya komik/ilustrasi per adegan dengan visualType "comic_panel" / "ai_illustration" / "historical_illustration" (DILARANG memakai "real_photo"), panel dinamis, overlayObjects bergaya komik, atmosphere (dust/embers/rain/sunbeams), transisi page-turn/iris/whip-pan-left/dissolve, serta gerak kamera/skala ekspresif.
   - Tulis comicStylePrompt dalam Bahasa Inggris secara kaya sesuai gaya komik yang diminta (mis. "Graphic novel comic panel art, crisp ink linework, cel-shaded dramatic lighting, vibrant comic colors, no text").
3. GAYA EDUKASI / EXPLAINER:
   - Pacing terstruktur (2–5 shot), campuran objek/tempat + diagram/infografik + kartu poin kunci beranimasi (textOverlays, plus shape hanya jika berfungsi sebagai backdrop/divider/callout).

DUA REFERENSI KREATIF UNGGULAN (ACUAN KUALITAS — WAJIB BERKREASI SENDIRI):
1) Pola "Atlas Cahaya" (Dokumenter Epik Multi-Gaya): tiap adegan memiliki penyajian visual unik—pembuka berbingkai, kolase 2 foto miring + timeline_divider, sorotan focus_callout presisi, kartu KPI beranimasi overshoot, kutipan serif italic, dan penutup kartu berjenjang dengan variasi transition & atmosphere.
2) Pola "Berkas 305" (Investigasi Kasus & Deretan Bukti Data-Fakta): tata letak asimetris split dossier, radar + focus_callout, serta teknik **deretan 2–3 objek melayang berdampingan berderet** (${ratio === '16:9' ? 'mis. xPct 20, 50, 80 pada yPct 38, scale 0.27..0.32' : 'mis. xPct 26, 74 atau 3 serangkai ringkas pada yPct 34, scale 0.26..0.30'}) dengan **kartu data/fakta tepat di bawah tiap objek** (yPct 60..64) dan **animasi skala + posisi dinamis** (keyframes: t=0 scale 0.08 masuk overshoot ke 0.32 -> menyorot membesar & naik saat dibahas -> menggeser ruang untuk kesimpulan!).
- PENTING: Gunakan keduanya hanya sebagai inspirasi standar sinematik, BUKAN cetakan kaku. Rancang palet, komposisi, tipografi, variasi kamera, dan ide kreatif baru yang orisinal sesuai topik "${params.topic}"!

ATURAN PRESISI KOORDINAT SCREEN, UKURAN OBJEK, OVERLAP & SHAPE (WAJIB DIPATUHI):
- DIMENSI KANVAS & MATEMATIKA PIKSEL (${ratio}):
  * ${ratio === '9:16'
    ? 'Kanvas potret 1080 × 1920 px: 1% lebar = 10.8 px, 1% tinggi = 19.2 px. Area subtitle bawah: yPct 74..96 (tinggi ~422 px). Area aman utama untuk konten non-subtitle: xPct 8..92, yPct 8..68.'
    : 'Kanvas lanskap 1920 × 1080 px: 1% lebar = 19.2 px, 1% tinggi = 10.8 px. Area subtitle bawah: yPct 74..96 (tinggi ~238 px). Area aman utama untuk konten non-subtitle: xPct 6..94, yPct 8..68.'}
  * DILARANG menaruh textOverlays, overlayObjects, atau shapes di area subtitle (yPct > 68)!
  * Kartu header/badge tanggal di atas: xPct 50 (atau 28..72), yPct 12..22, widthPct ${ratio === '9:16' ? '62..82' : '38..58'}.
  * Kartu info tengah/lower-third aman: xPct 28..72, yPct 54..66.
- UKURAN TEKS & OVERLAY OBJECTS:
  * textOverlays.fontSize dirender 2× lebih besar pada kanvas 1080p! Pakai fontSize 18..24 untuk badge/info data dan 26..32 untuk headline utama. JANGAN gunakan fontSize >= 40!
  * Kotak perkiraan overlayObject (fitMode: "contain"): lebar ≈ 78% × scale, tinggi ≈ ${ratio === '9:16' ? '39% × scale' : '70% × scale'}. Jadi pada scale 0.44 di 9:16, objek berukuran ±34% × 17% layar (±370 × 330 px).
- ATURAN TUMPANG TINDIH (ESTETIKA GAMBAR vs TEKS):
  * Gambar/ilustrasi (overlayObjects) BOLEH sedikit tumpang tindih sudut/tepinya (overlap estetika ~15–22% untuk efek kolase majalah/dokumenter) dengan gambar lain selama fokus utama tetap terlihat.
  * DILARANG KERAS gambar/ilustrasi atau shape apa pun bertumpuk/menutupi teks (textOverlays maupun area subtitle yPct > 68)! Pastikan jarak antar pusat teks dan gambar memberi ruang bersih sehingga semua tulisan 100% terbaca jelas.
- ATURAN KETAT PEMBUATAN SHAPE (JANGAN ASAL BUAT):
  * DILARANG membuat shape acak/dekoratif tanpa tujuan! Jika tidak ada fungsi visual yang jelas, WAJIB biarkan shapes: [].
  * Setiap shape WAJIB mengisi "purpose" dengan salah satu dari 4 fungsi ini saja:
    1) "photo_frame": bingkai belakang kartu foto/overlayObject — isi "pairWith" sesuai overlayObject.name dan pastikan widthPct/heightPct = ukuran objek + 4..6% padding, fillOpacity rendah/0.
    2) "text_backdrop": panel belakang textOverlay agar kontras — isi "pairWith" sesuai teks terkait, ukuran lebih besar 4..6% dari teks.
    3) "timeline_divider": garis pemisah/penunjuk kronologi ("line", heightPct 0.8..1.8).
    4) "focus_callout": penanda sorotan bukti/lokasi penting ("ellipse"/"rectangle", fillOpacity 0..0.12, stroke tegas, ukuran pas dengan rasio kanvas: ${ratio === '9:16' ? 'lingkaran heightPct ≈ widthPct * 9 / 16' : 'lingkaran heightPct ≈ widthPct * 16 / 9'}).
- SHOT LAYER, OBJEK MELAYANG DI DALAM SHOT (overlayObjects) & MOTION:
  * Setiap shot utama full-screen WAJIB layerRole: "background", fitMode: "cover" agar latar belakang memenuhi layar tanpa celah hitam.
  * Di setiap adegan, sertakan 1 hingga 3 "overlayObjects[]" (foto melayang / potret tokoh / bukti dokumen / artefak / peta; bisa tampil bergiliran ATAU berdampingan berderet menampilkan data & fakta bersama textOverlays di bawahnya) yang muncul tepat di atas background shot selaras dengan kata kunci narasi dan TIDAK bertumpuk dengan textOverlays/subtitle!
  * Aturan penempatan, ukuran & animasi overlayObjects[]:
    - Kaitkan via shotIndex (0-based) dan cueIndex (0-based frasa subtitle ke-berapa di adegan saat objek itu disebut narator) sehingga objek muncul tepat saat kata kuncinya diucapkan dan bertahan sampai akhir shot!
    - Posisi aman: xPct ${ratio === '16:9' ? '18..82' : '24..76'} (variasikan kiri/tengah/kanan antar objek atau susun berderet sejajar di 16:9 mis. 20, 50, 80), yPct 28..56 (jauhi badge header yPct < 22 dan jauhi subtitle yPct > 68). Jika ada textOverlay di sisi kiri/atas, taruh overlayObject di sisi berlawanan atau tepat di atas kartu datanya!
    - Ukuran proporsional: scale 0.26..0.54 (pakai 0.26..0.33 saat 3 objek berdampingan berderet; jangan >= 0.78), rotationDeg halus -4..4 (mis. -2.5 atau 2.5 agar seperti kartu/foto dokumenter hidup).
    - Transisi & animasi skala+posisi WAJIB hidup: isi transitionIn (pilih bervariasi: "zoom-in" | "slide-up" | "slide-left" | "slide-right" | "wipe-left" | "fade", durationSec: 0.35), transitionOut ("fade" | "zoom-out" | "slide-down", durationSec: 0.26), motionPreset ("float" | "sway" | "ken-zoom-in"), DAN minimal 2–4 keyframes lokal beranimasi skala+posisi (time mulai 0, mis. t=0 {x: x+8, y: y+8, scale: 0.08, opacity: 0} -> t=0.45 {x, y, scale: scale*1.1, opacity: 1, easing:"ease-out"} -> t=1.2 {x, y, scale, opacity: 1} -> t=2.6 {x, y: y-2, scale: scale*1.04, opacity: 1}).
    - searchKeywords pada overlayObjects[] WAJIB berbeda dan lebih spesifik daripada searchKeywords shot background-nya (mis. background adalah lokasi kejadian/suasana, overlayObjects adalah foto tokoh/dokumen/peta/benda yang dibahas narator).
  * Tiap background shot juga wajib mengisi motionPreset (ken-zoom-in | ken-zoom-out | pan-left | pan-right | pan-up | float) ATAU keyframes (x/y/scale/opacity) dengan >= 2 titik mulus. Untuk keyframes di dalam shot/overlayObject/textOverlay/shape, tulis waktu mulai dari 0 (detik awal kemunculan item itu) lalu 0.35 atau 2.2.
- KATA KUNCI FOTO NYATA (searchKeywords):
  * WAJIB isi searchKeywords pada setiap shot dan setiap overlayObject dengan **2–4 kata benda/nama tokoh/nama lokasi/peristiwa konkret dalam Bahasa Inggris atau Indonesia** tanpa kata sifat/kamera seperti "close-up", "cinematic", "dramatic", "archival photograph of" (contoh BAIK: "Banda Neira fort", "Louvre Mona Lisa", "Jakarta proclamation 1945", "Puncak Jaya Papua").

DETAIL FIELD YANG HARUS DIHASILKAN:
- projectTitle (judul bersih tanpa mengulang perintah suara/rasio), stylePreset, comicStylePrompt (prompt gaya visual global Bahasa Inggris, no text)
- projectDirectives: rangkuman penerjemahan instruksi dari prompt user { aspectRatio ('9:16'|'16:9'), sceneCount, visualMode ('auto'|'ai-only'|'real-photo-only'), includeNewsPhotos (boolean), ttsProvider ('edge-tts'|'gemini-tts'|'gemini-tts-expressive'|'openai-tts'|'elevenlabs-tts'), ttsVoice, voiceGender ('male'|'female'), narrationStyle, bgmEnabled (boolean), bgmVolume, subtitleEnabled (boolean), interpretationSummary (kalimat ringkas apa saja yang diterapkan dari prompt) }
- subtitleStyle: { bgStyle ('box'|'line'), bgColor, bgOpacity, wordByWord, activeWordColor, fontFamily }
- scenes[]:
  * title, yearLocation, narrationText (2–4 kalimat mengalir), comicCaption (maks 22 kata), visualPrompt, atmosphere, transition, cameraMotionPreset, vignetteIntensity (0..1)
  * colorGrading: { brightness, contrast, saturation, temperature, tint }
  * shots[]: WAJIB berisi shot berurutan (2–7 shot!). Tiap shot punya:
    - narration, subtitlePhrases (1–4 frasa <=6 kata; gabungan semua subtitlePhrases sama persis dengan shot.narration, dan gabungan semua shot.narration = scene.narrationText),
    - visualPrompt (WAJIB berdiri sendiri dalam Bahasa Inggris, spesifik, tanpa kata ganti ambigu seperti 'he'/'she'/'they'/'it'/'this place'/'the object'; selalu sebutkan nama tokoh/pakaian/era/lokasi/benda konkret sesuai konteks cerita utuh!),
    - searchKeywords (2–4 kata kunci bersih untuk mencari foto nyata di Wikipedia/Wikimedia/Openverse!),
    - visualType ('real_photo'|'documentary_photography'|'archival_photography'|'evidence_photo'|'news_photo' untuk foto nyata, atau 'historical_illustration'|'historical_reconstruction'|'animated_map'|'data_infographic'|'cinematic_documentary'),
    - layerRole ('background'), fitMode ('cover'),
    - cameraMovement, motionPreset, transitionIn, transitionOut,
    - keyframes (opsional, animasi gerak/zoom shot selaras narasi).
  * overlayObjects[]: WAJIB berisi 1–3 foto/potret/dokumen/peta melayang per adegan yang muncul di dalam shot tanpa menutupi teks! Tiap item punya:
    - name, visualPrompt (WAJIB berdiri sendiri & spesifik tokoh/benda/era dalam Bahasa Inggris tanpa kata ganti ambigu!), searchKeywords (berbeda dari background shot!), visualType ('real_photo'|'evidence_photo'|'archival_photography'|'animated_map'|'data_infographic'),
    - shotIndex (0-based), cueIndex (0-based indeks frasa subtitle seadegan saat objek muncul),
    - xPct (28..72), yPct (28..56), scale (0.36..0.54), rotationDeg (-4..4),
    - motionPreset ('float'|'sway'|'ken-zoom-in'),
    - transitionIn ({mode:'zoom-in'|'slide-up'|'slide-left'|'slide-right'|'wipe-left'|'fade', durationSec:0.35}),
    - transitionOut ({mode:'fade'|'zoom-out'|'slide-down', durationSec:0.26}),
    - keyframes[] (>= 2 titik animasi mulai time: 0).
  * textOverlays[]: kartu tanggal/fakta/angka di zona aman (yPct <= 66, fontSize 18..32) yang terpisah dari overlayObjects, shotIndex (0-based), cueIndex (opsional), styling lengkap, & keyframes[] (mis. t=0 scale=0.82 opacity=0 -> t=0.3 scale=1 opacity=1).
  * shapes[]: HANYA isi jika punya "purpose" valid ('photo_frame'|'text_backdrop'|'timeline_divider'|'focus_callout') + "pairWith" bila berpasangan, di zona aman (yPct <= 68), shotIndex (0-based), xPct/yPct/widthPct/heightPct, fillColor/fillOpacity/strokeColor/strokeWidth, & keyframes[]. Jika tidak ada fungsi jelas, kembalikan [].`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            projectTitle: { type: Type.STRING },
            stylePreset: { type: Type.STRING },
            comicStylePrompt: { type: Type.STRING },
            projectDirectives: {
              type: Type.OBJECT,
              properties: {
                aspectRatio: { type: Type.STRING },
                sceneCount: { type: Type.NUMBER },
                visualMode: { type: Type.STRING },
                includeNewsPhotos: { type: Type.BOOLEAN },
                ttsProvider: { type: Type.STRING },
                ttsVoice: { type: Type.STRING },
                voiceGender: { type: Type.STRING },
                narrationStyle: { type: Type.STRING },
                bgmEnabled: { type: Type.BOOLEAN },
                bgmVolume: { type: Type.NUMBER },
                subtitleEnabled: { type: Type.BOOLEAN },
                interpretationSummary: { type: Type.STRING },
              },
            },
            subtitleStyle: {
              type: Type.OBJECT,
              properties: {
                bgStyle: { type: Type.STRING },
                bgColor: { type: Type.STRING },
                bgOpacity: { type: Type.NUMBER },
                wordByWord: { type: Type.BOOLEAN },
                activeWordColor: { type: Type.STRING },
                fontFamily: { type: Type.STRING },
                borderEnabled: { type: Type.BOOLEAN },
                borderStyle: { type: Type.STRING },
                borderColor: { type: Type.STRING },
                borderWidth: { type: Type.NUMBER },
                borderOpacity: { type: Type.NUMBER },
                borderRadius: { type: Type.NUMBER },
                padding: { type: Type.NUMBER },
              },
            },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  yearLocation: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  comicCaption: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  atmosphere: { type: Type.STRING },
                  transition: { type: Type.STRING },
                  cameraMotionPreset: { type: Type.STRING },
                  vignetteIntensity: { type: Type.NUMBER },
                  colorGrading: {
                    type: Type.OBJECT,
                    properties: {
                      brightness: { type: Type.NUMBER },
                      contrast: { type: Type.NUMBER },
                      saturation: { type: Type.NUMBER },
                      temperature: { type: Type.NUMBER },
                      tint: { type: Type.NUMBER },
                    },
                  },
                  shots: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        narration: { type: Type.STRING },
                        subtitlePhrases: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        visualPrompt: { type: Type.STRING },
                        searchKeywords: { type: Type.STRING },
                        visualType: { type: Type.STRING },
                        layerRole: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        motionPreset: { type: Type.STRING },
                        fitMode: { type: Type.STRING },
                        transitionIn: { type: Type.STRING },
                        transitionOut: { type: Type.STRING },
                        keyframes: {
                          type: Type.ARRAY,
                          items: keyframeSchema,
                        },
                        overlayObjects: {
                          type: Type.ARRAY,
                          items: overlayObjectSchema,
                        },
                      },
                      required: ['narration', 'subtitlePhrases', 'visualPrompt', 'searchKeywords'],
                    },
                  },
                  overlayObjects: {
                    type: Type.ARRAY,
                    items: overlayObjectSchema,
                  },
                  textOverlays: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        kicker: { type: Type.STRING },
                        text: { type: Type.STRING },
                        xPct: { type: Type.NUMBER },
                        yPct: { type: Type.NUMBER },
                        widthPct: { type: Type.NUMBER },
                        fontSize: { type: Type.NUMBER },
                        fontFamily: { type: Type.STRING },
                        textAlign: { type: Type.STRING },
                        textColor: { type: Type.STRING },
                        accentColor: { type: Type.STRING },
                        bgColor: { type: Type.STRING },
                        bgOpacity: { type: Type.NUMBER },
                        borderEnabled: { type: Type.BOOLEAN },
                        borderStyle: { type: Type.STRING },
                        borderColor: { type: Type.STRING },
                        borderWidth: { type: Type.NUMBER },
                        borderOpacity: { type: Type.NUMBER },
                        borderRadius: { type: Type.NUMBER },
                        padding: { type: Type.NUMBER },
                        minHeightPct: { type: Type.NUMBER },
                        shotIndex: { type: Type.NUMBER },
                        cueIndex: { type: Type.NUMBER },
                        keyframes: {
                          type: Type.ARRAY,
                          items: keyframeSchema,
                        },
                      },
                      required: ['text'],
                    },
                  },
                  shapes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        purpose: { type: Type.STRING },
                        shape: { type: Type.STRING },
                        pairWith: { type: Type.STRING },
                        targetLayerId: { type: Type.STRING },
                        targetTextId: { type: Type.STRING },
                        xPct: { type: Type.NUMBER },
                        yPct: { type: Type.NUMBER },
                        widthPct: { type: Type.NUMBER },
                        heightPct: { type: Type.NUMBER },
                        rotationDeg: { type: Type.NUMBER },
                        scale: { type: Type.NUMBER },
                        fillColor: { type: Type.STRING },
                        fillOpacity: { type: Type.NUMBER },
                        strokeColor: { type: Type.STRING },
                        strokeWidth: { type: Type.NUMBER },
                        strokeStyle: { type: Type.STRING },
                        strokeOpacity: { type: Type.NUMBER },
                        padding: { type: Type.NUMBER },
                        borderRadius: { type: Type.NUMBER },
                        shotIndex: { type: Type.NUMBER },
                        cueIndex: { type: Type.NUMBER },
                        keyframes: {
                          type: Type.ARRAY,
                          items: keyframeSchema,
                        },
                      },
                      required: ['shape', 'purpose'],
                    },
                  },
                  subtitleCues: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                        text: { type: Type.STRING },
                      },
                      required: ['start', 'end', 'text'],
                    },
                  },
                },
                required: [
                  'title',
                  'yearLocation',
                  'narrationText',
                  'comicCaption',
                  'visualPrompt',
                  'shots',
                  'overlayObjects',
                ],
              },
            },
          },
          required: ['projectTitle', 'scenes'],
        },
      },
    })
  );

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as {
    projectTitle?: string;
    stylePreset?: string;
    comicStylePrompt?: string;
    subtitleStyle?: GeneratedSubtitleStyleDraft;
    projectDirectives?: GeneratedProjectDirectivesDraft;
    scenes?: GeneratedStorySceneDraft[];
  };
  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('Model AI tidak menghasilkan daftar adegan yang valid.');
  }

  const aiDir = parsed.projectDirectives ?? {};
  const finalVisualMode: VisualSourceMode =
    params.visualMode && params.visualMode !== 'auto'
      ? params.visualMode
      : ruleDirectives.visualMode ??
        (aiDir.visualMode === 'ai-only' || aiDir.visualMode === 'real-photo-only'
          ? aiDir.visualMode
          : resolvedVisualMode);

  const mergedDirectives: GeneratedProjectDirectivesDraft = {
    aspectRatio:
      ruleDirectives.aspectRatio ??
      (aiDir.aspectRatio === '16:9' || aiDir.aspectRatio === '9:16'
        ? aiDir.aspectRatio
        : ratio),
    sceneCount: ruleDirectives.sceneCount ?? aiDir.sceneCount ?? count,
    visualMode: finalVisualMode,
    includeNewsPhotos:
      finalVisualMode === 'ai-only'
        ? false
        : ruleDirectives.includeNewsPhotos ?? aiDir.includeNewsPhotos,
    ttsProvider:
      ruleDirectives.ttsProvider ??
      params.ttsProvider ??
      (aiDir.ttsProvider as TtsProviderId | undefined) ??
      'edge-tts',
    ttsVoice: ruleDirectives.ttsVoice ?? params.ttsVoice ?? aiDir.ttsVoice,
    voiceGender:
      ruleDirectives.voiceGender ??
      (aiDir.voiceGender === 'male' || aiDir.voiceGender === 'female'
        ? aiDir.voiceGender
        : undefined),
    narrationStyle:
      ruleDirectives.narrationStyle ??
      (aiDir.narrationStyle as NarrationStyleId | undefined) ??
      params.narrationStyle,
    bgmEnabled: ruleDirectives.bgmEnabled ?? aiDir.bgmEnabled,
    bgmVolume: ruleDirectives.bgmVolume ?? aiDir.bgmVolume,
    subtitleEnabled: ruleDirectives.subtitleEnabled ?? aiDir.subtitleEnabled,
    interpretationSummary:
      [ruleDirectives.interpretationSummary, aiDir.interpretationSummary]
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .join(' · ') || undefined,
  };

  // Pastikan jika mode AI-only ("buat komik" / "jangan pakai foto asli"), tidak ada visualType real_photo yang lolos
  const sanitizedScenes: GeneratedStorySceneDraft[] =
    finalVisualMode === 'ai-only'
      ? parsed.scenes.map((sc) => ({
          ...sc,
          shots: Array.isArray(sc.shots)
            ? sc.shots.map((sh) => ({
                ...sh,
                visualType:
                  /(real_photo|archival_photography|documentary_photography|evidence_photo|news_photo)/i.test(
                    String(sh.visualType || '')
                  )
                    ? 'comic_panel'
                    : sh.visualType || 'comic_panel',
              }))
            : sc.shots,
          overlayObjects: Array.isArray(sc.overlayObjects)
            ? sc.overlayObjects.map((ov) => ({
                ...ov,
                visualType:
                  /(real_photo|archival_photography|documentary_photography|evidence_photo|news_photo)/i.test(
                    String(ov.visualType || '')
                  )
                    ? 'comic_panel'
                    : ov.visualType || 'comic_panel',
              }))
            : sc.overlayObjects,
        }))
      : parsed.scenes;

  const resolvedProjectTitle =
    String(
      parsed.projectTitle ||
        (parsed as { title?: string }).title ||
        params.topic ||
        'Proyek Kronik AI'
    ).trim() || 'Proyek Kronik AI';

  return {
    projectTitle: resolvedProjectTitle,
    stylePreset: parsed.stylePreset,
    comicStylePrompt: parsed.comicStylePrompt,
    subtitleStyle: parsed.subtitleStyle,
    projectDirectives: mergedDirectives,
    scenes: sanitizedScenes,
  };
}

export async function generateSocialCaptionForProject(params: {
  project: ComicProject;
  platform?: SocialPlatform;
  variantSeed?: number;
}): Promise<SocialCaptionResult> {
  const platform: SocialPlatform =
    params.platform === 'tiktok' ||
    params.platform === 'reels' ||
    params.platform === 'shorts'
      ? params.platform
      : 'all';
  const fallback = buildLocalSocialCaption(params.project, platform, params.variantSeed ?? 0);

  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    return fallback;
  }

  const sceneSummary = (params.project.scenes || [])
    .slice(0, 10)
    .map((s, idx) => {
      const loc = s.yearLocation ? ` (${s.yearLocation})` : '';
      const nar = (s.narrationText || '').trim();
      return `${idx + 1}. ${s.title || `Adegan ${idx + 1}`}${loc}: ${nar}`;
    })
    .join('\n');

  const platformNote =
    platform === 'tiktok'
      ? 'Target platform: TikTok (hook tajam di baris pertama, santai tapi informatif, CTA ajak komentar/simpan).'
      : platform === 'reels'
        ? 'Target platform: Instagram Reels (ringkas, elegan, CTA simpan/bagikan).'
        : platform === 'shorts'
          ? 'Target platform: YouTube Shorts (hook rasa ingin tahu kuat, ringkas, CTA like/subscribe).'
          : 'Target platform: Lintas platform (TikTok, Instagram Reels, YouTube Shorts).';

  const prompt = `Buatkan caption media sosial berbahasa Indonesia yang ringkas, menarik, dan siap salin untuk video dokumenter/komik pendek berikut.

Judul: ${params.project.title || 'Proyek Kronik'}
${platformNote}

Ringkasan Adegan:
${sceneSummary}

Aturan ketat:
- Caption maksimal 2-3 kalimat pendek (hook kuat + inti cerita + ajakan interaksi singkat), tidak bertele-tele, tanpa emoji berlebihan (maksimal 1-2 emoji atau tanpa emoji).
- Sertakan 6 sampai 8 hashtag yang relevan, ringkas, tanpa spasi (diawali #), kombinasi spesifik topik dan umum.
- Kembalikan JSON valid dengan field "caption" (string) dan "hashtags" (array of strings).`;

  try {
    const response = await generateContentWithModelFallback((ai, model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              caption: { type: Type.STRING },
              hashtags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['caption', 'hashtags'],
          },
        },
      })
    );
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      caption?: string;
      hashtags?: string[];
    };
    const caption = String(parsed.caption || '').trim();
    const hashtags = Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .map((h) => String(h || '').trim().replace(/\s+/g, ''))
          .filter(Boolean)
          .map((h) => (h.startsWith('#') ? h : `#${h}`))
          .slice(0, 10)
      : fallback.hashtags;
    if (!caption) return fallback;
    const cleanTags = hashtags.length > 0 ? hashtags : fallback.hashtags;
    return {
      caption,
      hashtags: cleanTags,
      fullText: `${caption}\n\n${cleanTags.join(' ')}`.trim(),
      source: 'gemini',
    };
  } catch {
    return fallback;
  }
}

export interface QuickScriptSceneDraft {
  title: string;
  yearLocation: string;
  narrationText: string;
  comicCaption: string;
  visualPrompt: string;
  atmosphere?: string;
  transition?: string;
  cameraMotionPreset?: string;
  vignetteIntensity?: number;
  colorGrading?: {
    brightness?: number;
    contrast?: number;
    saturation?: number;
    temperature?: number;
    tint?: number;
  };
}

/**
 * Tahap 01 Buat Cepat: menulis naskah cerita, arahan gaya, dan adegan berurutan
 * terlebih dahulu (tanpa memaksa pembagian shot sebelum audio VO & subtitle terbentuk).
 */
export async function generateQuickScriptFromTopic(params: {
  topic: string;
  sceneCount: number;
  style?: string;
  narrationStyle?: NarrationStyleId;
  aspectRatio?: AspectRatioMode;
  visualMode?: VisualSourceMode;
  ttsVoice?: string;
  ttsProvider?: TtsProviderId;
  newsSources?: NewsStoryboardSource[];
  newsMode?: NewsKronikMode;
}): Promise<{
  projectTitle: string;
  stylePreset?: string;
  comicStylePrompt?: string;
  subtitleStyle?: GeneratedSubtitleStyleDraft;
  projectDirectives?: GeneratedProjectDirectivesDraft;
  scenes: QuickScriptSceneDraft[];
}> {
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi untuk penulis naskah AI. Anda tetap dapat menulis narasi dan membuat gambar dengan Flux gratis secara manual.'
    );
  }

  const ruleDirectives = interpretQuickPromptDirectives(params.topic);
  const resolvedStyle =
    (typeof params.style === 'string' && params.style.trim() ? params.style.trim() : undefined) ??
    ruleDirectives.style;
  const resolvedVisualMode: VisualSourceMode =
    params.visualMode && params.visualMode !== 'auto'
      ? params.visualMode
      : ruleDirectives.visualMode ??
        (resolvedStyle && /(komik|comic|kartun|cartoon|anime|manga)/i.test(resolvedStyle)
          ? 'ai-only'
          : 'auto');
  const count = Math.max(
    1,
    Math.min(12, Math.round(ruleDirectives.sceneCount ?? params.sceneCount ?? 4))
  );
  const ratio: AspectRatioMode =
    (ruleDirectives.aspectRatio ?? params.aspectRatio) === '16:9' ? '16:9' : '9:16';
  const effectiveNarrationStyleId = ruleDirectives.narrationStyle ?? params.narrationStyle;
  const narrationStyleDef = effectiveNarrationStyleId
    ? getNarrationStyle(effectiveNarrationStyleId)
    : null;
  const allNarrationStylesList = NARRATION_STYLES.map(
    (st) => `${st.id} ("${st.label}": ${st.shortDesc})`
  ).join(', ');

  const rawValidNews = (params.newsSources || []).filter(
    (n) => n && n.title?.trim() && (n.content?.trim() || n.url?.trim())
  );
  const newsMode: NewsKronikMode =
    params.newsMode === 'chronology' ||
    params.newsMode === 'multi-perspective' ||
    params.newsMode === 'daily-digest'
      ? params.newsMode
      : 'auto';
  const selectedNews = rawValidNews.slice(0, 6);
  const newsBlock =
    selectedNews.length > 0
      ? `\nSUMBER BERITA TERVERIFIKASI (WAJIB JADI DASAR FAKTA & KRONOLOGI):
${selectedNews
  .map((art, i) => {
    const dt = art.publishedAt ? art.publishedAt.slice(0, 10) : 'terbaru';
    return `[${i + 1}] ${art.sourceLabel} (${dt}) — ${art.title}\n${String(art.content || '').slice(0, 2200)}`;
  })
  .join('\n\n')}
Mode berita: ${newsMode}.`
      : '';

  const response = await generateContentWithModelFallback(async (ai, model) =>
    ai.models.generateContent({
      model,
      contents: `Kamu adalah penulis naskah dokumenter/komik & sutradara AI di Kronik Studio.
Tugasmu saat ini adalah TAHAP 01: menulis cerita & naskah narasi terlebih dahulu dengan alur yang mengalir enak didengar saat dibacakan Voiceover (VO), sekaligus mengekstrak preferensi teknis dari prompt pengguna.
Catatan: Pembagian shot & sisipan objek akan direncanakan PADA TAHAP BERIKUTNYA setelah audio Voiceover & pecahan subtitle terbentuk!

Prompt Pengguna: "${params.topic}"
Target Rasio: ${ratio === '16:9' ? '16:9 Lanskap' : '9:16 Potret'}
Jumlah Adegan: tepat ${count} adegan bersambung
${resolvedStyle ? `Gaya Visual/Video: ${resolvedStyle}` : 'Pilih gaya paling cocok (komik jika diminta komik/anime, dokumenter/investigasi untuk topik fakta/sejarah/berita).'}
${narrationStyleDef ? `Gaya Narasi VO: "${narrationStyleDef.label}" — ${narrationStyleDef.writerInstruction}` : `Pilihan gaya narasi tersedia: ${allNarrationStylesList}.`}
${newsBlock}

ATURAN PENULISAN NASKAH:
- Pisahkan instruksi teknis user ("pakai suara pria", "tanpa musik", "buat 9:16", "gaya komik") ke field projectDirectives — JANGAN masukkan kalimat perintah itu ke dalam narrationText!
- Untuk setiap adegan, tulis narrationText berisi 2–4 kalimat Bahasa Indonesia yang ritmis, jelas tanda bacanya, memikat sejak kalimat pertama, dan kaya referensi kata benda/angka/lokasi/tokoh konkret sehingga tahap berikutnya mudah menyisipkan visual & kotak fakta kontekstual!
- Untuk subtitleStyle: tentukan 1 gaya seragam untuk seluruh adegan { bgStyle: 'box'|'line', bgColor, bgOpacity, wordByWord, activeWordColor, fontFamily }.
- Untuk suara AI: "id-ID-ArdiNeural" (pria) / "id-ID-GadisNeural" (wanita) di edge-tts, atau pilih provider sesuai arahan prompt.
- Variasikan atmosphere ("none"|"dust"|"pollen"|"snow"|"embers"|"sunbeams"|"rain"|"sakura"|"autumn-leaves"|"fireflies"|"starfield"|"confetti"|"bokeh"|"ash"|"bubbles"|"neon-sparks"|"matrix"|"lightning-storm"|"mist"|"blood-spores") dan transition ("dissolve"|"fade-black"|"slide-left"|"slide-right"|"zoom"|"whip-pan-left"|"iris"|"page-turn" — gunakan "page-turn" untuk buku/komik/kronik halaman!).`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            projectTitle: { type: Type.STRING },
            stylePreset: { type: Type.STRING },
            comicStylePrompt: { type: Type.STRING },
            projectDirectives: {
              type: Type.OBJECT,
              properties: {
                aspectRatio: { type: Type.STRING },
                sceneCount: { type: Type.NUMBER },
                visualMode: { type: Type.STRING },
                includeNewsPhotos: { type: Type.BOOLEAN },
                ttsProvider: { type: Type.STRING },
                ttsVoice: { type: Type.STRING },
                voiceGender: { type: Type.STRING },
                narrationStyle: { type: Type.STRING },
                bgmEnabled: { type: Type.BOOLEAN },
                bgmVolume: { type: Type.NUMBER },
                subtitleEnabled: { type: Type.BOOLEAN },
                interpretationSummary: { type: Type.STRING },
              },
            },
            subtitleStyle: {
              type: Type.OBJECT,
              properties: {
                bgStyle: { type: Type.STRING },
                bgColor: { type: Type.STRING },
                bgOpacity: { type: Type.NUMBER },
                wordByWord: { type: Type.BOOLEAN },
                activeWordColor: { type: Type.STRING },
                fontFamily: { type: Type.STRING },
                borderEnabled: { type: Type.BOOLEAN },
                borderStyle: { type: Type.STRING },
                borderColor: { type: Type.STRING },
                borderWidth: { type: Type.NUMBER },
                borderOpacity: { type: Type.NUMBER },
                borderRadius: { type: Type.NUMBER },
                padding: { type: Type.NUMBER },
              },
            },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  yearLocation: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  comicCaption: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  atmosphere: { type: Type.STRING },
                  transition: { type: Type.STRING },
                  cameraMotionPreset: { type: Type.STRING },
                  vignetteIntensity: { type: Type.NUMBER },
                  colorGrading: {
                    type: Type.OBJECT,
                    properties: {
                      brightness: { type: Type.NUMBER },
                      contrast: { type: Type.NUMBER },
                      saturation: { type: Type.NUMBER },
                      temperature: { type: Type.NUMBER },
                      tint: { type: Type.NUMBER },
                    },
                  },
                },
                required: ['title', 'yearLocation', 'narrationText', 'comicCaption', 'visualPrompt'],
              },
            },
          },
          required: ['projectTitle', 'scenes'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    projectTitle?: string;
    stylePreset?: string;
    comicStylePrompt?: string;
    subtitleStyle?: GeneratedSubtitleStyleDraft;
    projectDirectives?: GeneratedProjectDirectivesDraft;
    scenes?: QuickScriptSceneDraft[];
  };
  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('Model AI tidak menghasilkan naskah cerita yang valid.');
  }

  const aiDir = parsed.projectDirectives ?? {};
  const finalVisualMode: VisualSourceMode =
    params.visualMode && params.visualMode !== 'auto'
      ? params.visualMode
      : ruleDirectives.visualMode ??
        (aiDir.visualMode === 'ai-only' || aiDir.visualMode === 'real-photo-only'
          ? aiDir.visualMode
          : resolvedVisualMode);

  return {
    projectTitle:
      String(parsed.projectTitle || params.topic || 'Proyek Kronik AI').trim() ||
      'Proyek Kronik AI',
    stylePreset: parsed.stylePreset,
    comicStylePrompt: parsed.comicStylePrompt,
    subtitleStyle: parsed.subtitleStyle,
    projectDirectives: {
      aspectRatio:
        ruleDirectives.aspectRatio ??
        (aiDir.aspectRatio === '16:9' || aiDir.aspectRatio === '9:16'
          ? aiDir.aspectRatio
          : ratio),
      sceneCount: ruleDirectives.sceneCount ?? aiDir.sceneCount ?? count,
      visualMode: finalVisualMode,
      includeNewsPhotos:
        finalVisualMode === 'ai-only'
          ? false
          : ruleDirectives.includeNewsPhotos ?? aiDir.includeNewsPhotos,
      ttsProvider:
        ruleDirectives.ttsProvider ??
        params.ttsProvider ??
        (aiDir.ttsProvider as TtsProviderId | undefined) ??
        'edge-tts',
      ttsVoice: ruleDirectives.ttsVoice ?? params.ttsVoice ?? aiDir.ttsVoice,
      voiceGender:
        ruleDirectives.voiceGender ??
        (aiDir.voiceGender === 'male' || aiDir.voiceGender === 'female'
          ? aiDir.voiceGender
          : undefined),
      narrationStyle:
        ruleDirectives.narrationStyle ??
        (aiDir.narrationStyle as NarrationStyleId | undefined) ??
        params.narrationStyle,
      bgmEnabled: ruleDirectives.bgmEnabled ?? aiDir.bgmEnabled,
      bgmVolume: ruleDirectives.bgmVolume ?? aiDir.bgmVolume,
      subtitleEnabled: ruleDirectives.subtitleEnabled ?? aiDir.subtitleEnabled,
      interpretationSummary:
        [ruleDirectives.interpretationSummary, aiDir.interpretationSummary]
          .filter((s) => typeof s === 'string' && s.trim().length > 0)
          .join(' · ') || undefined,
    },
    scenes: parsed.scenes,
  };
}

export interface CuePlanningSceneInput {
  sceneIndex: number;
  sceneId: string;
  title: string;
  yearLocation?: string;
  narrationText: string;
  durationSec: number;
  cues: Array<{ cueIndex: number; start: number; end: number; text: string }>;
}

function buildFallbackCuePlanForScene(
  sc: CuePlanningSceneInput,
  visualMode: VisualSourceMode
): AiSceneCuePlanResult {
  const cueCount = sc.cues.length;
  const fallbackVisualType = visualMode === 'ai-only' ? 'comic_panel' : 'real_photo';
  if (cueCount === 0) {
    return {
      sceneIndex: sc.sceneIndex,
      sceneId: sc.sceneId,
      shots: [
        {
          startCueIndex: 0,
          endCueIndex: 0,
          visualPrompt: sc.narrationText || sc.title,
          visualType: fallbackVisualType,
          cameraMovement: 'slow_zoom_in',
          motionPreset: 'ken-zoom-in',
          transitionOut: 'fade',
        },
      ],
      overlayObjects: [],
      textOverlays: [],
      shapes: [],
    };
  }

  const shots: AiSceneCuePlanResult['shots'] = [];
  let idx = 0;
  let shotIdx = 0;
  while (idx < cueCount) {
    // Kelompokkan 2–3 cue (atau minimal durasi ~2.2 detik) agar pergantian shot tidak balapan & tidak memotong frasa
    let endIdx = idx;
    const groupStart = sc.cues[idx].start;
    while (
      endIdx + 1 < cueCount &&
      (endIdx - idx + 1 < 2 || sc.cues[endIdx].end - groupStart < 2.2) &&
      endIdx - idx + 1 < 3
    ) {
      endIdx += 1;
    }
    const sliceText = sc.cues
      .slice(idx, endIdx + 1)
      .map((c) => c.text)
      .join(' ');
    shots.push({
      startCueIndex: idx,
      endCueIndex: endIdx,
      visualPrompt: `${sc.title}: ${sliceText}`.trim(),
      visualType: fallbackVisualType,
      cameraMovement: shotIdx % 2 === 0 ? 'slow_zoom_in' : 'pan_right',
      motionPreset: shotIdx % 2 === 0 ? 'ken-zoom-in' : 'pan-right',
      transitionOut: 'fade',
    });
    idx = endIdx + 1;
    shotIdx += 1;
  }

  // Pilih kata/frasa penting (angka/tahun/nama kapital) untuk 1 kotak fakta kontekstual tepat di cue-nya
  const textOverlays: NonNullable<AiSceneCuePlanResult['textOverlays']> = [];
  const factCue = sc.cues.find((c) => /\d+|[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}/.test(c.text));
  if (factCue) {
    textOverlays.push({
      cueIndex: factCue.cueIndex,
      endCueIndex: Math.min(cueCount - 1, factCue.cueIndex + 1),
      anchorPhrase: factCue.text,
      kicker: sc.yearLocation || 'FAKTA KUNCI',
      text: factCue.text,
      widthPct: 72,
      fontSize: 28,
      borderWidth: 2,
      borderStyle: 'solid',
      padding: 16,
    });
  }

  return {
    sceneIndex: sc.sceneIndex,
    sceneId: sc.sceneId,
    shots,
    overlayObjects: [],
    textOverlays,
    shapes: [],
  };
}

/**
 * Tahap 04 Buat Cepat: AI menentukan titik pergantian shot (`startCueIndex`..`endCueIndex`)
 * serta kapan & di mana objek sisipan (overlayObjects, textOverlays, shapes) tampil mengikuti
 * pecahan subtitle (`cues[]`) yang waktunya sudah dikunci ke audio Voiceover asli.
 */
export async function planShotsAndInsertsFromCues(params: {
  topic: string;
  style?: string;
  aspectRatio?: AspectRatioMode;
  visualMode?: VisualSourceMode;
  scenes: CuePlanningSceneInput[];
}): Promise<{ scenes: AiSceneCuePlanResult[] }> {
  const visualMode: VisualSourceMode =
    params.visualMode === 'ai-only' || params.visualMode === 'real-photo-only'
      ? params.visualMode
      : 'auto';
  const ratio: AspectRatioMode = params.aspectRatio === '16:9' ? '16:9' : '9:16';

  const fallbackResult = {
    scenes: params.scenes.map((sc) => buildFallbackCuePlanForScene(sc, visualMode)),
  };

  if (getApiKeys('GEMINI_API_KEY').length === 0 || params.scenes.length === 0) {
    return fallbackResult;
  }

  const cueDossier = params.scenes
    .map((sc) => {
      const cuesList = sc.cues
        .map(
          (c) =>
            `  - cueIndex ${c.cueIndex} [${c.start.toFixed(2)}s - ${c.end.toFixed(2)}s]: "${c.text}"`
        )
        .join('\n');
      return `ADEGAN ${sc.sceneIndex} (sceneId: "${sc.sceneId}", durasi VO: ${sc.durationSec.toFixed(2)}s, judul: "${sc.title}", latar: "${sc.yearLocation || '-'}"):
Narasi penuh: "${sc.narrationText}"
Daftar pecahan subtitle bernomor (cueIndex 0..${Math.max(0, sc.cues.length - 1)}):
${cuesList}`;
    })
    .join('\n\n');

  const visualRule =
    visualMode === 'ai-only'
      ? 'Semua shots & overlayObjects WAJIB memakai visualType "comic_panel" | "ai_illustration" | "historical_illustration" (DILARANG pakai foto asli).'
      : visualMode === 'real-photo-only'
        ? 'Semua shots & overlayObjects WAJIB memakai visualType "real_photo" | "archival_photography" | "documentary_photography" | "news_photo".'
        : 'Gunakan foto nyata ("real_photo"|"archival_photography"|"news_photo") untuk tokoh/lokasi/fakta nyata, atau "animated_map"|"data_infographic"|"historical_illustration" untuk konsep abstrak/rekonstruksi.';

  try {
    const response = await generateContentWithModelFallback(async (ai, model) =>
      ai.models.generateContent({
        model,
        contents: `Kamu adalah Sutradara Video & Motion Editor profesional di Kronik Studio.
Suara Voiceover dan pecahan subtitle bernomor (` + '`cueIndex`' + `) di bawah ini SUDAH MEMILIKI TIMING NYATA dari audio suara asli!

Topik Proyek: "${params.topic}"
Rasio Layar: ${ratio}
Gaya: ${params.style || 'Otomatis'}
Aturan Visual: ${visualRule}

DATA TIMING SUBTITLE AKTUAL PER ADEGAN:
${cueDossier}

TUGAS UTAMA (WAJIB PRESISI):
1. PEMBAGIAN SHOT BERBASIS PECAHAN SUBTITLE (` + '`shots[]`' + `):
   - Bagi seluruh rentang ` + '`cueIndex`' + ` dari ` + '`0`' + ` hingga cue terakhir di tiap adegan ke dalam shot yang BERURUTAN, RAPI, dan TANPA CELAH.
   - Shot pertama wajib mulai dari ` + '`startCueIndex: 0`' + `, shot berikutnya harus menyambung tepat di ` + '`endCueIndex(prev) + 1`' + `, dan shot terakhir harus berhenti di ` + '`cues.length - 1`' + `.
   - RITME & PACING KETAT: Setiap shot idealnya mencakup **2 hingga 4 cue (±2.5 hingga 6.5 detik)** — pergantian shot hanya boleh terjadi pada batas kalimat/klausa antar-cue yang masuk akal, TIDAK BOLEH terlalu cepat/balapan (<1.5 detik kecuali adegan sangat pendek) dan TIDAK BOLEH terlalu lambat/monoton, sehingga visual selaras tepat tanpa memotong narasi!
   - Setiap shot wajib mengisi ` + '`visualPrompt`' + ` (Bahasa Inggris lengkap menyebut tokoh/lokasi/konteks tanpa kata ganti ambigu), ` + '`searchKeywords`' + ` (2–4 kata konkret untuk pencarian foto), ` + '`visualType`' + `, ` + '`motionPreset`' + ` ("ken-zoom-in"|"ken-zoom-out"|"pan-left"|"pan-right"), dan ` + '`transitionOut`' + ` ("fade"|"dissolve"|"slide-left").

2. PENENTUAN SISIPAN OBJEK KONTEKSTUAL (` + '`overlayObjects[]`' + `, ` + '`textOverlays[]`' + `, ` + '`shapes[]`' + `):
   - Analisis kata-kata spesifik di dalam masing-masing cue! Tentukan **di adegan mana (` + '`sceneIndex`' + `) dan pada subtitle mana (` + '`cueIndex`..`endCueIndex`' + `) serta untuk frasa apa (` + '`anchorPhrase`' + `)** objek sisipan paling tepat ditampilkan!
   - ` + '`overlayObjects[]`' + `: 1–3 gambar/potret/bukti/peta sisipan yang muncul PERSIS saat tokoh/benda/tempat dalam ` + '`anchorPhrase`' + ` disebut pada ` + '`cueIndex`' + ` tersebut! Sertakan ` + '`borderEnabled: true, borderStyle: "solid"|"dashed"|"double", padding: 6`' + ` bila cocok seperti kartu bukti/bingkai majalah. ` + '`y`' + ` antara 24..56, ` + '`x`' + ` 24..76, ` + '`scale`' + ` 0.32..0.52.
   - ` + '`textOverlays[]`' + `: kartu teks/fakta/angka/tanggal dengan kotak (` + '`kicker`' + `, ` + '`text`' + `, ` + '`cueIndex`' + `, ` + '`endCueIndex`' + `, ` + '`anchorPhrase`' + `, ` + '`borderStyle`: "solid"|"dashed"|"double"' + `, ` + '`padding`: 16' + `) yang muncul tepat saat fakta/angka/istilah tersebut diucapkan!
     * Jika hanya ada 1 kotak fakta pada saat yang sama, atur ` + '`widthPct`' + ` 68..75 agar tampil besar & jelas!
     * Jika ada 2–3 kotak fakta berdampingan di rentang cue yang sama, jaga isi teksnya seimbang supaya bisa dijajarkan rapi mendatar dengan tinggi sama atau grid 2 baris!
     * Jaga seluruh sisipan berada di zona aman ` + '`yPct: 16..62`' + ` agar TIDAK menutupi subtitle di bawah!`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneIndex: { type: Type.NUMBER },
                    sceneId: { type: Type.STRING },
                    shots: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          startCueIndex: { type: Type.NUMBER },
                          endCueIndex: { type: Type.NUMBER },
                          visualPrompt: { type: Type.STRING },
                          searchKeywords: { type: Type.STRING },
                          visualType: { type: Type.STRING },
                          cameraMovement: { type: Type.STRING },
                          motionPreset: { type: Type.STRING },
                          transitionOut: { type: Type.STRING },
                        },
                        required: ['startCueIndex', 'endCueIndex', 'visualPrompt', 'searchKeywords'],
                      },
                    },
                    overlayObjects: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          cueIndex: { type: Type.NUMBER },
                          endCueIndex: { type: Type.NUMBER },
                          anchorPhrase: { type: Type.STRING },
                          contextReason: { type: Type.STRING },
                          name: { type: Type.STRING },
                          visualPrompt: { type: Type.STRING },
                          searchKeywords: { type: Type.STRING },
                          visualType: { type: Type.STRING },
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          scale: { type: Type.NUMBER },
                          motionPreset: { type: Type.STRING },
                          transitionIn: { type: Type.STRING },
                          transitionOut: { type: Type.STRING },
                          borderEnabled: { type: Type.BOOLEAN },
                          borderColor: { type: Type.STRING },
                          borderWidth: { type: Type.NUMBER },
                          borderStyle: { type: Type.STRING },
                          padding: { type: Type.NUMBER },
                        },
                        required: ['cueIndex', 'anchorPhrase', 'visualPrompt', 'searchKeywords'],
                      },
                    },
                    textOverlays: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          cueIndex: { type: Type.NUMBER },
                          endCueIndex: { type: Type.NUMBER },
                          anchorPhrase: { type: Type.STRING },
                          kicker: { type: Type.STRING },
                          text: { type: Type.STRING },
                          xPct: { type: Type.NUMBER },
                          yPct: { type: Type.NUMBER },
                          widthPct: { type: Type.NUMBER },
                          fontSize: { type: Type.NUMBER },
                          accentColor: { type: Type.STRING },
                          bgColor: { type: Type.STRING },
                          bgOpacity: { type: Type.NUMBER },
                          borderColor: { type: Type.STRING },
                          borderWidth: { type: Type.NUMBER },
                          borderStyle: { type: Type.STRING },
                          padding: { type: Type.NUMBER },
                        },
                        required: ['cueIndex', 'anchorPhrase', 'text'],
                      },
                    },
                    shapes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          cueIndex: { type: Type.NUMBER },
                          endCueIndex: { type: Type.NUMBER },
                          anchorPhrase: { type: Type.STRING },
                          name: { type: Type.STRING },
                          purpose: { type: Type.STRING },
                          shape: { type: Type.STRING },
                          xPct: { type: Type.NUMBER },
                          yPct: { type: Type.NUMBER },
                          widthPct: { type: Type.NUMBER },
                          heightPct: { type: Type.NUMBER },
                          strokeColor: { type: Type.STRING },
                          strokeWidth: { type: Type.NUMBER },
                          strokeStyle: { type: Type.STRING },
                          fillColor: { type: Type.STRING },
                          fillOpacity: { type: Type.NUMBER },
                        },
                      },
                    },
                  },
                  required: ['sceneIndex', 'shots'],
                },
              },
            },
            required: ['scenes'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      scenes?: AiSceneCuePlanResult[];
    };
    const aiScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
    const merged = params.scenes.map((inputSc) => {
      const match =
        aiScenes.find((s) => s.sceneId && s.sceneId === inputSc.sceneId) ??
        aiScenes.find((s) => s.sceneIndex === inputSc.sceneIndex) ??
        aiScenes[inputSc.sceneIndex];
      if (!match || !Array.isArray(match.shots) || match.shots.length === 0) {
        return buildFallbackCuePlanForScene(inputSc, visualMode);
      }
      if (visualMode === 'ai-only') {
        return {
          ...match,
          shots: match.shots.map((sh) => ({
            ...sh,
            visualType: /(real_photo|archival_photography|documentary_photography|evidence_photo|news_photo)/i.test(
              String(sh.visualType || '')
            )
              ? 'comic_panel'
              : sh.visualType || 'comic_panel',
          })),
          overlayObjects: (match.overlayObjects || []).map((ov) => ({
            ...ov,
            visualType: /(real_photo|archival_photography|documentary_photography|evidence_photo|news_photo)/i.test(
              String(ov.visualType || '')
            )
              ? 'comic_panel'
              : ov.visualType || 'comic_panel',
          })),
        };
      }
      return match;
    });
    return { scenes: merged };
  } catch {
    return fallbackResult;
  }
}

