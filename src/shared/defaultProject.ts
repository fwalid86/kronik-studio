import type {
  AspectRatioMode,
  ComicProject,
  ComicScene,
  SceneLayer,
  SceneTextOverlay,
  TitleConfig,
} from './comicTypes.ts';

export function createDefaultTextOverlay(text: string, kicker = ''): SceneTextOverlay {
  const id = `text-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const base = createDefaultTitleCard(text, kicker);
  return {
    id,
    ...base,
    keyframes: [
      {
        id: `${id}-kf-0`,
        time: 0,
        x: base.xPct,
        y: base.yPct,
        scale: 1,
        rotation: 0,
        opacity: 1,
        easing: 'easeInOut',
      },
    ],
  };
}

export function createDefaultTitleCard(text: string, kicker = ''): TitleConfig {
  return {
    enabled: true,
    kicker,
    text,
    xPct: 50,
    yPct: 19,
    widthPct: 86,
    fontSize: 38,
    fontFamily: 'serif',
    textAlign: 'left',
    textColor: '#F1F5F9',
    accentColor: '#818CF8',
    bgColor: '#0F172A',
    bgOpacity: 0,
    borderColor: '#818CF8',
    borderWidth: 0,
    borderOpacity: 0.35,
    borderRadius: 12,
    keyframes: [
      {
        id: `title-kf-0`,
        time: 0,
        x: 50,
        y: 19,
        scale: 1,
        rotation: 0,
        opacity: 1,
        easing: 'easeInOut',
      },
    ],
  };
}

export function createDefaultLayer(
  id: string,
  name: string,
  imageSrc: string,
  fitMode: 'cover' | 'contain' = 'cover',
  motionPreset: SceneLayer['motionPreset'] = 'none',
  layerRole: 'background' | 'object' = fitMode === 'cover' ? 'background' : 'object'
): SceneLayer {
  return {
    id,
    name,
    imageSrc,
    visible: true,
    layerRole,
    fitMode,
    motionPreset,
    motionIntensity: 1,
    blendMode: 'normal',
    keyframes: [
      {
        id: `${id}-kf-0`,
        time: 0,
        x: 50,
        y: 50,
        scale: 1,
        rotation: 0,
        opacity: 1,
        easing: 'easeInOut',
      },
    ],
  };
}

export function createBlankScene(index: number, title?: string): ComicScene {
  const num = String(index + 1).padStart(2, '0');
  const sceneId = `scene-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: sceneId,
    title: title || `Adegan ${num}`,
    yearLocation: `Babak ${num}`,
    durationSec: 7,
    narrationText:
      'Tuliskan narasi cerita Anda di sini. Gunakan AI pembuat gambar komik atau unggah objek gambar berlapis.',
    atmosphere: 'dust',
    atmosphereIntensity: 1,
    transition: { mode: 'dissolve', durationSec: 0.6 },
    vignetteIntensity: 0.45,
    colorGrading: { brightness: 1, contrast: 1, saturation: 1, temperature: 0, tint: 0 },
    camera: { panX: 0, panY: 0, zoom: 1, tilt: 0 },
    cameraSweepX: 0.35,
    cameraSweepY: -0.15,
    cameraMotionPreset: 'none',
    cameraMotionIntensity: 1,
    layers: [],
    textOverlays: [
      { id: '__title_card__', ...createDefaultTitleCard(title || `Adegan ${num}`, `ADEGAN ${num}`) },
      { id: '__title_tag__', ...createDefaultTitleCard(`ADEGAN ${num}`, ''), text: `ADEGAN ${num}`, kicker: '', enabled: false, yPct: 73, widthPct: 40, fontSize: 28, fontFamily: 'sans', textAlign: 'center', bgOpacity: 0.35, borderWidth: 0 } as any,
    ],
    titleCard: { ...createDefaultTitleCard(title || `Adegan ${num}`, `ADEGAN ${num}`), enabled: false },
    subtitle: {
      enabled: true,
      text: 'Tuliskan teks subtitle atau kutipan komik yang dapat digeser posisinya secara manual.',
      titleTag: `ADEGAN ${num}`,
      showTitleTag: false,
      xPct: 50,
      yPct: 83,
      widthPct: 0,
      heightPct: 0,
      fontSize: 22,
      titleFontSize: 18,
      fontFamily: 'sans',
      textAlign: 'left',
      textColor: '#F1F5F9',
      bgColor: '#0F172A',
      bgOpacity: 0.78,
      borderColor: '#F1F5F9',
      borderWidth: 1,
      borderOpacity: 0.16,
      borderRadius: 6,
    },
    audio: {
      src: null,
      durationSec: 0,
      volume: 1,
      sourceType: 'none',
    },
  };
}

export function createLeningradSeedProject(): ComicProject {
  const now = new Date().toISOString();
  const baseSubtitle = (titleTag: string, text: string) => ({
    enabled: true,
    text,
    titleTag,
    showTitleTag: true,
    xPct: 50,
    yPct: 83,
    widthPct: 0,
    heightPct: 0,
    fontSize: 21,
    titleFontSize: 17,
    fontFamily: 'sans' as const,
    textAlign: 'left' as const,
    textColor: '#F1F5F9',
    bgColor: '#0F172A',
    bgOpacity: 0.8,
    borderColor: '#F1F5F9',
    borderWidth: 1,
    borderOpacity: 0.16,
    borderRadius: 6,
  });

  return {
    id: 'leningrad-1941-vavilov',
    title: 'Kronik Sunyi — Leningrad 1941',
    subtitle: 'Pengorbanan Para Penjaga Bank Benih Vavilov',
    aspectRatio: '9:16',
    globalSubtitleEnabled: false,
    ttsProvider: 'edge-tts',
    ttsVoice: 'id-ID-GadisNeural',
    ttsStyle: 'dokumenter',
    aiImageProvider: 'pollinations-flux',
    freeImageProvider: 'auto',
    comicStylePrompt:
      'Sophisticated European graphic novel ink-and-gouache illustration, crisp architectural linework, chiaroscuro lighting, muted archival palette, no text, no speech bubbles',
    audioSettings: {
      narrationMode: 'per-scene-gapless',
      autoFitSceneDuration: true,
      masterVoSrc: null,
      masterVoName: null,
      masterVoDurationSec: 0,
      masterVoVolume: 1,
      bgmSrc: null,
      bgmName: null,
      bgmVolume: 0.2,
      bgmLoop: true,
      bgmFadeInSec: 1.5,
      bgmFadeOutSec: 2,
    },
    scenes: [
      {
        id: 'len-01',
        title: 'Paradoks Ruang Brankas',
        yearLocation: 'Leningrad · Musim Dingin 1941',
        durationSec: 8,
        narrationText:
          'Terkunci bersama berton-ton beras dan gandum di tengah kota yang membeku. Di luar suhu turun hingga minus tiga puluh derajat, namun tak satu butir benih pun boleh dimakan.',
        atmosphere: 'dust',
        vignetteIntensity: 0.55,
        cameraSweepX: 0.4,
        cameraSweepY: -0.2,
        layers: [
          createDefaultLayer(
            'len-01-bg',
            'Brankas Vavilov',
            '/src/assets/images/scene_01_vault_paradox_1796378449947.jpg',
            'cover',
            'ken-zoom-in',
          ),
        ],
        subtitle: baseSubtitle(
          'ADEGAN 01 · LENINGRAD 1941',
          'Terkunci bersama berton-ton beras dan gandum di tengah kota yang membeku—namun tak satu butir pun boleh dimakan.'
        ),
        audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
      },
      {
        id: 'len-02',
        title: 'Arsitek Asuransi Pangan Dunia',
        yearLocation: 'Lima Benua · 1920–1939',
        durationSec: 8,
        narrationText:
          'Sebelum perang pecah, ahli genetika Nikolai Vavilov berkeliling lima benua mengumpulkan lebih dari dua ratus lima puluh ribu benih purba sebagai asuransi kelaparan umat manusia.',
        atmosphere: 'pollen',
        vignetteIntensity: 0.4,
        cameraSweepX: -0.35,
        cameraSweepY: -0.3,
        layers: [
          createDefaultLayer(
            'len-02-bg',
            'Ekspedisi Vavilov',
            '/src/assets/images/scene_02_vavilov_expedition_1796378450866.jpg',
            'cover',
            'pan-up',
          ),
        ],
        subtitle: baseSubtitle(
          'ADEGAN 02 · LIMA BENUA',
          'Sebelum perang pecah, Nikolai Vavilov mengumpulkan 250.000+ benih purba sebagai asuransi kelaparan umat manusia.'
        ),
        audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
      },
      {
        id: 'len-03',
        title: '872 Hari Kota yang Membeku',
        yearLocation: 'Leningrad · September 1941',
        durationSec: 8,
        narrationText:
          'Pengepungan memutus seluruh pasokan. Jatah roti warga menyusut menjadi seratus dua puluh lima gram campuran serbuk gergaji, sementara kota perlahan runtuh dalam sunyi.',
        atmosphere: 'snow',
        vignetteIntensity: 0.55,
        cameraSweepX: 0.3,
        cameraSweepY: 0.35,
        layers: [
          createDefaultLayer(
            'len-03-bg',
            'Jalanan Leningrad',
            '/src/assets/images/scene_03_siege_winter_1796378448583.jpg',
            'cover',
            'ken-zoom-out',
          ),
        ],
        subtitle: baseSubtitle(
          'ADEGAN 03 · SEPTEMBER 1941',
          'Jalur pasokan terputus total. Jatah roti menyusut menjadi 125 gram campuran serbuk gergaji—kota mulai runtuh dalam sunyi.'
        ),
        audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
      },
      {
        id: 'len-04',
        title: 'Sumpah Sunyi di Balik Pintu Terkunci',
        yearLocation: 'Gedung VIR · 1941–1942',
        durationSec: 8,
        narrationText:
          'Para ilmuwan memaku papan kayu di jendela yang pecah dan berjaga bergiliran siang dan malam, melawan hawa beku, tikus kelaparan, dan rasa lapar mereka sendiri.',
        atmosphere: 'embers',
        vignetteIntensity: 0.6,
        cameraSweepX: 0.45,
        cameraSweepY: 0,
        layers: [
          createDefaultLayer(
            'len-04-bg',
            'Barikade Koridor',
            '/src/assets/images/scene_04_silent_oath_1796378452812.jpg',
            'cover',
            'pan-right',
          ),
        ],
        subtitle: baseSubtitle(
          'ADEGAN 04 · BARIKADE VIR',
          'Mereka memaku papan kayu di jendela yang pecah dan berjaga bergiliran—melawan hawa beku, tikus, dan rasa lapar mereka sendiri.'
        ),
        audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
      },
      {
        id: 'len-05',
        title: 'Pengorbanan Terakhir di Meja Kerja',
        yearLocation: 'Ruang Koleksi Padi · Awal 1942',
        durationSec: 8.5,
        narrationText:
          'Musim dingin 1942 menagih harga paling mahal. Dmitry Ivanov wafat karena kelaparan di kursinya, dikelilingi ribuan bungkus beras layak makan yang tetap utuh tak tersentuh.',
        atmosphere: 'dust',
        vignetteIntensity: 0.6,
        cameraSweepX: -0.25,
        cameraSweepY: -0.2,
        layers: [
          createDefaultLayer(
            'len-05-bg',
            'Meja Kerja Ivanov',
            '/src/assets/images/scene_05_dmitry_sacrifice_1796378452909.jpg',
            'cover',
            'ken-zoom-in',
          ),
        ],
        subtitle: baseSubtitle(
          'ADEGAN 05 · MUSIM DINGIN 1942',
          'Dmitry Ivanov wafat karena kelaparan di kursinya—dikelilingi ribuan bungkus beras layak makan yang tetap utuh tak tersentuh.'
        ),
        audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
      },
      {
        id: 'len-06',
        title: 'Warisan yang Memberi Makan Dunia',
        yearLocation: 'Saint Petersburg · 1944 Hingga Kini',
        durationSec: 8.5,
        narrationText:
          'Saat pengepungan berakhir setelah delapan ratus tujuh puluh dua hari, koleksi benih itu selamat utuh dan menjadi sumber ketahanan pangan yang menyelamatkan jutaan nyawa hingga hari ini.',
        atmosphere: 'sunbeams',
        vignetteIntensity: 0.35,
        cameraSweepX: 0.25,
        cameraSweepY: -0.35,
        layers: [
          createDefaultLayer(
            'len-06-bg',
            'Panen Hidup',
            '/src/assets/images/scene_06_living_harvest_1796378451470.jpg',
            'cover',
            'float',
          ),
        ],
        subtitle: baseSubtitle(
          'ADEGAN 06 · 1944 HINGGA KINI',
          'Saat pengepungan berakhir, koleksi benih itu selamat utuh—menjadi sumber ketahanan pangan yang menyelamatkan jutaan nyawa hingga hari ini.'
        ),
        audio: { src: null, durationSec: 0, volume: 1, sourceType: 'none' },
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankProject(
  title?: string | null,
  aspectRatio: AspectRatioMode = '9:16'
): ComicProject {
  const now = new Date().toISOString();
  return {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(title ?? '').trim() || 'Proyek Komik Baru',
    subtitle: 'Komik Bergerak Multi-Layer & Keyframe',
    aspectRatio,
    ttsProvider: 'edge-tts',
    ttsVoice: 'id-ID-GadisNeural',
    ttsStyle: 'serius',
    aiImageProvider: 'pollinations-flux',
    freeImageProvider: 'auto',
    comicStylePrompt:
      'Sophisticated graphic novel illustration, expressive ink linework, cinematic lighting, rich atmospheric colors, no text, no speech bubbles',
    audioSettings: {
      narrationMode: 'per-scene-gapless',
      autoFitSceneDuration: true,
      masterVoSrc: null,
      masterVoName: null,
      masterVoDurationSec: 0,
      masterVoVolume: 1,
      bgmSrc: null,
      bgmName: null,
      bgmVolume: 0.22,
      bgmLoop: true,
      bgmFadeInSec: 1.5,
      bgmFadeOutSec: 2,
    },
    scenes: [createBlankScene(0, 'Adegan Pembuka')],
    createdAt: now,
    updatedAt: now,
  };
}
