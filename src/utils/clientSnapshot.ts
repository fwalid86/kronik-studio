import type { AspectRatioMode, ComicScene } from '../shared/comicTypes';
import { evaluateKeyframesAtTime, evaluateLayerAtTime } from '../shared/motionEngine';
import { drawSubtitleCanvas, getSubtitleDisplayDurationSec } from '../shared/subtitleLayout';
import { drawTitleCanvas } from '../shared/titleLayout';
import { isVideoSrc } from '../shared/layerMedia';

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat gambar: ${src}`));
    img.src = src;
  });
}

function loadVideoFrame(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = src;
    v.onloadeddata = () => {
      try {
        v.currentTime = 0;
      } catch {
        resolve(v);
      }
    };
    v.onseeked = () => resolve(v);
    v.onerror = () => reject(new Error(`Gagal memuat video: ${src}`));
  });
}

export async function renderSceneFramePng(
  scene: ComicScene,
  aspectRatio: AspectRatioMode,
  withSubtitle: boolean
): Promise<void> {
  const isPortrait = aspectRatio === '9:16';
  const width = isPortrait ? 1080 : 1920;
  const height = isPortrait ? 1920 : 1080;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas 2D tidak tersedia.');

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, height);

  for (const layer of scene.layers) {
    if (!layer.visible || !layer.imageSrc) continue;
    try {
      const isVideo = isVideoSrc(layer.imageSrc);
      const media = isVideo ? await loadVideoFrame(layer.imageSrc) : await loadImg(layer.imageSrc);
      const tr = evaluateLayerAtTime(layer, scene, 0);
      const imgRatio = isVideo
        ? (media as HTMLVideoElement).videoWidth / (media as HTMLVideoElement).videoHeight
        : (media as HTMLImageElement).naturalWidth / (media as HTMLImageElement).naturalHeight;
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
      } else if (imgRatio > canvasRatio) {
        drawW = width * 0.78;
        drawH = drawW / imgRatio;
      } else {
        drawH = height * 0.78;
        drawW = drawH * imgRatio;
      }

      const finalScaleX = Math.max(0, tr.scale * (tr.scaleX ?? 1));
      const finalScaleY = Math.max(0, tr.scale * (tr.scaleY ?? 1));
      if (finalScaleX <= 0.0005 || finalScaleY <= 0.0005) continue;

      ctx.save();
      ctx.globalAlpha = tr.opacity;
      ctx.globalCompositeOperation =
        layer.blendMode === 'normal' ? 'source-over' : layer.blendMode;
      ctx.translate((tr.xPct / 100) * width, (tr.yPct / 100) * height);
      ctx.rotate((tr.rotationDeg * Math.PI) / 180);
      ctx.scale(finalScaleX, finalScaleY);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(media as CanvasImageSource, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    } catch {
      // skip broken image
    }
  }

  if (withSubtitle) {
    if (scene.titleCard?.enabled && !(scene.textOverlays || []).some((t: any) => t.id === '__title_card__')) {
      const titleKf = scene.titleCard?.keyframes && scene.titleCard.keyframes.length > 0 ? evaluateKeyframesAtTime(scene.titleCard.keyframes, 0) : null;
      const effectiveTitle = titleKf ? ({ ...scene.titleCard, xPct: titleKf.xPct, yPct: titleKf.yPct } as any) : scene.titleCard;
      drawTitleCanvas(ctx, effectiveTitle, { width, height }, 1, titleKf ? { scale: titleKf.scale, rotation: titleKf.rotationDeg, opacity: titleKf.opacity } : undefined);
    }
    (scene.textOverlays || []).forEach((t: any) => {
      const kf = t.keyframes && t.keyframes.length > 0 ? evaluateKeyframesAtTime(t.keyframes, 0) : null;
      const effective = kf ? { ...t, xPct: kf.xPct, yPct: kf.yPct } : t;
      drawTitleCanvas(ctx, effective, { width, height }, 1, kf ? { scale: kf.scale, rotation: kf.rotationDeg, opacity: kf.opacity } : undefined);
    });
    drawSubtitleCanvas(ctx, scene.subtitle, { width, height }, 1, 0, getSubtitleDisplayDurationSec(scene.durationSec, scene.audio?.durationSec), scene.narrationText, scene.audio?.wordTimings);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal membuat file PNG.'))),
      'image/png',
      0.95
    );
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug =
    scene.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
    'adegan';
  a.download = `${slug}-${aspectRatio.replace(':', 'x')}${withSubtitle ? '-komik' : ''}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
