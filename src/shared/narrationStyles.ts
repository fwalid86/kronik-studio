export type NarrationStyleId =
  | 'santai'
  | 'serius'
  | 'explainer'
  | 'investigatif'
  | 'dokumenter'
  | 'dramatis'
  | 'berita'
  | 'bercerita'
  | 'misteri'
  | 'enerjik'
  | 'puitis'
  | 'edukasi_anak';

export interface NarrationStyleDef {
  id: NarrationStyleId;
  label: string;
  shortDesc: string;
  badge: string;
  edgeProsody: {
    rate: string;
    pitch: string;
    volume: string;
  };
  geminiStylePrompt: string;
  writerInstruction: string;
}

export const NARRATION_STYLES: NarrationStyleDef[] = [
  {
    id: 'serius',
    label: 'Serius & Berwibawa',
    shortDesc: 'Tegas, tenang, berwibawa untuk fakta berat & kronik.',
    badge: 'Tegas',
    edgeProsody: { rate: '-4%', pitch: '-3Hz', volume: 'default' },
    geminiStylePrompt:
      'Bacakan dengan nada serius, tenang, mantap, berwibawa, dan artikulasi jelas seperti narator film dokumenter serius.',
    writerInstruction:
      'Gunakan gaya bahasa serius, formal, lugas, berbobot, dan penuh otoritas tanpa basa-basi.',
  },
  {
    id: 'santai',
    label: 'Santai & Kasual',
    shortDesc: 'Ramah, akrab, mengalir alami seperti ngobrol santai.',
    badge: 'Akrab',
    edgeProsody: { rate: '+5%', pitch: '+3Hz', volume: 'default' },
    geminiStylePrompt:
      'Bacakan dengan nada santai, hangat, ramah, dan natural seperti sedang bercerita akrab kepada teman.',
    writerInstruction:
      'Gunakan bahasa Indonesia kasual yang akrab, komunikatif, ringan, dan mengalir alami seperti obrolan cerdas.',
  },
  {
    id: 'explainer',
    label: 'Explainer & Edukatif',
    shortDesc: 'Jelas, runtut, mudah dipahami untuk menjelaskan konsep.',
    badge: 'Jelas',
    edgeProsody: { rate: '+2%', pitch: '+1Hz', volume: 'default' },
    geminiStylePrompt:
      'Bacakan dengan gaya explainer edukatif: jelas, terstruktur, artikulasi rapi, penekanan pada poin penting agar mudah dipahami.',
    writerInstruction:
      'Gunakan gaya explainer yang runtut, menjembatani sebab-akibat dengan bahasa jernih dan mudah dicerna penonton.',
  },
  {
    id: 'investigatif',
    label: 'Investigatif',
    shortDesc: 'Tajam, kritis, menyorot petunjuk dan kejanggalan.',
    badge: 'Tajam',
    edgeProsody: { rate: '-2%', pitch: '-2Hz', volume: '+2%' },
    geminiStylePrompt:
      'Bacakan dengan gaya jurnalisme investigatif: fokus, tajam, penuh rasa ingin tahu, dengan penekanan kuat pada bukti dan kejanggalan.',
    writerInstruction:
      'Bangun narasi bergaya investigasi jurnalistik yang menyoroti bukti, kronologi waktu, detail mencurigakan, dan pertanyaan kritis.',
  },
  {
    id: 'dokumenter',
    label: 'Dokumenter Sejarah',
    shortDesc: 'Bernas, reflektif, memberi bobot ruang & waktu.',
    badge: 'Arsip',
    edgeProsody: { rate: '-5%', pitch: '-2Hz', volume: 'default' },
    geminiStylePrompt:
      'Bacakan dengan gaya narasi dokumenter sejarah: khidmat, berwibawa, ritme terjaga dengan jeda reflektif yang elegan.',
    writerInstruction:
      'Tulis narasi bergaya dokumenter sejarah yang bernas, menonjolkan konteks zaman, tempat, dan dampak kemanusiaannya.',
  },
  {
    id: 'dramatis',
    label: 'Dramatis & Sinematik',
    shortDesc: 'Intens, emosional, membangun klimaks visual.',
    badge: 'Intens',
    edgeProsody: { rate: '-6%', pitch: '-4Hz', volume: '+4%' },
    geminiStylePrompt:
      'Bacakan secara dramatis dan sinematik dengan dinamika emosi yang kuat, intonasi mendalam, dan jeda menegangkan di momen klimaks.',
    writerInstruction:
      'Gunakan pilihan kata yang kuat, menggugah emosi, penuh ketegangan dramatis dan ritme klimaks sinematik.',
  },
  {
    id: 'berita',
    label: 'Berita & Jurnalistik',
    shortDesc: 'Cepat, lugas, objektif ala pembawa berita.',
    badge: 'Lugas',
    edgeProsody: { rate: '+7%', pitch: '+0Hz', volume: '+2%' },
    geminiStylePrompt:
      'Bacakan dengan gaya news anchor profesional: lugas, padat, tempo sigap, objektif, dan artikulasi tegas.',
    writerInstruction:
      'Gunakan gaya laporan berita 5W+1H yang padat, faktual, objektif, dan langsung ke inti informasi.',
  },
  {
    id: 'bercerita',
    label: 'Bercerita (Storytelling)',
    shortDesc: 'Ekspresif, hidup, memikat pendengar mengikuti alur.',
    badge: 'Hidup',
    edgeProsody: { rate: '+0%', pitch: '+2Hz', volume: 'default' },
    geminiStylePrompt:
      'Bacakan dengan gaya storytelling yang hangat, ekspresif, bervariasi intonasinya, dan memikat pendengar dari awal hingga akhir.',
    writerInstruction:
      'Tulis narasi dengan teknik storytelling yang kuat: punya hook pembuka, konflik jelas, dan alur cerita yang memikat.',
  },
  {
    id: 'misteri',
    label: 'Misteri & Gelap',
    shortDesc: 'Pelan, rendah, atmosferik, penuh teka-teki.',
    badge: 'Gelap',
    edgeProsody: { rate: '-9%', pitch: '-6Hz', volume: '-2%' },
    geminiStylePrompt:
      'Bacakan dengan suara lebih pelan, rendah, misterius, dan atmosferik seolah mengungkap rahasia kelam yang tersembunyi.',
    writerInstruction:
      'Ciptakan atmosfer misterius yang penuh teka-teki, kalimat menggantung yang menggoda rasa penasaran, dan nuansa kelam.',
  },
  {
    id: 'enerjik',
    label: 'Enerjik & Antusias',
    shortDesc: 'Cepat, bersemangat, cocok untuk Reels/Shorts/TikTok.',
    badge: 'Cepat',
    edgeProsody: { rate: '+12%', pitch: '+5Hz', volume: '+5%' },
    geminiStylePrompt:
      'Bacakan dengan penuh energi, antusias, ritme cepat dan dinamis cocok untuk video pendek media sosial.',
    writerInstruction:
      'Gunakan kalimat pendek, punchy, enerjik, langsung memancing perhatian di 3 detik pertama cocok untuk video vertikal cepat.',
  },
  {
    id: 'puitis',
    label: 'Puitis & Reflektif',
    shortDesc: 'Lembut, syahdu, menyentuh sisi kontemplatif.',
    badge: 'Syahdu',
    edgeProsody: { rate: '-8%', pitch: '+0Hz', volume: '-2%' },
    geminiStylePrompt:
      'Bacakan dengan lembut, syahdu, penuh penghayatan puitis, dan tempo pelan yang memberi ruang perenungan.',
    writerInstruction:
      'Gunakan diksi puitis, metafora halus, dan kalimat reflektif yang menyentuh perasaan.',
  },
  {
    id: 'edukasi_anak',
    label: 'Ramah & Ceria',
    shortDesc: 'Hangat, ceria, ramah untuk edukasi ringan & keluarga.',
    badge: 'Ceria',
    edgeProsody: { rate: '+3%', pitch: '+6Hz', volume: 'default' },
    geminiStylePrompt:
      'Bacakan dengan suara ramah, ceria, ekspresif, hangat, dan sangat mudah dipahami oleh penonton muda maupun keluarga.',
    writerInstruction:
      'Gunakan bahasa yang sederhana, ceria, imajinatif, dan ramah untuk semua kalangan usia.',
  },
];

const STYLE_MAP = new Map<NarrationStyleId, NarrationStyleDef>(
  NARRATION_STYLES.map((item) => [item.id, item])
);

export function isNarrationStyleId(value: unknown): value is NarrationStyleId {
  return typeof value === 'string' && STYLE_MAP.has(value as NarrationStyleId);
}

export function getNarrationStyle(id?: string | null): NarrationStyleDef {
  if (id && STYLE_MAP.has(id as NarrationStyleId)) {
    return STYLE_MAP.get(id as NarrationStyleId)!;
  }
  return STYLE_MAP.get('serius')!;
}
