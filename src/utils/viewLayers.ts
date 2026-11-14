/**
 * The layers a shared link opens with, as `?show=` with one letter per layer that is on - `show=MRL`
 * is the moments, the reactions and the loads, and nothing else. A link without it opens in the
 * viewer's own layers, as links always have.
 */
export const LAYER_LETTERS = {
  N: 'showNormalForce',
  V: 'showShearForce',
  M: 'showBendingMoment',
  U: 'showDeformedShape',
  R: 'showReactions',
  L: 'showLoads',
  S: 'showSupports',
  n: 'showNodeLabels',
  e: 'showElementLabels',
} as const;

export type LayerKey = (typeof LAYER_LETTERS)[keyof typeof LAYER_LETTERS];
export type Layers = Record<LayerKey, boolean>;

const entries = Object.entries(LAYER_LETTERS) as [keyof typeof LAYER_LETTERS, LayerKey][];

/** The letters of the layers that are on, in a fixed order. */
export const encodeLayers = (layers: Readonly<Layers>): string =>
  entries
    .filter(([, key]) => layers[key])
    .map(([letter]) => letter)
    .join('');

/** Every layer, on when its letter is in `text`; letters it does not know are ignored. */
export const decodeLayers = (text: string): Layers =>
  Object.fromEntries(entries.map(([letter, key]) => [key, text.includes(letter)])) as Layers;

/** The layers that are results, which each workspace keeps a set of its own; the rest are the viewer's. */
const RESULT_LAYERS = new Set<LayerKey>([
  'showNormalForce',
  'showShearForce',
  'showBendingMoment',
  'showDeformedShape',
  'showReactions',
]);

/** What `layersOf` and `applyLayers` need of the viewer store. */
interface LayeredViewer {
  resultsFor: (workspace: string) => Partial<Record<LayerKey, boolean>>;
}

/**
 * A link opens on the Structure tab, so the results it shows - and shares - are that workspace's;
 * the influence lines keep their own set, which a link says nothing about.
 */
const STRUCTURE = 'viewer';

/** The layers on screen in the Structure workspace. */
export const layersOf = (viewer: LayeredViewer): Layers => {
  const results = viewer.resultsFor(STRUCTURE);
  const own = viewer as unknown as Record<LayerKey, boolean>;

  return Object.fromEntries(
    entries.map(([, key]) => [key, Boolean(RESULT_LAYERS.has(key) ? results[key] : own[key])])
  ) as Layers;
};

/** Turns the layers on and off, each in the set it belongs to. */
export const applyLayers = (viewer: LayeredViewer, layers: Readonly<Layers>) => {
  const results = viewer.resultsFor(STRUCTURE);
  const own = viewer as unknown as Record<LayerKey, boolean>;

  for (const [, key] of entries) {
    if (RESULT_LAYERS.has(key)) results[key] = layers[key];
    else own[key] = layers[key];
  }
};
