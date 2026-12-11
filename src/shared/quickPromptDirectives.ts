import type {
  AiImageProviderId,
  AspectRatioMode,
  FreeImageProviderId,
  NarrationStyleId,
  TtsProviderId,
  VisualSourceMode,
} from './comicTypes.ts';

export interface QuickPromptDirectives {
  aspectRatio?: AspectRatioMode;
  sceneCount?: number;
  style?: string;
  visualMode?: VisualSourceMode;
  includeNewsPhotos?: boolean;
  ttsProvider?: TtsProviderId;
  ttsVoice?: string;
  voiceGender?: 'male' | 'female';
  narrationStyle?: NarrationStyleId;
  language?: 'id' | 'en' | 'ms' | 'ja';
  aiImageProvider?: AiImageProviderId;
  freeImageProvider?: FreeImageProviderId;
  bgmEnabled?: boolean;
  bgmVolume?: number;
  subtitleEnabled?: boolean;
  subtitleBgStyle?: 'box' | 'line';
  wordByWord?: boolean;
  interpretationSummary?: string;
  summaryNotes: string[];
}

export function interpretQuickPromptDirectives(promptText: string): QuickPromptDirectives {
  const raw = String(promptText || '').trim();
  const lower = raw.toLowerCase();
  const out: QuickPromptDirectives = { summaryNotes: [] };
  if (!raw) return out;

  // 1. Rasio Kanvas (9:16 vs 16:9)
  if (/(?:\b16\s*[:x×]\s*9\b|\blanskap\b|\blandscape\b|\bwidescreen\b|\byoutube\b(?!\s*short))/i.test(raw)) {
    out.aspectRatio = '16:9';
    out.summaryNotes.push('Rasio 16:9 Lanskap');
  } else if (
    /(?:\b9\s*[:x×]\s*16\b|\bvertikal\b|\bvertical\b|\bpotret\b|\bportrait\b|\bversi\s*short\b|\bshorts?\b|\breels?\b|\btiktok\b)/i.test(
      raw
    )
  ) {
    out.aspectRatio = '9:16';
    out.summaryNotes.push('Rasio 9:16 Short');
  }

  // 2. Jumlah Adegan
  const sceneMatch = raw.match(/\b(\d{1,2})\s*(?:adegan|scene|babak|bagian)\b/i);
  if (sceneMatch) {
    const n = Number(sceneMatch[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      out.sceneCount = Math.max(2, Math.min(12, Math.round(n)));
      out.summaryNotes.push(`${out.sceneCount} Adegan`);
    }
  }

  // 3. Mode Visual (Komik/Ilustrasi AI Murni vs Foto Nyata)
  const forbidRealPhoto =
    /(?:jangan|tidak|tanpa|no|bukan|hindari|skip|stop|stop pakai)\s+(?:pakai\s+|gunakan\s+|menggunakan\s+|memakai\s+|ada\s+)?(?:foto|gambar|potret|arsip)?\s*(?:asli|nyata|real|berita|dokumentasi|stok|stock)/i.test(
      raw
    ) ||
    /(?:hanya|khusus|full|semua|pure)\s*(?:pakai\s*)?(?:ilustrasi|gambar\s*ai|ai\s*image|komik|kartun|anime|manga)/i.test(
      raw
    );
  const forbidAiImage =
    /(?:jangan|tidak|tanpa|no|bukan|hindari)\s+(?:pakai\s+|gunakan\s+|ada\s+)?(?:gambar\s*ai|ilustrasi\s*ai|kartun|komik)/i.test(
      raw
    ) ||
    /(?:hanya|khusus|wajib|semua)\s*(?:pakai\s*)?foto\s*(?:asli|nyata|real|berita|arsip)/i.test(raw);
  const wantsComicStyle =
    /(?:buat(?:kan|lah)?\s+(?:gaya\s+|versi\s+)?(?:komik|kartun|anime|manga|webtoon)|(?:gaya|tema|style|nuansa|format)\s+(?:komik|kartun|anime|manga|webtoon|ilustrasi))/i.test(
      raw
    );
  const wantsRealPhotoExplicit =
    /(?:pakai|gunakan|dengan)\s+foto\s*(?:asli|nyata|berita|arsip)/i.test(raw);

  if (forbidRealPhoto || (wantsComicStyle && !wantsRealPhotoExplicit && !forbidAiImage)) {
    out.visualMode = 'ai-only';
    out.includeNewsPhotos = false;
    if (wantsComicStyle || /komik|comic|kartun|cartoon|anime|manga|webtoon/i.test(lower)) {
      out.style = 'komik';
      out.summaryNotes.push('Gaya Komik · Ilustrasi AI (Tanpa Foto Asli)');
    } else {
      out.summaryNotes.push('Ilustrasi AI Penuh (Tanpa Foto Asli)');
    }
  } else if (forbidAiImage || wantsRealPhotoExplicit) {
    out.visualMode = 'real-photo-only';
    out.summaryNotes.push('Prioritas Foto Nyata/Arsip');
  } else if (/(?:gaya|tema|mode)\s*investigasi|investigatif|kronologi kasus|forensik/i.test(lower)) {
    out.style = 'investigatif';
  } else if (/(?:gaya|tema|mode)\s*sejarah|dokumenter/i.test(lower)) {
    out.style = 'sejarah';
  } else if (/(?:gaya|tema|mode)\s*edukasi|explainer/i.test(lower)) {
    out.style = 'edukasi';
  }

  // 4. Provider Gambar AI & Foto Gratis
  if (/(?:nano\s*banana|gemini\s*image)/i.test(lower)) {
    out.aiImageProvider = 'gemini-image';
  } else if (/(?:pollinations|\bflux\b)/i.test(lower)) {
    out.aiImageProvider = 'pollinations-flux';
  } else if (/(?:ai\s*horde|aihorde)/i.test(lower)) {
    out.aiImageProvider = 'aihorde';
  }

  if (out.visualMode !== 'ai-only') {
    if (/(?:berita\s*indonesia|kompas|detik|tempo|tirto)/i.test(lower)) {
      out.freeImageProvider = 'news-id';
    } else if (/(?:berita\s*dunia|bbc|ap\s*news|nytimes)/i.test(lower)) {
      out.freeImageProvider = 'news-global';
    } else if (/(?:wikimedia|wikipedia)/i.test(lower)) {
      out.freeImageProvider = 'wikimedia-commons';
    } else if (/\bnasa\b/i.test(lower)) {
      out.freeImageProvider = 'nasa-images';
    }
  }

  // 5. Bahasa & Narator / Gender Suara AI (TTS)
  if (/\b(?:bahasa\s+inggris|in\s+english|english\s+(?:voice|narration))\b/i.test(raw)) {
    out.language = 'en';
  } else if (/\b(?:bahasa\s+melayu|malaysia)\b/i.test(raw)) {
    out.language = 'ms';
  } else if (/\b(?:bahasa\s+jepang|japanese)\b/i.test(raw)) {
    out.language = 'ja';
  }

  if (
    /(?:(?:gemini|google)\s*(?:tts\s*)?(?:gemini\s*)?(?:ekspresif|expressive|flash|bercerita|drama)|tts\s*google\s*(?:ekspresif|natural)|google\s*tts\s*(?:ekspresif|natural)|suara\s*(?:google\s*)?(?:natural\s*)?ekspresif)/i.test(
      lower
    )
  ) {
    out.ttsProvider = 'gemini-tts-expressive';
  } else if (/(?:(?:gemini|google)\s*tts|tts\s*(?:gemini|google))/i.test(lower)) {
    out.ttsProvider = 'gemini-tts';
  } else if (/openai\s*tts/i.test(lower)) {
    out.ttsProvider = 'openai-tts';
  } else if (/elevenlabs/i.test(lower)) {
    out.ttsProvider = 'elevenlabs-tts';
  } else if (/edge\s*tts/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
  }

  // Deteksi nama suara spesifik
  if (/\bardi\b/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
    out.ttsVoice = 'id-ID-ArdiNeural';
    out.voiceGender = 'male';
  } else if (/\bgadis\b/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
    out.ttsVoice = 'id-ID-GadisNeural';
    out.voiceGender = 'female';
  } else if (/\byasmin\b/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
    out.ttsVoice = 'ms-MY-YasminNeural';
    out.voiceGender = 'female';
  } else if (/\bguy\b/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
    out.ttsVoice = 'en-US-GuyNeural';
    out.voiceGender = 'male';
  } else if (/\baria\b/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
    out.ttsVoice = 'en-US-AriaNeural';
    out.voiceGender = 'female';
  } else if (/\bnanami\b/i.test(lower)) {
    out.ttsProvider = 'edge-tts';
    out.ttsVoice = 'ja-JP-NanamiNeural';
    out.voiceGender = 'female';
  } else if (/\bcharon\b/i.test(lower)) {
    if (out.ttsProvider !== 'gemini-tts-expressive') out.ttsProvider = 'gemini-tts';
    out.ttsVoice = 'Charon';
    out.voiceGender = 'male';
  } else if (/\bfenrir\b/i.test(lower)) {
    if (out.ttsProvider !== 'gemini-tts-expressive') out.ttsProvider = 'gemini-tts';
    out.ttsVoice = 'Fenrir';
    out.voiceGender = 'male';
  } else if (/\bpuck\b/i.test(lower)) {
    if (out.ttsProvider !== 'gemini-tts-expressive') out.ttsProvider = 'gemini-tts';
    out.ttsVoice = 'Puck';
    out.voiceGender = 'male';
  } else if (/\bkore\b/i.test(lower)) {
    if (out.ttsProvider !== 'gemini-tts-expressive') out.ttsProvider = 'gemini-tts';
    out.ttsVoice = 'Kore';
    out.voiceGender = 'female';
  } else if (/\bzephyr\b/i.test(lower)) {
    if (out.ttsProvider !== 'gemini-tts-expressive') out.ttsProvider = 'gemini-tts';
    out.ttsVoice = 'Zephyr';
    out.voiceGender = 'female';
  } else if (/\bonyx\b/i.test(lower)) {
    out.ttsProvider = 'openai-tts';
    out.ttsVoice = 'onyx';
    out.voiceGender = 'male';
  } else if (/\becho\b/i.test(lower)) {
    out.ttsProvider = 'openai-tts';
    out.ttsVoice = 'echo';
    out.voiceGender = 'male';
  } else if (/\bnova\b/i.test(lower)) {
    out.ttsProvider = 'openai-tts';
    out.ttsVoice = 'nova';
    out.voiceGender = 'female';
  } else if (/\bshimmer\b/i.test(lower)) {
    out.ttsProvider = 'openai-tts';
    out.ttsVoice = 'shimmer';
    out.voiceGender = 'female';
  } else if (/\badam\b/i.test(lower)) {
    out.ttsProvider = 'elevenlabs-tts';
    out.ttsVoice = 'pNInz6obpgDQGcFmaJgB';
    out.voiceGender = 'male';
  } else if (/\brachel\b/i.test(lower)) {
    out.ttsProvider = 'elevenlabs-tts';
    out.ttsVoice = '21m00Tcm4TlvDq8ikWAM';
    out.voiceGender = 'female';
  } else if (/\bbella\b/i.test(lower)) {
    out.ttsProvider = 'elevenlabs-tts';
    out.ttsVoice = 'EXAVITQu4vr4xnSDxMaL';
    out.voiceGender = 'female';
  }

  // Deteksi gender narator dari frasa alami
  if (!out.voiceGender) {
    const mod = '(?:\\s+(?:nya|ai|google|gemini|edge|openai|natural|ekspresif|expressive|gratis|jelas|lembut|tegas|flash)){0,4}\\s+';
    const wantsMale =
      new RegExp(
        `(?:suara|narator|narasi|dubber|pengisi\\s+suara|voice(?:over)?|tts)${mod}(?:pria|laki(?:-|\\s)?laki|cowok|cowo|bapak|abang|om|male|man)\\b`,
        'i'
      ).test(raw) || /\b(?:pria|cowok|male)\s+(?:voice|narator|narasi)\b/i.test(raw);
    const wantsFemale =
      new RegExp(
        `(?:suara|narator|narasi|dubber|pengisi\\s+suara|voice(?:over)?|tts)${mod}(?:wanita|perempuan|cewek|cewe|ibu|mbak|teteh|female|woman)\\b`,
        'i'
      ).test(raw) || /\b(?:wanita|perempuan|cewek|female)\s+(?:voice|narator|narasi)\b/i.test(raw);
    if (wantsMale) out.voiceGender = 'male';
    else if (wantsFemale) out.voiceGender = 'female';
  }

  // Resolve default ttsVoice jika gender/bahasa/provider disebut tanpa nama suara spesifik
  if (!out.ttsVoice && (out.voiceGender || out.language || out.ttsProvider)) {
    const prov = out.ttsProvider ?? 'edge-tts';
    const lang = out.language ?? 'id';
    const gender = out.voiceGender ?? 'female';
    if (prov === 'gemini-tts' || prov === 'gemini-tts-expressive') {
      out.ttsVoice = gender === 'male' ? 'Charon' : prov === 'gemini-tts-expressive' ? 'Puck' : 'Kore';
    } else if (prov === 'openai-tts') {
      out.ttsVoice = gender === 'male' ? 'onyx' : 'nova';
    } else if (prov === 'elevenlabs-tts') {
      out.ttsVoice = gender === 'male' ? 'pNInz6obpgDQGcFmaJgB' : '21m00Tcm4TlvDq8ikWAM';
    } else {
      out.ttsProvider = 'edge-tts';
      if (lang === 'en') out.ttsVoice = gender === 'male' ? 'en-US-GuyNeural' : 'en-US-AriaNeural';
      else if (lang === 'ms') out.ttsVoice = 'ms-MY-YasminNeural';
      else if (lang === 'ja') out.ttsVoice = 'ja-JP-NanamiNeural';
      else out.ttsVoice = gender === 'male' ? 'id-ID-ArdiNeural' : 'id-ID-GadisNeural';
    }
  }

  if (out.voiceGender === 'male') {
    out.summaryNotes.push(`Suara Pria (${out.ttsVoice || 'Ardi'})`);
  } else if (out.voiceGender === 'female') {
    out.summaryNotes.push(`Suara Wanita (${out.ttsVoice || 'Gadis'})`);
  } else if (out.ttsVoice) {
    out.summaryNotes.push(`Suara ${out.ttsVoice}`);
  }

  // 6. Gaya Narasi (12 preset)
  if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:santai|kasual|akrab|ngobrol)/i.test(raw)) {
    out.narrationStyle = 'santai';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:misteri|seram|horor|gelap|creepy)/i.test(raw)) {
    out.narrationStyle = 'misteri';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:dramatis|sinematik|epik|tegang)/i.test(raw)) {
    out.narrationStyle = 'dramatis';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:enerjik|cepat|antusias|semangat|fyp)/i.test(raw)) {
    out.narrationStyle = 'enerjik';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:berita|jurnalistik|anchor)/i.test(raw)) {
    out.narrationStyle = 'berita';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:investigatif|investigasi|tajam)/i.test(raw)) {
    out.narrationStyle = 'investigatif';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:dokumenter|sejarah|arsip)/i.test(raw)) {
    out.narrationStyle = 'dokumenter';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:puitis|reflektif|syahdu)/i.test(raw)) {
    out.narrationStyle = 'puitis';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:bercerita|storytelling|dongeng)/i.test(raw)) {
    out.narrationStyle = 'bercerita';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:ceria|ramah\s*anak|anak)/i.test(raw)) {
    out.narrationStyle = 'edukasi_anak';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:explainer|edukatif|edukasi)/i.test(raw)) {
    out.narrationStyle = 'explainer';
  } else if (/(?:gaya|nada|tone|narasi)\s*(?:nya\s*)?(?:serius|tegas|berwibawa)/i.test(raw)) {
    out.narrationStyle = 'serius';
  }
  if (out.narrationStyle) {
    out.summaryNotes.push(`Narasi ${out.narrationStyle}`);
  }

  // 7. Audio / BGM
  if (/(?:tanpa|no|matikan|hapus|tidak\s+pakai)\s+(?:musik|bgm|backsound|lagu)/i.test(raw)) {
    out.bgmEnabled = false;
    out.summaryNotes.push('Tanpa Musik Latar');
  } else if (/(?:musik|bgm|backsound)\s+(?:pelan|lirih|halus|rendah|kecil)/i.test(raw)) {
    out.bgmEnabled = true;
    out.bgmVolume = 0.14;
  }

  // 8. Subtitle
  if (/(?:tanpa|no|matikan|sembunyikan|hilangkan)\s+subtitle/i.test(raw)) {
    out.subtitleEnabled = false;
    out.summaryNotes.push('Tanpa Subtitle');
  } else {
    if (/(?:subtitle|teks)\s+(?:per\s+kata|word\s*by\s*word|karaoke)/i.test(raw)) {
      out.subtitleEnabled = true;
      out.wordByWord = true;
    }
    if (/subtitle\s+(?:kotak|box)/i.test(raw)) {
      out.subtitleEnabled = true;
      out.subtitleBgStyle = 'box';
    } else if (/subtitle\s+(?:baris|kalimat|line)/i.test(raw)) {
      out.subtitleEnabled = true;
      out.subtitleBgStyle = 'line';
    }
  }

  if (out.summaryNotes.length > 0) {
    out.interpretationSummary = out.summaryNotes.join(' · ');
  }
  return out;
}

export function resolveEffectiveVoice(params: {
  desiredProvider?: TtsProviderId;
  desiredVoice?: string;
  voiceGender?: 'male' | 'female';
  language?: 'id' | 'en' | 'ms' | 'ja';
  configuredProviders?: Partial<Record<TtsProviderId, boolean>>;
}): { provider: TtsProviderId; voice: string } {
  const configured = params.configuredProviders ?? { 'edge-tts': true };
  let provider: TtsProviderId = params.desiredProvider || 'edge-tts';
  if (provider !== 'edge-tts' && !configured[provider]) {
    provider = 'edge-tts';
  }

  if (provider === 'edge-tts') {
    const v = params.desiredVoice || '';
    if (/^(id-ID-|en-US-|ms-MY-|ja-JP-)/.test(v)) {
      return { provider: 'edge-tts', voice: v };
    }
    const lang = params.language ?? 'id';
    const gender = params.voiceGender ?? 'female';
    if (lang === 'en') {
      return { provider: 'edge-tts', voice: gender === 'male' ? 'en-US-GuyNeural' : 'en-US-AriaNeural' };
    }
    if (lang === 'ms') {
      return { provider: 'edge-tts', voice: 'ms-MY-YasminNeural' };
    }
    if (lang === 'ja') {
      return { provider: 'edge-tts', voice: 'ja-JP-NanamiNeural' };
    }
    return { provider: 'edge-tts', voice: gender === 'male' ? 'id-ID-ArdiNeural' : 'id-ID-GadisNeural' };
  }

  return {
    provider,
    voice:
      params.desiredVoice ||
      (provider === 'gemini-tts' || provider === 'gemini-tts-expressive'
        ? params.voiceGender === 'male'
          ? 'Charon'
          : provider === 'gemini-tts-expressive'
            ? 'Puck'
            : 'Kore'
        : provider === 'openai-tts'
          ? params.voiceGender === 'male'
            ? 'onyx'
            : 'nova'
          : params.voiceGender === 'male'
            ? 'pNInz6obpgDQGcFmaJgB'
            : '21m00Tcm4TlvDq8ikWAM'),
  };
}
