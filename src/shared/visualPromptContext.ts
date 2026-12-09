import type {
  ComicProject,
  ComicScene,
  SceneLayer,
  SceneShotPlan,
  VisualStoryContext,
} from './comicTypes.ts';

function compactSnippet(raw: string | null | undefined, maxLen = 220): string | undefined {
  const clean = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return undefined;
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trim()}…` : clean;
}

export function buildVisualStoryContext(params: {
  project?: Partial<ComicProject> | null;
  scene?: Partial<ComicScene> | null;
  sceneIndex?: number;
  layer?: Partial<SceneLayer> | null;
  shot?: Partial<SceneShotPlan> | null;
  shotNarration?: string;
  prevScene?: Partial<ComicScene> | null;
  nextScene?: Partial<ComicScene> | null;
}): VisualStoryContext {
  const { project, scene, layer, shot } = params;
  const scenes = Array.isArray(project?.scenes) ? project.scenes : [];
  let idx = typeof params.sceneIndex === 'number' ? params.sceneIndex : -1;
  if (idx < 0 && scene?.id && scenes.length > 0) {
    idx = scenes.findIndex((s) => s.id === scene.id);
  }
  const prevScene = params.prevScene ?? (idx > 0 ? scenes[idx - 1] : null);
  const nextScene = params.nextScene ?? (idx >= 0 && idx + 1 < scenes.length ? scenes[idx + 1] : null);

  const cueText =
    layer?.cueId && Array.isArray(scene?.subtitle?.cues)
      ? scene.subtitle.cues.find((c) => c.id === layer.cueId)?.text
      : undefined;

  const prevText = prevScene
    ? compactSnippet(
        [prevScene.title, prevScene.yearLocation, prevScene.narrationText].filter(Boolean).join(' — '),
        190
      )
    : undefined;
  const nextText = nextScene
    ? compactSnippet(
        [nextScene.title, nextScene.yearLocation, nextScene.narrationText].filter(Boolean).join(' — '),
        190
      )
    : undefined;

  const inferredRole: 'background' | 'object' | undefined =
    layer?.layerRole === 'background' || layer?.layerRole === 'object'
      ? layer.layerRole
      : layer?.fitMode === 'contain' || layer?.id?.startsWith('layer-obj-')
        ? 'object'
        : layer?.fitMode === 'cover' || layer?.id?.startsWith('layer-shot-')
          ? 'background'
          : undefined;

  const ctx: VisualStoryContext = {};
  if (project?.title?.trim()) ctx.projectTitle = project.title.trim();
  if (project?.subtitle?.trim()) ctx.projectSubtitle = compactSnippet(project.subtitle, 160);
  if (scene?.title?.trim()) ctx.sceneTitle = scene.title.trim();
  if (idx >= 0) ctx.sceneIndex = idx + 1;
  if (scenes.length > 0) ctx.totalScenes = scenes.length;
  if (scene?.yearLocation?.trim()) ctx.yearLocation = scene.yearLocation.trim();
  if (scene?.narrationText?.trim()) ctx.fullSceneNarration = compactSnippet(scene.narrationText, 520);
  if (prevText) ctx.prevSceneSummary = prevText;
  if (nextText) ctx.nextSceneSummary = nextText;
  const effectiveShotNarration = compactSnippet(
    params.shotNarration || shot?.narration || cueText,
    240
  );
  if (effectiveShotNarration) ctx.shotNarration = effectiveShotNarration;
  if (layer?.name?.trim()) ctx.layerName = layer.name.trim();
  if (inferredRole) ctx.layerRole = inferredRole;

  return ctx;
}
