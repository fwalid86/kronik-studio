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

export interface GeneratedStoryShotDraft {
  narration: string;
  visualPrompt: string;
  visualType?: string;
  cameraMovement?: string;
  transitionOut?: string;
  subtitlePhrases?: string[];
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
  subtitleCues?: Array<{ start: number; end: number; text: string }>;
  shots?: GeneratedStoryShotDraft[];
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
  yearLocation?: string;
  narrationText?: string;
  visualDescription?: string;
  shots?: Array<{
    label?: string;
    narration?: string;
    visualDescription?: string;
    visualPrompt?: string;
    visualType?: string;
    cameraMovement?: string;
    transitionOut?: string;
    cueIndices?: number[];
    cueIds?: string[];
  }>;
  splitMode?: 'sentence' | 'words' | 'manual';
  maxWords?: number;
  createShots?: boolean;
  cues?: Array<{ start?: number; end?: number; text: string }>;
  cueGroups?: Array<{
    cueIndices: number[];
    visualDescription?: string;
    visualType?: string;
    cameraMovement?: string;
    transitionOut?: string;
  }>;
  cueIndex?: number;
  cueId?: string;
  templateId?: string;
  templateName?: string;
  aspectRatio?: '9:16' | '16:9';
  sceneCount?: number;
  sceneIndex?: number;
  direction?: -1 | 1;
  text?: string;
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
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  borderRadius?: number;
  onlyMissing?: boolean;
  visualMode?: 'ai' | 'free-stock';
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
    visibleFromSec?: number;
    visibleToSec?: number | null;
    transitionIn?: { mode?: string; durationSec?: number };
    transitionOut?: { mode?: string; durationSec?: number };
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
    enabled?: boolean;
    kicker?: string;
    text?: string;
    xPct?: number;
    yPct?: number;
    widthPct?: number;
    heightPct?: number;
    fontSize?: number;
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

  const system = `Kamu adalah asisten AI di dalam aplikasi "Kronik Studio" (editor video narasi & komik bergerak 9:16 atau 16:9).
Kamu paham penuh struktur aplikasi modern dan boleh mengelola proyek lewat actions.

MODEL DATA & ARSITEKTUR PECAHAN SUBTITLE -> SHOT (WAJIB DIPAHAMI):
- project: id,title,aspectRatio(9:16|16:9),globalSubtitleEnabled,audioSettings, scenes[] (ditambah objectTemplates[] di konteks aplikasi)
- scene: id,title,yearLocation,narrationText,durationSec,
  atmosphere(none|dust|pollen|snow|embers|sunbeams|rain),
  transition({mode,durationSec} — mode valid: none|dissolve|fade-black|slide-left|slide-right|slide-up|zoom|whip-pan-left|whip-pan-right|push-left|push-right|iris|camera-pan|page-turn),
  camera({panX,panY,zoom,tilt}),
  cameraKeyframes[{time,panX,panY,zoom,tilt,easing}],
  cameraMotionPreset(none|ken-zoom-in|ken-zoom-out|pan-left|pan-right|pan-up|float|sway),
  vignetteIntensity(0..1), subtitle{}, textOverlays[], shapes[], groups[], audioObjects[], markers[{id,timeSec,label,color,kind:'shot'|'subtitle'}], shots[{id,label,startSec,endSec,narration,visualDescription,cueIds[]}], audio{}, layers[]
- ALUR DUA TINGKAT (PECAHAN SUBTITLE -> SHOT):
  1. Pecahan Subtitle (subtitle.cues[{id,start,end,text}]) adalah unit waktu terkecil di tiap adegan (frasa pendek <=6 kata, selaras dengan TTS). Setiap pecahan subtitle bisa menjadi jangkar overlay (gambar/video layer, teks, shape, audioObjects, atau groups/template grup) lewat field cueId + visibleFromSec..visibleToSec.
  2. Shot (shots[]) dibangun DARI pecahan subtitle melalui shots[].cueIds[]:
     - 1 pecahan subtitle = 1 shot (cut visual cepat per frasa), ATAU
     - 1 shot menaungi 2+ pecahan subtitle berurutan (1 visual ditahan lebih lama sementara subtitle & objek overlay per pecahan tetap berganti).
- layer: id,name,layerRole(background|object),cueId?,groupId?,visible,visibleFromSec,visibleToSec,
  transitionIn({mode,durationSec}), transitionOut({mode,durationSec}) — mode transisi objek valid: none|fade|slide-left|slide-right|slide-up|slide-down|zoom-in|zoom-out|wipe-left|wipe-right,
  fitMode(cover|contain),motionPreset,blendMode,keyframes[{time,x,y,scale,rotation,opacity,easing}]
- subtitle: enabled,text,titleTag,showTitleTag,timelineMode('auto'|'manual'),cues[{id,start,end,text}],xPct,yPct,widthPct,heightPct,fontSize,fontFamily,textAlign,textColor,bgColor,bgOpacity,borderColor,borderWidth,borderOpacity,borderRadius
- textOverlays[]: objek teks independen (id,text,kicker,cueId?,groupId?,xPct,yPct,fontSize,textColor,visibleFromSec,visibleToSec,transitionIn,transitionOut)
- shapes[]: bentuk dekoratif (id,shape:rectangle|ellipse|triangle|line,cueId?,groupId?,xPct,yPct,widthPct,heightPct,rotationDeg,fillColor,fillOpacity,strokeColor,strokeWidth,visibleFromSec,visibleToSec)
- groups[] & objectTemplates[]: grup objek visual / template yang tersimpan di perpustakaan user dan dapat dipasang ke pecahan subtitle tertentu.

KONTEKS KANVAS & POSISI (WAJIB DIPAHAMI):
- Koordinat posisi x,y (atau xPct/yPct) dalam persen 0-100: (0,0) = pojok kiri-atas, (50,50) = tengah canvas, (100,100) = pojok kanan-bawah.
- Layer object dirender dengan kotak dasar 78% dari canvas (fitMode 'contain') dan transform translate(-50%,-50%) scale. Gunakan scale 0.25-0.55 untuk objek tambahan agar proporsional; background cover gunakan scale 1.0-1.2.
- Objek tambahan TIDAK BOLEH saling tumpang tindih; bisa dibedakan posisinya atau ditempel ke pecahan subtitle berbeda (cueIndex / cueId atau visibleFromSec..visibleToSec + transitionIn/transitionOut).
- Keyframes animasi objek {time,x,y,scale,rotation,opacity,easing} dan keyframe kamera {time,panX,panY,zoom,tilt,easing}. Minimal 2 titik waktu untuk animasi mulus.

TUGAS: jawab pertanyaan dan/atau hasilkan actions untuk menjalankan perintah user.
ATURAN AKSI:
- Bahasa Indonesia, singkat, jelas.
- sceneIndex berbasis 0 ("adegan 1" = 0). Default: activeSceneIndex.
- cueIndex berbasis 0 ("pecahan subtitle ke-1" = 0). Gunakan cueIndex atau cueId saat menempelkan objek/template ke pecahan subtitle tertentu.
- Jika user minta membuat cerita/adegan baru dengan isi, WAJIB isi narasi, subtitle, dan judulnya.
- create_project(title?, topic?, aspectRatio?, sceneCount?) — isi topic jika user meminta cerita/topik tertentu agar dibuatkan naskah multi-adegan, pecahan subtitle, shot, TTS, dan ilustrasi otomatis; isi title saja jika user hanya minta proyek kosong. delete_project, rename_project, update_project.
- add_scene(sceneCount?, title?, text?, narrationText?, yearLocation?, visualDescription?, shots?), select_scene, duplicate_scene, delete_scene, move_scene(direction:-1|1).
- update_scene(sceneIndex?, patch:{title,yearLocation,narrationText,durationSec,atmosphere,transition,cameraMotionPreset,vignetteIntensity}, visualDescription?, shots?) & update_all_scenes(patch).
- split_subtitles(sceneIndex?, splitMode?:'sentence'|'words'|'manual', maxWords?, cues?:[{start?,end?,text}], createShots?:boolean) — pecah narasi/subtitle adegan menjadi daftar pecahan subtitle (cue). Isi splitMode:'words' + maxWords:5 untuk potongan pendek otomatis, atau isi cues:[...] untuk pemecahan khusus; set createShots:true jika langsung ingin 1 shot per pecahan!
- set_shots_from_cues(sceneIndex?, cueGroups?:[{cueIndices:number[], visualDescription?, visualType?, cameraMovement?, transitionOut?}]) — susun ulang shot berdasarkan pecahan subtitle (misal cueGroups:[{cueIndices:[0,1], visualDescription:...},{cueIndices:[2], visualDescription:...}] agar Shot 01 menaungi cue 1-2 dan Shot 02 menaungi cue 3). Jika cueGroups kosong, jadikan otomatis 1 pecahan subtitle = 1 shot.
- set_shots(sceneIndex?, shots:[{label?,narration,visualDescription,visualType?,cameraMovement?,transitionOut?,cueIndices?,cueIds?}]) — WAJIB isi setiap kali user meminta rencana shot atau daftar ilustrasi; sertakan cueIndices (indeks 0-based ke subtitle.cues) bila adegan sudah punya pecahan subtitle agar cueIds shot langsung terhubung!
- insert_template(sceneIndex?, templateId?, templateName?, cueIndex?, cueId?, visibleFromSec?, visibleToSec?) — pasang salah satu template grup dari activeProject/objectTemplates ke pecahan subtitle atau rentang waktu adegan.
- set_camera(sceneIndex?, camera:{panX,panY,zoom,tilt}?, cameraKeyframes?:[{time,panX,panY,zoom,tilt,easing}], cameraMotionPreset?) untuk mengatur atau menganimasikan kamera virtual adegan!
- set_narration(text), set_subtitle(text), set_title(text), update_subtitle(patch), update_title_card(patch), set_subtitle_position, set_title_position.
- add_layer(sceneIndex?, title?, imageSrc?, topic?, layerRole?, cueIndex?, cueId?, motionPreset?, x?, y?, scale?, opacity?, rotation?, visible?, fitMode?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?), update_layer(layerIndex/layerId, layerPatch), delete_layer, move_layer.
- add_text(sceneIndex?, text, title?, cueIndex?, cueId?, xPct?, yPct?, fontSize?, visibleFromSec?, visibleToSec?), update_text(textId, patch), delete_text(textId).
- add_shape(sceneIndex?, shape:'rectangle'|'ellipse'|'triangle'|'line', cueIndex?, cueId?, xPct?, yPct?, widthPct?, heightPct?, fillColor?, fillOpacity?, strokeColor?, strokeWidth?, visibleFromSec?, visibleToSec?), update_shape(shapeId, patch), delete_shape(shapeId).
- add_marker(sceneIndex?, timeSec, label, markerKind:'shot'|'subtitle', color?), delete_marker(markerId).
- generate_tts(sceneIndex?), batch_generate_tts(onlyMissing?:boolean) untuk generate TTS semua adegan sekaligus!
- generate_image(sceneIndex?, text?), search_free_image(sceneIndex?, text), batch_generate_visuals(visualMode?:'ai'|'free-stock') untuk mengisi semua placeholder/slot shot yang belum bergambar!
- sync_subtitles_tts(sceneIndex?) untuk menyelaraskan cue subtitle, marker subtitle, dan timing shot dengan audio/wordTimings!
- Jangan mengarang aksi. Jika hanya tanya jawab, actions boleh kosong.`;

  const contents = [
    { role: 'user' as const, parts: [{ text: `${system}\n\nKONTEKS APLIKASI (JSON):\n${JSON.stringify(params.context).slice(0, 20000)}` }] },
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
          model: 'gemini-4-hydrogen',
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
                        visualType: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        transitionOut: { type: Type.STRING },
                        cueIndices: {
                          type: Type.ARRAY,
                          items: { type: Type.NUMBER },
                        },
                        cueIds: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                      },
                    },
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
                        visualType: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        transitionOut: { type: Type.STRING },
                      },
                      required: ['cueIndices'],
                    },
                  },
                  cueIndex: { type: Type.NUMBER },
                  cueId: { type: Type.STRING },
                  templateId: { type: Type.STRING },
                  templateName: { type: Type.STRING },
                  aspectRatio: { type: Type.STRING },
                  sceneCount: { type: Type.NUMBER },
                  sceneIndex: { type: Type.NUMBER },
                  direction: { type: Type.NUMBER },
                  text: { type: Type.STRING },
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
                  color: { type: Type.STRING },
                  markerKind: { type: Type.STRING },
                  shape: { type: Type.STRING },
                  fillColor: { type: Type.STRING },
                  fillOpacity: { type: Type.NUMBER },
                  strokeColor: { type: Type.STRING },
                  strokeWidth: { type: Type.NUMBER },
                  strokeOpacity: { type: Type.NUMBER },
                  borderRadius: { type: Type.NUMBER },
                  onlyMissing: { type: Type.BOOLEAN },
                  visualMode: { type: Type.STRING },
                  cameraMotionPreset: { type: Type.STRING },
                  transitionIn: {
                    type: Type.OBJECT,
                    properties: {
                      mode: { type: Type.STRING },
                      durationSec: { type: Type.NUMBER },
                    },
                  },
                  transitionOut: {
                    type: Type.OBJECT,
                    properties: {
                      mode: { type: Type.STRING },
                      durationSec: { type: Type.NUMBER },
                    },
                  },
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
                      visibleFromSec: { type: Type.NUMBER },
                      visibleToSec: { type: Type.NUMBER },
                      transitionIn: {
                        type: Type.OBJECT,
                        properties: {
                          mode: { type: Type.STRING },
                          durationSec: { type: Type.NUMBER },
                        },
                      },
                      transitionOut: {
                        type: Type.OBJECT,
                        properties: {
                          mode: { type: Type.STRING },
                          durationSec: { type: Type.NUMBER },
                        },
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
                      enabled: { type: Type.BOOLEAN },
                      kicker: { type: Type.STRING },
                      text: { type: Type.STRING },
                      xPct: { type: Type.NUMBER },
                      yPct: { type: Type.NUMBER },
                      widthPct: { type: Type.NUMBER },
                      heightPct: { type: Type.NUMBER },
                      fontSize: { type: Type.NUMBER },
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
      model: 'gemini-4-hydrogen',
    contents: `Buatlah naskah video narasi / komik bergerak sejarah atau fakta unik dalam Bahasa Indonesia tentang topik berikut: "${params.topic}".
Bagi menjadi tepat ${count} adegan yang saling bersambung dengan alur penceritaan dramatis dan memikat sejak kalimat pertama.
Untuk setiap adegan berikan:
- title: judul singkat adegan
- yearLocation: konteks waktu/tempat singkat
- narrationText: paragraf narasi suara TTS Bahasa Indonesia (2-3 kalimat natural dan mengalir)
- comicCaption: teks subtitle pendek untuk ditampilkan di layar (maksimal 22 kata)
- visualPrompt: penjelasan ilustrasi yang harus ditampilkan dalam Bahasa Indonesia yang jelas dan rinci (objek utama, latar belakang, sudut pandang kamera, pencahayaan, dan suasana, tanpa teks atau balon kata) agar editor paham gambar apa yang harus diunggah atau dibuat AI
- atmosphere: salah satu dari none/dust/pollen/snow/embers/sunbeams/rain
- transition: salah satu dari none/dissolve/fade-black/slide-left/slide-right/slide-up/zoom/whip-pan-left/whip-pan-right/push-left/push-right/iris/camera-pan/page-turn
- cameraMotionPreset: salah satu dari none/ken-zoom-in/ken-zoom-out/pan-left/pan-right/pan-up/float/sway
- vignetteIntensity: angka 0..1
- shots: WAJIB array berisi 1-4 shot berurutan dalam adegan ini. Alur dua tingkat:
  1. Pecah narasi tiap adegan menjadi pecahan-pecahan subtitle pendek (<= 6 kata per pecahan) yang disimpan di subtitlePhrases[].
  2. Setiap shot dibangun dari 1 atau lebih pecahan subtitle berurutan:
     - 1 pecahan subtitle = 1 shot (bila butuh cut visual cepat)
     - 2-3 pecahan subtitle berurutan = 1 shot (bila 1 gambar/video ditahan lebih lama sementara subtitle berganti per pecahan)
  Gabungan teks seluruh subtitlePhrases dalam satu shot harus sama dengan shot.narration, dan gabungan seluruh shot.narration sama dengan narrationText.
  Tiap shot berisi:
  {
    narration,
    subtitlePhrases: array 1-3 frasa pendek (<=6 kata per item) yang membangun narasi shot ini,
    visualPrompt (penjelasan ilustrasi Bahasa Indonesia yang spesifik untuk shot ini agar jelas gambar apa yang harus diunggah/dibuat),
    visualType (mis. ilustrasi_sejarah/foto_dokumenter/peta_animasi/rekonstruksi_sinematik),
    cameraMovement (zoom_in/zoom_out/pan_left/pan_right/pan_up/static),
    transitionOut (cross_dissolve/smooth_zoom/slide_left/cut)
  }
- subtitleCues (opsional): array cue {start,end,text} sesuai gabungan subtitlePhrases seluruh shot adegan`,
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
                cameraMotionPreset: { type: Type.STRING },
                vignetteIntensity: { type: Type.NUMBER },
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
                      visualType: { type: Type.STRING },
                      cameraMovement: { type: Type.STRING },
                      transitionOut: { type: Type.STRING },
                    },
                    required: ['narration', 'subtitlePhrases', 'visualPrompt'],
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
