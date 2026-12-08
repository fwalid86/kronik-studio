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
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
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
  strokeOpacity?: number;
  borderRadius?: number;
  visibleFromSec?: number;
  visibleToSec?: number;
  shotIndex?: number;
  cueIndex?: number;
  transitionInMode?: string;
  transitionOutMode?: string;
  keyframes?: GeneratedStoryKeyframeDraft[];
}

export interface GeneratedStoryShotDraft {
  narration: string;
  visualPrompt: string;
  visualType?: string;
  cameraMovement?: string;
  motionPreset?: string;
  fitMode?: 'cover' | 'contain';
  transitionIn?: string;
  transitionOut?: string;
  subtitlePhrases?: string[];
  keyframes?: GeneratedStoryKeyframeDraft[];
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
    visualType?: string;
    cameraMovement?: string;
    motionPreset?: string;
    fitMode?: 'cover' | 'contain';
    transitionOut?: string;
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
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  borderRadius?: number;
  textColor?: string;
  accentColor?: string;
  bgColor?: string;
  bgOpacity?: number;
  borderColor?: string;
  borderWidth?: number;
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
    borderColor?: string;
    borderWidth?: number;
    borderRadius?: number;
    rotationDeg?: number;
    scale?: number;
    fillColor?: string;
    fillOpacity?: number;
    strokeColor?: string;
    strokeWidth?: number;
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

MODEL DATA & KEMAMPUAN LENGKAP KRONIK STUDIO:
- project: id,title,aspectRatio(9:16|16:9),globalSubtitleEnabled,audioSettings, scenes[] (ditambah objectTemplates[] di konteks aplikasi)
- scene: id,title,yearLocation,narrationText,durationSec,
  atmosphere(none|dust|pollen|snow|embers|sunbeams|rain),
  transition({mode,durationSec} — mode: none|dissolve|fade-black|slide-left|slide-right|slide-up|zoom|whip-pan-left|whip-pan-right|push-left|push-right|iris|camera-pan|page-turn),
  colorGrading({brightness:0.5..1.5, contrast:0.5..1.5, saturation:0..2, temperature:-1..1, tint:-1..1}),
  camera({panX,panY,zoom,tilt}),
  cameraKeyframes[{time,panX,panY,zoom,tilt,easing}],
  cameraMotionPreset(none|ken-zoom-in|ken-zoom-out|pan-left|pan-right|pan-up|float|sway),
  vignetteIntensity(0..1), subtitle{}, textOverlays[], shapes[], groups[], audioObjects[], markers[], shots[], audio{}, layers[]
- ALUR DUA TINGKAT (PECAHAN SUBTITLE -> SHOT):
  1. Pecahan Subtitle (subtitle.cues[{id,start,end,text}]) adalah unit waktu terkecil di tiap adegan (frasa pendek <=6 kata). Setiap cue bisa menjadi jangkar overlay (gambar/video layer, teks, shape, audioObjects, atau template grup) lewat cueId + visibleFromSec..visibleToSec.
  2. Shot (shots[]) dibangun DARI pecahan subtitle lewat cueIndices / cueIds:
     - Untuk video INVESTIGATIF / KRONOLOGI / DATA / BERITA: gunakan BANYAK shot cepat (mis. 1–2 cue per shot, memadukan visualType foto nyata seperti "real_photo", "archival_photography", "documentary_photography", "evidence_photo" dengan "historical_illustration", "data_infographic", "animated_map").
     - Untuk video DRAMATIS / KOMIK / EPIK: shot lebih leluasa dengan gerak kamera sinematik & atmosfer.
- layer: id,name,layerRole(background|object),cueId?,groupId?,visible,visibleFromSec,visibleToSec,
  transitionIn/transitionOut({mode,durationSec} — none|fade|slide-left|slide-right|slide-up|slide-down|zoom-in|zoom-out|wipe-left|wipe-right),
  fitMode(cover|contain),motionPreset,motionIntensity,blendMode(normal|multiply|screen|overlay),
  keyframes[{time,x,y,scale,scaleX?,scaleY?,rotation,opacity,easing,animation?}]
- SKALA & ANIMASI KEYFRAME SINKRON NARASI:
  * Nilai scale pada layer, textOverlays, dan shapes mendukung **0 sampai 10**! (scale=0 berarti mengecil sampai tak terlihat, 1=ukuran normal, >1 hingga 10=zoom besar).
  * Gunakan minimal 2 keyframe agar objek, kartu data, atau penanda visual bergerak/membesar/bergeser tepat selaras dengan narasi (mis. pop-in scale 0 -> 1 saat kata kunci disebut, atau zoom perlahan 1 -> 1.3).
- subtitle: enabled,text,titleTag,showTitleTag,timelineMode('auto'|'manual'),cues[],xPct,yPct,widthPct,heightPct,fontSize,fontFamily(sans|serif|mono),textAlign,textColor,bgColor,bgOpacity,
  bgStyle('box'|'line' — 'box'=Blok Kotak penuh, 'line'=Blok Kalimat mengikuti lebar teks per baris!),
  wordByWord(boolean), maxWordsPerLine, activeWordColor, borderEnabled, borderColor, borderWidth, borderOpacity, borderRadius.
- textOverlays[]: kartu tanggal kronologi, badge bukti, angka statistik/data, lower-third narasumber (id,text,kicker,cueId?,xPct,yPct,widthPct,fontSize,fontFamily,textAlign,textColor,accentColor,bgColor,bgOpacity,borderColor,borderWidth,borderRadius,visibleFromSec,visibleToSec,transitionIn,transitionOut,keyframes[]).
- shapes[]: bentuk dekoratif (rectangle|ellipse|triangle|line) untuk garis timeline, kotak/lingkaran sorotan merah pada foto bukti, panel scrim data (id,shape,cueId?,xPct,yPct,widthPct,heightPct,rotationDeg,scale,fillColor,fillOpacity,strokeColor,strokeWidth,strokeOpacity,borderRadius,visibleFromSec,visibleToSec,transitionIn,transitionOut,keyframes[]).

ATURAN KREATIVITAS & KONTEKS KANVAS:
- Koordinat posisi x,y (atau xPct/yPct) dalam persen 0-100: (0,0)=kiri-atas, (50,50)=tengah, (100,100)=kanan-bawah.
- Layer object memakai kotak dasar 78% kanvas (fitMode 'contain'); pakai scale 0.25-0.55 untuk objek overlay agar proporsional, atau 1.0-1.2 untuk background cover.
- Saat user minta dibuatkan adegan/proyek kreatif (apalagi gaya investigatif/kronologi/dokumenter/komik/edukasi), JANGAN hanya mengubah teks datar: rancang SEKALIGUS narasi, pecahan subtitle, banyak shot dengan visualType campuran foto nyata & ilustrasi, grading warna, atmosfer, keyframe kamera, kartu teks kronologi/data beranimasi (textOverlays + keyframes), shape sorotan/timeline beranimasi (shapes + keyframes), dan gaya subtitle (bgStyle 'line'/'box' + wordByWord)!

DAFTAR AKSI:
- create_project(title?, topic?, style?, aspectRatio?, sceneCount?) — isi topic (dan style mis. 'investigative_documentary'|'historical_epic'|'explainer_data'|'comic_drama') agar AI langsung membangun proyek lengkap dengan adegan, shot campuran foto/ilustrasi, overlay data/kronologi beranimasi, subtitle cues, TTS & visual otomatis!
- add_scene(sceneCount?, title?, text?, narrationText?, yearLocation?, visualDescription?, shots?), select_scene, duplicate_scene, delete_scene, move_scene(direction:-1|1).
- update_scene(sceneIndex?, patch:{title,yearLocation,narrationText,durationSec,atmosphere,transition,cameraMotionPreset,vignetteIntensity,colorGrading}, visualDescription?, shots?) & update_all_scenes(patch).
- split_subtitles(sceneIndex?, splitMode?:'sentence'|'words'|'manual', maxWords?, cues?, createShots?:boolean).
- set_shots_from_cues(sceneIndex?, cueGroups?) & set_shots(sceneIndex?, shots:[{label?,narration,visualDescription,visualType?,cameraMovement?,motionPreset?,fitMode?,transitionOut?,cueIndices?,cueIds?,keyframes?}]).
- insert_template(sceneIndex?, templateId?, templateName?, cueIndex?, cueId?, visibleFromSec?, visibleToSec?).
- set_camera(sceneIndex?, camera?, cameraKeyframes?, cameraMotionPreset?).
- set_narration, set_subtitle, set_title, update_subtitle(patch:{bgStyle,wordByWord,activeWordColor,bgColor,bgOpacity,fontSize,fontFamily,...}), update_title_card(patch), set_subtitle_position, set_title_position.
- add_layer(sceneIndex?, title?, imageSrc?, topic?, visualMode?:'ai'|'free-stock', layerRole?, cueIndex?, cueId?, motionPreset?, x?, y?, scale?, opacity?, rotation?, visible?, fitMode?, blendMode?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?), update_layer(layerIndex/layerId, layerPatch), delete_layer, move_layer.
- add_text(sceneIndex?, text, kicker?, title?, cueIndex?, cueId?, xPct?, yPct?, widthPct?, fontSize?, fontFamily?, textAlign?, textColor?, accentColor?, bgColor?, bgOpacity?, borderColor?, borderWidth?, borderRadius?, bold?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?), update_text(textId, patch), delete_text(textId).
- add_shape(sceneIndex?, shape, label?, cueIndex?, cueId?, xPct?, yPct?, widthPct?, heightPct?, rotation?, scale?, fillColor?, fillOpacity?, strokeColor?, strokeWidth?, strokeOpacity?, borderRadius?, visibleFromSec?, visibleToSec?, transitionIn?, transitionOut?, keyframes?), update_shape(shapeId, patch), delete_shape(shapeId).
- add_marker, delete_marker.
- generate_tts, batch_generate_tts, generate_image, search_free_image, batch_generate_visuals(visualMode?:'auto'|'ai'|'free-stock' — gunakan 'auto' untuk memadukan foto nyata pada shot archival/documentary/real_photo dan ilustrasi AI pada shot ilustrasi/rekonstruksi!), sync_subtitles_tts.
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

  const contents = [
    { role: 'user' as const, parts: [{ text: `${system}\n\nKONTEKS APLIKASI (JSON):\n${JSON.stringify(params.context).slice(0, 24000)}` }] },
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
                        visualType: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        motionPreset: { type: Type.STRING },
                        fitMode: { type: Type.STRING },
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
                  borderColor: { type: Type.STRING },
                  borderWidth: { type: Type.NUMBER },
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
                      borderColor: { type: Type.STRING },
                      borderWidth: { type: Type.NUMBER },
                      borderRadius: { type: Type.NUMBER },
                      rotationDeg: { type: Type.NUMBER },
                      scale: { type: Type.NUMBER },
                      fillColor: { type: Type.STRING },
                      fillOpacity: { type: Type.NUMBER },
                      strokeColor: { type: Type.STRING },
                      strokeWidth: { type: Type.NUMBER },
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

export interface GeneratedSubtitleStyleDraft {
  bgStyle?: 'box' | 'line';
  bgColor?: string;
  bgOpacity?: number;
  wordByWord?: boolean;
  activeWordColor?: string;
  fontFamily?: 'sans' | 'serif' | 'mono';
}

export async function generateStoryboardFromTopic(params: {
  topic: string;
  sceneCount: number;
  style?: string;
}): Promise<{
  projectTitle: string;
  stylePreset?: string;
  comicStylePrompt?: string;
  subtitleStyle?: GeneratedSubtitleStyleDraft;
  scenes: GeneratedStorySceneDraft[];
}> {
  if (getApiKeys('GEMINI_API_KEY').length === 0) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi untuk penulis naskah AI. Anda tetap dapat menulis narasi dan membuat gambar dengan Flux gratis secara manual.'
    );
  }

  const count = Math.max(1, Math.min(12, Math.round(params.sceneCount || 4)));
  const styleInstruction = params.style?.trim()
    ? `Gaya video yang dipilih: "${params.style.trim()}".`
    : 'Deteksi gaya video terbaik secara otomatis dari topik (misal investigasi kronologi penuh data & foto nyata, dokumenter sejarah, edukasi/explainer, atau komik dramatis).';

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

  const response = await withKeyRotation('GEMINI_API_KEY', async (key) => {
    const ai = createGeminiClient(key);
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Kamu adalah sutradara kreatif & motion designer Kronik Studio. Buatlah produksi video narasi dalam Bahasa Indonesia tentang topik: "${params.topic}".
${styleInstruction}
Bagi menjadi tepat ${count} adegan yang saling bersambung dengan alur memikat sejak detik pertama.

ARAHAN KREATIF SESUAI GAYA & NARASI:
1. GAYA INVESTIGATIF / KRONOLOGI / KASUS NYATA / DATA / BERITA:
   - Gunakan BANYAK shot cepat per adegan (3 hingga 8 shot per adegan, tiap data/fakta/kronologi ganti visual!).
   - WAJIB padukan foto nyata/arsip ("real_photo", "archival_photography", "documentary_photography", "evidence_photo", "news_photo") dengan ilustrasi rekonstruksi/infografik/peta ("historical_reconstruction", "data_infographic", "animated_map", "historical_illustration").
   - Sertakan "textOverlays" (stempel jam/tanggal kronologi, angka data/statistik, label bukti, lower-third dengan kicker, fontFamily:"mono"|"sans", bgColor, bgOpacity, borderColor, & animasi keyframes pop-in mis. scale 0 -> 1 saat fakta disebut!).
   - Sertakan "shapes" (kotak/lingkaran sorotan merah pada bukti, atau garis timeline, lengkap dengan animasi keyframes!).
   - Atur colorGrading agak tegas/kontras (mis. contrast 1.12, saturation 0.85, temperature -0.12) & subtitleStyle { bgStyle: "line", wordByWord: true, activeWordColor: "#FACC15" }.
2. GAYA SEJARAH EPIK / KOMIK / CERITA DRAMATIS:
   - 2–4 shot sinematik per adegan dengan dominan "historical_illustration", "cinematic_documentary", "historical_reconstruction" + atmosphere (dust/embers/rain/sunbeams), transisi dissolve/iris/page-turn, dan animasi kamera/layer halus.
3. GAYA EDUKASI / EXPLAINER:
   - Pacing terstruktur (2–5 shot), infografik/diagram + kartu poin kunci beranimasi (textOverlays + shapes) yang muncul selaras dengan shot/cue.

DETAIL FIELD YANG HARUS DIHASILKAN:
- projectTitle, stylePreset, comicStylePrompt (prompt gaya visual global Bahasa Inggris, no text)
- subtitleStyle: { bgStyle ('box'|'line'), bgColor, bgOpacity, wordByWord, activeWordColor, fontFamily }
- Setiap adegan (scenes[]):
  * title, yearLocation (konteks tanggal/jam/tempat yang kuat), narrationText (2–4 kalimat mengalir), comicCaption (maks 22 kata), visualPrompt, atmosphere, transition, cameraMotionPreset, vignetteIntensity (0..1)
  * colorGrading: { brightness, contrast, saturation, temperature, tint }
  * shots[]: WAJIB berisi shot berurutan (1–8 shot sesuai ritme gaya!). Tiap shot punya:
    - narration, subtitlePhrases (1–4 frasa <=6 kata; gabungan semua subtitlePhrases sama persis dengan shot.narration, dan gabungan semua shot.narration = scene.narrationText),
    - visualPrompt (deskripsi jelas & spesifik objek/latar/sudut kamera tanpa teks untuk pencari foto nyata atau generator gambar AI),
    - visualType (gunakan 'real_photo'/'documentary_photography'/'archival_photography'/'evidence_photo' untuk foto nyata, atau 'historical_illustration'/'historical_reconstruction'/'animated_map'/'data_infographic'/'cinematic_documentary' untuk ilustrasi AI),
    - cameraMovement, motionPreset, fitMode ('cover'|'contain'), transitionOut,
    - keyframes (opsional, animasi gerak/zoom objek shot selaras narasi, misal scale 1 -> 1.25 atau pop-in dari scale 0 -> 1!).
  * textOverlays[] (opsional tapi sangat dianjurkan untuk investigasi/data/kronologi): kartu tanggal/fakta/angka, koordinat xPct/yPct (0..100), shotIndex (0-based ke shots[] agar sinkron waktu shot!), cueIndex (opsional 0-based), styling (kicker, text, fontSize, fontFamily, textColor, bgColor, bgOpacity, borderColor, borderWidth), & keyframes[] (misal t=0 scale=0 opacity=0 -> t=0.3 scale=1 opacity=1).
  * shapes[] (opsional): rectangle/ellipse/line penanda sorotan atau garis timeline, shotIndex (0-based), xPct/yPct/widthPct/heightPct, fillColor/fillOpacity/strokeColor/strokeWidth, & keyframes[].`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            projectTitle: { type: Type.STRING },
            stylePreset: { type: Type.STRING },
            comicStylePrompt: { type: Type.STRING },
            subtitleStyle: {
              type: Type.OBJECT,
              properties: {
                bgStyle: { type: Type.STRING },
                bgColor: { type: Type.STRING },
                bgOpacity: { type: Type.NUMBER },
                wordByWord: { type: Type.BOOLEAN },
                activeWordColor: { type: Type.STRING },
                fontFamily: { type: Type.STRING },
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
                        visualType: { type: Type.STRING },
                        cameraMovement: { type: Type.STRING },
                        motionPreset: { type: Type.STRING },
                        fitMode: { type: Type.STRING },
                        transitionOut: { type: Type.STRING },
                        keyframes: {
                          type: Type.ARRAY,
                          items: keyframeSchema,
                        },
                      },
                      required: ['narration', 'subtitlePhrases', 'visualPrompt'],
                    },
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
                        borderColor: { type: Type.STRING },
                        borderWidth: { type: Type.NUMBER },
                        borderRadius: { type: Type.NUMBER },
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
                        shape: { type: Type.STRING },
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
                        strokeOpacity: { type: Type.NUMBER },
                        borderRadius: { type: Type.NUMBER },
                        shotIndex: { type: Type.NUMBER },
                        cueIndex: { type: Type.NUMBER },
                        keyframes: {
                          type: Type.ARRAY,
                          items: keyframeSchema,
                        },
                      },
                      required: ['shape'],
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
    stylePreset?: string;
    comicStylePrompt?: string;
    subtitleStyle?: GeneratedSubtitleStyleDraft;
    scenes?: GeneratedStorySceneDraft[];
  };
  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('Model AI tidak menghasilkan daftar adegan yang valid.');
  }

  return {
    projectTitle: parsed.projectTitle || params.topic,
    stylePreset: parsed.stylePreset,
    comicStylePrompt: parsed.comicStylePrompt,
    subtitleStyle: parsed.subtitleStyle,
    scenes: parsed.scenes,
  };
}
