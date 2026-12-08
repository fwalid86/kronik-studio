import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createCanvas, loadImage, type Image } from '@napi-rs/canvas';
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
import { RENDERS_DIR, resolveLocalAssetPath } from './storage.ts';

export type VideoFormat = 'mp4' | 'webm';
export type VideoQuality = 'standard' | 'hd' | 'preview';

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

// Cache for extracted video frames: key = `${localPath}::${seconds}`
const videoFrameCache = new Map<string, Image>();

async function extractVideoFrame(localPath: string, timeSec: number): Promise<Image | null> {
  const q = Math.max(0, timeSec);
  const key = `${localPath}::${q.toFixed(2)}`;
  if (videoFrameCache.has(key)) return videoFrameCache.get(key) ?? null;
  // batasi ukuran cache agar tidak memakan memori berlebihan
  if (videoFrameCache.size > 64) {
    const firstKey = videoFrameCache.keys().next().value;
    if (firstKey) videoFrameCache.delete(firstKey);
  }
  const tmp = path.join(os.tmpdir(), `vframe-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  try {
    execFileSync(
      'ffmpeg',
      ['-y', '-ss', q.toFixed(3), '-i', localPath, '-frames:v', '1', '-q:v', '2', tmp],
      { stdio: 'ignore' }
    );
    if (fs.existsSync(tmp)) {
      const img = await loadImage(tmp);
      videoFrameCache.set(key, img);
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      return img;
    }
  } catch {
    // ignore
  }
  try {
    fs.unlinkSync(tmp);
  } catch {
    /* ignore */
  }
  return null;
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
    startedAt: new Date().toISOString(),
  };
  renderJobs.set(jobId, job);

  void executeRenderJob(job, project, format, quality, filename, outputAspectRatio, options);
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
  try {
    if (!project.scenes || project.scenes.length === 0) {
      throw new Error('Proyek tidak memiliki adegan untuk dirender.');
    }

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
    const fps = isPreview ? 12 : 24;
    const includeAudio = options.includeAudio !== false;
    job.outputAspectRatio = outputAspectRatio;

    job.status = 'rendering';
    job.stage = 'prepare';
    job.progress = 3;
    job.message = 'Menyiapkan frame: memuat gambar layer dan audio...';
    log(`Render ${job.id} · ${width}x${height} · ${format} · ${quality}`);

    // Preload all unique images across all scene layers (videos are extracted per-frame)
    const loadedImages = new Map<string, Image>();
    for (const scene of project.scenes) {
      for (const layer of scene.layers) {
        if (!layer.visible || !layer.imageSrc || loadedImages.has(layer.imageSrc)) {
          continue;
        }
        if (isVideoSrc(layer.imageSrc)) continue;
        const source = resolveLocalAssetPath(layer.imageSrc) ?? dataUriToBuffer(layer.imageSrc);
        if (source) {
          try {
            const img = await loadImage(source);
            loadedImages.set(layer.imageSrc, img);
          } catch {
            // Skip unreadable asset gracefully
          }
        } else if (/^https?:\/\//i.test(layer.imageSrc)) {
          try {
            const imgRes = await fetch(layer.imageSrc, {
              headers: { 'User-Agent': 'KronikStudio/1.0 (comic-studio)' },
              signal: AbortSignal.timeout(15000),
            });
            if (imgRes.ok) {
              const buf = Buffer.from(await imgRes.arrayBuffer());
              const img = await loadImage(buf);
              loadedImages.set(layer.imageSrc, img);
            }
          } catch {
            // Skip unreachable remote asset gracefully
          }
        }
      }
    }

    // Calculate continuous scene timeline
    const autoFit = project.audioSettings?.autoFitSceneDuration ?? true;
    const scenesToRender =
      typeof options.sceneIndex === 'number' &&
      options.sceneIndex >= 0 &&
      options.sceneIndex < project.scenes.length
        ? [project.scenes[options.sceneIndex]]
        : project.scenes;
    const timeline: Array<{
      scene: ComicScene;
      startSec: number;
      durationSec: number;
      particles: AtmosphereParticle[];
    }> = [];

    let cursorSec = 0;
    for (const scene of scenesToRender) {
      const dur = getEffectiveSceneDuration(scene, autoFit);
      timeline.push({
        scene,
        startSec: cursorSec,
        durationSec: dur,
        particles: createAtmosphereParticles(scene.atmosphere),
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
          `[${inputIdx}:a]atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${aud.volume.toFixed(3)},afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)}[${outLabel}]`
        );
        bgmLabel = outLabel;
      } else {
        filterParts.push(
          `[${inputIdx}:a]adelay=${aud.delayMs}|${aud.delayMs},volume=${aud.volume.toFixed(3)},apad=whole_dur=${totalDurationSec.toFixed(3)}[${outLabel}]`
        );
        voLabels.push(outLabel);
      }
      mixLabels.push(`[${outLabel}]`);
    });

    const duckingRequested = Boolean(project.audioSettings?.bgmDucking);
    const duckingRatio = Math.max(2, Math.min(20, project.audioSettings?.duckingRatio ?? 8));
    const duckingActive =
      duckingRequested && Boolean(bgmLabel) && voLabels.length > 0;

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
        `[vo_main][bgm_duck]amix=inputs=2:duration=longest:normalize=0,atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`
      );
    } else if (mixLabels.length === 1) {
      filterParts.push(
        `${mixLabels[0]}atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`
      );
    } else if (mixLabels.length > 1) {
      filterParts.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`
      );
    }

    if (filterParts.length > 0) {
      ffArgs.push('-filter_complex', filterParts.join(';'));
      ffArgs.push('-map', '0:v:0', '-map', '[aout]');
    } else {
      ffArgs.push('-map', '0:v:0');
    }

    if (format === 'mp4') {
      ffArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        quality === 'hd' ? '19' : '22',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart'
      );
      if (mixLabels.length > 0) {
        ffArgs.push('-c:a', 'aac', '-b:a', '192k');
      }
    } else {
      ffArgs.push(
        '-c:v',
        'libvpx-vp9',
        '-deadline',
        'realtime',
        '-cpu-used',
        '6',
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

    const ffDonePromise = new Promise<void>((resolve, reject) => {
      ffProc.on('error', (err) => reject(err));
      ffProc.on('close', (code) => {
        if (code === 0) resolve();
        else {
          log(`FFmpeg stderr:\n${ffStderr.slice(-2000)}`);
          reject(new Error(`FFmpeg gagal (kode ${code}): ${ffStderr.slice(-400)}`));
        }
      });
    });

    // Reset cache tiap job agar memori tidak bocor dan tidak pakai frame lama
    videoFrameCache.clear();
    startStage('frames', 'Menyiapkan frame: menggambar layer, keyframe, dan transisi...');
    const framesStartedAt = Date.now();
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const totalFrames = Math.max(1, Math.ceil(totalDurationSec * fps));
    const shortEdge = Math.min(width, height);

    const drawSceneFrame = async (
      item: (typeof timeline)[number],
      localT: number,
      globalAlpha = 1,
      drawOverlays = true
    ) => {
      const { scene, particles } = item;
      ctx.save();
      ctx.globalAlpha = globalAlpha;

      // Color grading (matches the stage preview CSS filter)
      const cg = scene.colorGrading ?? {
        brightness: 1,
        contrast: 1,
        saturation: 1,
        temperature: 0,
        tint: 0,
      };
      ctx.filter = `brightness(${cg.brightness}) contrast(${cg.contrast}) saturate(${cg.saturation}) hue-rotate(${(
        -cg.temperature * 12 + cg.tint * 8
      ).toFixed(1)}deg)`;

      // Camera rig (matches the stage preview transform). Zoom dinaikkan bila
      // perlu agar geseran kamera tidak membuka celah di tepi frame.
      const cam = resolveFrameCamera(evaluateCameraAtTime(scene, localT), width, height);
      ctx.translate(width / 2, height / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.rotate((cam.tilt * Math.PI) / 180);
      ctx.translate(-width / 2 + (cam.panX / 100) * width, -height / 2 + (cam.panY / 100) * height);

      const renderSingleLayer = async (layer: ComicScene['layers'][number]) => {
        if (!layer.visible) return;
        const visibleFrom = typeof layer.visibleFromSec === 'number' ? layer.visibleFromSec : 0;
        const visibleTo = typeof layer.visibleToSec === 'number' ? layer.visibleToSec : null;
        if (localT < visibleFrom || (visibleTo !== null && localT > visibleTo)) return;
        let img: Image | undefined;
        if (isVideoSrc(layer.imageSrc)) {
          const localPath = resolveLocalAssetPath(layer.imageSrc);
          if (localPath) {
            const frame = await extractVideoFrame(localPath, localT);
            if (frame) img = frame;
          }
        } else {
          img = loadedImages.get(layer.imageSrc);
        }
        if (!img) return;

        const tr = evaluateLayerAtTime(layer, scene, localT, item.durationSec);
        const objTr = evaluateObjectTransitionAtTime({
          timeSec: localT,
          visibleFromSec: layer.visibleFromSec,
          visibleToSec: layer.visibleToSec,
          sceneDurationSec: item.durationSec,
          transitionIn: layer.transitionIn,
          transitionOut: layer.transitionOut,
        });
        const imgRatio = img.width / img.height;
        layerAspectById.set(layer.id, imgRatio);
        const canvasRatio = width / height;

        let drawW = width;
        let drawH = height;
        if (layer.fitMode === 'cover') {
          if (imgRatio > canvasRatio) {
            drawH = height;
            drawW = height * imgRatio;
          } else {
            drawW = width;
            drawH = width / imgRatio;
          }
        } else {
          // contain fit scaled cleanly
          if (imgRatio > canvasRatio) {
            drawW = width * 0.78;
            drawH = drawW / imgRatio;
          } else {
            drawH = height * 0.78;
            drawW = drawH * imgRatio;
          }
        }

        // Perluasan cover tetap (sama dengan stage preview) supaya menggeser
        // objek tidak mengubah ukurannya di hasil render.
        if (layer.fitMode === 'cover') {
          const overscan = 1.3;
          drawW *= overscan;
          drawH *= overscan;
          // Sedikit bleed tambahan agar tidak ada celah subpiksel 1 px di tepi
          // (terutama setelah transform kamera & rounding skia).
          drawW += 2;
          drawH += 2;
        }

        const finalScaleX = Math.max(0, tr.scale * objTr.scale * (tr.scaleX ?? 1));
        const finalScaleY = Math.max(0, tr.scale * objTr.scale * (tr.scaleY ?? 1));
        if (finalScaleX <= 0.0005 || finalScaleY <= 0.0005) return;

        ctx.save();
        ctx.globalAlpha = globalAlpha * tr.opacity * objTr.opacity;
        ctx.globalCompositeOperation =
          layer.blendMode === 'normal' ? 'source-over' : layer.blendMode;
        ctx.translate(
          ((tr.xPct + objTr.offsetXPct) / 100) * width,
          ((tr.yPct + objTr.offsetYPct) / 100) * height
        );
        ctx.rotate((tr.rotationDeg * Math.PI) / 180);
        ctx.scale(finalScaleX, finalScaleY);
        if (objTr.clipInset) {
          const [topPct, rightPct, bottomPct, leftPct] = objTr.clipInset;
          const cw = Math.max(0, drawW * (1 - (leftPct + rightPct) / 100));
          const ch = Math.max(0, drawH * (1 - (topPct + bottomPct) / 100));
          const cx = -drawW / 2 + (leftPct / 100) * drawW;
          const cy = -drawH / 2 + (topPct / 100) * drawH;
          ctx.beginPath();
          ctx.rect(cx, cy, cw, ch);
          ctx.clip();
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const isFloatingObject =
          layer.layerRole === 'object' ||
          (layer.layerRole === undefined && layer.fitMode === 'contain');
        if (isFloatingObject) {
          ctx.shadowColor = 'rgba(2, 6, 23, 0.6)';
          ctx.shadowBlur = Math.max(8, Math.round(height * 0.022));
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = Math.max(3, Math.round(height * 0.009));
        }
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

        ctx.restore();
      };

      const layerAspectById = new Map<string, number>();
      // Render background layers inside camera transform
      for (const layer of scene.layers) {
        if (isCameraIsolatedFloatingObject(layer, scene)) continue;
        await renderSingleLayer(layer);
      }

      // Atmospheric field (glow + particles) — same routine as the stage preview
      drawAtmosphere(ctx, {
        atmosphere: scene.atmosphere,
        timeSec: localT,
        width,
        height,
        particles,
        opacity: globalAlpha,
      });

      // Radial vignette
      if (scene.vignetteIntensity > 0.02) {
        const vig = ctx.createRadialGradient(
          width / 2,
          height / 2,
          shortEdge * 0.25,
          width / 2,
          height / 2,
          Math.max(width, height) * 0.75
        );
        vig.addColorStop(0, 'rgba(12, 10, 9, 0)');
        vig.addColorStop(
          1,
          `rgba(12, 10, 9, ${(scene.vignetteIntensity * 0.72).toFixed(2)})`
        );
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, width, height);
      }

      // Kembalikan transformasi kamera & filter warna sebelum menggambar objek melayang, shape, dan judul/subtitle,
      // agar semuanya (sama seperti editor) selaras di koordinat kanvas panggung.
      ctx.restore();

      // Render camera-isolated floating object layers in stage coordinates
      for (const layer of scene.layers) {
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

          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, objAlpha));
          ctx.translate(cx, cy);
          ctx.rotate(rot);
          ctx.scale(sc, sc);
          const activeClip = linked ? linked.clipInset : objTr!.clipInset;
          if (activeClip) {
            const [topPct, rightPct, bottomPct, leftPct] = activeClip;
            const cw = Math.max(0, w * (1 - (leftPct + rightPct) / 100));
            const ch = Math.max(0, h * (1 - (topPct + bottomPct) / 100));
            const rx = -w / 2 + (leftPct / 100) * w;
            const ry = -h / 2 + (topPct / 100) * h;
            ctx.beginPath();
            ctx.rect(rx, ry, cw, ch);
            ctx.clip();
          }

          const fillAlpha = Math.max(0, Math.min(1, s.fillOpacity ?? 1));
          const strokeAlpha = Math.max(0, Math.min(1, s.strokeOpacity ?? 1));
          const sw = Math.max(0, s.strokeWidth || 0) * (shortEdge / 720);
          const lw = s.shape === 'line' ? Math.max(2 * (shortEdge / 720), sw) : sw;

          if (s.shape === 'rectangle') {
            const rad = Math.max(0, (s.borderRadius || 0) * (shortEdge / 720));
            if (fillAlpha > 0.001) {
              ctx.fillStyle = hexToRgba(s.fillColor || '#6366F1', fillAlpha);
              roundedRectPath(ctx as any, -w / 2, -h / 2, w, h, rad);
              ctx.fill();
            }
            if (sw > 0 && strokeAlpha > 0.001) {
              ctx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
              ctx.lineWidth = sw;
              roundedRectPath(ctx as any, -w / 2, -h / 2, w, h, rad);
              ctx.stroke();
            }
          } else if (s.shape === 'ellipse') {
            ctx.beginPath();
            ctx.ellipse(0, 0, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
            if (fillAlpha > 0.001) {
              ctx.fillStyle = hexToRgba(s.fillColor || '#6366F1', fillAlpha);
              ctx.fill();
            }
            if (sw > 0 && strokeAlpha > 0.001) {
              ctx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
              ctx.lineWidth = sw;
              ctx.stroke();
            }
          } else if (s.shape === 'triangle') {
            ctx.beginPath();
            ctx.moveTo(0, -h * 0.49);
            ctx.lineTo(w * 0.49, h * 0.49);
            ctx.lineTo(-w * 0.49, h * 0.49);
            ctx.closePath();
            if (fillAlpha > 0.001) {
              ctx.fillStyle = hexToRgba(s.fillColor || '#6366F1', fillAlpha);
              ctx.fill();
            }
            if (sw > 0 && strokeAlpha > 0.001) {
              ctx.lineJoin = 'round';
              ctx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
              ctx.lineWidth = sw;
              ctx.stroke();
            }
          } else {
            ctx.beginPath();
            ctx.moveTo(-w / 2, 0);
            ctx.lineTo(w / 2, 0);
            ctx.lineCap = 'round';
            ctx.strokeStyle = hexToRgba(s.strokeColor || '#0F172A', strokeAlpha);
            ctx.lineWidth = lw || 4;
            ctx.stroke();
          }
          ctx.restore();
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
            drawTitleCanvas(ctx, effectiveTitle, { width, height }, globalAlpha, {
              scale: (titleKf?.scale ?? 1) * objTr.scale,
              rotation: titleKf?.rotationDeg ?? 0,
              opacity: (titleKf?.opacity ?? 1) * objTr.opacity,
              offsetX: (objTr.offsetXPct / 100) * width,
              offsetY: (objTr.offsetYPct / 100) * height,
              clipInset: objTr.clipInset,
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
          drawTitleCanvas(ctx, effective, { width, height }, globalAlpha, {
            scale: (kf?.scale ?? 1) * objTr.scale,
            rotation: kf?.rotationDeg ?? 0,
            opacity: (kf?.opacity ?? 1) * objTr.opacity,
            offsetX: (objTr.offsetXPct / 100) * width,
            offsetY: (objTr.offsetYPct / 100) * height,
            clipInset: objTr.clipInset,
          });
        });

        // Subtitle — same layout as the editor preview
        drawSubtitleCanvas(
          ctx,
          scene.subtitle,
          { width, height },
          globalAlpha,
          localT,
          getSubtitleDisplayDurationSec(scene.durationSec, scene.audio?.durationSec),
          scene.narrationText,
          scene.audio?.wordTimings,
          resolveVoiceoverStartSec(scene)
        );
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

      ctx.fillStyle = '#141210';
      ctx.fillRect(0, 0, width, height);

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

      if (
        prevItem &&
        transition.mode !== 'none' &&
        transitionDuration > 0 &&
        localT < transitionDuration
      ) {
        const frame = computeTransitionFrame(
          transition.mode,
          Math.max(0, Math.min(1, localT / transitionDuration))
        );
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
      } else {
        await drawSceneFrame(currentItem, localT, 1, true);
      }

      const rgba = Buffer.from(ctx.getImageData(0, 0, width, height).data.buffer);
      const ok = ffProc.stdin.write(rgba);
      if (!ok) {
        await new Promise<void>((resolve) => ffProc.stdin.once('drain', resolve));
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

    startStage('encoding', `Encoding: menyelesaikan ${format.toUpperCase()}...`);
    job.status = 'encoding';
    job.progress = 94;
    ffProc.stdin.end();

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
