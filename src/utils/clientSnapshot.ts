import type { AspectRatioMode, ComicScene } from '../shared/comicTypes';
import { evaluateKeyframesAtTime, evaluateLayerAtTime } from '../shared/motionEngine';
import { resolveLinkedShapeFrame } from '../shared/sceneLayoutSolver';
import {
  drawSubtitleCanvas,
  getSubtitleDisplayDurationSec,
  hexToRgba,
  roundedRectPath,
} from '../shared/subtitleLayout';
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

  const layerAspectById = new Map<string, number>();

  for (const layer of scene.layers) {
    if (!layer.visible || !layer.imageSrc) continue;
    try {
      const isVideo = isVideoSrc(layer.imageSrc);
      const media = isVideo ? await loadVideoFrame(layer.imageSrc) : await loadImg(layer.imageSrc);
      const tr = evaluateLayerAtTime(layer, scene, 0);
      const imgRatio = isVideo
        ? (media as HTMLVideoElement).videoWidth / (media as HTMLVideoElement).videoHeight
        : (media as HTMLImageElement).naturalWidth / (media as HTMLImageElement).naturalHeight;
      if (Number.isFinite(imgRatio) && imgRatio > 0) layerAspectById.set(layer.id, imgRatio);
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
    const shortEdge = Math.min(width, height);
    for (const s of scene.shapes || []) {
      const linked = resolveLinkedShapeFrame({
        shape: s,
        scene,
        timeSec: 0,
        sceneDurationSec: scene.durationSec,
        aspectRatio,
        mediaAspect: s.linkedLayerId ? layerAspectById.get(s.linkedLayerId) : undefined,
      });
      if (linked && !linked.inRange) continue;
      const from = typeof s.visibleFromSec === 'number' ? s.visibleFromSec : 0;
      const to = typeof s.visibleToSec === 'number' ? s.visibleToSec : null;
      if (!linked && (0 < from || (to !== null && 0 > to))) continue;
      const shapeKfs = s.keyframes || [];
      const shapeKf = !linked && shapeKfs.length > 0 ? evaluateKeyframesAtTime(shapeKfs, 0) : null;
      const cx = ((linked ? linked.xPct : shapeKf?.xPct ?? s.xPct) / 100) * width;
      const cy = ((linked ? linked.yPct : shapeKf?.yPct ?? s.yPct) / 100) * height;
      const w = ((linked ? linked.widthPct : s.widthPct) / 100) * width;
      const h = ((linked ? linked.heightPct : s.heightPct) / 100) * height;
      const sc = linked ? linked.scale : Math.max(0, (s.scale ?? 1) * (shapeKf?.scale ?? 1));
      const rot = (linked ? linked.rotationDeg : (s.rotationDeg || 0) + (shapeKf?.rotationDeg ?? 0)) * (Math.PI / 180);
      const alpha = linked ? linked.opacity : shapeKf?.opacity ?? 1;
      if (alpha <= 0.001 || sc <= 0.0005) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale(sc, sc);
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
