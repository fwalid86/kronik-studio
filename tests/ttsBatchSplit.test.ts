import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import {
  interpretQuickPromptDirectives,
  resolveEffectiveVoice,
} from '../src/shared/quickPromptDirectives.ts';
import {
  autoComputeSceneBoundaries,
  buildWordTimingsForSlice,
  detectAudioSilences,
  parseFfmpegSilences,
  sliceAudioSegments,
} from '../server/ttsBatchSplit.ts';
import {
  deleteTtsCacheEntry,
  findTtsCacheEntry,
  getTtsCacheAudioPathByKey,
  storeTtsCacheEntry,
  updateTtsCacheBatchSegments,
} from '../server/ttsCache.ts';
import { MEDIA_DIR } from '../server/storage.ts';

test('interpretQuickPromptDirectives memilih Google TTS ekspresif/natural gratis sesuai prompt', () => {
  const configured = { 'gemini-tts-expressive': true, 'gemini-tts': true, 'edge-tts': true };

  const expressive = interpretQuickPromptDirectives(
    'Buat video dokumenter singkat pakai tts google gratis suara natural ekspresif wanita'
  );
  assert.equal(expressive.ttsProvider, 'gemini-tts-expressive');
  assert.deepEqual(
    resolveEffectiveVoice({
      desiredProvider: expressive.ttsProvider,
      voiceGender: expressive.voiceGender,
      configuredProviders: configured,
    }),
    { provider: 'gemini-tts-expressive', voice: 'Puck' }
  );

  const expressiveMale = interpretQuickPromptDirectives(
    'Gunakan suara google gemini ekspresif pria'
  );
  assert.equal(expressiveMale.ttsProvider, 'gemini-tts-expressive');
  assert.deepEqual(
    resolveEffectiveVoice({
      desiredProvider: expressiveMale.ttsProvider,
      voiceGender: expressiveMale.voiceGender,
      configuredProviders: configured,
    }),
    { provider: 'gemini-tts-expressive', voice: 'Charon' }
  );

  const basicGoogle = interpretQuickPromptDirectives(
    'Pakai narasi google tts gratis suara pria'
  );
  assert.equal(basicGoogle.ttsProvider, 'gemini-tts');
  assert.deepEqual(
    resolveEffectiveVoice({
      desiredProvider: basicGoogle.ttsProvider,
      voiceGender: basicGoogle.voiceGender,
      configuredProviders: configured,
    }),
    { provider: 'gemini-tts', voice: 'Charon' }
  );
});

test('parseFfmpegSilences mengekstrak interval jeda lengkap termasuk silence_start di akhir audio', () => {
  const sampleStderr = [
    '[silencedetect @ 0x1] silence_start: 1.482',
    '[silencedetect @ 0x1] silence_end: 2.118 | silence_duration: 0.636',
    '[silencedetect @ 0x1] silence_start: 4.510',
    '[silencedetect @ 0x1] silence_end: 5.090 | silence_duration: 0.580',
    '[silencedetect @ 0x1] silence_start: 7.800',
  ].join('\n');

  const intervals = parseFfmpegSilences(sampleStderr, 8.2);
  assert.equal(intervals.length, 3);
  assert.equal(intervals[0].start, 1.482);
  assert.equal(intervals[0].end, 2.118);
  assert.equal(intervals[0].mid, 1.8);
  assert.equal(intervals[2].start, 7.8);
  assert.equal(intervals[2].end, 8.2);
});

test('autoComputeSceneBoundaries menempel ke jeda silence terdekat dan selalu monotonik', () => {
  const scenes = [
    { sceneId: 'sc-1', text: 'Ini adalah kalimat pembuka adegan pertama yang cukup jelas.' },
    { sceneId: 'sc-2', text: 'Bagian kedua menjelaskan kronologi utama peristiwa tersebut.' },
    { sceneId: 'sc-3', text: 'Penutup merangkum kesimpulan penting bagi pemirsa.' },
  ];
  const silences = [
    { start: 2.9, end: 3.5, mid: 3.2, duration: 0.6 },
    { start: 6.1, end: 6.7, mid: 6.4, duration: 0.6 },
  ];

  const boundaries = autoComputeSceneBoundaries(scenes, 9.6, silences);
  assert.equal(boundaries.length, 3);
  assert.equal(boundaries[0].startSec, 0);
  assert.equal(boundaries[0].endSec, 3.2);
  assert.equal(boundaries[1].startSec, 3.2);
  assert.equal(boundaries[1].endSec, 6.4);
  assert.equal(boundaries[1].snappedToSilence, true);
  assert.equal(boundaries[2].startSec, 6.4);
  assert.equal(boundaries[2].endSec, 9.6);

  // Tanpa silence sama sekali pun tetap monotonik dan menutupi seluruh durasi
  const noSilence = autoComputeSceneBoundaries(scenes, 9.0, []);
  assert.equal(noSilence.length, 3);
  assert.equal(noSilence[0].startSec, 0);
  assert.equal(noSilence[2].endSec, 9.0);
  assert.ok(noSilence[0].endSec < noSilence[1].endSec);
  assert.ok(noSilence[1].endSec < noSilence[2].endSec);
});

test('buildWordTimingsForSlice menghormati tanda baca, jeda internal, dan urutan waktu naik', () => {
  const timings = buildWordTimingsForSlice(
    'Pada tahun itu, kota ini berubah. Namun warga tetap bertahan!',
    4.8,
    [{ start: 2.15, end: 2.65, mid: 2.4, duration: 0.5 }]
  );
  assert.equal(timings.length, 10);
  for (let i = 0; i < timings.length; i++) {
    assert.ok(timings[i].start >= 0);
    assert.ok(timings[i].end > timings[i].start);
    assert.ok(timings[i].end <= 4.8);
    if (i > 0) {
      assert.ok(timings[i].start >= timings[i - 1].start);
    }
  }
  // Kata sebelum titik ("berubah.") berakhir sebelum atau sekitar jeda 2.4d
  const changedWord = timings[5];
  assert.equal(changedWord.word, 'berubah.');
  assert.ok(changedWord.end <= 2.45);
});

test('ttsCache menyimpan metadata batch audio, path cache, serta pembaruan batas split', (t) => {
  const tmpFile = path.join(os.tmpdir(), `kronik-tts-cache-test-${Date.now()}.mp3`);
  fs.writeFileSync(tmpFile, Buffer.from('ID3-test-audio-payload'));
  let createdKey = '';

  t.after(() => {
    fs.rmSync(tmpFile, { force: true });
    if (createdKey) {
      deleteTtsCacheEntry(createdKey);
    }
  });

  const entry = storeTtsCacheEntry({
    identity: {
      provider: 'gemini-tts-expressive',
      voice: 'Puck',
      text: `Uji cache batch unik ${Date.now()}`,
      stylePrompt: 'natural expressive',
    },
    projectId: 'proj-cache-unit-test',
    sceneId: 'batch-2',
    sourcePath: tmpFile,
    durationSec: 6.4,
    isBatch: true,
    sceneCount: 2,
    batchSegments: [
      { sceneId: 'sc-a', title: 'Pembuka', text: 'Satu dua', startSec: 0, endSec: 3.1 },
      { sceneId: 'sc-b', title: 'Penutup', text: 'Tiga empat', startSec: 3.1, endSec: 6.4 },
    ],
  });
  createdKey = entry.key;

  const found = findTtsCacheEntry({
    provider: 'gemini-tts-expressive',
    voice: 'Puck',
    text: entry.text,
    stylePrompt: 'natural expressive',
  });
  assert.ok(found);
  assert.equal(found.isBatch, true);
  assert.equal(found.sceneCount, 2);
  assert.equal(found.audioUrl, `/api/tts/cache/${entry.key}/audio`);

  const cachedPath = getTtsCacheAudioPathByKey(entry.key);
  assert.ok(cachedPath && fs.existsSync(cachedPath));

  const updated = updateTtsCacheBatchSegments(entry.key, [
    { sceneId: 'sc-a', title: 'Pembuka', text: 'Satu dua', startSec: 0, endSec: 2.8 },
    { sceneId: 'sc-b', title: 'Penutup', text: 'Tiga empat', startSec: 2.8, endSec: 6.4 },
  ]);
  assert.ok(updated);
  assert.equal(updated.batchSegments?.[0].endSec, 2.8);
});

test('FFmpeg detectAudioSilences dan sliceAudioSegments memotong 3 klip sinkron dari 1 master audio', async (t) => {
  const testProjectId = `test-batch-split-${Date.now()}`;
  const tmpWav = path.join(os.tmpdir(), `${testProjectId}-master.wav`);
  const projectMediaFolder = path.resolve(MEDIA_DIR, testProjectId);

  t.after(() => {
    fs.rmSync(tmpWav, { force: true });
    fs.rmSync(projectMediaFolder, { recursive: true, force: true });
  });

  // Buat 1 file master WAV: nada 440Hz (1.5d) -> hening (0.6d) -> nada 520Hz (1.7d) -> hening (0.6d) -> nada 620Hz (1.6d)
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=1.5',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=24000:cl=mono:d=0.6',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=520:duration=1.7',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=24000:cl=mono:d=0.6',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=620:duration=1.6',
      '-filter_complex',
      '[0:a][1:a][2:a][3:a][4:a]concat=n=5:v=0:a=1[out]',
      '-map',
      '[out]',
      '-ar',
      '24000',
      '-ac',
      '1',
      tmpWav,
    ],
    { stdio: 'pipe' }
  );

  const detected = await detectAudioSilences(tmpWav);
  assert.ok(detected.durationSec >= 5.8 && detected.durationSec <= 6.2);
  assert.ok(detected.silences.length >= 2);

  const scenes = [
    { sceneId: 's1', text: 'Adegan pertama berjalan lancar.' },
    { sceneId: 's2', text: 'Adegan kedua menjelaskan inti kasus.' },
    { sceneId: 's3', text: 'Adegan ketiga menutup cerita ini.' },
  ];
  const boundaries = autoComputeSceneBoundaries(scenes, detected.durationSec, detected.silences);
  assert.equal(boundaries.length, 3);
  // Batas antar adegan mendarat dekat titik hening ~1.8d dan ~4.1d
  assert.ok(Math.abs(boundaries[0].endSec - 1.8) < 0.45);
  assert.ok(Math.abs(boundaries[1].endSec - 4.1) < 0.45);

  const sliced = await sliceAudioSegments({
    projectId: testProjectId,
    sourcePath: tmpWav,
    segments: boundaries.map((b, idx) => ({
      sceneId: b.sceneId,
      text: scenes[idx].text,
      startSec: b.startSec,
      endSec: b.endSec,
    })),
    masterSilences: detected.silences,
    masterDurationSec: detected.durationSec,
  });

  assert.equal(sliced.segments.length, 3);
  for (const seg of sliced.segments) {
    assert.ok(seg.audioUrl.startsWith(`/api/media/${encodeURIComponent(testProjectId)}/`));
    assert.ok(seg.durationSec > 1.0);
    assert.ok(seg.wordTimings.length >= 4);
    const filename = decodeURIComponent(seg.audioUrl.split('/').pop() || '');
    assert.ok(fs.existsSync(path.join(projectMediaFolder, filename)));
  }
});

test('createSingleAudioCoordinator menjamin hanya 1 suara aktif dan langsung menghentikan suara sebelumnya', async () => {
  const { createSingleAudioCoordinator } = await import('../src/utils/singleAudioPreview.ts');
  const coord = createSingleAudioCoordinator();
  const events: string[] = [];
  const activeHistory: Array<string | null> = [];
  coord.subscribe((id) => activeHistory.push(id));

  coord.activate({
    id: 'suara-a',
    stop: () => events.push('stop:suara-a'),
  });
  assert.equal(coord.getActiveId(), 'suara-a');

  // Memutar suara B otomatis harus memanggil stop() pada suara A terlebih dahulu
  coord.activate({
    id: 'suara-b',
    stop: () => events.push('stop:suara-b'),
  });
  assert.equal(coord.getActiveId(), 'suara-b');
  assert.deepEqual(events, ['stop:suara-a']);

  // Stop target yang salah tidak menghentikan suara B
  coord.stop('suara-a');
  assert.equal(coord.getActiveId(), 'suara-b');

  // Stop target aktif menghentikan suara B dan mereset activeId ke null
  coord.stop('suara-b');
  assert.equal(coord.getActiveId(), null);
  assert.deepEqual(events, ['stop:suara-a', 'stop:suara-b']);
  assert.deepEqual(activeHistory, ['suara-a', 'suara-b', null]);
});

test('groupDownloadedNarrators mengelompokkan rekaman suara cache berdasarkan provider dan voice', async () => {
  const { groupDownloadedNarrators } = await import('../src/utils/singleAudioPreview.ts');
  const groups = groupDownloadedNarrators([
    {
      key: 'k1',
      provider: 'gemini-tts-expressive',
      voice: 'Puck',
      text: 'Narasi adegan 1',
      durationSec: 4.2,
      bytes: 42000,
      projectId: 'p1',
      sceneId: 's1',
      isBatch: false,
      audioUrl: '/api/tts/cache/k1/audio',
      createdAt: '2026-12-11T08:00:00Z',
      lastUsedAt: '2026-12-11T08:00:00Z',
    },
    {
      key: 'k2',
      provider: 'gemini-tts-expressive',
      voice: 'Puck',
      text: 'Batch 5 adegan',
      durationSec: 21.0,
      bytes: 210000,
      projectId: 'p1',
      sceneId: 'batch-5',
      isBatch: true,
      sceneCount: 5,
      audioUrl: '/api/tts/cache/k2/audio',
      createdAt: '2026-12-11T08:05:00Z',
      lastUsedAt: '2026-12-11T08:05:00Z',
    },
    {
      key: 'k3',
      provider: 'gemini-tts-expressive',
      voice: 'Charon',
      text: 'Narasi pria',
      durationSec: 3.5,
      bytes: 35000,
      projectId: 'p1',
      sceneId: 's2',
      isBatch: false,
      audioUrl: '/api/tts/cache/k3/audio',
      createdAt: '2026-12-11T08:10:00Z',
      lastUsedAt: '2026-12-11T08:10:00Z',
    },
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].voice, 'Puck');
  assert.equal(groups[0].entries.length, 2);
  assert.equal(groups[0].latestBatch?.key, 'k2');
  assert.equal(groups[0].latestSingle?.key, 'k1');
  assert.equal(groups[1].voice, 'Charon');
  assert.equal(groups[1].entries.length, 1);
});

test('filterSavedNarrations hanya menyisakan narasi lengkap (isBatch) dan mengecualikan potongan adegan/contoh', async () => {
  const { filterSavedNarrations } = await import('../src/utils/singleAudioPreview.ts');
  const filtered = filterSavedNarrations([
    {
      key: 'k-scene',
      provider: 'gemini-tts-expressive',
      voice: 'Puck',
      text: 'Potongan adegan 1',
      durationSec: 4.1,
      bytes: 40000,
      projectId: 'p1',
      sceneId: 's1',
      isBatch: false,
      audioUrl: '/api/tts/cache/k-scene/audio',
      createdAt: '2026-12-11T08:00:00Z',
      lastUsedAt: '2026-12-11T08:00:00Z',
    },
    {
      key: 'k-sample',
      provider: 'gemini-tts-expressive',
      voice: 'Puck',
      text: 'Halo, ini adalah contoh suara narasi untuk proyek Anda.',
      durationSec: 3.1,
      bytes: 30000,
      projectId: 'p1',
      sceneId: 'sample',
      audioUrl: '/api/tts/cache/k-sample/audio',
      createdAt: '2026-12-11T08:02:00Z',
      lastUsedAt: '2026-12-11T08:02:00Z',
    },
    {
      key: 'k-narasi-1',
      provider: 'gemini-tts-expressive',
      voice: 'Puck',
      text: 'Pada tahun 1945, kisah ini dimulai dan terus berlanjut hingga akhir.',
      durationSec: 28.4,
      bytes: 280000,
      projectId: 'p1',
      sceneId: 'batch-5-adegan',
      isBatch: true,
      sceneCount: 5,
      audioUrl: '/api/tts/cache/k-narasi-1/audio',
      createdAt: '2026-12-11T08:05:00Z',
      lastUsedAt: '2026-12-11T08:05:00Z',
    },
  ]);

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].key, 'k-narasi-1');
});


