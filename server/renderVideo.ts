import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { createCanvas, loadImage, type Canvas, type Image } from '@napi-rs/canvas';
import type { ComicProject, ComicScene } from '../src/shared/comicTypes.ts';
import { isVideoSrc } from '../src/shared/layerMedia.ts';
import { resolveFrameCamera } from '../src/shared/cameraFrame.ts';
import {
  createAtmosphereParticles,
  drawAtmosphere,
  type AtmosphereParticle,
} from '../src/shared/atmosphere.ts';
import {
  drawSubtitleCanvas,
  getSubtitleDisplayDurationSec,
  hexToRgba,
  layoutSubtitle,
  resolveVoiceoverStartSec,
  roundedRectPath,
} from '../src/shared/subtitleLayout.ts';
import { drawTitleCanvas } from '../src/shared/titleLayout.ts';
import {
  evaluateCameraAtTime,
  evaluateKeyframesAtTime,
  evaluateLayerAtTime,
  getEffectiveSceneDuration,
} from '../src/shared/motionEngine.ts';
import {
  computeTransitionFrame,
  evaluateObjectTransitionAtTime,
  resolveSceneTransition,
  type TransitionFrameStyle,
} from '../src/shared/sceneTransitions.ts';
import {
  isCameraIsolatedFloatingObject,
  resolveLinkedShapeFrame,
} from '../src/shared/sceneLayoutSolver.ts';
import {
  applyCanvasShadow,
  clearCanvasShadow,
  computeShadowPadPx,
  getShadowScaleUnit,
  serializeObjectShadowKey,
} from '../src/shared/objectShadow.ts';
import {
  applyCanvasBorderDash,
  drawCanvasObjectBorder,
  getBorderScaleUnit,
  normalizeObjectBorderStyle,
  resolveObjectBorder,
  serializeObjectBorderKey,
} from '../src/shared/objectBorder.ts';
import {
  drawObjectFrameEffect,
  hasActiveFrameEffect,
} from '../src/shared/frameEffects.ts';
import {
  drawPresentationShapeOnCanvas,
  isAnimatedPresentationShape,
  isPresentationShapeKind,
} from '../src/shared/presentationShapes.ts';
import { RENDERS_DIR, resolveLocalAssetPath } from './storage.ts';

export type VideoFormat = 'mp4' | 'webm';
export type VideoQuality = 'standard' | 'hd' | 'preview';
export type RenderSpeedMode = 'fast' | 'balanced' | 'quality';

export type RenderStage =
  | 'queued'
  | 'prepare'
  | 'frames'
  | 'encoding'
  | 'done'
  | 'error'
  | 'cancelled';

export interface RenderJobStatus {
  id: string;
  projectId: string;
  format: VideoFormat;
  status: 'queued' | 'rendering' | 'encoding' | 'done' | 'error' | 'cancelled';
  stage: RenderStage;
  progress: number;
  message: string;
  outputUrl?: string;
  filename?: string;
  error?: string;
  /** Rasio output yang dipakai (bisa berbeda dari rasio project). */
  outputAspectRatio?: string;
  /** Mode kecepatan render yang dipakai. */
  speedMode?: RenderSpeedMode;
  /** Perkiraan sisa waktu render dalam detik. */
  etaSec?: number;
  /** Durasi tiap tahap dalam milidetik. */
  timings?: Record<string, number>;
  /** URL unduhan log render. */
  logUrl?: string;
  /** Lokasi file hasil di disk (aplikasi lokal). */
  outputPath?: string;
  startedAt?: string;
  finishedAt?: string;
}

export type RenderAspectRatio = '9:16' | '16:9' | '1:1';

export interface RenderOptions {
  /** Rasio output opsional; default mengikuti project. */
  aspectRatio?: RenderAspectRatio;
  /** Render hanya satu adegan (index 0-based) untuk pratinjau cepat. */
  sceneIndex?: number;
  /** Sertakan audio saat render. Default true. */
  includeAudio?: boolean;
  /** Mode kecepatan render: fast (18 fps + ultrafast), balanced (24 fps + superfast), quality (24 fps + fast). */
  speedMode?: RenderSpeedMode;
}

const renderJobs = new Map<string, RenderJobStatus>();
const renderProcesses = new Map<string, ChildProcess>();
const cancelledJobs = new Set<string>();

export function cancelRenderJob(jobId: string): RenderJobStatus | null {
  const job = renderJobs.get(jobId);
  if (!job) return null;
  if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
    return job;
  }
  cancelledJobs.add(jobId);
  job.status = 'cancelled';
  job.message = 'Render dibatalkan oleh pengguna.';
  const proc = renderProcesses.get(jobId);
  if (proc) {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  return job;
}

/** Data URI (placeholder objek) → buffer agar bisa dimuat @napi-rs/canvas. */
function dataUriToBuffer(src: string): Buffer | null {
  const match = /^data:([^,]*),/.exec(src);
  if (!match) return null;
  const body = src.slice(match[0].length);
  try {
    return /;base64/i.test(match[1]) ? Buffer.from(body, 'base64') : Buffer.from(decodeURIComponent(body), 'utf8');
  } catch {
    return null;
  }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let idx = 0;
  const n = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (true) {
        const current = idx++;
        if (current >= items.length) break;
        await worker(items[current], current);
      }
    })
  );
}

/**
 * Ekstrak seluruh frame video layer sekali di awal secara paralel agar loop frame tidak menjalankan
 * `execFileSync('ffmpeg')` berulang 24 kali per detik.
 */
async function extractVideoFramesBatch(
  localPath: string,
  fps: number,
  maxDurationSec: number,
  targetW: number,
  outDir: string
): Promise<string[]> {
  fs.mkdirSync(outDir, { recursive: true });
  const pattern = path.join(outDir, 'frame_%06d.jpg');
  const scaleExpr = `scale='min(${Math.max(320, targetW)},iw)':-2:flags=fast_bilinear`;
  const args = [
    '-y',
    '-i',
    localPath,
    '-t',
    Math.max(0.5, maxDurationSec).toFixed(2),
    '-vf',
    `fps=${fps},${scaleExpr}`,
    '-q:v',
    '3',
    pattern,
  ];
  await new Promise<void>((resolve) => {
    const proc = spawn('ffmpeg', args, { stdio: 'ignore' });
    proc.on('error', () => resolve());
    proc.on('close', () => resolve());
  });
  try {
    return fs
      .readdirSync(outDir)
      .filter((f) => f.endsWith('.jpg'))
      .sort()
      .map((f) => path.join(outDir, f));
  } catch {
    return [];
  }
}

interface BakedLayerSurface {
  surface: Canvas;
  baseW: number;
  baseH: number;
  pad: number;
  aspect: number;
  bakedFilter: boolean;
}

export function getRenderJob(jobId: string): RenderJobStatus | null {
  return renderJobs.get(jobId) ?? null;
}

export function startVideoRenderJob(
  project: ComicProject,
  format: VideoFormat,
  quality: VideoQuality,
  options: RenderOptions = {}
): RenderJobStatus {
  const jobId = `render-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const outputAspectRatio: RenderAspectRatio =
    options.aspectRatio === '16:9' ||
    options.aspectRatio === '9:16' ||
    options.aspectRatio === '1:1'
      ? options.aspectRatio
      : project.aspectRatio;
  const speedMode: RenderSpeedMode =
    options.speedMode === 'fast' || options.speedMode === 'quality'
      ? options.speedMode
      : 'balanced';
  const safeTitle =
    project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
    'komik';
  const previewSuffix = quality === 'preview' ? '-preview' : '';
  const filename = `${safeTitle}${previewSuffix}-${outputAspectRatio.replace(':', 'x')}.${format}`;

  const job: RenderJobStatus = {
    id: jobId,
    projectId: project.id,
    format,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    message: 'Mempersiapkan aset visual dan audio...',
    filename,
    outputAspectRatio,
    speedMode,
    startedAt: new Date().toISOString(),
  };
  renderJobs.set(jobId, job);

  void executeRenderJob(
    job,
    project,
    format,
    quality,
    filename,
    outputAspectRatio,
    { ...options, speedMode }
  );
  return job;
}

async function executeRenderJob(
  job: RenderJobStatus,
  project: ComicProject,
  format: VideoFormat,
  quality: VideoQuality,
  filename: string,
  outputAspectRatio: RenderAspectRatio,
  options: RenderOptions = {}
) {
  const timings: Record<string, number> = {};
  const stageStartedAt = { value: Date.now() };
  const logLines: string[] = [];
  const log = (line: string) => {
    logLines.push(`[${new Date().toISOString()}] ${line}`);
  };
  const startStage = (stage: RenderStage, label: string) => {
    timings[`${job.stage}Ms`] = Date.now() - stageStartedAt.value;
    stageStartedAt.value = Date.now();
    job.stage = stage;
    job.message = label;
    log(`Tahap ${stage}: ${label}`);
  };

  let videoTmpRoot: string | null = null;

  try {
    if (!project.scenes || project.scenes.length === 0) {
      throw new Error('Proyek tidak memiliki adegan untuk dirender.');
    }

    const speedMode: RenderSpeedMode = options.speedMode ?? 'balanced';
    const isPortrait = outputAspectRatio === '9:16';
    const isSquare = outputAspectRatio === '1:1';
    const isPreview = quality === 'preview';
    const width =
      isPreview
        ? isPortrait
          ? 360
          : isSquare
            ? 360
            : 640
        : quality === 'hd'
          ? isPortrait
            ? 1080
            : isSquare
              ? 1080
              : 1920
          : isPortrait
            ? 720
            : isSquare
              ? 720
              : 1280;
    const height =
      isPreview
        ? isPortrait
          ? 640
          : isSquare
            ? 360
            : 360
        : quality === 'hd'
          ? isPortrait
            ? 1920
            : isSquare
              ? 1080
              : 1080
          : isPortrait
            ? 1280
            : isSquare
              ? 720
              : 720;
    const fps = isPreview ? 12 : speedMode === 'fast' ? 18 : 24;
    const includeAudio = options.includeAudio !== false;
    job.outputAspectRatio = outputAspectRatio;

    job.status = 'rendering';
    job.stage = 'prepare';
    job.progress = 3;
    job.message = 'Menyiapkan frame: memuat gambar layer dan audio secara paralel...';
    log(`Render ${job.id} · ${width}x${height} · ${fps}fps · ${format} · ${quality} · mode=${speedMode}`);

    const autoFit = project.audioSettings?.autoFitSceneDuration ?? true;
    const scenesToRender =
      typeof options.sceneIndex === 'number' &&
      options.sceneIndex >= 0 &&
      options.sceneIndex < project.scenes.length
        ? [project.scenes[options.sceneIndex]]
        : project.scenes;

    // 1. Kumpulkan semua aset gambar & video unik pada scene yang dirender
    const uniqueImageSrcs: string[] = [];
    const seenImageSrcs = new Set<string>();
    const videoLayerMaxDur = new Map<string, number>();

    for (const scene of scenesToRender) {
      const dur = getEffectiveSceneDuration(scene, autoFit);
      for (const layer of scene.layers || []) {
        if (!layer.visible || !layer.imageSrc) continue;
        if (isVideoSrc(layer.imageSrc)) {
          const localPath = resolveLocalAssetPath(layer.imageSrc);
          if (localPath) {
            videoLayerMaxDur.set(
              localPath,
              Math.max(videoLayerMaxDur.get(localPath) ?? 0, dur)
            );
          }
          continue;
        }
        if (!seenImageSrcs.has(layer.imageSrc)) {
          seenImageSrcs.add(layer.imageSrc);
          uniqueImageSrcs.push(layer.imageSrc);
        }
      }
    }

    // 2. Muat semua gambar secara paralel (hingga 6 bersamaan)
    const loadedImages = new Map<string, Image>();
    await runWithConcurrency(uniqueImageSrcs, 6, async (imageSrc) => {
      const source = resolveLocalAssetPath(imageSrc) ?? dataUriToBuffer(imageSrc);
      if (source) {
        try {
          const img = await loadImage(source);
          loadedImages.set(imageSrc, img);
        } catch {
          // Skip unreadable asset gracefully
        }
      } else if (/^https?:\/\//i.test(imageSrc)) {
        try {
          const imgRes = await fetch(imageSrc, {
            headers: { 'User-Agent': 'KronikStudio/1.0 (comic-studio)' },
            signal: AbortSignal.timeout(15000),
          });
          if (imgRes.ok) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            const img = await loadImage(buf);
            loadedImages.set(imageSrc, img);
          }
        } catch {
          // Skip unreachable remote asset gracefully
        }
      }
    });

    // 3. Jika ada video layer, ekstrak frame video sekali di awal secara batch (bukan per-frame sync)
    const videoFramePaths = new Map<string, string[]>();
    const videoFrameImageCache = new Map<string, Image>();
    if (videoLayerMaxDur.size > 0) {
      videoTmpRoot = path.join(os.tmpdir(), `kronik-vframes-${job.id}`);
      const videoEntries = Array.from(videoLayerMaxDur.entries());
      await runWithConcurrency(videoEntries, 2, async ([localPath, maxDur], idx = 0) => {
        const subDir = path.join(videoTmpRoot!, `vid-${idx}-${Math.random().toString(36).slice(2, 6)}`);
        const frames = await extractVideoFramesBatch(
          localPath,
          fps,
          maxDur,
          Math.round(width * 1.35),
          subDir
        );
        if (frames.length > 0) {
          videoFramePaths.set(localPath, frames);
        }
      });
    }

    // Calculate continuous scene timeline
    const timeline: Array<{
      scene: ComicScene;
      startSec: number;
      durationSec: number;
      particles: AtmosphereParticle[];
      hasVideoInCam: boolean;
    }> = [];

    let cursorSec = 0;
    for (const scene of scenesToRender) {
      const dur = getEffectiveSceneDuration(scene, autoFit);
      const hasVideoInCam = (scene.layers || []).some(
        (l) => l.visible && isVideoSrc(l.imageSrc) && !isCameraIsolatedFloatingObject(l, scene)
      );
      timeline.push({
        scene,
        startSec: cursorSec,
        durationSec: dur,
        particles: createAtmosphereParticles(scene.atmosphere),
        hasVideoInCam,
      });
      cursorSec += dur;
    }

    // Ensure total duration covers any tail audio so narration never cuts off
    let totalDurationSec = cursorSec;
    if (includeAudio) {
      if (project.audioSettings?.narrationMode === 'master-vo') {
        if (project.audioSettings.masterVoDurationSec > totalDurationSec) {
          totalDurationSec = project.audioSettings.masterVoDurationSec + 0.5;
        }
      } else {
        for (const item of timeline) {
          if (item.scene.audio?.src && item.scene.audio.durationSec > 0) {
            const audioEnd = item.startSec + item.scene.audio.durationSec + 0.35;
            if (audioEnd > totalDurationSec) totalDurationSec = audioEnd;
          }
        }
      }
    }

    // Build FFmpeg audio inputs & filtergraph
    const audioInputs: Array<{
      path: string;
      loop: boolean;
      delayMs: number;
      volume: number;
      isBgm: boolean;
    }> = [];

    if (includeAudio) {
      if (project.audioSettings?.narrationMode === 'master-vo') {
        const masterPath = resolveLocalAssetPath(project.audioSettings.masterVoSrc);
        if (masterPath) {
          audioInputs.push({
            path: masterPath,
            loop: false,
            delayMs: 0,
            volume: project.audioSettings.masterVoVolume ?? 1,
            isBgm: false,
          });
        }
      } else {
        for (const item of timeline) {
          const voPath = resolveLocalAssetPath(item.scene.audio?.src);
          if (voPath) {
            audioInputs.push({
              path: voPath,
              loop: false,
              delayMs: Math.round(item.startSec * 1000),
              volume: item.scene.audio?.volume ?? 1,
              isBgm: false,
            });
          }
        }
      }

      const bgmPath = resolveLocalAssetPath(project.audioSettings?.bgmSrc);
      if (bgmPath) {
        audioInputs.push({
          path: bgmPath,
          loop: project.audioSettings?.bgmLoop ?? true,
          delayMs: 0,
          volume: project.audioSettings?.bgmVolume ?? 0.22,
          isBgm: true,
        });
      }
    }

    if (!isPreview && includeAudio && audioInputs.length === 0) {
      throw new Error('Hasil render harus memiliki suara. Buat TTS atau unggah audio terlebih dahulu.');
    }

    fs.mkdirSync(RENDERS_DIR, { recursive: true });
    const outputFilePath = path.resolve(RENDERS_DIR, `${job.id}.${format}`);

    const ffArgs: string[] = [
      '-y',
      '-threads',
      '0',
      '-thread_queue_size',
      '64',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${width}x${height}`,
      '-r',
      String(fps),
      '-i',
      'pipe:0',
    ];

    for (const aud of audioInputs) {
      if (aud.loop) {
        ffArgs.push('-stream_loop', '-1');
      }
      ffArgs.push('-i', aud.path);
    }

    const filterParts: string[] = [];
    const mixLabels: string[] = [];
    const voLabels: string[] = [];
    let bgmLabel: string | null = null;

    audioInputs.forEach((aud, i) => {
      const inputIdx = i + 1;
      const outLabel = `aud_${i}`;
      if (aud.isBgm) {
        const fadeIn = Math.max(0, project.audioSettings?.bgmFadeInSec ?? 1.5);
        const fadeOut = Math.max(0, project.audioSettings?.bgmFadeOutSec ?? 2);
        const fadeOutStart = Math.max(0, totalDurationSec - fadeOut);
        filterParts.push(
          `[${inputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${aud.volume.toFixed(3)},afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)}[${outLabel}]`
        );
        bgmLabel = outLabel;
      } else {
        filterParts.push(
          `[${inputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${aud.delayMs}|${aud.delayMs},volume=${aud.volume.toFixed(3)},apad=whole_dur=${totalDurationSec.toFixed(3)}[${outLabel}]`
        );
        voLabels.push(outLabel);
      }
      mixLabels.push(`[${outLabel}]`);
    });

    const duckingRequested = Boolean(project.audioSettings?.bgmDucking);
    const duckingRatio = Math.max(2, Math.min(20, project.audioSettings?.duckingRatio ?? 8));
    const duckingActive =
      duckingRequested && Boolean(bgmLabel) && voLabels.length > 0;

    // Mode cepat memakai alimiter ringan agar audio tidak menunggu analisis loudnorm penuh di akhir encoding
    const audioNormFilter =
      speedMode === 'fast' || isPreview
        ? 'alimiter=limit=0.95,aformat=sample_rates=48000:channel_layouts=stereo'
        : 'loudnorm=I=-14:TP=-1.5:LRA=11,aformat=sample_rates=48000:channel_layouts=stereo';

    if (duckingActive && bgmLabel) {
      // Narasi di-mix dulu, lalu dipakai sebagai sidechain untuk menurunkan BGM.
      if (voLabels.length === 1) {
        filterParts.push(`[${voLabels[0]}]anull[vo_mix]`);
      } else {
        filterParts.push(
          `${voLabels.map((l) => `[${l}]`).join('')}amix=inputs=${voLabels.length}:duration=longest:normalize=0[vo_mix]`
        );
      }
      filterParts.push('[vo_mix]asplit=2[vo_main][vo_key]');
      filterParts.push(
        `[${bgmLabel}][vo_key]sidechaincompress=threshold=0.03:ratio=${duckingRatio.toFixed(1)}:attack=25:release=420[bgm_duck]`
      );
      filterParts.push(
        `[vo_main][bgm_duck]amix=inputs=2:duration=longest:normalize=0,atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,${audioNormFilter}[aout]`
      );
    } else if (mixLabels.length === 1) {
      filterParts.push(
        `${mixLabels[0]}atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,${audioNormFilter}[aout]`
      );
    } else if (mixLabels.length > 1) {
      filterParts.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,${audioNormFilter}[aout]`
      );
    }

    if (filterParts.length > 0) {
      ffArgs.push('-filter_complex', filterParts.join(';'));
      ffArgs.push('-map', '0:v:0', '-map', '[aout]');
    } else {
      ffArgs.push('-map', '0:v:0');
    }

    if (format === 'mp4') {
      const x264Preset = isPreview
        ? 'ultrafast'
        : speedMode === 'fast'
          ? 'ultrafast'
          : speedMode === 'quality'
            ? 'fast'
            : 'superfast';
      const x264Crf = isPreview
        ? '24'
        : quality === 'hd'
          ? speedMode === 'fast'
            ? '20'
            : '19'
          : speedMode === 'fast'
            ? '23'
            : '22';
      ffArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        x264Preset,
        '-crf',
        x264Crf,
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart'
      );
      if (mixLabels.length > 0) {
        ffArgs.push('-c:a', 'aac', '-b:a', speedMode === 'fast' ? '160k' : '192k');
      }
    } else {
      const vp9CpuUsed = isPreview ? '8' : speedMode === 'fast' ? '8' : speedMode === 'quality' ? '4' : '6';
      ffArgs.push(
        '-c:v',
        'libvpx-vp9',
        '-deadline',
        'realtime',
        '-cpu-used',
        vp9CpuUsed,
        '-crf',
        quality === 'hd' ? '26' : '31',
        '-b:v',
        '0',
        '-pix_fmt',
        'yuv420p'
      );
      if (mixLabels.length > 0) {
        ffArgs.push('-c:a', 'libopus', '-b:a', '160k');
      }
    }

    ffArgs.push('-t', totalDurationSec.toFixed(3), outputFilePath);

    const ffProc = spawn('ffmpeg', ffArgs, { shell: false });
    renderProcesses.set(job.id, ffProc);
    let ffStderr = '';
    ffProc.stderr.on('data', (chunk) => {
      ffStderr += String(chunk);
      if (ffStderr.length > 8000) ffStderr = ffStderr.slice(-4000);
    });
    log(`Filter audio: ${filterParts.join(';') || '(tanpa filter)'}`);
    log(`FFmpeg: ffmpeg ${ffArgs.join(' ')}`);

    let ffExited = false;
    let stdinBroken = false;
    ffProc.stdin.on('error', () => {
      stdinBroken = true;
    });

    const ffDonePromise = new Promise<void>((resolve, reject) => {
      ffProc.on('error', (err) => {
        ffExited = true;
        reject(err);
      });
      ffProc.on('close', (code) => {
        ffExited = true;
        if (code === 0) resolve();
        else {
          log(`FFmpeg stderr:\n${ffStderr.slice(-2000)}`);
          reject(new Error(`FFmpeg gagal (kode ${code}): ${ffStderr.slice(-400)}`));
        }
      });
    });

    // 4. Pre-bake permukaan layer offscreen (downscale 1x + color grading + drop shadow) & vignette cache
    const shortEdge = Math.min(width, height);
    const canvasRatio = width / height;
    const shadowUnit = getShadowScaleUnit(width, height);

    const bakedSurfaceCache = new Map<string, BakedLayerSurface>();
    const vignetteCache = new Map<string, Canvas>();

    const getColorGradingFilter = (scene: ComicScene): string | null => {
      const cg = scene.colorGrading;
      if (!cg) return null;
      const b = cg.brightness ?? 1;
      const c = cg.contrast ?? 1;
      const s = cg.saturation ?? 1;
      const t = cg.temperature ?? 0;
      const ti = cg.tint ?? 0;
      const hue = -t * 12 + ti * 8;
      if (
        Math.abs(b - 1) < 0.005 &&
        Math.abs(c - 1) < 0.005 &&
        Math.abs(s - 1) < 0.005 &&
        Math.abs(hue) < 0.05
      ) {
        return null;
      }
      return `brightness(${b}) contrast(${c}) saturate(${s}) hue-rotate(${hue.toFixed(1)}deg)`;
    };

    const getOrBakeLayerSurface = (
      scene: ComicScene,
      layer: ComicScene['layers'][number],
      img: Image
    ): BakedLayerSurface => {
      const imgRatio = img.width / img.height;
      let baseW = width;
      let baseH = height;
      const borderUnit = getBorderScaleUnit(width, height);
      const border = resolveObjectBorder(layer, borderUnit);
      if (layer.fitMode === 'cover') {
        if (border.hasFrameEffect || hasActiveFrameEffect(layer.frameEffect)) {
          baseW = width;
          baseH = height;
        } else {
          if (imgRatio > canvasRatio) {
            baseH = height;
            baseW = height * imgRatio;
          } else {
            baseW = width;
            baseH = width / imgRatio;
          }
          baseW = baseW * 1.3 + 2;
          baseH = baseH * 1.3 + 2;
        }
      } else {
        if (imgRatio > canvasRatio) {
          baseW = width * 0.78;
          baseH = baseW / imgRatio;
        } else {
          baseH = height * 0.78;
          baseW = baseH * imgRatio;
        }
      }

      const isFloatingObject =
        layer.layerRole === 'object' ||
        (layer.layerRole === undefined && layer.fitMode === 'contain');
      const isolated = isCameraIsolatedFloatingObject(layer, scene);
      const filterStr = isolated ? null : getColorGradingFilter(scene);

      // Skala offscreen hingga ~1.3x agar tetap tajam saat zoom, tapi tidak lebih besar dari gambar asli
      const desiredMult = img.width > baseW * 1.35 ? 1.25 : 1.0;
      const scaleMult = Math.min(desiredMult, Math.max(1, img.width / Math.max(1, baseW)));
      const pad = computeShadowPadPx(layer.shadow, shadowUnit, {
        isFloatingLayer: isFloatingObject,
      });
      const shadowKey = serializeObjectShadowKey(layer.shadow, {
        isFloatingLayer: isFloatingObject,
      });
      const borderKey = serializeObjectBorderKey(layer);
      const key = `${layer.imageSrc}|${layer.fitMode}|${Math.round(baseW)}x${Math.round(baseH)}|${scaleMult.toFixed(2)}|${filterStr || 'none'}|${pad}|${shadowKey}|${borderKey}`;

      const cached = bakedSurfaceCache.get(key);
      if (cached) return cached;

      const surfW = Math.max(2, Math.round((baseW + pad * 2) * scaleMult));
      const surfH = Math.max(2, Math.round((baseH + pad * 2) * scaleMult));
      const surf = createCanvas(surfW, surfH);
      const sctx = surf.getContext('2d');
      sctx.save();
      sctx.scale(scaleMult, scaleMult);

      if (border.hasFrameEffect) {
        const compSurf = createCanvas(Math.max(2, Math.round(baseW * scaleMult)), Math.max(2, Math.round(baseH * scaleMult)));
        const compCtx = compSurf.getContext('2d');
        compCtx.save();
        compCtx.scale(scaleMult, scaleMult);
        roundedRectPath(compCtx as any, 0, 0, baseW, baseH, border.radiusPx);
        (compCtx as any).clip();
        if (border.paddingBgOpacity > 0.01) {
          compCtx.fillStyle = border.paddingBgCss;
          compCtx.fillRect(0, 0, baseW, baseH);
        }
        if (filterStr) compCtx.filter = filterStr;
        const padX = Math.min(baseW * 0.42, border.paddingPx + border.widthPx);
        const padY = Math.min(baseH * 0.42, border.paddingPx + border.widthPx);
        const innerW = Math.max(2, baseW - padX * 2);
        const innerH = Math.max(2, baseH - padY * 2);
        compCtx.imageSmoothingEnabled = true;
        compCtx.imageSmoothingQuality = 'high';
        if (layer.fitMode === 'cover') {
          const targetRatio = innerW / Math.max(1, innerH);
          let sx = 0;
          let sy = 0;
          let sw = img.width;
          let sh = img.height;
          if (imgRatio > targetRatio) {
            sw = img.height * targetRatio;
            sx = (img.width - sw) / 2;
          } else if (imgRatio < targetRatio) {
            sh = img.width / targetRatio;
            sy = (img.height - sh) / 2;
          }
          compCtx.drawImage(img, sx, sy, sw, sh, padX, padY, innerW, innerH);
        } else {
          compCtx.drawImage(img, padX, padY, innerW, innerH);
        }
        compCtx.restore();
        if (border.widthPx > 0) {
          drawCanvasObjectBorder(compCtx, 0, 0, baseW, baseH, border.radiusPx, {
            colorCss: border.colorCss,
            widthPx: border.widthPx,
            style: border.style,
          });
        }
        applyCanvasShadow(sctx, layer.shadow, shadowUnit * scaleMult, {
          isFloatingLayer: isFloatingObject,
        });
        sctx.drawImage(compSurf, pad, pad, baseW, baseH);
      } else {
        if (filterStr) {
          sctx.filter = filterStr;
        }
        applyCanvasShadow(sctx, layer.shadow, shadowUnit * scaleMult, {
          isFloatingLayer: isFloatingObject,
        });
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(img, pad, pad, baseW, baseH);
      }
      sctx.restore();

      const entry: BakedLayerSurface = {
        surface: surf,
        baseW,
        baseH,
        pad,
        aspect: imgRatio,
        bakedFilter: Boolean(filterStr),
      };
      bakedSurfaceCache.set(key, entry);
      return entry;
    };

    const getVignetteCanvas = (intensity: number): Canvas => {
      const vigKey = intensity.toFixed(2);
      const cached = vignetteCache.get(vigKey);
      if (cached) return cached;
      const vc = createCanvas(width, height);
      const vctx = vc.getContext('2d');
      const vig = vctx.createRadialGradient(
        width / 2,
        height / 2,
        shortEdge * 0.25,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.75
      );
      vig.addColorStop(0, 'rgba(12, 10, 9, 0)');
      vig.addColorStop(1, `rgba(12, 10, 9, ${(intensity * 0.72).toFixed(2)})`);
      vctx.fillStyle = vig;
      vctx.fillRect(0, 0, width, height);
      vignetteCache.set(vigKey, vc);
      return vc;
    };

    for (const item of timeline) {
      for (const layer of item.scene.layers || []) {
        if (!layer.visible || isVideoSrc(layer.imageSrc)) continue;
        const img = loadedImages.get(layer.imageSrc);
        if (img) {
          getOrBakeLayerSurface(item.scene, layer, img);
        }
      }
      if (item.scene.vignetteIntensity > 0.02) {
        getVignetteCanvas(item.scene.vignetteIntensity);
      }
    }

    startStage('frames', 'Menyiapkan frame: menggambar layer, keyframe, dan transisi...');
    const framesStartedAt = Date.now();
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const totalFrames = Math.max(1, Math.ceil(totalDurationSec * fps));

    // Cache subtitle canvas per word/cue agar teks tidak diukur & digambar ulang tiap frame
    let cachedSubKey = '';
    let cachedSubCanvas: Canvas | null = null;

    const getVideoFrameImage = async (imageSrc: string, timeSec: number): Promise<Image | null> => {
      const localPath = resolveLocalAssetPath(imageSrc);
      if (!localPath) return null;
      const paths = videoFramePaths.get(localPath);
      if (!paths || paths.length === 0) return null;
      const idx = Math.max(0, Math.min(paths.length - 1, Math.floor(Math.max(0, timeSec) * fps)));
      const framePath = paths[idx];
      const existing = videoFrameImageCache.get(framePath);
      if (existing) return existing;
      if (videoFrameImageCache.size > 48) {
        const firstKey = videoFrameImageCache.keys().next().value;
        if (firstKey) videoFrameImageCache.delete(firstKey);
      }
      try {
        const img = await loadImage(framePath);
        videoFrameImageCache.set(framePath, img);
        return img;
      } catch {
        return null;
      }
    };

    const measureTextForSub = (text: string, fontCss: string): number => {
      ctx.font = fontCss;
      return ctx.measureText(text).width;
    };

    const getStaticFrameSignature = (
      item: (typeof timeline)[number],
      localT: number
    ): string | null => {
      const { scene } = item;
      if (scene.atmosphere !== 'none') return null;
      if (
        (scene.layers || []).some((l) => {
          if (!l.visible || !isVideoSrc(l.imageSrc)) return false;
          const vf = typeof l.visibleFromSec === 'number' ? l.visibleFromSec : 0;
          const vt = typeof l.visibleToSec === 'number' ? l.visibleToSec : null;
          return localT >= vf && (vt === null || localT <= vt);
        })
      ) {
        return null;
      }

      const cam = resolveFrameCamera(
        evaluateCameraAtTime(scene, localT, item.durationSec),
        width,
        height
      );
      const parts: string[] = [
        scene.id,
        `${cam.zoom.toFixed(4)},${cam.panX.toFixed(3)},${cam.panY.toFixed(3)},${cam.tilt.toFixed(3)}`,
      ];

      for (const layer of scene.layers || []) {
        if (!layer.visible) continue;
        const vf = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
        const vt = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
        if (localT < vf || (vt !== null && localT > vt)) continue;
        if (hasActiveFrameEffect(layer.frameEffect)) return null;
        const tr = evaluateLayerAtTime(layer, scene, localT, item.durationSec);
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: localT,
          visibleFromSec: layer.visibleFromSec,
          visibleToSec: layer.visibleToSec,
          sceneDurationSec: item.durationSec,
          transitionIn: layer.transitionIn,
          transitionOut: layer.transitionOut,
        });
        parts.push(
          `L:${layer.id}:${tr.xPct.toFixed(3)}:${tr.yPct.toFixed(3)}:${tr.scale.toFixed(4)}:${(tr.scaleX ?? 1).toFixed(4)}:${(tr.scaleY ?? 1).toFixed(4)}:${tr.rotationDeg.toFixed(3)}:${tr.opacity.toFixed(3)}:${objTr.opacity.toFixed(3)}:${objTr.scale.toFixed(4)}:${objTr.offsetXPct.toFixed(3)}:${objTr.offsetYPct.toFixed(3)}:${objTr.clipInset ? objTr.clipInset.join(',') : ''}`
        );
      }

      for (const s of scene.shapes || []) {
        const linked = resolveLinkedShapeFrame({
          shape: s,
          scene,
          timeSec: localT,
          sceneDurationSec: item.durationSec,
          aspectRatio: width < height ? '9:16' : '16:9',
        });
        if (linked && !linked.inRange) continue;
        const vf = typeof s.visibleFromSec === 'number' ? s.visibleFromSec : 0;
        const vt = typeof s.visibleToSec === 'number' ? s.visibleToSec : null;
        if (!linked && (localT < vf || (vt !== null && localT > vt))) continue;
        if (hasActiveFrameEffect(s.frameEffect) || isAnimatedPresentationShape(s)) return null;
        const shapeKfs = s.keyframes || [];
        const shapeKf = !linked && shapeKfs.length > 0 ? evaluateKeyframesAtTime(shapeKfs, localT) : null;
        const objTr = !linked
          ? evaluateObjectTransitionAtTime({
              timeSec: localT,
              visibleFromSec: s.visibleFromSec,
              visibleToSec: s.visibleToSec,
              sceneDurationSec: item.durationSec,
              transitionIn: s.transitionIn,
              transitionOut: s.transitionOut,
            })
          : null;
        const cx = linked ? linked.xPct : (shapeKf?.xPct ?? s.xPct) + objTr!.offsetXPct;
        const cy = linked ? linked.yPct : (shapeKf?.yPct ?? s.yPct) + objTr!.offsetYPct;
        const sc = linked ? linked.scale : (s.scale ?? 1) * (shapeKf?.scale ?? 1) * objTr!.scale;
        const rot = linked ? linked.rotationDeg : (s.rotationDeg || 0) + (shapeKf?.rotationDeg ?? 0);
        const alpha = linked ? linked.opacity : (shapeKf?.opacity ?? 1) * objTr!.opacity;
        parts.push(
          `S:${s.id}:${cx.toFixed(3)}:${cy.toFixed(3)}:${sc.toFixed(4)}:${rot.toFixed(3)}:${alpha.toFixed(3)}`
        );
      }

      let hasAnimatedTextFx = false;
      const checkTextItem = (tag: string, t: any) => {
        if (!t) return;
        const vf = typeof t.visibleFromSec === 'number' ? t.visibleFromSec : 0;
        const vt = typeof t.visibleToSec === 'number' ? t.visibleToSec : null;
        if (localT < vf || (vt !== null && localT > vt)) return;
        if (hasActiveFrameEffect(t.frameEffect)) {
          hasAnimatedTextFx = true;
          return;
        }
        const kf = t.keyframes && t.keyframes.length > 0 ? evaluateKeyframesAtTime(t.keyframes, localT) : null;
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: localT,
          visibleFromSec: t.visibleFromSec,
          visibleToSec: t.visibleToSec,
          sceneDurationSec: item.durationSec,
          transitionIn: t.transitionIn,
          transitionOut: t.transitionOut,
        });
        parts.push(
          `${tag}:${kf ? `${kf.xPct.toFixed(3)},${kf.yPct.toFixed(3)},${kf.scale.toFixed(4)},${kf.rotationDeg.toFixed(3)},${kf.opacity.toFixed(3)}` : '0'}:${objTr.opacity.toFixed(3)},${objTr.scale.toFixed(4)},${objTr.offsetXPct.toFixed(3)},${objTr.offsetYPct.toFixed(3)},${objTr.clipInset ? objTr.clipInset.join(',') : ''}`
        );
      };

      if (scene.titleCard?.enabled && !(scene.textOverlays || []).some((t: any) => t.id === '__title_card__')) {
        checkTextItem('TC', scene.titleCard);
      }
      (scene.textOverlays || []).forEach((t: any, idx: number) => checkTextItem(`TO${idx}`, t));
      if (hasAnimatedTextFx) return null;

      const subDur = getSubtitleDisplayDurationSec(scene.durationSec, scene.audio?.durationSec);
      const voStart = resolveVoiceoverStartSec(scene);
      const subLayout = layoutSubtitle(
        scene.subtitle,
        { width, height },
        measureTextForSub,
        localT,
        subDur,
        scene.narrationText,
        scene.audio?.wordTimings,
        voStart
      );
      if (subLayout) {
        const activeTokenStr = subLayout.lineTokens
          ? subLayout.lineTokens.map((row) => row.map((tk) => (tk.isActive ? '1' : '0')).join('')).join('/')
          : '';
        parts.push(`SUB:${subLayout.lines.join('\n')}|${activeTokenStr}`);
      } else {
        parts.push('SUB:none');
      }

      return parts.join('|');
    };

    const borderUnit = getBorderScaleUnit(width, height);
    let pageTurnCanvas: Canvas | null = null;

    const drawSceneFrame = async (
      item: (typeof timeline)[number],
      localT: number,
      globalAlpha = 1,
      drawOverlays = true,
      drawCtx = ctx
    ) => {
      const { scene, particles } = item;
      const filterStr = getColorGradingFilter(scene);
      drawCtx.save();
      drawCtx.globalAlpha = globalAlpha;

      // Hanya pasang filter canvas jika ada video layer di dalam kamera (gambar statis sudah pre-baked!)
      if (filterStr && item.hasVideoInCam) {
        drawCtx.filter = filterStr;
      }

      const cam = resolveFrameCamera(
        evaluateCameraAtTime(scene, localT, item.durationSec),
        width,
        height
      );
      drawCtx.translate(width / 2, height / 2);
      drawCtx.scale(cam.zoom, cam.zoom);
      drawCtx.rotate((cam.tilt * Math.PI) / 180);
      drawCtx.translate(-width / 2 + (cam.panX / 100) * width, -height / 2 + (cam.panY / 100) * height);

      const layerAspectById = new Map<string, number>();

      const renderSingleLayer = async (layer: ComicScene['layers'][number]) => {
        if (!layer.visible) return;
        const visibleFrom = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
        const visibleTo = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
        if (localT < visibleFrom || (visibleTo !== null && localT > visibleTo)) return;

        let baked: BakedLayerSurface | null = null;
        let videoImg: Image | null = null;

        if (isVideoSrc(layer.imageSrc)) {
          videoImg = await getVideoFrameImage(layer.imageSrc, localT);
          if (!videoImg) return;
        } else {
          const img = loadedImages.get(layer.imageSrc);
          if (!img) return;
          baked = getOrBakeLayerSurface(scene, layer, img);
        }

        const tr = evaluateLayerAtTime(layer, scene, localT, item.durationSec);
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: localT,
          visibleFromSec: layer.visibleFromSec,
          visibleToSec: layer.visibleToSec,
          sceneDurationSec: item.durationSec,
          transitionIn: layer.transitionIn,
          transitionOut: layer.transitionOut,
        });

        let drawW = width;
        let drawH = height;
        let pad = 0;

        if (baked) {
          drawW = baked.baseW;
          drawH = baked.baseH;
          pad = baked.pad;
          layerAspectById.set(layer.id, baked.aspect);
        } else if (videoImg) {
          const imgRatio = videoImg.width / videoImg.height;
          layerAspectById.set(layer.id, imgRatio);
          const drawBorderCheck = resolveObjectBorder(layer, borderUnit);
          if (layer.fitMode === 'cover') {
            if (drawBorderCheck.hasFrameEffect || hasActiveFrameEffect(layer.frameEffect)) {
              drawW = width;
              drawH = height;
            } else {
              if (imgRatio > canvasRatio) {
                drawH = height;
                drawW = height * imgRatio;
              } else {
                drawW = width;
                drawH = width / imgRatio;
              }
              drawW = drawW * 1.3 + 2;
              drawH = drawH * 1.3 + 2;
            }
          } else {
            if (imgRatio > canvasRatio) {
              drawW = width * 0.78;
              drawH = drawW / imgRatio;
            } else {
              drawH = height * 0.78;
              drawW = drawH * imgRatio;
            }
          }
        }

        const finalScaleX = Math.max(0, tr.scale * objTr.scale * (tr.scaleX ?? 1));
        const finalScaleY = Math.max(0, tr.scale * objTr.scale * (tr.scaleY ?? 1));
        if (finalScaleX <= 0.0005 || finalScaleY <= 0.0005) return;

        drawCtx.save();
        drawCtx.globalAlpha = globalAlpha * tr.opacity * objTr.opacity;
        drawCtx.globalCompositeOperation =
          layer.blendMode === 'normal' ? 'source-over' : layer.blendMode;
        drawCtx.translate(
          ((tr.xPct + objTr.offsetXPct) / 100) * width,
          ((tr.yPct + objTr.offsetYPct) / 100) * height
        );
        drawCtx.rotate((tr.rotationDeg * Math.PI) / 180);
        drawCtx.scale(finalScaleX, finalScaleY);
        if (objTr.clipInset) {
          const [topPct, rightPct, bottomPct, leftPct] = objTr.clipInset;
          const cw = Math.max(0, drawW * (1 - (leftPct + rightPct) / 100));
          const ch = Math.max(0, drawH * (1 - (topPct + bottomPct) / 100));
          const cx = -drawW / 2 + (leftPct / 100) * drawW;
          const cy = -drawH / 2 + (topPct / 100) * drawH;
          drawCtx.beginPath();
          drawCtx.rect(cx, cy, cw, ch);
          drawCtx.clip();
        }
        drawCtx.imageSmoothingEnabled = true;
        drawCtx.imageSmoothingQuality = 'low';

        if (baked) {
          drawCtx.drawImage(
            baked.surface,
            -drawW / 2 - pad,
            -drawH / 2 - pad,
            drawW + pad * 2,
            drawH + pad * 2
          );
        } else if (videoImg) {
          const isFloatingObject =
            layer.layerRole === 'object' ||
            (layer.layerRole === undefined && layer.fitMode === 'contain');
          const vBorder = resolveObjectBorder(layer, borderUnit);
          if (vBorder.hasFrameEffect) {
            drawCtx.save();
            roundedRectPath(drawCtx as any, -drawW / 2, -drawH / 2, drawW, drawH, vBorder.radiusPx);
            if (vBorder.paddingBgOpacity > 0.01) {
              applyCanvasShadow(drawCtx, layer.shadow, shadowUnit, { isFloatingLayer: isFloatingObject });
              drawCtx.fillStyle = vBorder.paddingBgCss;
              drawCtx.fill();
              clearCanvasShadow(drawCtx);
            }
            drawCtx.clip();
            const padX = Math.min(drawW * 0.42, vBorder.paddingPx + vBorder.widthPx);
            const padY = Math.min(drawH * 0.42, vBorder.paddingPx + vBorder.widthPx);
            drawCtx.drawImage(
              videoImg,
              -drawW / 2 + padX,
              -drawH / 2 + padY,
              Math.max(2, drawW - padX * 2),
              Math.max(2, drawH - padY * 2)
            );
            drawCtx.restore();
            if (vBorder.widthPx > 0) {
              drawCanvasObjectBorder(drawCtx, -drawW / 2, -drawH / 2, drawW, drawH, vBorder.radiusPx, {
                colorCss: vBorder.colorCss,
                widthPx: vBorder.widthPx,
                style: vBorder.style,
              });
            }
          } else {
            applyCanvasShadow(drawCtx, layer.shadow, shadowUnit, {
              isFloatingLayer: isFloatingObject,
            });
            drawCtx.drawImage(videoImg, -drawW / 2, -drawH / 2, drawW, drawH);
          }
        }

        if (hasActiveFrameEffect(layer.frameEffect)) {
          const fxBorder = resolveObjectBorder(layer, borderUnit);
          drawObjectFrameEffect(
            drawCtx,
            {
              x: -drawW / 2,
              y: -drawH / 2,
              width: drawW,
              height: drawH,
              radiusPx: fxBorder.hasFrameEffect ? fxBorder.radiusPx : 0,
              shape: 'rect',
            },
            localT,
            borderUnit,
            layer.frameEffect
          );
        }

        drawCtx.restore();
      };

      // Render background layers inside camera transform
      for (const layer of scene.layers || []) {
        if (isCameraIsolatedFloatingObject(layer, scene)) continue;
        await renderSingleLayer(layer);
      }

      // Reset filter before drawing particles/vignette
      if (filterStr && item.hasVideoInCam) {
        drawCtx.filter = 'none';
      }

      // Atmospheric field (glow + particles) — same routine as the stage preview
      drawAtmosphere(drawCtx, {
        atmosphere: scene.atmosphere,
        timeSec: localT,
        width,
        height,
        particles,
        intensity: scene.atmosphereIntensity ?? 1,
        opacity: globalAlpha,
      });

      // Radial vignette (pre-baked offscreen)
      if (scene.vignetteIntensity > 0.02) {
        drawCtx.drawImage(getVignetteCanvas(scene.vignetteIntensity), 0, 0);
      }

      // Kembalikan transformasi kamera & filter warna sebelum menggambar objek melayang, shape, dan judul/subtitle
      drawCtx.restore();

      // Render camera-isolated floating object layers in stage coordinates
      for (const layer of scene.layers || []) {
        if (!isCameraIsolatedFloatingObject(layer, scene)) continue;
        await renderSingleLayer(layer);
      }

      if (drawOverlays) {
        const renderAspect = width < height ? '9:16' : '16:9';
        // Bentuk dekoratif (di atas layer, di bawah teks)
        for (const s of scene.shapes || []) {
          const linked = resolveLinkedShapeFrame({
            shape: s,
            scene,
            timeSec: localT,
            sceneDurationSec: item.durationSec,
            aspectRatio: renderAspect,
            mediaAspect: s.linkedLayerId ? layerAspectById.get(s.linkedLayerId) : undefined,
          });
          if (linked && !linked.inRange) continue;
          const from = typeof s.visibleFromSec === 'number' ? s.visibleFromSec : 0;
          const to = typeof s.visibleToSec === 'number' ? s.visibleToSec : null;
          if (!linked && (localT < from || (to !== null && localT > to))) continue;
          const shapeKfs = s.keyframes || [];
          const shapeKf = !linked && shapeKfs.length > 0 ? evaluateKeyframesAtTime(shapeKfs, localT) : null;
          const objTr = !linked
            ? evaluateObjectTransitionAtTime({
                timeSec: localT,
                visibleFromSec: s.visibleFromSec,
                visibleToSec: s.visibleToSec,
                sceneDurationSec: item.durationSec,
                transitionIn: s.transitionIn,
                transitionOut: s.transitionOut,
              })
            : null;
          const cx = ((linked ? linked.xPct : (shapeKf?.xPct ?? s.xPct) + objTr!.offsetXPct) / 100) * width;
          const cy = ((linked ? linked.yPct : (shapeKf?.yPct ?? s.yPct) + objTr!.offsetYPct) / 100) * height;
          const w = ((linked ? linked.widthPct : s.widthPct) / 100) * width;
          const h = ((linked ? linked.heightPct : s.heightPct) / 100) * height;
          const sc = linked
            ? linked.scale
            : Math.max(0, (s.scale ?? 1) * (shapeKf?.scale ?? 1) * objTr!.scale);
          const rot = (linked ? linked.rotationDeg : (s.rotationDeg || 0) + (shapeKf?.rotationDeg ?? 0)) * (Math.PI / 180);
          const objAlpha = globalAlpha * (linked ? linked.opacity : (shapeKf?.opacity ?? 1) * objTr!.opacity);
          if (objAlpha <= 0.001 || sc <= 0.0005) continue;

          drawCtx.save();
          drawCtx.globalAlpha = Math.max(0, Math.min(1, objAlpha));
          drawCtx.translate(cx, cy);
          drawCtx.rotate(rot);
          drawCtx.scale(sc, sc);
          const activeClip = linked ? linked.clipInset : objTr!.clipInset;
          if (activeClip) {
            const [topPct, rightPct, bottomPct, leftPct] = activeClip;
            const cw = Math.max(0, w * (1 - (leftPct + rightPct) / 100));
            const ch = Math.max(0, h * (1 - (topPct + bottomPct) / 100));
            const rx = -w / 2 + (leftPct / 100) * w;
            const ry = -h / 2 + (topPct / 100) * h;
            drawCtx.beginPath();
            drawCtx.rect(rx, ry, cw, ch);
            drawCtx.clip();
          }

          const fillAlpha = Math.max(0, Math.min(1, s.fillOpacity ?? 1));
          const strokeAlpha = Math.max(0, Math.min(1, s.strokeOpacity ?? 1));
          const sw = Math.max(0, s.strokeWidth || 0) * (shortEdge / 720);
          const lw = s.shape === 'line' ? Math.max(2 * (shortEdge / 720), sw) : sw;
          const strokeStyle = normalizeObjectBorderStyle(s.strokeStyle, 'solid');
          const shapePadPx = Math.max(0, (s.padding ?? 0) * borderUnit);
          const innerPadX = Math.min(w * 0.35, shapePadPx);
          const innerPadY = Math.min(h * 0.35, shapePadPx);
          const fw = Math.max(2, w - innerPadX * 2);
          const fh = Math.max(2, h - innerPadY * 2);

          if (isPresentationShapeKind(s.shape)) {
            applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
            drawPresentationShapeOnCanvas(drawCtx, s, w, h, localT, item.durationSec);
            clearCanvasShadow(drawCtx);
          } else if (s.shape === 'rectangle') {
            const rad = Math.max(0, (s.borderRadius || 0) * (shortEdge / 720));
            if (fillAlpha > 0.001) {
              applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
              drawCtx.fillStyle = hexToRgba(s.fillColor || '#6366F1', fillAlpha);
              roundedRectPath(drawCtx as any, -fw / 2, -fh / 2, fw, fh, Math.max(0, rad - Math.min(innerPadX, innerPadY)));
              drawCtx.fill();
              clearCanvasShadow(drawCtx);
            }
            if (sw > 0 && strokeAlpha > 0.001) {
              if (fillAlpha <= 0.001) applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
              drawCanvasObjectBorder(drawCtx, -w / 2, -h / 2, w, h, rad, {
                colorCss: hexToRgba(s.strokeColor || '#0F172A', strokeAlpha),
                widthPx: sw,
                style: strokeStyle,
              });
            }
          } else if (s.shape === 'ellipse') {
            if (fillAlpha > 0.001) {
              applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
              drawCtx.beginPath();
              drawCtx.ellipse(0, 0, Math.max(1, fw / 2), Math.max(1, fh / 2), 0, 0, Math.PI * 2);
              drawCtx.fillStyle = hexToRgba(s.fillColor || '#6366F1', fillAlpha);
              drawCtx.fill();
              clearCanvasShadow(drawCtx);
            }
            if (sw > 0 && strokeAlpha > 0.001) {
              if (fillAlpha <= 0.001) applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
              drawCtx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
              if (strokeStyle === 'double' && sw >= 2.5) {
                const bw = Math.max(1, sw * 0.34);
                drawCtx.lineWidth = bw;
                drawCtx.setLineDash([]);
                drawCtx.beginPath();
                drawCtx.ellipse(0, 0, Math.max(1, w / 2 - bw / 2), Math.max(1, h / 2 - bw / 2), 0, 0, Math.PI * 2);
                drawCtx.stroke();
                drawCtx.beginPath();
                drawCtx.ellipse(0, 0, Math.max(1, w / 2 - sw + bw / 2), Math.max(1, h / 2 - sw + bw / 2), 0, 0, Math.PI * 2);
                drawCtx.stroke();
              } else {
                drawCtx.lineWidth = sw;
                applyCanvasBorderDash(drawCtx, strokeStyle, sw);
                drawCtx.beginPath();
                drawCtx.ellipse(0, 0, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
                drawCtx.stroke();
                drawCtx.setLineDash([]);
              }
            }
          } else if (s.shape === 'triangle') {
            if (fillAlpha > 0.001) {
              applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
              drawCtx.beginPath();
              drawCtx.moveTo(0, -fh * 0.49);
              drawCtx.lineTo(fw * 0.49, fh * 0.49);
              drawCtx.lineTo(-fw * 0.49, fh * 0.49);
              drawCtx.closePath();
              drawCtx.fillStyle = hexToRgba(s.fillColor || '#6366F1', fillAlpha);
              drawCtx.fill();
              clearCanvasShadow(drawCtx);
            }
            if (sw > 0 && strokeAlpha > 0.001) {
              if (fillAlpha <= 0.001) applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
              drawCtx.lineJoin = 'round';
              drawCtx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
              if (strokeStyle === 'double' && sw >= 2.5) {
                const bw = Math.max(1, sw * 0.34);
                drawCtx.lineWidth = bw;
                drawCtx.setLineDash([]);
                drawCtx.beginPath();
                drawCtx.moveTo(0, -h * 0.49);
                drawCtx.lineTo(w * 0.49, h * 0.49);
                drawCtx.lineTo(-w * 0.49, h * 0.49);
                drawCtx.closePath();
                drawCtx.stroke();
                const iw = Math.max(2, w - sw * 1.4);
                const ih = Math.max(2, h - sw * 1.4);
                drawCtx.beginPath();
                drawCtx.moveTo(0, -ih * 0.49);
                drawCtx.lineTo(iw * 0.49, ih * 0.49);
                drawCtx.lineTo(-iw * 0.49, ih * 0.49);
                drawCtx.closePath();
                drawCtx.stroke();
              } else {
                drawCtx.lineWidth = sw;
                applyCanvasBorderDash(drawCtx, strokeStyle, sw);
                drawCtx.beginPath();
                drawCtx.moveTo(0, -h * 0.49);
                drawCtx.lineTo(w * 0.49, h * 0.49);
                drawCtx.lineTo(-w * 0.49, h * 0.49);
                drawCtx.closePath();
                drawCtx.stroke();
                drawCtx.setLineDash([]);
              }
            }
          } else {
            applyCanvasShadow(drawCtx, s.shadow, shadowUnit);
            drawCtx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
            const effLw = lw || 4;
            if (strokeStyle === 'double' && effLw >= 2.5) {
              const bw = Math.max(1, effLw * 0.32);
              drawCtx.lineWidth = bw;
              drawCtx.setLineDash([]);
              const dy = effLw * 0.34;
              drawCtx.beginPath();
              drawCtx.moveTo(-w / 2, -dy);
              drawCtx.lineTo(w / 2, -dy);
              drawCtx.moveTo(-w / 2, dy);
              drawCtx.lineTo(w / 2, dy);
              drawCtx.stroke();
            } else {
              drawCtx.lineCap = strokeStyle === 'dotted' ? 'round' : 'butt';
              drawCtx.lineWidth = effLw;
              applyCanvasBorderDash(drawCtx, strokeStyle, effLw);
              drawCtx.beginPath();
              drawCtx.moveTo(-w / 2, 0);
              drawCtx.lineTo(w / 2, 0);
              drawCtx.stroke();
              drawCtx.setLineDash([]);
            }
          }

          if (hasActiveFrameEffect(s.frameEffect)) {
            const fxShape =
              s.shape === 'ellipse' ? 'ellipse' : s.shape === 'triangle' ? 'triangle' : 'rect';
            const fxRad =
              s.shape === 'stat-pill'
                ? h / 2
                : s.shape === 'ellipse' || s.shape === 'triangle'
                  ? 0
                  : isPresentationShapeKind(s.shape)
                    ? Math.max(
                        0,
                        Math.min(
                          Math.min(w, h) * 0.48,
                          (s.borderRadius ?? 16) * (Math.min(w, h) / 240)
                        )
                      )
                    : Math.max(0, (s.borderRadius || 0) * (shortEdge / 720));
            drawObjectFrameEffect(
              drawCtx,
              { x: -w / 2, y: -h / 2, width: w, height: h, radiusPx: fxRad, shape: fxShape },
              localT,
              borderUnit,
              s.frameEffect
            );
          }

          drawCtx.restore();
        }

        // Judul adegan (legacy) — hanya jika belum dimigrasi ke object text
        if (scene.titleCard?.enabled && !(scene.textOverlays || []).some((t: any) => t.id === '__title_card__')) {
          const from = typeof scene.titleCard.visibleFromSec === 'number' ? scene.titleCard.visibleFromSec : 0;
          const to = typeof scene.titleCard.visibleToSec === 'number' ? scene.titleCard.visibleToSec : null;
          if (localT >= from && (to === null || localT <= to)) {
            const titleKf = scene.titleCard?.keyframes && scene.titleCard.keyframes.length > 0 ? evaluateKeyframesAtTime(scene.titleCard.keyframes, localT) : null;
            const objTr = evaluateObjectTransitionAtTime({
              timeSec: localT,
              visibleFromSec: scene.titleCard.visibleFromSec,
              visibleToSec: scene.titleCard.visibleToSec,
              sceneDurationSec: item.durationSec,
              transitionIn: scene.titleCard.transitionIn,
              transitionOut: scene.titleCard.transitionOut,
            });
            const effectiveTitle = titleKf ? ({ ...scene.titleCard, xPct: titleKf.xPct, yPct: titleKf.yPct } as any) : scene.titleCard;
            drawTitleCanvas(drawCtx, effectiveTitle, { width, height }, globalAlpha, {
              scale: (titleKf?.scale ?? 1) * objTr.scale,
              rotation: titleKf?.rotationDeg ?? 0,
              opacity: (titleKf?.opacity ?? 1) * objTr.opacity,
              offsetX: (objTr.offsetXPct / 100) * width,
              offsetY: (objTr.offsetYPct / 100) * height,
              clipInset: objTr.clipInset,
              timeSec: localT,
            });
          }
        }
        (scene.textOverlays || []).forEach((t: any) => {
          const from = typeof t.visibleFromSec === 'number' ? t.visibleFromSec : 0;
          const to = typeof t.visibleToSec === 'number' ? t.visibleToSec : null;
          if (localT < from || (to !== null && localT > to)) return;
          const kf = t.keyframes && t.keyframes.length > 0 ? evaluateKeyframesAtTime(t.keyframes, localT) : null;
          const objTr = evaluateObjectTransitionAtTime({
            timeSec: localT,
            visibleFromSec: t.visibleFromSec,
            visibleToSec: t.visibleToSec,
            sceneDurationSec: item.durationSec,
            transitionIn: t.transitionIn,
            transitionOut: t.transitionOut,
          });
          const effective = kf ? { ...t, xPct: kf.xPct, yPct: kf.yPct } : t;
          drawTitleCanvas(drawCtx, effective, { width, height }, globalAlpha, {
            scale: (kf?.scale ?? 1) * objTr.scale,
            rotation: kf?.rotationDeg ?? 0,
            opacity: (kf?.opacity ?? 1) * objTr.opacity,
            offsetX: (objTr.offsetXPct / 100) * width,
            offsetY: (objTr.offsetYPct / 100) * height,
            clipInset: objTr.clipInset,
            timeSec: localT,
          });
        });

        // Subtitle dengan cache overlay offscreen saat kata aktif / cue tidak berubah
        const subDur = getSubtitleDisplayDurationSec(scene.durationSec, scene.audio?.durationSec);
        const voStart = resolveVoiceoverStartSec(scene);
        const subLayout = layoutSubtitle(
          scene.subtitle,
          { width, height },
          measureTextForSub,
          localT,
          subDur,
          scene.narrationText,
          scene.audio?.wordTimings,
          voStart
        );
        if (subLayout) {
          const activeTokenStr = subLayout.lineTokens
            ? subLayout.lineTokens.map((row) => row.map((tk) => (tk.isActive ? '1' : '0')).join('')).join('/')
            : '';
          const subKey = `${scene.id}|${subLayout.lines.join('\n')}|${activeTokenStr}|${subLayout.boxWidth.toFixed(1)}|${subLayout.boxX.toFixed(1)}|${subLayout.boxY.toFixed(1)}|${subLayout.borderStyle}|${subLayout.padX.toFixed(1)}`;
          if (subKey !== cachedSubKey || !cachedSubCanvas) {
            if (!cachedSubCanvas) {
              cachedSubCanvas = createCanvas(width, height);
            }
            const subCtx = cachedSubCanvas.getContext('2d');
            subCtx.clearRect(0, 0, width, height);
            drawSubtitleCanvas(
              subCtx,
              scene.subtitle,
              { width, height },
              1,
              localT,
              subDur,
              scene.narrationText,
              scene.audio?.wordTimings,
              voStart
            );
            cachedSubKey = subKey;
          }
          if (globalAlpha >= 0.999) {
            drawCtx.drawImage(cachedSubCanvas, 0, 0);
          } else {
            drawCtx.save();
            drawCtx.globalAlpha = Math.max(0, Math.min(1, globalAlpha));
            drawCtx.drawImage(cachedSubCanvas, 0, 0);
            drawCtx.restore();
          }
        }
      }
    };

    const drawTransitionFrame = async (
      item: (typeof timeline)[number],
      localT: number,
      frame: TransitionFrameStyle,
      drawOverlays = true,
      irisRadiusRatio?: number
    ) => {
      if (frame.opacity <= 0.001) return;
      ctx.save();
      ctx.beginPath();
      if (typeof irisRadiusRatio === 'number') {
        const maxR = Math.hypot(width / 2, height / 2) * 1.12;
        ctx.arc(width / 2, height / 2, Math.max(0, maxR * irisRadiusRatio), 0, Math.PI * 2);
      } else {
        ctx.rect(0, 0, width, height);
      }
      ctx.clip();
      ctx.translate(
        width / 2 + frame.translateX * width,
        height / 2 + frame.translateY * height
      );
      ctx.scale(frame.scale, frame.scale);
      ctx.translate(-width / 2, -height / 2);
      await drawSceneFrame(item, localT, frame.opacity, drawOverlays);
      ctx.restore();
    };

    let lastStaticSig: string | null = null;
    let lastStaticBuf: Buffer | null = null;
    let reusedFrames = 0;

    for (let f = 0; f < totalFrames; f++) {
      if (cancelledJobs.has(job.id)) {
        throw new Error('Render dibatalkan.');
      }
      const globalT = f / fps;

      // Find active scene
      let activeIdx = timeline.length - 1;
      for (let i = 0; i < timeline.length; i++) {
        if (globalT < timeline[i].startSec + timeline[i].durationSec) {
          activeIdx = i;
          break;
        }
      }

      const currentItem = timeline[activeIdx];
      const localT = Math.max(0, globalT - currentItem.startSec);

      // Scene transition chosen per scene (applies when this scene begins)
      const transition = resolveSceneTransition(currentItem.scene.transition);
      const prevItem = activeIdx > 0 ? timeline[activeIdx - 1] : null;
      const transitionDuration = prevItem
        ? Math.min(
            transition.durationSec,
            currentItem.durationSec,
            prevItem.durationSec
          )
        : 0;
      const inTransition = Boolean(
        prevItem &&
          transition.mode !== 'none' &&
          transitionDuration > 0 &&
          localT < transitionDuration
      );

      let rgba: Buffer | null = null;
      const staticSig = !inTransition ? getStaticFrameSignature(currentItem, localT) : null;

      if (staticSig && staticSig === lastStaticSig && lastStaticBuf) {
        rgba = lastStaticBuf;
        reusedFrames += 1;
      } else {
        ctx.fillStyle = '#141210';
        ctx.fillRect(0, 0, width, height);

        if (inTransition && prevItem) {
          const frame = computeTransitionFrame(
            transition.mode,
            Math.max(0, Math.min(1, localT / transitionDuration))
          );
          if (frame.pageTurn) {
            const pt = frame.pageTurn;
            await drawTransitionFrame(
              currentItem,
              localT,
              frame.incoming,
              true
            );
            const spineW = Math.max(6, width * 0.036);
            const spineGrad = ctx.createLinearGradient(0, 0, spineW, 0);
            spineGrad.addColorStop(0, `rgba(2, 6, 23, ${pt.spineShadowOpacity.toFixed(3)})`);
            spineGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
            ctx.fillStyle = spineGrad;
            ctx.fillRect(0, 0, spineW, height);

            const seamX = Math.max(0, Math.min(width, (pt.seamPct / 100) * width));
            const castW = Math.max(12, width * 0.24);
            if (pt.castShadowOpacity > 0.01) {
              const castGrad = ctx.createLinearGradient(seamX, 0, seamX + castW, 0);
              castGrad.addColorStop(0, `rgba(2, 6, 23, ${pt.castShadowOpacity.toFixed(3)})`);
              castGrad.addColorStop(0.5, `rgba(2, 6, 23, ${(pt.castShadowOpacity * 0.35).toFixed(3)})`);
              castGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
              ctx.fillStyle = castGrad;
              ctx.fillRect(seamX, 0, castW, height);
            }

            if (pt.outgoingScaleX > 0.008 && frame.outgoing.opacity > 0.01) {
              if (!pageTurnCanvas) pageTurnCanvas = createCanvas(width, height);
              const ptCtx = pageTurnCanvas.getContext('2d');
              ptCtx.clearRect(0, 0, width, height);
              ptCtx.fillStyle = '#141210';
              ptCtx.fillRect(0, 0, width, height);
              await drawSceneFrame(prevItem, prevItem.durationSec, 1, true, ptCtx);

              ctx.save();
              ctx.globalAlpha = frame.outgoing.opacity;
              ctx.translate(0, height / 2);
              ctx.scale(pt.outgoingScaleX, pt.liftScaleY);
              ctx.translate(0, -height / 2);
              ctx.drawImage(pageTurnCanvas, 0, 0);

              if (pt.pageHighlightOpacity > 0.005) {
                const curlW = (pt.curlWidthPct / 100) * width;
                const curlX = Math.max(0, width - curlW * 1.4);
                const sheen = ctx.createLinearGradient(curlX, 0, width, 0);
                sheen.addColorStop(0, 'rgba(255, 255, 255, 0)');
                sheen.addColorStop(0.65, `rgba(255, 255, 255, ${pt.pageHighlightOpacity.toFixed(3)})`);
                sheen.addColorStop(1, 'rgba(15, 23, 42, 0.28)');
                ctx.fillStyle = sheen;
                ctx.fillRect(curlX, 0, width - curlX, height);
              }
              ctx.restore();
            }
          } else {
            await drawTransitionFrame(prevItem, prevItem.durationSec, frame.outgoing, true);
            await drawTransitionFrame(
              currentItem,
              localT,
              frame.incoming,
              true,
              frame.irisRadiusRatio
            );

            if (frame.veilOpacity > 0.001) {
              ctx.save();
              ctx.globalAlpha = frame.veilOpacity;
              ctx.fillStyle = frame.veilColor;
              ctx.fillRect(0, 0, width, height);
              ctx.restore();
            }
          }
        } else {
          await drawSceneFrame(currentItem, localT, 1, true);
        }

        rgba = (canvas as unknown as { data(): Buffer }).data();
        if (staticSig) {
          lastStaticSig = staticSig;
          lastStaticBuf = rgba;
        } else {
          lastStaticSig = null;
          lastStaticBuf = null;
        }
      }

      if (ffExited || stdinBroken) {
        break;
      }
      const ok = ffProc.stdin.write(rgba);
      if (!ok && !ffExited && !stdinBroken) {
        await new Promise<void>((resolve) => {
          const done = () => {
            ffProc.stdin.off('drain', done);
            ffProc.stdin.off('error', done);
            ffProc.off('close', done);
            resolve();
          };
          ffProc.stdin.on('drain', done);
          ffProc.stdin.on('error', done);
          ffProc.on('close', done);
        });
      }

      const pct = Math.min(92, Math.round(5 + (f / totalFrames) * 87));
      if (pct !== job.progress) {
        job.progress = pct;
        job.message = `Merender frame ${f + 1}/${totalFrames} (${format.toUpperCase()})...`;
        const elapsedSec = (Date.now() - framesStartedAt) / 1000;
        const perFrame = elapsedSec / Math.max(1, f + 1);
        job.etaSec = Math.max(0, Math.round(perFrame * (totalFrames - f - 1)));
      }
    }

    log(`Frame statis digunakan ulang (cache): ${reusedFrames}/${totalFrames}`);
    startStage('encoding', `Encoding: menyelesaikan ${format.toUpperCase()}...`);
    job.status = 'encoding';
    job.progress = 94;
    if (!stdinBroken && !ffProc.stdin.destroyed) {
      ffProc.stdin.end();
    }

    await ffDonePromise;

    job.stage = 'done';
    job.status = 'done';
    job.progress = 100;
    job.message = 'Video selesai dirender!';
    job.outputUrl = `/api/renders/${encodeURIComponent(job.id)}.${format}?name=${encodeURIComponent(filename)}`;
    job.outputPath = outputFilePath;
    job.finishedAt = new Date().toISOString();
    log('Render selesai.');
  } catch (err) {
    if (cancelledJobs.has(job.id)) {
      job.stage = 'cancelled';
      job.status = 'cancelled';
      job.message = 'Render dibatalkan oleh pengguna.';
    } else {
      job.stage = 'error';
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Terjadi kesalahan saat merender video.';
      job.message = job.error;
      log(`Error: ${job.error}`);
    }
  } finally {
    if (videoTmpRoot) {
      try {
        fs.rmSync(videoTmpRoot, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
    timings[`${job.stage}Ms`] = Date.now() - stageStartedAt.value;
    job.timings = timings;
    job.etaSec = undefined;
    job.finishedAt = job.finishedAt ?? new Date().toISOString();
    job.logUrl = `/api/render/${encodeURIComponent(job.id)}/log`;
    try {
      fs.mkdirSync(RENDERS_DIR, { recursive: true });
      fs.writeFileSync(path.resolve(RENDERS_DIR, `${job.id}.log`), logLines.join('\n'), 'utf8');
    } catch {
      // log bersifat opsional
    }
    renderProcesses.delete(job.id);
  }
}

/** Lokasi log render untuk diunduh lewat API. */
export function getRenderLogPath(jobId: string): string | null {
  const safe = String(jobId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) return null;
  const target = path.resolve(RENDERS_DIR, `${safe}.log`);
  return fs.existsSync(target) ? target : null;
}

/** Folder tempat file hasil render disimpan. */
export function getRenderOutputPath(jobId: string): string | null {
  const job = renderJobs.get(jobId);
  return job?.outputPath && fs.existsSync(job.outputPath) ? job.outputPath : null;
}
