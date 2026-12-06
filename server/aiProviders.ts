import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AiImageProviderId,
  AspectRatioMode,
} from '../src/shared/comicTypes.ts';
import { getProjectMediaDir } from './storage.ts';
import { getApiKeys, withKeyRotation } from './apiKeyPool.ts';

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

export interface GenerateComicImageParams {
  projectId: string;
  sceneId: string;
  narrationText: string;
  customVisualPrompt?: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  provider: AiImageProviderId;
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

function normalizeImageProvider(provider: string | undefined): AiImageProviderId {
  if (provider === 'gemini-image' || provider === 'openai-image' || provider === 'pollinations-flux') {
    return provider;
  }
  // Nilai lama/tidak dikenal (mis. "auto", kosong) jatuh ke provider gratis default.
  return 'pollinations-flux';
}

export async function generateComicImage(
  params: GenerateComicImageParams
): Promise<{ imageUrl: string; provider: AiImageProviderId }> {
  const provider = normalizeImageProvider(params.provider);
  const mediaDir = getProjectMediaDir(params.projectId);
  const safeScene = params.sceneId.replace(/[^a-zA-Z0-9_-]/g, '');
  const stamp = Date.now();

  const subject = (params.customVisualPrompt || params.narrationText || '').trim();
  if (!subject) {
    throw new Error('Isi narasi atau deskripsi visual terlebih dahulu.');
  }

  const fullPrompt = `${params.stylePrompt}. Scene depiction: ${subject}. Vertical or widescreen framing suited for ${params.aspectRatio}, rich atmospheric depth, no embedded text, no speech bubbles, no watermarks.`;

  if (provider === 'pollinations-flux') {
    const width = params.aspectRatio === '9:16' ? 768 : 1344;
    const height = params.aspectRatio === '9:16' ? 1344 : 768;
    const seed = Math.floor(Math.random() * 999999);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(
      fullPrompt
    )}?width=${width}&height=${height}&nologo=true&seed=${seed}&model=flux`;

    const buf = await fetchPollinationsImage(url);
    const filename = `ai-${safeScene}-${stamp}.jpg`;
    const filePath = path.resolve(mediaDir, filename);
    fs.writeFileSync(filePath, buf);

    return {
      imageUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      provider: 'pollinations-flux',
    };
  }

  if (provider === 'gemini-image') {
    if (getApiKeys('GEMINI_API_KEY').length === 0) {
      throw new Error(
        'GEMINI_API_KEY belum dikonfigurasi di Secrets. Gunakan Flux Comic Generator (Gratis) atau atur GEMINI_API_KEY.'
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

    const ext = foundMime.includes('jpeg') || foundMime.includes('jpg') ? 'jpg' : 'png';
    const filename = `ai-${safeScene}-${stamp}.${ext}`;
    const filePath = path.resolve(mediaDir, filename);
    fs.writeFileSync(filePath, Buffer.from(foundBase64, 'base64'));

    return {
      imageUrl: `/api/media/${encodeURIComponent(params.projectId)}/${encodeURIComponent(filename)}`,
      provider: 'gemini-image',
    };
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

export interface GeneratedStorySceneDraft {
  title: string;
  yearLocation: string;
  narrationText: string;
  comicCaption: string;
  visualPrompt: string;
  atmosphere?: 'none' | 'rain' | 'dust' | 'fog' | 'embers';
  transition?: 'fade' | 'slide' | 'zoom' | 'wipe';
  cameraSweepX?: number;
  cameraSweepY?: number;
  vignetteIntensity?: number;
  subtitleCues?: Array<{ start: number; end: number; text: string }>;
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
    | 'generate_tts'
    | 'generate_image'
    | 'search_free_image'
    | 'add_layer'
    | 'update_layer'
    | 'delete_layer'
    | 'move_layer'
    | 'set_subtitle_position'
    | 'set_title_position';
  projectId?: string;
  title?: string;
  topic?: string;
  yearLocation?: string;
  narrationText?: string;
  aspectRatio?: '9:16' | '16:9';
  sceneCount?: number;
  sceneIndex?: number;
  direction?: -1 | 1;
  text?: string;
  layerIndex?: number;
  layerId?: string;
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
  keyframes?: Array<{
    time?: number;
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
    opacity?: number;
    easing?: string;
  }>;
  layerPatch?: {
    name?: string;
    x?: number;
    y?: number;
    scale?: number;
    opacity?: number;
    rotation?: number;
    visible?: boolean;
    fitMode?: 'cover' | 'contain';
    motionPreset?: string;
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
    atmosphere?: 'none' | 'rain' | 'dust' | 'fog' | 'embers';
    transition?: 'fade' | 'slide' | 'zoom' | 'wipe';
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

  const system = `Kamu adalah asisten AI di dalam aplikasi "Kronik Studio" (editor komik bergerak / reel 9:16).
Kamu paham penuh struktur aplikasi dan boleh mengelola proyek lewat actions.
Model data penting:
- project: id,title,aspectRatio(9:16|16:9),globalSubtitleEnabled,audioSettings, scenes[]
- scene: id,title,yearLocation,narrationText,durationSec,atmosphere(none/rain/dust/fog/embers),transition(fade/slide/zoom/wipe),cameraSweepX,cameraSweepY,vignetteIntensity, subtitle{}, titleCard{}, audio{}, layers[]
- layer: id,name,layerRole(background|object),visible,fitMode(cover|contain),motionPreset,blendMode,keyframes[{time,x,y,scale,rotation,opacity,...}]
- subtitle: enabled,text,titleTag,showTitleTag,xPct,yPct,widthPct,heightPct,fontSize,fontFamily,textAlign,textColor,bgColor,bgOpacity,borderColor,borderWidth,borderOpacity,borderRadius

KONTEKS KANVAS & POSISI (WAJIB DIPAHAMI):
- Canvas adalah frame komik dengan rasio aspectRatio (9:16 portrait atau 16:9 landscape). Koordinat posisi x,y (atau xPct/yPct) dalam persen 0-100 dari lebar/tinggi canvas: (0,0) = pojok kiri-atas, (50,50) = tengah canvas, (100,100) = pojok kanan-bawah.
- Layer object dirender dengan kotak dasar 78% dari canvas (fitMode 'contain') dan transform translate(-50%,-50%) scale. Jadi scale 1.0 = objek besar (~78% canvas). Untuk objek tambahan (karakter/prop/teks gambar), gunakan scale 0.25-0.55 agar proporsional; background cover gunakan scale 1.0-1.2.
- Posisi aman: hindari tepi; objek sebaiknya x 15-85 dan y 15-85. Tengah (50,50) untuk objek utama.
- Untuk menambah objek: set layerRole='object', fitMode='contain', x/y atau xPct/yPct (0-100), scale sesuai ukuran. Jika ingin mengubah ukuran gambar objek tambahan, ubah scale (0.1-2.0) atau gunakan update_layer dengan layerPatch.scale.
- Objek tambahan TIDAK BOLEH saling tumpang tindih. Jika beberapa objek muncul, atur posisi (x,y) dan scale masing-masing agar tidak bertabrakan; boleh tampil bergantian (keyframes/opacity) atau bersamaan di posisi yang tepat. Sesuaikan ukuran agar proporsional terhadap kanvas dan objek lain.
- Keyframes menentukan animasi: {time,x,y,scale,rotation,opacity,easing}. Minimal 2 titik waktu untuk animasi.

Tugas: jawab pertanyaan dan/atau hasilkan actions untuk menjalankan perintah user. Semua actions akan dieksekusi otomatis di aplikasi.
Aturan:
- Bahasa Indonesia, singkat dan jelas.
- Gunakan sceneIndex berbasis 0 ("adegan 1" = index 0). Default: activeSceneIndex.
- Jika user minta membuat narasi/cerita/adegan dengan isi, kamu WAJIB menghasilkan kontennya: gunakan add_scene lalu update_scene/set_narration/set_title/set_subtitle untuk setiap adegan. Jangan hanya menambah adegan kosong.
- create_project (title/topic/aspectRatio/sceneCount) otomatis mengaktifkan proyek baru.
- add_scene (sceneCount opsional, default 1; boleh juga title/text/narrationText/yearLocation untuk langsung mengisi adegan baru) menambah adegan.
- select_scene, duplicate_scene, delete_scene, move_scene (direction -1/1), rename_project.
- update_scene dengan patch (title,yearLocation,narrationText,durationSec,atmosphere,transition,cameraSweepX,cameraSweepY,vignetteIntensity).
- update_all_scenes dengan patch yang sama untuk mengubah SEMUA adegan sekaligus (mis. "percepat semua adegan jadi 5 detik" → patch {durationSec:5}, "ganti semua transisi ke pan kamera" → patch {transition:"camera-pan"}).
- set_narration(text), set_subtitle(text), set_title(text).
- update_subtitle (patch: enabled,text,titleTag,showTitleTag,xPct,yPct,widthPct,heightPct,fontSize,fontFamily,textAlign,textColor,bgColor,bgOpacity,borderColor,borderWidth,borderOpacity,borderRadius).
- update_title_card (patch: enabled,kicker,text,xPct,yPct,widthPct,fontSize,fontFamily,textAlign,textColor,accentColor).
- update_project (patch: title,aspectRatio,globalSubtitleEnabled,audioSettings{bgmVolume,masterVoVolume,autoFitSceneDuration}).
- set_subtitle_position (xPct,yPct,widthPct,heightPct,fontSize).
- set_title_position (xPct,yPct).
- update_layer (sceneIndex?,layerIndex/layerId, layerPatch:{name,x,y,scale,opacity,rotation,visible,fitMode,motionPreset}) - x/y/scale/opacity/rotation mengubah keyframe kanvas.
- add_layer (sceneIndex?, title?, imageSrc?, topic?, layerRole?, motionPreset?, x?, y?, xPct?, yPct?, scale?, opacity?, rotation?, visible?, fitMode?, blendMode?, keyframes?[]) menambah objek/lapisan baru. Tambahkan layer objek tambahan HANYA jika memang diperlukan untuk menampilkan ilustrasi atau foto asli. AI WAJIB mencarikan gambar ilustrasi/foto asli dari internet (gunakan search_free_image atau berikan topic agar sistem mencari) dan berikan imageSrc hasil pencarian; jika belum tersedia gunakan placeholder yang sesuai. Jika tidak ada imageSrc, berikan topic agar sistem mencari gambar gratis. x/y atau xPct/yPct (0-100) untuk posisi (default tengah 50,50). scale menentukan ukuran: objek tambahan gunakan 0.25-0.55, background 1.0-1.2. keyframes WAJIB untuk animasi: array {time,x,y,scale,rotation,opacity,easing}; contoh [{time:0,x:50,y:50,scale:0.4,opacity:1,easing:"ease-in-out"},{time:2,x:58,y:42,scale:0.45,opacity:1,easing:"ease-in-out"}]. motionPreset bisa 'ken-zoom-in','pan-left','pan-right','zoom-out'. delete_layer, move_layer (direction -1/1).
- generate_tts (sceneIndex?) dan generate_image (sceneIndex?, text prompt opsional).
- search_free_image (sceneIndex?, text query) mencari gambar gratis di internet dan menambahkannya sebagai layer.
- Jangan mengarang aksi. Jika hanya tanya jawab, actions boleh kosong.
- actions harus array. Gunakan beberapa actions bila perlu.`;

  const contents = [
    { role: 'user' as const, parts: [{ text: `${system}\n\nKONTEKS APLIKASI (JSON):\n${JSON.stringify(params.context).slice(0, 18000)}` }] },
    ...params.messages.slice(-16).map((m) => ({
      role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: String(m.content || '') }],
    })),
  ];

  const response = await withKeyRotation(
      'GEMINI_API_KEY',
      async (key) => {
        const ai = createGeminiClient(key);
        return await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents,
      config: {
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
                  yearLocation: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  aspectRatio: { type: Type.STRING },
                  sceneCount: { type: Type.NUMBER },
                  sceneIndex: { type: Type.NUMBER },
                  direction: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                  layerIndex: { type: Type.NUMBER },
                  layerId: { type: Type.STRING },
                  imageSrc: { type: Type.STRING },
                  layerRole: { type: Type.STRING },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  xPct: { type: Type.NUMBER },
                  yPct: { type: Type.NUMBER },
                  widthPct: { type: Type.NUMBER },
                  heightPct: { type: Type.NUMBER },
                  fontSize: { type: Type.NUMBER },
                  scale: { type: Type.NUMBER },
                  opacity: { type: Type.NUMBER },
                  rotation: { type: Type.NUMBER },
                  visible: { type: Type.BOOLEAN },
                  fitMode: { type: Type.STRING },
                  blendMode: { type: Type.STRING },
                  motionPreset: { type: Type.STRING },
                  keyframes: {
                    type: Type.ARRAY,
                    items: {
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
                    },
                  },
                  layerPatch: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      scale: { type: Type.NUMBER },
                      opacity: { type: Type.NUMBER },
                      rotation: { type: Type.NUMBER },
                      visible: { type: Type.BOOLEAN },
                      fitMode: { type: Type.STRING },
                      motionPreset: { type: Type.STRING },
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
    });
  },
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

export async function generateStoryboardFromTopic(params: {
  topic: string;
  sceneCount: number;
}): Promise<{ projectTitle: string; scenes: GeneratedStorySceneDraft[] }> {
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi untuk penulis naskah AI. Anda tetap dapat menulis narasi dan membuat gambar dengan Flux gratis secara manual.'
    );
  }

  const count = Math.max(2, Math.min(8, Math.round(params.sceneCount || 4)));

  const response = await withKeyRotation('GEMINI_API_KEY', async (key) => {
    const ai = createGeminiClient(key);
    return await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
    contents: `Buatlah naskah komik bergerak sejarah/fakta unik dalam Bahasa Indonesia tentang topik berikut: "${params.topic}".
Bagi menjadi tepat ${count} adegan yang saling bersambung dengan alur penceritaan dramatis dan memikat pembaca sejak kalimat pertama.
Untuk setiap adegan berikan:
- title: judul singkat adegan
- yearLocation: konteks waktu/tempat singkat
- narrationText: paragraf narasi suara TTS Bahasa Indonesia (2-3 kalimat natural dan mengalir)
- comicCaption: teks subtitle pendek untuk ditampilkan di layar (maksimal 22 kata)
- visualPrompt: deskripsi visual rinci dalam bahasa Inggris untuk ilustrator novel grafis (tanpa teks atau balon kata)
- atmosphere: salah satu none/rain/dust/fog/embers sesuai suasana
- transition: salah satu fade/slide/zoom/wipe
- cameraSweepX: angka -12..12 (gerakan kamera horizontal)
- cameraSweepY: angka -8..8 (gerakan kamera vertikal)
- vignetteIntensity: angka 0..1
- subtitleCues: array 2-4 cue {start,end,text} dengan waktu dalam detik sesuai durasi adegan, teks cue singkat`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          projectTitle: { type: Type.STRING },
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
                cameraSweepX: { type: Type.NUMBER },
                cameraSweepY: { type: Type.NUMBER },
                vignetteIntensity: { type: Type.NUMBER },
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
              ],
            },
          },
        },
        required: ['projectTitle', 'scenes'],
      },
    },
  });
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as {
    projectTitle?: string;
    scenes?: GeneratedStorySceneDraft[];
  };
  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('Model AI tidak menghasilkan daftar adegan yang valid.');
  }

  return {
    projectTitle: parsed.projectTitle || params.topic,
    scenes: parsed.scenes,
  };
}
