import type { ComicProject, ComicScene, SceneLayer, SceneShotPlan } from '../shared/comicTypes';
import { createDefaultLayer } from '../shared/defaultProject';
import { isShotPlaceholderSrc, objectTransitionForShot } from '../shared/storyBlueprint';

export type PrepStatus = 'ready' | 'warning' | 'empty';

export interface ShotChecklistItem {
  shot: SceneShotPlan;
  layer: SceneLayer | null;
  status: PrepStatus;
  detail: string;
}

export interface ScenePrepAudit {
  sceneId: string;
  sceneIndex: number;
  visual: {
    status: PrepStatus;
    label: string;
    detail: string;
    realLayerCount: number;
    placeholderCount: number;
    primaryLayer: SceneLayer | null;
    primaryDescription: string | null;
    shots: ShotChecklistItem[];
  };
  narration: {
    status: PrepStatus;
    label: string;
    detail: string;
    wordCount: number;
    estimatedSec: number;
  };
  voiceover: {
    status: PrepStatus;
    label: string;
    detail: string;
    hasAudio: boolean;
    isMasterVo: boolean;
    durationSec: number;
    sourceLabel: string;
  };
  subtitle: {
    status: PrepStatus;
    label: string;
    detail: string;
    enabled: boolean;
    timelineMode: 'auto' | 'manual';
    cueCount: number;
    hasText: boolean;
  };
  readyCount: number;
  allReady: boolean;
}

export interface ProjectPrepSummary {
  totalScenes: number;
  readyScenes: number;
  totalChecks: number;
  completedChecks: number;
  missingVisualCount: number;
  missingNarrationCount: number;
  missingVoCount: number;
  missingSubtitleCount: number;
  hasBgm: boolean;
  scenes: ScenePrepAudit[];
}

export function findLayerForShot(scene: ComicScene, shot: SceneShotPlan): SceneLayer | null {
  if (shot.placeholderLayerId) {
    const byId = scene.layers.find((l) => l.id === shot.placeholderLayerId);
    if (byId) return byId;
  }
  const byName = scene.layers.find((l) => l.name.startsWith(`Shot ${shot.label}`));
  return byName ?? null;
}

export interface ApplyVisualToSceneOptions {
  url: string;
  mediaType: 'image' | 'video';
  labelName?: string;
  targetLayerId?: string;
  shotId?: string;
  appendAsLayer?: boolean;
}

export function applyVisualToScene(
  sc: ComicScene,
  opts: ApplyVisualToSceneOptions
): { scene: ComicScene; layerId: string } {
  const { url, mediaType, labelName, targetLayerId, shotId, appendAsLayer } = opts;
  const cleanLabel = (labelName || '').replace(/\.[^.]+$/, '').trim();
  const shots = Array.isArray(sc.shots) ? sc.shots : [];
  const layers = Array.isArray(sc.layers) ? sc.layers : [];

  const updateMatchedLayer = (
    layerId: string,
    shot?: SceneShotPlan,
    shotIdx?: number
  ): { scene: ComicScene; layerId: string } => {
    const isLastShot =
      shot && typeof shotIdx === 'number' && shotIdx >= 0 && shotIdx === shots.length - 1;
    const nextLayers = layers.map((l) => {
      if (l.id !== layerId) return l;
      return {
        ...l,
        imageSrc: url,
        mediaType,
        visible: true,
        fitMode: isShotPlaceholderSrc(l.imageSrc)
          ? l.layerRole === 'object' || l.id.startsWith('layer-obj-')
            ? ('contain' as const)
            : ('cover' as const)
          : l.fitMode,
        ...(shot && l.visibleFromSec == null
          ? { visibleFromSec: Math.round(shot.startSec * 100) / 100 }
          : {}),
        ...(shot && l.visibleToSec === undefined
          ? { visibleToSec: isLastShot ? null : Math.round(shot.endSec * 100) / 100 }
          : {}),
      };
    });
    const nextShots =
      shot && shot.placeholderLayerId !== layerId
        ? shots.map((sh) =>
            sh.id === shot.id ? { ...sh, placeholderLayerId: layerId } : sh
          )
        : sc.shots;
    return {
      scene: {
        ...sc,
        layers: nextLayers,
        ...(nextShots ? { shots: nextShots } : {}),
      },
      layerId,
    };
  };

  // 1. Jika menargetkan shot spesifik: update layer shot atau buat + tautkan layer baru ke shot tersebut.
  if (shotId) {
    const shotIdx = shots.findIndex((sh) => sh.id === shotId);
    const shot = shotIdx >= 0 ? shots[shotIdx] : undefined;
    const matchedLayer =
      (targetLayerId ? layers.find((l) => l.id === targetLayerId) : undefined) ??
      (shot ? findLayerForShot(sc, shot) ?? undefined : undefined);

    if (matchedLayer) {
      return updateMatchedLayer(matchedLayer.id, shot, shotIdx);
    }

    const canReuseId =
      shot?.placeholderLayerId && !layers.some((l) => l.id === shot.placeholderLayerId)
        ? shot.placeholderLayerId
        : targetLayerId && !layers.some((l) => l.id === targetLayerId)
          ? targetLayerId
          : undefined;
    const newLayerId =
      canReuseId || `layer-shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const layerName = shot
      ? cleanLabel
        ? `Shot ${shot.label} · ${cleanLabel}`
        : `Shot ${shot.label}`
      : cleanLabel || 'Visual Shot';

    const newLayer = createDefaultLayer(
      newLayerId,
      layerName,
      url,
      'cover',
      mediaType === 'video' ? 'none' : 'ken-zoom-in',
      'object'
    );
    newLayer.mediaType = mediaType;

    if (shot) {
      const isLastShot = shotIdx === shots.length - 1;
      newLayer.visibleFromSec = Math.round(shot.startSec * 100) / 100;
      newLayer.visibleToSec = isLastShot ? null : Math.round(shot.endSec * 100) / 100;
      newLayer.transitionIn =
        shotIdx > 0 ? { mode: 'fade', durationSec: 0.25 } : { mode: 'none', durationSec: 0 };
      newLayer.transitionOut = !isLastShot
        ? objectTransitionForShot(shot.transitionOut)
        : { mode: 'none', durationSec: 0 };
    }

    // Sisipkan di urutan shot setelah layer background (atau di akhir daftar).
    let insertAt = layers.length;
    if (shot && shotIdx >= 0) {
      for (let i = shotIdx + 1; i < shots.length; i++) {
        const nextShotLayer = findLayerForShot(sc, shots[i]);
        if (nextShotLayer) {
          const pos = layers.findIndex((l) => l.id === nextShotLayer.id);
          if (pos >= 0) {
            insertAt = pos;
            break;
          }
        }
      }
    }
    const nextLayers = [...layers.slice(0, insertAt), newLayer, ...layers.slice(insertAt)];
    const nextShots = shot
      ? shots.map((sh) =>
          sh.id === shot.id ? { ...sh, placeholderLayerId: newLayerId } : sh
        )
      : sc.shots;

    return {
      scene: {
        ...sc,
        layers: nextLayers,
        ...(nextShots ? { shots: nextShots } : {}),
      },
      layerId: newLayerId,
    };
  }

  // 2. Jika menargetkan layerId spesifik yang ada di scene:
  if (targetLayerId) {
    const byId = layers.find((l) => l.id === targetLayerId);
    if (byId) {
      const linkedIdx = shots.findIndex(
        (sh) => sh.placeholderLayerId === byId.id || byId.name.startsWith(`Shot ${sh.label}`)
      );
      return updateMatchedLayer(byId.id, linkedIdx >= 0 ? shots[linkedIdx] : undefined, linkedIdx);
    }
  }

  // 3. Target tingkat adegan (tanpa shotId / layerId): isi placeholder/shot kosong, lalu background, atau tambah objek.
  if (!appendAsLayer) {
    const firstPlaceholder = layers.find((l) => isShotPlaceholderSrc(l.imageSrc));
    if (firstPlaceholder) {
      const linkedIdx = shots.findIndex(
        (sh) =>
          sh.placeholderLayerId === firstPlaceholder.id ||
          firstPlaceholder.name.startsWith(`Shot ${sh.label}`)
      );
      return updateMatchedLayer(
        firstPlaceholder.id,
        linkedIdx >= 0 ? shots[linkedIdx] : undefined,
        linkedIdx
      );
    }

    const firstUnlinkedShotIdx = shots.findIndex((sh) => !findLayerForShot(sc, sh));
    if (firstUnlinkedShotIdx >= 0) {
      return applyVisualToScene(sc, {
        ...opts,
        shotId: shots[firstUnlinkedShotIdx].id,
      });
    }

    const existingBg = layers.find(
      (l) =>
        l.layerRole === 'background' ||
        (l.layerRole === undefined && l.fitMode === 'cover')
    );
    if (existingBg) {
      return {
        scene: {
          ...sc,
          layers: layers.map((l) =>
            l.id === existingBg.id
              ? {
                  ...l,
                  name: cleanLabel || l.name,
                  imageSrc: url,
                  mediaType,
                  visible: true,
                  layerRole: 'background',
                  fitMode: 'cover',
                }
              : l
          ),
        },
        layerId: existingBg.id,
      };
    }
  }

  const layerId = `prep-layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const isBg =
    !appendAsLayer &&
    !layers.some(
      (l) => l.layerRole === 'background' || (l.layerRole === undefined && l.fitMode === 'cover')
    );
  const newLayer = createDefaultLayer(
    layerId,
    cleanLabel || 'Visual Adegan',
    url,
    isBg ? 'cover' : 'contain',
    isBg ? 'none' : mediaType === 'video' ? 'none' : 'ken-zoom-in',
    isBg ? 'background' : 'object'
  );
  newLayer.mediaType = mediaType;
  return {
    scene: {
      ...sc,
      layers: isBg ? [newLayer, ...layers] : [...layers, newLayer],
    },
    layerId,
  };
}

export function auditScenePrep(
  project: ComicProject,
  scene: ComicScene,
  sceneIndex: number
): ScenePrepAudit {
  const layers = scene.layers || [];
  const realVisibleLayers = layers.filter(
    (l) => l.visible && Boolean(l.imageSrc) && !isShotPlaceholderSrc(l.imageSrc)
  );
  const allRealLayers = layers.filter(
    (l) => Boolean(l.imageSrc) && !isShotPlaceholderSrc(l.imageSrc)
  );
  const placeholderLayers = layers.filter((l) => isShotPlaceholderSrc(l.imageSrc));

  const shotItems: ShotChecklistItem[] = (scene.shots || []).map((shot) => {
    const layer = findLayerForShot(scene, shot);
    if (!layer || !layer.imageSrc) {
      return {
        shot,
        layer: layer ?? null,
        status: 'empty',
        detail: 'Belum ada layer',
      };
    }
    if (isShotPlaceholderSrc(layer.imageSrc)) {
      return {
        shot,
        layer,
        status: 'warning',
        detail: 'Masih placeholder',
      };
    }
    if (!layer.visible) {
      return {
        shot,
        layer,
        status: 'warning',
        detail: 'Layer tersembunyi',
      };
    }
    return {
      shot,
      layer,
      status: 'ready',
      detail: layer.mediaType === 'video' ? 'Video siap' : 'Gambar siap',
    };
  });

  let visualStatus: PrepStatus = 'empty';
  let visualLabel = 'Belum ada';
  let visualDetail = 'Unggah gambar/video atau buat visual AI';

  if (shotItems.length > 0) {
    const readyShots = shotItems.filter((s) => s.status === 'ready').length;
    if (readyShots === shotItems.length) {
      visualStatus = 'ready';
      visualLabel = `${readyShots}/${shotItems.length} shot`;
      visualDetail = `${realVisibleLayers.length} media aktif`;
    } else if (readyShots > 0 || placeholderLayers.length > 0 || allRealLayers.length > 0) {
      visualStatus = 'warning';
      visualLabel = `${readyShots}/${shotItems.length} shot`;
      visualDetail = `${shotItems.length - readyShots} shot butuh visual`;
    }
  } else if (realVisibleLayers.length > 0) {
    visualStatus = 'ready';
    visualLabel = `${realVisibleLayers.length} media`;
    const primary = realVisibleLayers[0];
    visualDetail = primary.mediaType === 'video' ? 'Video aktif' : 'Gambar aktif';
  } else if (placeholderLayers.length > 0) {
    visualStatus = 'warning';
    visualLabel = 'Placeholder';
    visualDetail = 'Ganti placeholder dengan gambar/video';
  } else if (allRealLayers.length > 0) {
    visualStatus = 'warning';
    visualLabel = 'Tersembunyi';
    visualDetail = 'Ada media tetapi layer dimatikan';
  }

  const primaryLayer =
    realVisibleLayers[0] ??
    allRealLayers[0] ??
    placeholderLayers[0] ??
    layers[0] ??
    null;

  // Narasi
  const narrationClean = (scene.narrationText || '').trim();
  const words = narrationClean ? narrationClean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const estimatedSec =
    wordCount > 0 ? Math.max(1, Math.round((wordCount / 2.4) * 10) / 10) : 0;
  const narrationStatus: PrepStatus = wordCount > 0 ? 'ready' : 'empty';
  const narrationLabel = wordCount > 0 ? `${wordCount} kata` : 'Kosong';
  const narrationDetail =
    wordCount > 0 ? `Estimasi baca ~${estimatedSec.toFixed(1)}d` : 'Tulis naskah narasi adegan';

  // Voiceover
  const isMasterVo =
    project.audioSettings.narrationMode === 'master-vo' &&
    Boolean(project.audioSettings.masterVoSrc);
  const hasSceneAudio = Boolean(scene.audio?.src);
  const hasAudio = hasSceneAudio || isMasterVo;
  const audioDur = hasSceneAudio
    ? Number(scene.audio?.durationSec || 0)
    : isMasterVo
      ? Number(project.audioSettings.masterVoDurationSec || 0)
      : 0;
  const sourceLabel = hasSceneAudio
    ? scene.audio?.sourceType === 'tts'
      ? 'TTS'
      : 'Upload'
    : isMasterVo
      ? 'Master VO'
      : 'Kosong';
  const voStatus: PrepStatus = hasAudio ? 'ready' : 'empty';
  const voLabel = hasAudio
    ? audioDur > 0
      ? `${sourceLabel} · ${audioDur.toFixed(1)}d`
      : sourceLabel
    : 'Belum ada';
  const voDetail = hasAudio
    ? hasSceneAudio
      ? scene.audio?.wordTimings?.length
        ? `${scene.audio.wordTimings.length} timing kata`
        : 'Audio adegan siap'
      : 'Menggunakan track Master VO proyek'
    : 'Unggah audio VO atau buat suara TTS';

  // Subtitle
  const subEnabled = Boolean(scene.subtitle?.enabled);
  const timelineMode = scene.subtitle?.timelineMode === 'manual' ? 'manual' : 'auto';
  const cueCount = scene.subtitle?.cues?.length ?? 0;
  const subTextClean = (scene.subtitle?.text || '').trim();
  const hasText = Boolean(subTextClean);

  let subStatus: PrepStatus = 'empty';
  let subLabel = 'Kosong';
  let subDetail = 'Belum ada teks subtitle';

  if (!subEnabled) {
    subStatus = hasText || wordCount > 0 ? 'warning' : 'empty';
    subLabel = 'Nonaktif';
    subDetail = 'Subtitle adegan dimatikan';
  } else if (timelineMode === 'manual') {
    if (cueCount > 0) {
      subStatus = 'ready';
      subLabel = `${cueCount} cue`;
      subDetail = 'Sinkron cue manual siap';
    } else if (hasText || wordCount > 0) {
      subStatus = 'warning';
      subLabel = '0 cue';
      subDetail = 'Mode manual butuh cue atau sinkron TTS';
    }
  } else if (hasText) {
    subStatus = 'ready';
    subLabel = 'Auto siap';
    subDetail = `${subTextClean.split(/\s+/).filter(Boolean).length} kata`;
  } else if (wordCount > 0) {
    subStatus = 'warning';
    subLabel = 'Teks kosong';
    subDetail = 'Salin dari narasi atau unggah SRT/VTT';
  }

  const readyCount =
    (visualStatus === 'ready' ? 1 : 0) +
    (narrationStatus === 'ready' ? 1 : 0) +
    (voStatus === 'ready' ? 1 : 0) +
    (subStatus === 'ready' ? 1 : 0);

  const primaryDescription =
    shotItems
      .map((s) => (s.shot.visualDescription || '').trim())
      .find(Boolean) || null;

  return {
    sceneId: scene.id,
    sceneIndex,
    visual: {
      status: visualStatus,
      label: visualLabel,
      detail: visualDetail,
      realLayerCount: realVisibleLayers.length,
      placeholderCount: placeholderLayers.length,
      primaryLayer,
      primaryDescription,
      shots: shotItems,
    },
    narration: {
      status: narrationStatus,
      label: narrationLabel,
      detail: narrationDetail,
      wordCount,
      estimatedSec,
    },
    voiceover: {
      status: voStatus,
      label: voLabel,
      detail: voDetail,
      hasAudio,
      isMasterVo,
      durationSec: audioDur,
      sourceLabel,
    },
    subtitle: {
      status: subStatus,
      label: subLabel,
      detail: subDetail,
      enabled: subEnabled,
      timelineMode,
      cueCount,
      hasText,
    },
    readyCount,
    allReady: readyCount === 4,
  };
}

export function auditProjectPrep(project: ComicProject): ProjectPrepSummary {
  const scenes = project.scenes.map((sc, idx) => auditScenePrep(project, sc, idx));
  const totalScenes = scenes.length;
  const readyScenes = scenes.filter((s) => s.allReady).length;
  const totalChecks = totalScenes * 4;
  const completedChecks = scenes.reduce((acc, s) => acc + s.readyCount, 0);

  return {
    totalScenes,
    readyScenes,
    totalChecks,
    completedChecks,
    missingVisualCount: scenes.filter((s) => s.visual.status !== 'ready').length,
    missingNarrationCount: scenes.filter((s) => s.narration.status !== 'ready').length,
    missingVoCount: scenes.filter((s) => s.voiceover.status !== 'ready').length,
    missingSubtitleCount: scenes.filter((s) => s.subtitle.status !== 'ready').length,
    hasBgm: Boolean(project.audioSettings?.bgmSrc),
    scenes,
  };
}
