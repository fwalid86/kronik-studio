import type { LayerMediaType, SceneLayer } from './comicTypes';

const VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;

export function isVideoSrc(src: string | null | undefined): boolean {
  if (!src) return false;
  return VIDEO_EXTENSIONS.test(src);
}

export function resolveLayerMediaType(layer: SceneLayer): LayerMediaType {
  if (layer.mediaType === 'video' || layer.mediaType === 'image') return layer.mediaType;
  return isVideoSrc(layer.imageSrc) ? 'video' : 'image';
}
